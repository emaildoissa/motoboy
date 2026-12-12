'use client';

import {
  Courier,
  CourierStatus,
  Delivery,
  LocationPoint,
  StoreSettings,
} from '@/types';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import {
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

const STORAGE_KEY = 'motoboy_mvp_state_v1';
const CHANNEL_NAME = 'motoboy_mvp_realtime_sync';

function createInitialDemoState(): AppState {
  const now = Date.now();
  const storeLat = -23.561414;
  const storeLng = -46.655881;

  const settings: StoreSettings = {
    id: 'store-default',
    store_name: 'Conclui Delivery Express',
    store_address: 'Av. Paulista, 1000 - Bela Vista, São Paulo - SP',
    store_lat: storeLat,
    store_lng: storeLng,
    rate_per_km: 2.5,
    min_fee: 6.0,
    billing_mode: 'round_trip',
  };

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
      status: 'in_queue',
      queue_joined_at: new Date(now - 5 * 60_000).toISOString(),
      current_lat: storeLat + 0.0001,
      current_lng: storeLng + 0.0001,
      last_seen_at: new Date(now).toISOString(),
    },
    {
      id: 'c-4',
      name: 'Bruno Santos',
      phone: '11998884444',
      plate: 'JKL-0G12',
      pin: '4444',
      status: 'offline',
      queue_joined_at: null,
      current_lat: null,
      current_lng: null,
      last_seen_at: null,
    },
    {
      id: 'c-5',
      name: 'Lucas Ferreira',
      phone: '11998885555',
      plate: 'MNO-3H45',
      pin: '5555',
      status: 'offline',
      queue_joined_at: null,
      current_lat: null,
      current_lng: null,
      last_seen_at: null,
    },
  ];

  const deliveries: Delivery[] = [
    {
      id: 'd-demo-1',
      tracking_token: 'DEMO01',
      courier_id: 'c-1',
      customer_name: 'Mariana Almeida',
      customer_phone: '11987654321',
      destination_address: 'Rua Augusta, 2450 - Jardins',
      dest_lat: -23.5649,
      dest_lng: -46.6689,
      status: 'completed',
      km_outbound: 2.4,
      km_return: 2.3,
      total_fee: calculateDeliveryFee(2.4, 2.3, 2.5, 6.0, 'round_trip'),
      notes: 'Portaria 2 - Interfone 42',
      created_at: new Date(now - 55 * 60_000).toISOString(),
      started_at: new Date(now - 50 * 60_000).toISOString(),
      delivered_at: new Date(now - 38 * 60_000).toISOString(),
      completed_at: new Date(now - 26 * 60_000).toISOString(),
    },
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
    return JSON.parse(raw) as AppState;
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
    // Fallback: storage event já sincroniza entre abas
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
      .limit(100),
    supabase
      .from('location_points')
      .select('*')
      .order('recorded_at', { ascending: true })
      .limit(500),
  ]);

  const fallback = createInitialDemoState();
  return {
    settings: (settingsRes.data as StoreSettings) || fallback.settings,
    couriers: (couriersRes.data as Courier[]) || [],
    deliveries: (deliveriesRes.data as Delivery[]) || [],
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

  // Modo Demo Local: escuta BroadcastChannel + storage event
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
  state.settings = { ...state.settings, ...patch };
  // Recalcula valores das entregas concluídas com a nova regra para visualização imediata
  state.deliveries = state.deliveries.map((d) => ({
    ...d,
    total_fee: calculateDeliveryFee(
      d.km_outbound,
      d.km_return,
      state.settings.rate_per_km,
      state.settings.min_fee,
      state.settings.billing_mode
    ),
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
 * Despacha um pedido e chama o motoboy (normalmente o #1 Ponta da fila).
 */
export async function dispatchDelivery(params: {
  courierId: string;
  customerName: string;
  customerPhone: string;
  destinationAddress: string;
  destLat: number;
  destLng: number;
  notes?: string;
}): Promise<Delivery> {
  const token = generateTrackingToken();
  const now = new Date().toISOString();
  const supabase = getSupabaseClient();

  if (supabase) {
    const { data: created, error } = await supabase
      .from('deliveries')
      .insert({
        tracking_token: token,
        courier_id: params.courierId,
        customer_name: params.customerName,
        customer_phone: params.customerPhone,
        destination_address: params.destinationAddress,
        dest_lat: params.destLat,
        dest_lng: params.destLng,
        status: 'called',
        notes: params.notes || '',
      })
      .select()
      .single();
    if (error) throw error;

    await supabase
      .from('couriers')
      .update({ status: 'called', last_seen_at: now })
      .eq('id', params.courierId);

    return created as Delivery;
  }

  const state = readLocalState();
  const delivery: Delivery = {
    id: `d-${Date.now()}`,
    tracking_token: token,
    courier_id: params.courierId,
    customer_name: params.customerName,
    customer_phone: params.customerPhone,
    destination_address: params.destinationAddress,
    dest_lat: params.destLat,
    dest_lng: params.destLng,
    status: 'called',
    km_outbound: 0,
    km_return: 0,
    total_fee: 0,
    notes: params.notes || '',
    created_at: now,
    started_at: null,
    delivered_at: null,
    completed_at: null,
  };

  state.deliveries.unshift(delivery);
  state.couriers = state.couriers.map((c) =>
    c.id === params.courierId
      ? {
          ...c,
          status: 'called',
          current_lat: state.settings.store_lat,
          current_lng: state.settings.store_lng,
          last_seen_at: now,
        }
      : c
  );
  writeLocalState(state);
  return delivery;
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
        const { data: del } = await supabase
          .from('deliveries')
          .select('*')
          .eq('id', params.deliveryId)
          .single();
        if (del) {
          const kmOutbound =
            phase === 'outbound'
              ? Number((Number(del.km_outbound) + deltaKm).toFixed(3))
              : Number(del.km_outbound);
          const kmReturn =
            phase === 'return'
              ? Number((Number(del.km_return) + deltaKm).toFixed(3))
              : Number(del.km_return);

          await supabase
            .from('deliveries')
            .update({ km_outbound: kmOutbound, km_return: kmReturn })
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
      del.total_fee = calculateDeliveryFee(
        del.km_outbound,
        del.km_return,
        state.settings.rate_per_km,
        state.settings.min_fee,
        state.settings.billing_mode
      );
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

    const fee = calculateDeliveryFee(
      Number(del.km_outbound),
      Number(del.km_return),
      Number(state.settings.rate_per_km),
      Number(state.settings.min_fee),
      state.settings.billing_mode
    );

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
    return;
  }

  const state = readLocalState();
  const del = state.deliveries.find((d) => d.id === deliveryId);
  if (!del) return;

  del.status = 'returning';
  del.delivered_at = now;
  del.total_fee = calculateDeliveryFee(
    del.km_outbound,
    del.km_return,
    state.settings.rate_per_km,
    state.settings.min_fee,
    state.settings.billing_mode
  );

  if (del.courier_id) {
    state.couriers = state.couriers.map((c) =>
      c.id === del.courier_id
        ? { ...c, status: 'returning', last_seen_at: now }
        : c
    );
  }
  writeLocalState(state);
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

    const fee = calculateDeliveryFee(
      Number(del.km_outbound),
      Number(del.km_return),
      Number(state.settings.rate_per_km),
      Number(state.settings.min_fee),
      state.settings.billing_mode
    );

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
  del.total_fee = calculateDeliveryFee(
    del.km_outbound,
    del.km_return,
    state.settings.rate_per_km,
    state.settings.min_fee,
    state.settings.billing_mode
  );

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

export { isSupabaseConfigured };
