-- ============================================================
-- Migração Incremental — Hub Dark Kitchen, Faixas de KM e Canais
-- Rode este script no SQL Editor do Supabase (é idempotente/seguro)
-- ============================================================

-- 1. Novos campos configuráveis em store_settings
alter table public.store_settings
  add column if not exists pricing_mode text not null default 'tiers'
    check (pricing_mode in ('tiers', 'per_km')),
  add column if not exists price_tiers jsonb not null default '[
    {"max_km": 3, "price": 6.00},
    {"max_km": 5, "price": 8.00},
    {"max_km": 7, "price": 10.00},
    {"max_km": 999, "price": 12.00}
  ]'::jsonb,
  add column if not exists brands jsonb not null default '["Pizzaria do Chef", "Burger House", "Sushi Express"]'::jsonb,
  add column if not exists webhook_url text not null default '';

-- 2. Novos campos de origem/marca/estimativa em deliveries
alter table public.deliveries
  add column if not exists source_channel text not null default 'manual',
  add column if not exists brand_name text not null default 'Loja Principal',
  add column if not exists external_order_id text not null default '',
  add column if not exists estimated_km numeric(10,3) not null default 0,
  add column if not exists webhook_dispatched_at timestamptz;

-- Garante permissões atualizadas
grant usage on schema public to anon, authenticated;
grant all on table public.store_settings to anon, authenticated;
grant all on table public.couriers to anon, authenticated;
grant all on table public.deliveries to anon, authenticated;
grant all on table public.location_points to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
