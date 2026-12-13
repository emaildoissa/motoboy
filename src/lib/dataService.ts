'use client';

import {
  ChannelIntegration,
  Courier,
  CourierStatus,
  Delivery,
  IntegrationProvider,
  LocationPoint,
  OrderSourceChannel,
  StoreSettings,
} from '@/types';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import {
  DEFAULT_BRANDS,
  DEFAULT_PRICE_TIERS,
  calculateDeliveryFee,
  generateTrackingToken,
  haversineKm,
  isValidGpsStep,
} from './geo';

export interface AppState {
  settings: StoreSettings;
  couriers: Courier[];
  deliveries: Delivery[];
  locationPoints: LocationPoint[];
}

const STORAGE_KEY = 'motoboy_mvp_state_v2';
const CHANNEL_NAME = 'motoboy_mvp_realtime_sync';

function normalizeSettings(raw: Partial<StoreSettings> | null | undefined): StoreSettings {
  return {
    id: raw?.id || 'store-default',
    store_name: raw?.store_name || 'Dark Kitchen Express',
    store_address: raw?.store_address || 'Av. Paulista, 1000 - São Paulo, SP',
    store_lat: Number(raw?.store_lat ?? -23.561414),
    store_lng: Number(raw?.store_lng ?? -46.655881),
    rate_per_km: Number(raw?.rate_per_km ?? 2.5),
    min_fee: Number(raw?.min_fee ?? 6.0),
    billing_mode: raw?.billing_mode === 'outbound_only' ? 'outbound_only' : 'round_trip',
    pricing_mode: raw?.pricing_mode === 'per_km' ? 'per_km' : 'tiers',
    price_tiers:
      Array.isArray(raw?.price_tiers) && raw.price_tiers.length > 0
        ? raw.price_tiers
        : DEFAULT_PRICE_TIERS,
    brands:
      Array.isArray(raw?.brands) && raw.brands.length > 0
        ? raw.brands
        : DEFAULT_BRANDS,
    webhook_url: raw?.webhook_url || '',
  };
}

function normalizeDelivery(raw: Partial<Delivery>): Delivery {
  return {
    id: raw.id || `d-${Date.now()}`,
    tracking_token: raw.tracking_token || generateTrackingToken(),
    courier_id: raw.courier_id ?? null,
    customer_name: raw.customer_name || 'Cliente',
    customer_phone: raw.customer_phone || '',
    destination_address: raw.destination_address || '',
    dest_lat: Number(raw.dest_lat ?? 0),
    dest_lng: Number(raw.dest_lng ?? 0),
    status: raw.status || 'pending',
    source_channel: (raw.source_channel as OrderSourceChannel) || 'manual',
    brand_name: raw.brand_name || 'Loja Principal',
    external_order_id: raw.external_order_id || '',
    estimated_km: Number(raw.estimated_km ?? 0),
    km_outbound: Number(raw.km_outbound ?? 0),
    km_return: Number(raw.km_return ?? 0),
    total_fee: Number(raw.total_fee ?? 0),
    notes: raw.notes || '',
    webhook_dispatched_at: raw.webhook_dispatched_at ?? null,
    created_at: raw.created_at || new Date().toISOString(),
    started_at: raw.started_at ?? null,
    delivered_at: raw.delivered_at ?? null,
    completed_at: raw.completed_at ?? null,
  };
}

function computeFee(del: Delivery, settings: StoreSettings): number {
  return calculateDeliveryFee(
    Number(del.km_outbound || 0),
    Number(del.km_return || 0),
    Number(settings.rate_per_km),
    Number(settings.min_fee),
    settings.billing_mode,
    settings.pricing_mode,
    settings.price_tiers,
    Number(del.estimated_km || 0)
  );
}

function createInitialDemoState(): AppState {
  const now = Date.now();
  const storeLat = -23.561414;
  const storeLng = -46.655881;

  const settings = normalizeSettings({
    id: 'store-default',
    store_name: 'Dark Kitchen Central',
    store_address: 'Av. Paulista, 1000 - Bela Vista, São Paulo - SP',
    store_lat: storeLat,
    store_lng: storeLng,
    rate_per_km: 2.5,
    min_fee: 6.0,
    billing_mode: 'outbound_only',
    pricing_mode: 'tiers',
    price_tiers: DEFAULT_PRICE_TIERS,
    brands: DEFAULT_BRANDS,
    webhook_url: '',
  });

  const couriers: Courier[] = [
    {
      id: 'c-1',
      name: 'Carlos Silva',
      phone: '11998881111',
      plate: 'ABC-1D23',
      pin: '1111',
      status: 'in_queue',
      queue_joined_at: new Date(now - 25 * 60_000).toISOString(),
      current_lat: storeLat + 0.0002,
      current_lng: storeLng - 0.0002,
      last_seen_at: new Date(now).toISOString(),
    },
    {
      id: 'c-2',
      name: 'Rafael Costa',
      phone: '11998882222',
      plate: 'DEF-4E56',
      pin: '2222',
      status: 'in_queue',
      queue_joined_at: new Date(now - 14 * 60_000).toISOString(),
      current_lat: storeLat - 0.00015,
      current_lng: storeLng + 0.00025,
      last_seen_at: new Date(now).toISOString(),
    },
    {
      id: 'c-3',
      name: 'Diego Oliveira',
      phone: '11998883333',
      plate: 'GHI-7F89',
      pin: '3333',
      status: 'offline',
      queue_joined_at: null,
      current_lat: null,
      current_lng: null,
      last_seen_at: null,
    },
  ];

  const deliveries: Delivery[] = [
    normalizeDelivery({
      id: 'd-pending-1',
      tracking_token: 'IF4821',
      courier_id: null,
      customer_name: 'Fernanda Souza',
      customer_phone: '11988112233',
      destination_address: 'Rua Augusta, 2450 - Jardins',
      dest_lat: -23.5649,
      dest_lng: -46.6689,
      status: 'pending',
      source_channel: 'ifood',
      brand_name: 'Pizzaria do Chef',
      external_order_id: '#IF-4821',
      estimated_km: 2.6,
      total_fee: 6.0,
      notes: 'Sem cebola • Maquininha na entrega',
      created_at: new Date(now - 7 * 60_000).toISOString(),
    }),
    normalizeDelivery({
      id: 'd-pending-2',
      tracking_token: 'AA1092',
      courier_id: null,
      customer_name: 'Ricardo Mendes',
      customer_phone: '11988445566',
      destination_address: 'Av. Brigadeiro Faria Lima, 1800 - Pinheiros',
      dest_lat: -23.5707,
      dest_lng: -46.6883,
      status: 'pending',
      source_channel: 'anota_ai',
      brand_name: 'Burger House',
      external_order_id: '#AA-1092',
      estimated_km: 4.4,
      total_fee: 8.0,
      notes: 'Portaria lateral',
      created_at: new Date(now - 3 * 60_000).toISOString(),
    }),
    normalizeDelivery({
      id: 'd-demo-done',
      tracking_token: 'SP9021',
      courier_id: 'c-1',
      customer_name: 'Mariana Almeida',
      customer_phone: '11987654321',
      destination_address: 'Rua Domingos de Morais, 1200 - Vila Mariana',
      dest_lat: -23.5892,
      dest_lng: -46.6347,
      status: 'completed',
      source_channel: 'saipos',
      brand_name: 'Sushi Express',
      external_order_id: '#SP-9021',
      estimated_km: 4.8,
      km_outbound: 4.8,
      km_return: 4.5,
      total_fee: 8.0,
      created_at: new Date(now - 55 * 60_000).toISOString(),
      started_at: new Date(now - 50 * 60_000).toISOString(),
      delivered_at: new Date(now - 35 * 60_000).toISOString(),
      completed_at: new Date(now - 24 * 60_000).toISOString(),
    }),
  ];

  return {
    settings,
    couriers,
    deliveries,
    locationPoints: [],
  };
}

function readLocalState(): AppState {
  if (typeof window === 'undefined') return createInitialDemoState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialDemoState();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as AppState;
    return {
      settings: normalizeSettings(parsed.settings),
      couriers: parsed.couriers || [],
      deliveries: (parsed.deliveries || []).map(normalizeDelivery),
      locationPoints: parsed.locationPoints || [],
    };
  } catch {
    return createInitialDemoState();
  }
}

function writeLocalState(state: AppState): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage({ type: 'STATE_UPDATED', ts: Date.now() });
    ch.close();
  } catch {
    // storage event já sincroniza
  }
}

async function fireOutboundWebhook(
  settings: StoreSettings,
  event: string,
  delivery: Delivery,
  courierName?: string
): Promise<void> {
  if (!settings.webhook_url || !settings.webhook_url.startsWith('http')) return;
  try {
    await fetch(settings.webhook_url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event,
        timestamp: new Date().toISOString(),
        external_order_id: delivery.external_order_id,
        source_channel: delivery.source_channel,
        brand_name: delivery.brand_name,
        tracking_token: delivery.tracking_token,
        tracking_url:
          typeof window !== 'undefined'
            ? `${window.location.origin}/rastreio/${delivery.tracking_token}`
            : '',
        courier_name: courierName || '',
        status: delivery.status,
      }),
    });
  } catch {
    // Webhook best-effort para não bloquear a operação da loja
  }
}

export async function fetchAppState(): Promise<AppState> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return readLocalState();
  }

  const [settingsRes, couriersRes, deliveriesRes, pointsRes] = await Promise.all([
    supabase.from('store_settings').select('*').limit(1).single(),
    supabase.from('couriers').select('*').order('created_at', { ascending: true }),
    supabase
      .from('deliveries')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(150),
    supabase
      .from('location_points')
      .select('*')
      .order('recorded_at', { ascending: true })
      .limit(500),
  ]);

  return {
    settings: normalizeSettings(settingsRes.data as Partial<StoreSettings>),
    couriers: (couriersRes.data as Courier[]) || [],
    deliveries: ((deliveriesRes.data as Partial<Delivery>[]) || []).map(
      normalizeDelivery
    ),
    locationPoints: (pointsRes.data as LocationPoint[]) || [],
  };
}

export function subscribeAppState(onChange: () => void): () => void {
  const supabase = getSupabaseClient();
  if (supabase) {
    const channel = supabase
      .channel('motoboy-realtime-all')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'couriers' },
        () => onChange()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'deliveries' },
        () => onChange()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'location_points' },
        () => onChange()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'store_settings' },
        () => onChange()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }

  let bc: BroadcastChannel | null = null;
  try {
    bc = new BroadcastChannel(CHANNEL_NAME);
    bc.onmessage = () => onChange();
  } catch {
    bc = null;
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) onChange();
  };
  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener('storage', onStorage);
    if (bc) bc.close();
  };
}

export async function updateStoreSettings(
  patch: Partial<StoreSettings>
): Promise<void> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const state = await fetchAppState();
    await supabase
      .from('store_settings')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', state.settings.id);
    return;
  }

  const state = readLocalState();
  state.settings = normalizeSettings({ ...state.settings, ...patch });
  state.deliveries = state.deliveries.map((d) => ({
    ...d,
    total_fee: computeFee(d, state.settings),
  }));
  writeLocalState(state);
}

export async function addCourier(data: {
  name: string;
  phone: string;
  plate: string;
  pin: string;
}): Promise<Courier> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data: inserted, error } = await supabase
      .from('couriers')
      .insert({
        name: data.name,
        phone: data.phone,
        plate: data.plate,
        pin: data.pin || '1234',
        status: 'offline',
      })
      .select()
      .single();
    if (error) throw error;
    return inserted as Courier;
  }

  const state = readLocalState();
  const courier: Courier = {
    id: `c-${Date.now()}`,
    name: data.name,
    phone: data.phone,
    plate: data.plate,
    pin: data.pin || '1234',
    status: 'offline',
    queue_joined_at: null,
    current_lat: state.settings.store_lat,
    current_lng: state.settings.store_lng,
    last_seen_at: new Date().toISOString(),
  };
  state.couriers.push(courier);
  writeLocalState(state);
  return courier;
}

export async function setCourierQueueStatus(
  courierId: string,
  status: CourierStatus,
  coords?: { lat: number; lng: number }
): Promise<void> {
  const now = new Date().toISOString();
  const queue_joined_at = status === 'in_queue' ? now : null;
  const supabase = getSupabaseClient();

  if (supabase) {
    const payload: Record<string, unknown> = {
      status,
      last_seen_at: now,
    };
    if (status === 'in_queue') payload.queue_joined_at = now;
    if (status === 'offline') payload.queue_joined_at = null;
    if (coords) {
      payload.current_lat = coords.lat;
      payload.current_lng = coords.lng;
    }
    await supabase.from('couriers').update(payload).eq('id', courierId);
    return;
  }

  const state = readLocalState();
  state.couriers = state.couriers.map((c) => {
    if (c.id !== courierId) return c;
    return {
      ...c,
      status,
      queue_joined_at:
        status === 'in_queue'
          ? c.queue_joined_at || queue_joined_at
          : status === 'offline'
          ? null
          : c.queue_joined_at,
      current_lat: coords?.lat ?? c.current_lat ?? state.settings.store_lat,
      current_lng: coords?.lng ?? c.current_lng ?? state.settings.store_lng,
      last_seen_at: now,
    };
  });
  writeLocalState(state);
}

/**
 * Coloca um novo pedido na fila "Aguardando Despacho" (FIFO — multi-canal / multi-marca).
 */
export async function enqueueOrder(params: {
  customerName: string;
  customerPhone: string;
  destinationAddress: string;
  destLat: number;
  destLng: number;
  sourceChannel: OrderSourceChannel;
  brandName: string;
  externalOrderId?: string;
  estimatedKm?: number;
  notes?: string;
}): Promise<Delivery> {
  const token = generateTrackingToken();
  const now = new Date().toISOString();
  const state = await fetchAppState();
  const estKm =
    params.estimatedKm && params.estimatedKm > 0
      ? params.estimatedKm
      : Number(
          haversineKm(
            state.settings.store_lat,
            state.settings.store_lng,
            params.destLat,
            params.destLng
          ).toFixed(2)
        );
  const estFee = calculateDeliveryFee(
    estKm,
    state.settings.billing_mode === 'round_trip' ? estKm : 0,
    state.settings.rate_per_km,
    state.settings.min_fee,
    state.settings.billing_mode,
    state.settings.pricing_mode,
    state.settings.price_tiers,
    estKm
  );

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data: created, error } = await supabase
      .from('deliveries')
      .insert({
        tracking_token: token,
        courier_id: null,
        customer_name: params.customerName,
        customer_phone: params.customerPhone,
        destination_address: params.destinationAddress,
        dest_lat: params.destLat,
        dest_lng: params.destLng,
        status: 'pending',
        source_channel: params.sourceChannel,
        brand_name: params.brandName,
        external_order_id: params.externalOrderId || `#${token}`,
        estimated_km: estKm,
        total_fee: estFee,
        notes: params.notes || '',
      })
      .select()
      .single();
    if (error) throw error;
    return normalizeDelivery(created as Partial<Delivery>);
  }

  const local = readLocalState();
  const delivery = normalizeDelivery({
    id: `d-${Date.now()}`,
    tracking_token: token,
    courier_id: null,
    customer_name: params.customerName,
    customer_phone: params.customerPhone,
    destination_address: params.destinationAddress,
    dest_lat: params.destLat,
    dest_lng: params.destLng,
    status: 'pending',
    source_channel: params.sourceChannel,
    brand_name: params.brandName,
    external_order_id: params.externalOrderId || `#${token}`,
    estimated_km: estKm,
    total_fee: estFee,
    notes: params.notes || '',
    created_at: now,
  });
  local.deliveries.unshift(delivery);
  writeLocalState(local);
  return delivery;
}

/**
 * Despacha um pedido que já está na fila de espera para o motoboy escolhido (#1 Ponta).
 */
export async function assignPendingOrderToCourier(
  deliveryId: string,
  courierId: string
): Promise<void> {
  const now = new Date().toISOString();
  const state = await fetchAppState();
  const courier = state.couriers.find((c) => c.id === courierId);
  const delivery = state.deliveries.find((d) => d.id === deliveryId);
  if (!delivery) return;

  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase
      .from('deliveries')
      .update({
        courier_id: courierId,
        status: 'called',
        webhook_dispatched_at: now,
      })
      .eq('id', deliveryId);

    await supabase
      .from('couriers')
      .update({
        status: 'called',
        current_lat: state.settings.store_lat,
        current_lng: state.settings.store_lng,
        last_seen_at: now,
      })
      .eq('id', courierId);

    fireOutboundWebhook(
      state.settings,
      'delivery.dispatched',
      { ...delivery, status: 'called', courier_id: courierId },
      courier?.name
    );
    if (typeof window !== 'undefined') {
      fetch('/api/integrations/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deliveryId,
          event: 'DISPATCHED',
          courierName: courier?.name,
        }),
      }).catch(() => {});
    }
    return;
  }

  const local = readLocalState();
  const target = local.deliveries.find((d) => d.id === deliveryId);
  if (!target) return;
  target.courier_id = courierId;
  target.status = 'called';
  target.webhook_dispatched_at = now;

  local.couriers = local.couriers.map((c) =>
    c.id === courierId
      ? {
          ...c,
          status: 'called',
          current_lat: local.settings.store_lat,
          current_lng: local.settings.store_lng,
          last_seen_at: now,
        }
      : c
  );
  writeLocalState(local);
  fireOutboundWebhook(
    local.settings,
    'delivery.dispatched',
    target,
    courier?.name
  );
}

/**
 * Despacha um pedido diretamente (cria + chama o motoboy).
 */
export async function dispatchDelivery(params: {
  courierId: string;
  customerName: string;
  customerPhone: string;
  destinationAddress: string;
  destLat: number;
  destLng: number;
  sourceChannel?: OrderSourceChannel;
  brandName?: string;
  externalOrderId?: string;
  estimatedKm?: number;
  notes?: string;
}): Promise<Delivery> {
  const created = await enqueueOrder({
    customerName: params.customerName,
    customerPhone: params.customerPhone,
    destinationAddress: params.destinationAddress,
    destLat: params.destLat,
    destLng: params.destLng,
    sourceChannel: params.sourceChannel || 'manual',
    brandName: params.brandName || 'Loja Principal',
    externalOrderId: params.externalOrderId,
    estimatedKm: params.estimatedKm,
    notes: params.notes,
  });
  await assignPendingOrderToCourier(created.id, params.courierId);
  return { ...created, courier_id: params.courierId, status: 'called' };
}

/**
 * Motoboy aceita a chamada e inicia a rota de IDA.
 */
export async function startDelivery(deliveryId: string): Promise<void> {
  const now = new Date().toISOString();
  const supabase = getSupabaseClient();

  if (supabase) {
    const { data: delivery } = await supabase
      .from('deliveries')
      .select('*')
      .eq('id', deliveryId)
      .single();
    if (!delivery) return;

    await supabase
      .from('deliveries')
      .update({ status: 'in_transit', started_at: now })
      .eq('id', deliveryId);

    if (delivery.courier_id) {
      await supabase
        .from('couriers')
        .update({
          status: 'delivering',
          queue_joined_at: null,
          last_seen_at: now,
        })
        .eq('id', delivery.courier_id);
    }
    return;
  }

  const state = readLocalState();
  const delivery = state.deliveries.find((d) => d.id === deliveryId);
  if (!delivery) return;

  delivery.status = 'in_transit';
  delivery.started_at = now;

  if (delivery.courier_id) {
    state.couriers = state.couriers.map((c) =>
      c.id === delivery.courier_id
        ? {
            ...c,
            status: 'delivering',
            queue_joined_at: null,
            current_lat: state.settings.store_lat,
            current_lng: state.settings.store_lng,
            last_seen_at: now,
          }
        : c
    );
  }
  writeLocalState(state);
}

/**
 * Registra nova posição GPS do motoboy e acumula KM de ida ou volta.
 */
export async function recordCourierPosition(params: {
  courierId: string;
  deliveryId?: string;
  lat: number;
  lng: number;
  phase?: 'outbound' | 'return';
}): Promise<void> {
  const now = new Date().toISOString();
  const supabase = getSupabaseClient();

  if (supabase) {
    const { data: courier } = await supabase
      .from('couriers')
      .select('*')
      .eq('id', params.courierId)
      .single();

    let deltaKm = 0;
    if (courier?.current_lat != null && courier?.current_lng != null) {
      const dist = haversineKm(
        courier.current_lat,
        courier.current_lng,
        params.lat,
        params.lng
      );
      if (isValidGpsStep(dist)) deltaKm = dist;
    }

    await supabase
      .from('couriers')
      .update({
        current_lat: params.lat,
        current_lng: params.lng,
        last_seen_at: now,
      })
      .eq('id', params.courierId);

    if (params.deliveryId) {
      const phase = params.phase || 'outbound';
      await supabase.from('location_points').insert({
        delivery_id: params.deliveryId,
        courier_id: params.courierId,
        lat: params.lat,
        lng: params.lng,
        phase,
      });

      if (deltaKm > 0) {
        const state = await fetchAppState();
        const del = state.deliveries.find((d) => d.id === params.deliveryId);
        if (del) {
          const kmOutbound =
            phase === 'outbound'
              ? Number((Number(del.km_outbound) + deltaKm).toFixed(3))
              : Number(del.km_outbound);
          const kmReturn =
            phase === 'return'
              ? Number((Number(del.km_return) + deltaKm).toFixed(3))
              : Number(del.km_return);

          const fee = computeFee(
            { ...del, km_outbound: kmOutbound, km_return: kmReturn },
            state.settings
          );

          await supabase
            .from('deliveries')
            .update({
              km_outbound: kmOutbound,
              km_return: kmReturn,
              total_fee: fee,
            })
            .eq('id', params.deliveryId);
        }
      }
    }
    return;
  }

  const state = readLocalState();
  const courier = state.couriers.find((c) => c.id === params.courierId);
  if (!courier) return;

  let deltaKm = 0;
  if (courier.current_lat != null && courier.current_lng != null) {
    const dist = haversineKm(
      courier.current_lat,
      courier.current_lng,
      params.lat,
      params.lng
    );
    if (isValidGpsStep(dist)) deltaKm = dist;
  }

  courier.current_lat = params.lat;
  courier.current_lng = params.lng;
  courier.last_seen_at = now;

  if (params.deliveryId) {
    const phase = params.phase || 'outbound';
    state.locationPoints.push({
      id: `pt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      delivery_id: params.deliveryId,
      courier_id: params.courierId,
      lat: params.lat,
      lng: params.lng,
      phase,
      recorded_at: now,
    });

    const del = state.deliveries.find((d) => d.id === params.deliveryId);
    if (del && deltaKm > 0) {
      if (phase === 'outbound') {
        del.km_outbound = Number((del.km_outbound + deltaKm).toFixed(3));
      } else {
        del.km_return = Number((del.km_return + deltaKm).toFixed(3));
      }
      del.total_fee = computeFee(del, state.settings);
    }
  }

  writeLocalState(state);
}

/**
 * Motoboy marca que entregou ao cliente (encerra contagem de IDA e inicia VOLTA).
 */
export async function markDelivered(deliveryId: string): Promise<void> {
  const now = new Date().toISOString();
  const supabase = getSupabaseClient();

  if (supabase) {
    const state = await fetchAppState();
    const del = state.deliveries.find((d) => d.id === deliveryId);
    if (!del) return;

    const fee = computeFee(del, state.settings);

    await supabase
      .from('deliveries')
      .update({
        status: 'returning',
        delivered_at: now,
        total_fee: fee,
      })
      .eq('id', deliveryId);

    if (del.courier_id) {
      await supabase
        .from('couriers')
        .update({ status: 'returning', last_seen_at: now })
        .eq('id', del.courier_id);
    }
    fireOutboundWebhook(state.settings, 'delivery.delivered', {
      ...del,
      status: 'delivered',
    });
    return;
  }

  const state = readLocalState();
  const del = state.deliveries.find((d) => d.id === deliveryId);
  if (!del) return;

  del.status = 'returning';
  del.delivered_at = now;
  del.total_fee = computeFee(del, state.settings);

  if (del.courier_id) {
    state.couriers = state.couriers.map((c) =>
      c.id === del.courier_id
        ? { ...c, status: 'returning', last_seen_at: now }
        : c
    );
  }
  writeLocalState(state);
  fireOutboundWebhook(state.settings, 'delivery.delivered', del);
}

/**
 * Motoboy voltou para a loja: conclui a entrega, calcula o valor final e recoloca na fila.
 */
export async function completeReturnToStore(deliveryId: string): Promise<void> {
  const now = new Date().toISOString();
  const supabase = getSupabaseClient();

  if (supabase) {
    const state = await fetchAppState();
    const del = state.deliveries.find((d) => d.id === deliveryId);
    if (!del) return;

    const fee = computeFee(del, state.settings);

    await supabase
      .from('deliveries')
      .update({
        status: 'completed',
        completed_at: now,
        total_fee: fee,
      })
      .eq('id', deliveryId);

    if (del.courier_id) {
      await supabase
        .from('couriers')
        .update({
          status: 'in_queue',
          queue_joined_at: now,
          current_lat: state.settings.store_lat,
          current_lng: state.settings.store_lng,
          last_seen_at: now,
        })
        .eq('id', del.courier_id);
    }
    return;
  }

  const state = readLocalState();
  const del = state.deliveries.find((d) => d.id === deliveryId);
  if (!del) return;

  del.status = 'completed';
  del.completed_at = now;
  del.total_fee = computeFee(del, state.settings);

  if (del.courier_id) {
    state.couriers = state.couriers.map((c) =>
      c.id === del.courier_id
        ? {
            ...c,
            status: 'in_queue',
            queue_joined_at: now,
            current_lat: state.settings.store_lat,
            current_lng: state.settings.store_lng,
            last_seen_at: now,
          }
        : c
    );
  }
  writeLocalState(state);
}

export function resetDemoData(): void {
  if (isSupabaseConfigured || typeof window === 'undefined') return;
  const initial = createInitialDemoState();
  writeLocalState(initial);
}

/**
 * Cancela uma entrega ativa e devolve o motoboy para a fila.
 */
export async function cancelDelivery(deliveryId: string): Promise<void> {
  const now = new Date().toISOString();
  const supabase = getSupabaseClient();

  if (supabase) {
    const { data: del } = await supabase
      .from('deliveries')
      .select('*')
      .eq('id', deliveryId)
      .single();
    if (!del) return;

    await supabase
      .from('deliveries')
      .update({ status: 'cancelled' })
      .eq('id', deliveryId);

    if (del.courier_id) {
      await supabase
        .from('couriers')
        .update({
          status: 'in_queue',
          queue_joined_at: now,
          last_seen_at: now,
        })
        .eq('id', del.courier_id);
    }
    return;
  }

  const state = readLocalState();
  const del = state.deliveries.find((d) => d.id === deliveryId);
  if (!del) return;
  del.status = 'cancelled';
  if (del.courier_id) {
    state.couriers = state.couriers.map((c) =>
      c.id === del.courier_id
        ? { ...c, status: 'in_queue', queue_joined_at: now, last_seen_at: now }
        : c
    );
  }
  writeLocalState(state);
}

/**
 * Remove um motoboy do cadastro.
 */
export async function deleteCourier(courierId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.from('couriers').delete().eq('id', courierId);
    return;
  }
  const state = readLocalState();
  state.couriers = state.couriers.filter((c) => c.id !== courierId);
  writeLocalState(state);
}

export async function fetchIntegrations(): Promise<ChannelIntegration[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  const { data } = await supabase
    .from('channel_integrations')
    .select('*')
    .order('created_at', { ascending: true });
  return (data as ChannelIntegration[]) || [];
}

export async function saveIntegration(payload: {
  brand_name: string;
  provider: IntegrationProvider;
  client_id: string;
  client_secret: string;
  merchant_id: string;
  callback_url: string;
}): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.from('channel_integrations').insert({
    ...payload,
    enabled: true,
  });
}

export async function deleteIntegration(id: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.from('channel_integrations').delete().eq('id', id);
}

export { isSupabaseConfigured };
