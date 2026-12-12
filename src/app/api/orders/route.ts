import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  DEFAULT_PRICE_TIERS,
  calculateDeliveryFee,
  generateTrackingToken,
  haversineKm,
} from '@/lib/geo';
import { BillingMode, OrderSourceChannel, PriceTier, PricingMode } from '@/types';

function getServerSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !key) return null;
  return createClient(url, key);
}

const VALID_CHANNELS: OrderSourceChannel[] = [
  'ifood',
  'anota_ai',
  '99food',
  'saipos',
  'whatsapp',
  'manual',
];

export async function GET() {
  const supabase = getServerSupabase();
  if (!supabase) {
    return NextResponse.json(
      { error: 'Supabase não configurado no servidor.' },
      { status: 503 }
    );
  }

  const { data, error } = await supabase
    .from('deliveries')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ orders: data || [] });
}

export async function POST(request: NextRequest) {
  const supabase = getServerSupabase();
  if (!supabase) {
    return NextResponse.json(
      { error: 'Supabase não configurado no servidor.' },
      { status: 503 }
    );
  }

  try {
    const body = (await request.json()) as {
      customer_name?: string;
      customer_phone?: string;
      destination_address?: string;
      dest_lat?: number;
      dest_lng?: number;
      source_channel?: string;
      brand_name?: string;
      external_order_id?: string;
      notes?: string;
    };

    if (!body.customer_name || !body.destination_address) {
      return NextResponse.json(
        { error: 'Campos obrigatórios: customer_name e destination_address.' },
        { status: 400 }
      );
    }

    const { data: settings } = await supabase
      .from('store_settings')
      .select('*')
      .limit(1)
      .single();

    const storeLat = Number(settings?.store_lat ?? -23.561414);
    const storeLng = Number(settings?.store_lng ?? -46.655881);

    let destLat = Number(body.dest_lat);
    let destLng = Number(body.dest_lng);

    // Se a integração não enviou lat/lng, geocodifica automaticamente via Nominatim
    if (!destLat || !destLng || Number.isNaN(destLat) || Number.isNaN(destLng)) {
      try {
        const geoRes = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&countrycodes=br&limit=1&q=${encodeURIComponent(
            body.destination_address
          )}`,
          { headers: { 'User-Agent': 'MotoboyHub/1.0' } }
        );
        const geoJson = (await geoRes.json()) as Array<{ lat: string; lon: string }>;
        if (geoJson?.[0]) {
          destLat = Number(geoJson[0].lat);
          destLng = Number(geoJson[0].lon);
        }
      } catch {
        // Fallback próximo à loja se o geocoding oscilar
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
    const channel: OrderSourceChannel = VALID_CHANNELS.includes(
      body.source_channel as OrderSourceChannel
    )
      ? (body.source_channel as OrderSourceChannel)
      : 'manual';

    const { data: created, error } = await supabase
      .from('deliveries')
      .insert({
        tracking_token: token,
        courier_id: null,
        customer_name: body.customer_name.trim(),
        customer_phone: (body.customer_phone || '').trim(),
        destination_address: body.destination_address.trim(),
        dest_lat: destLat,
        dest_lng: destLng,
        status: 'pending',
        source_channel: channel,
        brand_name: (body.brand_name || settings?.store_name || 'Loja Principal').trim(),
        external_order_id: (body.external_order_id || `#${token}`).trim(),
        estimated_km: estKm,
        total_fee: estFee,
        notes: (body.notes || '').trim(),
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json(
      {
        order: created,
        tracking_url: `${request.nextUrl.origin}/rastreio/${token}`,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: 'JSON inválido na requisição.' },
      { status: 400 }
    );
  }
}
