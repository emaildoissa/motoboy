-- ============================================================
-- Migração v3 — Conectores Nativos (Saipos Open Delivery, iFood, Anota AI)
-- Rode este script no SQL Editor do Supabase (idempotente/seguro)
-- ============================================================

create table if not exists public.channel_integrations (
  id uuid primary key default gen_random_uuid(),
  brand_name text not null default 'Loja Principal',
  provider text not null check (provider in ('saipos_opendelivery', 'ifood', 'anota_ai', '99food')),
  enabled boolean not null default true,
  client_id text not null default '',
  client_secret text not null default '',
  merchant_id text not null default '', -- merchantId (iFood/Saipos) ou x-page-id (Anota AI)
  callback_url text not null default '', -- URL de retorno Open Delivery / Saipos
  access_token text not null default '',
  token_expires_at timestamptz,
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_channel_integrations_provider on public.channel_integrations(provider, enabled);

alter table public.channel_integrations enable row level security;

drop policy if exists "mvp_all_channel_integrations" on public.channel_integrations;
create policy "mvp_all_channel_integrations" on public.channel_integrations for all using (true) with check (true);

grant usage on schema public to anon, authenticated;
grant all on table public.channel_integrations to anon, authenticated;

alter publication supabase_realtime add table public.channel_integrations;
