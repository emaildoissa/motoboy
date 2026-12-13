import { createClient } from '@supabase/supabase-js';
import {
  DEFAULT_PRICE_TIERS,
  calculateDeliveryFee,
  generateTrackingToken,
  haversineKm,
} from '@/lib/geo';
import { BillingMode, OrderSourceChannel, PriceTier, PricingMode } from '@/types';

export function getServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !key) return null;
  return createClient(url, key);
}

export interface IngestOrderInput {
  customerName: string;
  customerPhone?: string;
  destinationAddress: string;
  destLat?: number;
  destLng?: number;
  sourceChannel: OrderSourceChannel;
  brandName?: string;
  externalOrderId?: string;
  notes?: string;
  originUrl?: string;
}

/**
 * Grava qualquer pedido recebido via conector nativo (Saipos, iFood, Anota AI, etc.)
 * direto na fila "Aguardando Despacho" no Supabase, com deduplicação por external_order_id.
 */
export async function ingestExternalOrder(input: IngestOrderInput) {
  const supabase = getServerSupabase();
  if (!supabase) {
    throw new Error('Supabase não configurado no servidor.');
  }

  // Evita duplicar pedido caso o polling/webhook reenvie o mesmo external_order_id
  if (input.externalOrderId) {
    const { data: existing } = await supabase
      .from('deliveries')
      .select('*')
      .eq('external_order_id', input.externalOrderId)
      .limit(1)
      .maybeSingle();

    if (existing) {
      return { order: existing, duplicated: true };
    }
  }

  const { data: settings } = await supabase
    .from('store_settings')
    .select('*')
    .limit(1)
    .single();

  const storeLat = Number(settings?.store_lat ?? -23.561414);
  const storeLng = Number(settings?.store_lng ?? -46.655881);

  let destLat = Number(input.destLat);
  let destLng = Number(input.destLng);

  if (!destLat || !destLng || Number.isNaN(destLat) || Number.isNaN(destLng)) {
    try {
      const geoRes = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&countrycodes=br&limit=1&q=${encodeURIComponent(
          input.destinationAddress
        )}`,
        { headers: { 'User-Agent': 'MotoboyHub/1.0' } }
      );
      const geoJson = (await geoRes.json()) as Array<{ lat: string; lon: string }>;
      if (geoJson?.[0]) {
        destLat = Number(geoJson[0].lat);
        destLng = Number(geoJson[0].lon);
      }
    } catch {
      // Fallback próximo à loja
    }
  }

  if (!destLat || !destLng || Number.isNaN(destLat) || Number.isNaN(destLng)) {
    destLat = storeLat + 0.012;
    destLng = storeLng + 0.012;
  }

  const estKm = Number(
    haversineKm(storeLat, storeLng, destLat, destLng).toFixed(2)
  );
  const billingMode: BillingMode =
    settings?.billing_mode === 'outbound_only' ? 'outbound_only' : 'round_trip';
  const pricingMode: PricingMode =
    settings?.pricing_mode === 'per_km' ? 'per_km' : 'tiers';
  const priceTiers: PriceTier[] =
    Array.isArray(settings?.price_tiers) && settings.price_tiers.length > 0
      ? settings.price_tiers
      : DEFAULT_PRICE_TIERS;

  const estFee = calculateDeliveryFee(
    estKm,
    billingMode === 'round_trip' ? estKm : 0,
    Number(settings?.rate_per_km ?? 2.5),
    Number(settings?.min_fee ?? 6.0),
    billingMode,
    pricingMode,
    priceTiers,
    estKm
  );

  const token = generateTrackingToken();

  const { data: created, error } = await supabase
    .from('deliveries')
    .insert({
      tracking_token: token,
      courier_id: null,
      customer_name: input.customerName.trim(),
      customer_phone: (input.customerPhone || '').trim(),
      destination_address: input.destinationAddress.trim(),
      dest_lat: destLat,
      dest_lng: destLng,
      status: 'pending',
      source_channel: input.sourceChannel,
      brand_name: (input.brandName || settings?.store_name || 'Loja Principal').trim(),
      external_order_id: (input.externalOrderId || `#${token}`).trim(),
      estimated_km: estKm,
      total_fee: estFee,
      notes: (input.notes || '').trim(),
    })
    .select()
    .single();

  if (error) throw new Error(error.message);
  return { order: created, duplicated: false };
}

/**
 * Obtém ou renova o token OAuth 2.0 oficial do iFood (client_credentials).
 */
export async function getIfoodAccessToken(integration: {
  id: string;
  client_id: string;
  client_secret: string;
  access_token?: string;
  token_expires_at?: string | null;
}): Promise<string> {
  if (
    integration.access_token &&
    integration.token_expires_at &&
    new Date(integration.token_expires_at).getTime() > Date.now() + 60_000
  ) {
    return integration.access_token;
  }

  const form = new URLSearchParams({
    grantType: 'client_credentials',
    clientId: integration.client_id,
    clientSecret: integration.client_secret,
  });

  const res = await fetch(
    'https://merchant-api.ifood.com.br/authentication/v1.0/oauth/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    }
  );

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Falha OAuth iFood (${res.status}): ${txt}`);
  }

  const json = (await res.json()) as { accessToken: string; expiresIn: number };
  const expiresAt = new Date(
    Date.now() + (json.expiresIn || 3600) * 1000
  ).toISOString();

  const supabase = getServerSupabase();
  if (supabase) {
    await supabase
      .from('channel_integrations')
      .update({
        access_token: json.accessToken,
        token_expires_at: expiresAt,
        updated_at: new Date().toISOString(),
      })
      .eq('id', integration.id);
  }

  return json.accessToken;
}
