export type BillingMode = 'round_trip' | 'outbound_only';
export type PricingMode = 'tiers' | 'per_km';

export type OrderSourceChannel =
  | 'ifood'
  | 'anota_ai'
  | '99food'
  | 'saipos'
  | 'whatsapp'
  | 'manual';

export interface PriceTier {
  max_km: number;
  price: number;
}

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
  pricing_mode: PricingMode;
  price_tiers: PriceTier[];
  brands: string[];
  webhook_url: string;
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
  source_channel: OrderSourceChannel;
  brand_name: string;
  external_order_id: string;
  estimated_km: number;
  km_outbound: number;
  km_return: number;
  total_fee: number;
  notes: string;
  webhook_dispatched_at: string | null;
  created_at: string;
  started_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
}

export type IntegrationProvider =
  | 'saipos_opendelivery'
  | 'ifood'
  | 'anota_ai'
  | '99food';

export interface ChannelIntegration {
  id: string;
  brand_name: string;
  provider: IntegrationProvider;
  enabled: boolean;
  client_id: string;
  client_secret: string;
  merchant_id: string;
  callback_url: string;
  last_sync_at: string | null;
  created_at: string;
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
