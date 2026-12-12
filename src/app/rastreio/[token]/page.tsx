'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { Bike, CheckCircle2, Clock, MapPin, Package } from 'lucide-react';
import MapWrapper from '@/components/MapWrapper';
import {
  AppState,
  fetchAppState,
  subscribeAppState,
} from '@/lib/dataService';
import { estimateEtaMinutes, haversineKm } from '@/lib/geo';

function CustomerTrackingContent() {
  const params = useParams<{ token: string }>();
  const token = String(params?.token || '').toUpperCase();
  const [state, setState] = useState<AppState | null>(null);

  const loadState = useCallback(async () => {
    const data = await fetchAppState();
    setState(data);
  }, []);

  useEffect(() => {
    loadState();
    const unsub = subscribeAppState(() => {
      loadState();
    });
    return () => unsub();
  }, [loadState]);

  const delivery = useMemo(() => {
    if (!state) return null;
    return (
      state.deliveries.find(
        (d) => d.tracking_token.toUpperCase() === token
      ) || null
    );
  }, [state, token]);

  const courier = useMemo(() => {
    if (!state || !delivery?.courier_id) return null;
    return state.couriers.find((c) => c.id === delivery.courier_id) || null;
  }, [state, delivery]);

  const etaInfo = useMemo(() => {
    if (!delivery || !courier || courier.current_lat == null || courier.current_lng == null) {
      return null;
    }
    const distKm = haversineKm(
      courier.current_lat,
      courier.current_lng,
      delivery.dest_lat,
      delivery.dest_lng
    );
    return {
      distKm,
      minutes: estimateEtaMinutes(distKm),
    };
  }, [delivery, courier]);

  if (!state) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-[var(--color-bg)] text-[var(--color-text-muted)]">
        Carregando rastreio do pedido...
      </main>
    );
  }

  if (!delivery) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--color-bg)] p-6 text-center text-[var(--color-text)]">
        <Package className="h-12 w-12 text-[var(--color-text-muted)]" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-bold text-[var(--color-text-strong)]">
          Pedido não encontrado
        </h1>
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
          Verifique o código de rastreio ({token}) ou peça um novo link à loja.
        </p>
      </main>
    );
  }

  const isDelivered =
    delivery.status === 'delivered' ||
    delivery.status === 'returning' ||
    delivery.status === 'completed';

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      {/* HEADER CLIENTE */}
      <header className="border-b border-[var(--color-border)] bg-[var(--color-surface)]/95 px-4 py-3.5 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-[var(--color-primary)]">
              {state.settings.store_name}
            </p>
            <h1 className="truncate text-base font-bold text-[var(--color-text-strong)]">
              Rastreio do Pedido #{delivery.tracking_token}
            </h1>
          </div>
          <span
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
              isDelivered
                ? 'bg-[var(--color-success-soft)] text-[var(--color-success)]'
                : 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
            }`}
          >
            {isDelivered
              ? 'Entregue'
              : delivery.status === 'in_transit'
              ? 'A Caminho'
              : 'Preparando Saída'}
          </span>
        </div>
      </header>

      {/* CONTEÚDO PRINCIPAL */}
      <main className="flex flex-1 flex-col">
        <section
          aria-label="Mapa de rastreio ao vivo"
          className="relative h-[52dvh] min-h-[20rem] w-full"
        >
          <h2 className="sr-only">Localização do entregador</h2>
          <MapWrapper
            settings={state.settings}
            couriers={courier ? [courier] : []}
            deliveries={[delivery]}
            locationPoints={state.locationPoints.filter(
              (p) => p.delivery_id === delivery.id
            )}
            focusedDeliveryId={delivery.id}
          />
        </section>

        {/* CARD INFERIOR DE STATUS & ETA */}
        <aside
          aria-label="Resumo da entrega"
          className="border-t border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6"
        >
          <div className="mx-auto max-w-3xl space-y-4">
            {isDelivered ? (
              <article className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-[var(--color-success-soft)] p-4">
                <CheckCircle2 className="h-8 w-8 shrink-0 text-[var(--color-success)]" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-bold text-[var(--color-text-strong)]">
                    Pedido entregue com sucesso!
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Obrigado por pedir com {state.settings.store_name}.
                  </p>
                </div>
              </article>
            ) : (
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5">
                  <dt className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                    <Clock className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
                    Previsão de Chegada
                  </dt>
                  <dd className="mt-1">
                    <span className="font-mono text-2xl font-extrabold text-[var(--color-text-strong)]">
                      {etaInfo ? `~${etaInfo.minutes} min` : 'Calculando...'}
                    </span>
                    {etaInfo && (
                      <p className="font-mono text-[11px] text-[var(--color-text-muted)]">
                        a {etaInfo.distKm.toFixed(1)} km de você
                      </p>
                    )}
                  </dd>
                </div>

                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5">
                  <dt className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                    <Bike className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
                    Seu Entregador
                  </dt>
                  <dd className="mt-1">
                    <span className="block truncate text-lg font-bold text-[var(--color-text-strong)]">
                      {courier?.name || 'Aguardando...'}
                    </span>
                    <p className="font-mono text-[11px] text-[var(--color-text-muted)]">
                      {courier?.plate ? `Placa ${courier.plate}` : 'Em deslocamento'}
                    </p>
                  </dd>
                </div>
              </dl>
            )}

            <address className="flex items-start gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-xs not-italic text-[var(--color-text-muted)]">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-danger)]" aria-hidden="true" />
              <span>
                <strong className="text-[var(--color-text-strong)]">
                  {delivery.customer_name}
                </strong>{' '}
                — {delivery.destination_address}
              </span>
            </address>
          </div>
        </aside>
      </main>
    </div>
  );
}

export default function CustomerTrackingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
          Carregando rastreio do pedido...
        </div>
      }
    >
      <CustomerTrackingContent />
    </Suspense>
  );
}
