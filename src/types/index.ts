export type BillingMode = 'round_trip' | 'outbound_only';

export type CourierStatus =
  | 'offline'
  | 'in_queue'
  | 'called'
  | 'delivering'
  | 'returning';

export type DeliveryStatus =
  | 'pending'
  | 'called'
  | 'in_transit'
  | 'delivered'
  | 'returning'
  | 'completed'
  | 'cancelled';

export interface StoreSettings {
  id: string;
  store_name: string;
  store_address: string;
  store_lat: number;
  store_lng: number;
  rate_per_km: number;
  min_fee: number;
  billing_mode: BillingMode;
}

export interface Courier {
  id: string;
  name: string;
  phone: string;
  plate: string;
  pin: string;
  status: CourierStatus;
  queue_joined_at: string | null;
  current_lat: number | null;
  current_lng: number | null;
  last_seen_at: string | null;
}

export interface Delivery {
  id: string;
  tracking_token: string;
  courier_id: string | null;
  customer_name: string;
  customer_phone: string;
  destination_address: string;
  dest_lat: number;
  dest_lng: number;
  status: DeliveryStatus;
  km_outbound: number;
  km_return: number;
  total_fee: number;
  notes: string;
  created_at: string;
  started_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
}

export interface LocationPoint {
  id: number | string;
  delivery_id: string;
  courier_id: string;
  lat: number;
  lng: number;
  phase: 'outbound' | 'return';
  recorded_at: string;
}
