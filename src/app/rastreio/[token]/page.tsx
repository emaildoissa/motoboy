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
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
        Carregando rastreio do pedido...
      </div>
    );
  }

  if (!delivery) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-slate-200">
        <Package className="h-12 w-12 text-slate-500" />
        <h1 className="mt-3 text-lg font-bold text-white">
          Pedido não encontrado
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Verifique o código de rastreio ({token}) ou peça um novo link à loja.
        </p>
      </div>
    );
  }

  const isDelivered =
    delivery.status === 'delivered' ||
    delivery.status === 'returning' ||
    delivery.status === 'completed';

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      {/* HEADER CLIENTE */}
      <header className="border-b border-slate-800 bg-slate-950/90 px-4 py-3.5 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
              {state.settings.store_name}
            </p>
            <h1 className="text-base font-bold text-white">
              Rastreio do Pedido #{delivery.tracking_token}
            </h1>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              isDelivered
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-blue-500/20 text-blue-300'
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

      {/* MAPA AO VIVO */}
      <div className="relative h-[52vh] min-h-[320px] w-full flex-1">
        <MapWrapper
          settings={state.settings}
          couriers={courier ? [courier] : []}
          deliveries={[delivery]}
          locationPoints={state.locationPoints.filter(
            (p) => p.delivery_id === delivery.id
          )}
          focusedDeliveryId={delivery.id}
        />
      </div>

      {/* CARD INFERIOR DE STATUS & ETA */}
      <section className="border-t border-slate-800 bg-slate-900 p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-4">
          {isDelivered ? (
            <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <CheckCircle2 className="h-8 w-8 shrink-0 text-emerald-400" />
              <div>
                <h2 className="text-base font-bold text-white">
                  Pedido entregue com sucesso!
                </h2>
                <p className="text-xs text-slate-300">
                  Obrigado por pedir com {state.settings.store_name}.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Clock className="h-4 w-4 text-amber-400" />
                  Previsão de Chegada
                </div>
                <p className="mt-1 text-2xl font-extrabold text-white">
                  {etaInfo ? `~${etaInfo.minutes} min` : 'Calculando...'}
                </p>
                {etaInfo && (
                  <p className="text-[11px] text-slate-400">
                    a {etaInfo.distKm.toFixed(1)} km de você
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5">
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Bike className="h-4 w-4 text-blue-400" />
                  Seu Entregador
                </div>
                <p className="mt-1 truncate text-lg font-bold text-white">
                  {courier?.name || 'Aguardando...'}
                </p>
                <p className="text-[11px] text-slate-400">
                  {courier?.plate ? `Placa ${courier.plate}` : 'Em deslocamento'}
                </p>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl bg-slate-950/70 p-3 text-xs text-slate-300">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <span className="font-semibold text-white">
                {delivery.customer_name}
              </span>{' '}
              — {delivery.destination_address}
            </div>
          </div>
        </div>
      </section>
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
