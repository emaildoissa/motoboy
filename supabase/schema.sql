-- ============================================================
-- Schema SQL — Gestão de Motoboys (MVP)
-- Execute este script no SQL Editor do seu projeto Supabase
-- ============================================================

-- 1. Configurações da Loja
create table if not exists public.store_settings (
  id uuid primary key default gen_random_uuid(),
  store_name text not null default 'Minha Loja Express',
  store_address text not null default 'Centro, São Paulo - SP',
  store_lat double precision not null default -23.55052,
  store_lng double precision not null default -46.633308,
  rate_per_km numeric(10,2) not null default 2.50,
  min_fee numeric(10,2) not null default 5.00,
  billing_mode text not null default 'round_trip' check (billing_mode in ('round_trip', 'outbound_only')),
  updated_at timestamptz not null default now()
);

-- Insere configuração padrão se não existir
insert into public.store_settings (store_name, store_address, store_lat, store_lng, rate_per_km, min_fee, billing_mode)
select 'Pizzaria & Delivery Express', 'Av. Paulista, 1000 - São Paulo, SP', -23.561414, -46.655881, 2.50, 5.00, 'round_trip'
where not exists (select 1 from public.store_settings);

-- 2. Motoboys
create table if not exists public.couriers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null default '',
  plate text not null default '',
  pin text not null default '1234',
  status text not null default 'offline' check (status in ('offline', 'in_queue', 'called', 'delivering', 'returning')),
  queue_joined_at timestamptz,
  current_lat double precision,
  current_lng double precision,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. Entregas
create table if not exists public.deliveries (
  id uuid primary key default gen_random_uuid(),
  tracking_token text not null unique,
  courier_id uuid references public.couriers(id) on delete set null,
  customer_name text not null,
  customer_phone text not null default '',
  destination_address text not null,
  dest_lat double precision not null,
  dest_lng double precision not null,
  status text not null default 'pending' check (status in ('pending', 'called', 'in_transit', 'delivered', 'returning', 'completed', 'cancelled')),
  km_outbound numeric(10,3) not null default 0,
  km_return numeric(10,3) not null default 0,
  total_fee numeric(10,2) not null default 0,
  notes text not null default '',
  created_at timestamptz not null default now(),
  started_at timestamptz,
  delivered_at timestamptz,
  completed_at timestamptz
);

-- 4. Pontos de Localização (Histórico de rota)
create table if not exists public.location_points (
  id bigserial primary key,
  delivery_id uuid references public.deliveries(id) on delete cascade,
  courier_id uuid references public.couriers(id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  phase text not null default 'outbound' check (phase in ('outbound', 'return')),
  recorded_at timestamptz not null default now()
);

-- Índices úteis
create index if not exists idx_couriers_status_queue on public.couriers(status, queue_joined_at);
create index if not exists idx_deliveries_token on public.deliveries(tracking_token);
create index if not exists idx_deliveries_status on public.deliveries(status);
create index if not exists idx_location_points_delivery on public.location_points(delivery_id, recorded_at);

-- Habilitar RLS com acesso aberto para MVP (ajuste com auth em produção)
alter table public.store_settings enable row level security;
alter table public.couriers enable row level security;
alter table public.deliveries enable row level security;
alter table public.location_points enable row level security;

drop policy if exists "mvp_all_store_settings" on public.store_settings;
create policy "mvp_all_store_settings" on public.store_settings for all using (true) with check (true);

drop policy if exists "mvp_all_couriers" on public.couriers;
create policy "mvp_all_couriers" on public.couriers for all using (true) with check (true);

drop policy if exists "mvp_all_deliveries" on public.deliveries;
create policy "mvp_all_deliveries" on public.deliveries for all using (true) with check (true);

drop policy if exists "mvp_all_location_points" on public.location_points;
create policy "mvp_all_location_points" on public.location_points for all using (true) with check (true);

-- Permissões de acesso para a API pública (anon / authenticated) no MVP
grant usage on schema public to anon, authenticated;
grant all on table public.store_settings to anon, authenticated;
grant all on table public.couriers to anon, authenticated;
grant all on table public.deliveries to anon, authenticated;
grant all on table public.location_points to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;

-- Habilitar Realtime nas tabelas principais
alter publication supabase_realtime add table public.couriers;
alter publication supabase_realtime add table public.deliveries;
alter publication supabase_realtime add table public.location_points;
alter publication supabase_realtime add table public.store_settings;
