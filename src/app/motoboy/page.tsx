'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Bike,
  CheckCircle2,
  LogOut,
  MapPin,
  Navigation,
  Power,
  Radio,
} from 'lucide-react';
import {
  AppState,
  completeReturnToStore,
  fetchAppState,
  markDelivered,
  recordCourierPosition,
  setCourierQueueStatus,
  startDelivery,
  subscribeAppState,
} from '@/lib/dataService';
import { formatBRL, haversineKm } from '@/lib/geo';
import { playCallAlert, playSuccessChime } from '@/lib/sound';

const SESSION_KEY = 'motoboy_pwa_courier_id';

// Raios de Geofencing (em km) para operação Zero-Touch (Piloto Automático)
const GEO_LEAVE_STORE_KM = 0.1; // 100m: saiu da loja -> inicia entrega sozinho
const GEO_ARRIVE_CUSTOMER_KM = 0.06; // 60m: chegou no cliente -> marca entregue sozinho
const GEO_ARRIVE_STORE_KM = 0.08; // 80m: voltou pra loja -> entra na fila sozinho

export default function MotoboyPwaPage() {
  const [state, setState] = useState<AppState | null>(null);
  const [courierId, setCourierId] = useState<string>('');
  const [selectedLoginId, setSelectedLoginId] = useState<string>('');
  const [pinInput, setPinInput] = useState<string>('');
  const [loginError, setLoginError] = useState<string>('');
  const [gpsActive, setGpsActive] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string>('');
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [autoPilot, setAutoPilot] = useState<boolean>(true);
  const [autoEventMsg, setAutoEventMsg] = useState<string>('');

  const watchIdRef = useRef<number | null>(null);
  const alertIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const geofenceLockRef = useRef<boolean>(false);
  const lastGpsSentRef = useRef<number>(0);
  const stateRef = useRef<AppState | null>(null);
  const activeDeliveryRef = useRef<AppState['deliveries'][number] | null>(null);
  const autoPilotRef = useRef<boolean>(true);

  const loadState = useCallback(async () => {
    const data = await fetchAppState();
    setState(data);
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem(SESSION_KEY);
    if (saved) setCourierId(saved);

    loadState();
    const unsub = subscribeAppState(() => {
      loadState();
    });
    return () => {
      unsub();
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (alertIntervalRef.current) clearInterval(alertIntervalRef.current);
    };
  }, [loadState]);

  const currentCourier = useMemo(() => {
    if (!state || !courierId) return null;
    return state.couriers.find((c) => c.id === courierId) || null;
  }, [state, courierId]);

  const queuePosition = useMemo(() => {
    if (!state || !currentCourier || currentCourier.status !== 'in_queue') {
      return null;
    }
    const sorted = state.couriers
      .filter((c) => c.status === 'in_queue')
      .sort((a, b) => {
        const ta = a.queue_joined_at ? new Date(a.queue_joined_at).getTime() : 0;
        const tb = b.queue_joined_at ? new Date(b.queue_joined_at).getTime() : 0;
        return ta - tb;
      });
    const idx = sorted.findIndex((c) => c.id === currentCourier.id);
    return idx >= 0 ? idx + 1 : null;
  }, [state, currentCourier]);

  const activeDelivery = useMemo(() => {
    if (!state || !currentCourier) return null;
    return (
      state.deliveries.find(
        (d) =>
          d.courier_id === currentCourier.id &&
          ['called', 'in_transit', 'returning'].includes(d.status)
      ) || null
    );
  }, [state, currentCourier]);

  // Alerta sonoro contínuo quando o motoboy é chamado pela loja
  useEffect(() => {
    if (currentCourier?.status === 'called') {
      playCallAlert();
      alertIntervalRef.current = setInterval(() => {
        playCallAlert();
      }, 3500);
    } else if (alertIntervalRef.current) {
      clearInterval(alertIntervalRef.current);
      alertIntervalRef.current = null;
    }
    return () => {
      if (alertIntervalRef.current) {
        clearInterval(alertIntervalRef.current);
        alertIntervalRef.current = null;
      }
    };
  }, [currentCourier?.status]);

  // Screen Wake Lock: mantém a tela ligada enquanto o motoboy está no turno
  useEffect(() => {
    const isOnline = currentCourier && currentCourier.status !== 'offline';
    if (!isOnline || typeof navigator === 'undefined') {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
      return;
    }

    const requestWakeLock = async () => {
      try {
        const nav = navigator as unknown as {
          wakeLock?: {
            request: (type: 'screen') => Promise<{ release: () => Promise<void> }>;
          };
        };
        if (nav.wakeLock) {
          wakeLockRef.current = await nav.wakeLock.request('screen');
          setWakeLockActive(true);
        }
      } catch {
        setWakeLockActive(false);
      }
    };

    requestWakeLock();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [currentCourier]);

  const isCourierOnline = Boolean(
    currentCourier && currentCourier.status !== 'offline'
  );

  // Mantém refs sincronizadas sem reiniciar o watchPosition a cada evento Realtime
  useEffect(() => {
    stateRef.current = state;
    activeDeliveryRef.current = activeDelivery;
    autoPilotRef.current = autoPilot;
  }, [state, activeDelivery, autoPilot]);

  // Captura de GPS contínua + Piloto Automático (Geofencing Zero-Touch)
  useEffect(() => {
    if (!courierId || !isCourierOnline || typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      if (
        watchIdRef.current !== null &&
        typeof navigator !== 'undefined' &&
        'geolocation' in navigator
      ) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setGpsActive(false);
      return;
    }

    setGpsError('');
    setGpsActive(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        // Throttle: envia no máximo 1 ponto a cada 4 segundos para evitar sobrecarga/piscadas
        const now = Date.now();
        if (now - lastGpsSentRef.current < 4000) return;
        lastGpsSentRef.current = now;

        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setGpsError('');

        const curState = stateRef.current;
        const curDelivery = activeDeliveryRef.current;

        await recordCourierPosition({
          courierId,
          deliveryId:
            curDelivery &&
            (curDelivery.status === 'in_transit' ||
              curDelivery.status === 'returning')
              ? curDelivery.id
              : undefined,
          lat,
          lng,
          phase:
            curDelivery?.status === 'returning' ? 'return' : 'outbound',
        });

        // Geofencing Automático (Zero-Touch)
        if (autoPilotRef.current && curState && curDelivery && !geofenceLockRef.current) {
          const distToStore = haversineKm(
            lat,
            lng,
            curState.settings.store_lat,
            curState.settings.store_lng
          );
          const distToCustomer = haversineKm(
            lat,
            lng,
            curDelivery.dest_lat,
            curDelivery.dest_lng
          );

          if (
            curDelivery.status === 'called' &&
            distToStore >= GEO_LEAVE_STORE_KM
          ) {
            geofenceLockRef.current = true;
            await startDelivery(curDelivery.id);
            setAutoEventMsg('Saída da loja detectada — entrega iniciada automaticamente!');
            setTimeout(() => {
              geofenceLockRef.current = false;
            }, 5000);
          } else if (
            curDelivery.status === 'in_transit' &&
            distToCustomer <= GEO_ARRIVE_CUSTOMER_KM
          ) {
            geofenceLockRef.current = true;
            await markDelivered(curDelivery.id);
            playSuccessChime();
            setAutoEventMsg('Chegada no cliente detectada — entrega finalizada automaticamente!');
            setTimeout(() => {
              geofenceLockRef.current = false;
            }, 5000);
          } else if (
            curDelivery.status === 'returning' &&
            distToStore <= GEO_ARRIVE_STORE_KM
          ) {
            geofenceLockRef.current = true;
            await completeReturnToStore(curDelivery.id);
            playSuccessChime();
            setAutoEventMsg('Retorno à loja detectado — você voltou para a fila!');
            setTimeout(() => {
              geofenceLockRef.current = false;
            }, 5000);
          }
        }

        await loadState();
      },
      (err) => {
        setGpsActive(false);
        if (err.code === 1) {
          setGpsError(
            'Permissão de GPS negada ou conexão sem HTTPS (no celular, use HTTPS/Vercel).'
          );
        } else {
          setGpsError('Aguardando sinal de GPS...');
        }
      },
      { enableHighAccuracy: true, maximumAge: 4000, timeout: 10000 }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [courierId, isCourierOnline, loadState]);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!state || !selectedLoginId) return;
    const found = state.couriers.find((c) => c.id === selectedLoginId);
    if (!found) return;
    if (pinInput && found.pin !== pinInput) {
      setLoginError('PIN incorreto.');
      return;
    }
    setLoginError('');
    setCourierId(found.id);
    window.localStorage.setItem(SESSION_KEY, found.id);
  };

  const handleLogout = () => {
    setCourierId('');
    window.localStorage.removeItem(SESSION_KEY);
  };

  if (!state) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-[var(--color-bg)] text-[var(--color-text-muted)]">
        Carregando App do Motoboy...
      </main>
    );
  }

  // TELA DE LOGIN RÁPIDO
  if (!currentCourier) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--color-bg)] p-5 text-[var(--color-text)]">
        <section
          aria-labelledby="login-title"
          className="w-full max-w-sm rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6"
        >
          <span
            aria-hidden="true"
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--color-primary)] text-white"
          >
            <Bike className="h-6 w-6 stroke-[2.25]" />
          </span>
          <h1
            id="login-title"
            className="mt-4 text-center text-xl font-bold tracking-tight text-[var(--color-text-strong)]"
          >
            App do Motoboy
          </h1>
          <p className="mt-1 text-center text-xs text-[var(--color-text-muted)]">
            {state.settings.store_name}
          </p>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="courier-select"
                className="mb-1.5 block text-xs font-semibold text-[var(--color-text-muted)]"
              >
                Selecione seu nome
              </label>
              <select
                id="courier-select"
                required
                value={selectedLoginId}
                onChange={(e) => {
                  setSelectedLoginId(e.target.value);
                  setLoginError('');
                }}
                className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3.5 py-3 text-sm text-[var(--color-text-strong)] focus:bg-[var(--color-surface)]"
              >
                <option value="">Escolha seu perfil...</option>
                {state.couriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.plate || 'Moto'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="courier-pin"
                className="mb-1.5 block text-xs font-semibold text-[var(--color-text-muted)]"
              >
                PIN (opcional no demo)
              </label>
              <input
                id="courier-pin"
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="Ex.: 1111"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3.5 py-3 font-mono text-sm text-[var(--color-text-strong)] focus:bg-[var(--color-surface)]"
              />
            </div>

            {loginError && (
              <p role="alert" className="text-xs font-semibold text-[var(--color-danger)]">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-lg bg-[var(--color-primary)] py-3.5 text-sm font-semibold text-white transition hover:bg-[var(--color-primary-hover)]"
            >
              Entrar no Turno
            </button>
          </form>
        </section>
      </main>
    );
  }

  const myTodayDeliveries = state.deliveries.filter(
    (d) => d.courier_id === currentCourier.id
  );
  const myTodayEarnings = myTodayDeliveries.reduce(
    (sum, d) => sum + Number(d.total_fee || 0),
    0
  );

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      {/* HEADER MOBILE */}
      <header className="flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-primary)] text-white"
          >
            <Bike className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-sm font-bold text-[var(--color-text-strong)]">
              {currentCourier.name}
            </h1>
            <p className="text-[11px] text-[var(--color-text-muted)]">
              {myTodayDeliveries.length} entregas •{' '}
              <span className="font-mono font-semibold text-[var(--color-success)]">
                {formatBRL(myTodayEarnings)}
              </span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          aria-label="Sair do turno"
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-strong)]"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <main className="flex flex-1 flex-col gap-3 p-4">
        {/* Barra de Status: Piloto Automático GPS + Wake Lock */}
        {currentCourier.status !== 'offline' && (
          <section
            aria-label="Status do GPS e Piloto Automático"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 text-[11px]"
          >
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  gpsActive
                    ? 'bg-[var(--color-success)] animate-pulse'
                    : 'bg-[var(--color-warning)]'
                }`}
              />
              <span className="font-semibold text-[var(--color-text)]">
                {gpsActive ? 'GPS Ativo' : 'Aguardando GPS'}
              </span>
              {wakeLockActive && (
                <span className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-text-muted)]">
                  Tela Ligada
                </span>
              )}
            </div>

            <button
              type="button"
              aria-pressed={autoPilot}
              onClick={() => setAutoPilot((v) => !v)}
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition ${
                autoPilot
                  ? 'border-emerald-200 bg-[var(--color-success-soft)] text-[var(--color-success)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]'
              }`}
            >
              Piloto Automático: {autoPilot ? 'ON' : 'OFF'}
            </button>
          </section>
        )}

        {gpsError && (
          <p
            role="alert"
            className="rounded-xl border border-amber-200 bg-[var(--color-warning-soft)] px-3 py-2 text-[11px] font-medium text-[var(--color-warning)]"
          >
            ⚠️ {gpsError}
          </p>
        )}

        {autoEventMsg && (
          <p
            role="status"
            className="rounded-xl border border-emerald-200 bg-[var(--color-success-soft)] px-3 py-2 text-xs font-semibold text-[var(--color-success)]"
          >
            ✓ {autoEventMsg}
          </p>
        )}

        {/* ESTADO 1: CHAMADO PELA LOJA (ALERTA VISUAL + SONORO) */}
        {currentCourier.status === 'called' && activeDelivery ? (
          <article className="flex flex-1 flex-col justify-between rounded-xl border-2 border-[var(--color-primary)] bg-[var(--color-surface)] p-6">
            <div className="text-center">
              <span
                aria-hidden="true"
                className="mx-auto flex h-16 w-16 animate-bounce items-center justify-center rounded-full bg-[var(--color-primary-soft)] text-[var(--color-primary)]"
              >
                <BellRing className="h-8 w-8" />
              </span>
              <span className="mt-4 inline-block rounded-full bg-[var(--color-primary)] px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
                Sua vez! Venha retirar
              </span>
              <h2 className="mt-3 text-2xl font-bold text-[var(--color-text-strong)]">
                {activeDelivery.customer_name}
              </h2>
              <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                {activeDelivery.destination_address}
              </p>
              {activeDelivery.notes && (
                <p className="mt-3 rounded-lg border border-amber-200 bg-[var(--color-warning-soft)] p-2.5 text-xs font-medium text-[var(--color-warning)]">
                  Obs.: {activeDelivery.notes}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={async () => {
                await startDelivery(activeDelivery.id);
                await loadState();
              }}
              className="mt-6 w-full rounded-lg bg-[var(--color-success)] py-4 text-base font-bold text-white transition hover:brightness-95"
            >
              Retirei o Pedido • Iniciar Entrega
            </button>
          </article>
        ) : activeDelivery &&
          (activeDelivery.status === 'in_transit' ||
            activeDelivery.status === 'returning') ? (
          /* ESTADO 2: EM ROTA (IDA OU VOLTA) */
          <article className="flex flex-1 flex-col justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <div className="space-y-4">
              <header className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--color-primary)]">
                  <Radio className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
                  {activeDelivery.status === 'in_transit'
                    ? 'Em Entrega (KM Ida)'
                    : 'Retornando para a Loja'}
                </span>
                <span className="font-mono text-[11px] font-semibold text-[var(--color-success)]">
                  {gpsActive ? 'GPS OK' : 'Aguardando'}
                </span>
              </header>

              <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
                <p className="text-xs font-medium text-[var(--color-text-muted)]">
                  {activeDelivery.status === 'in_transit' ? 'Destino (Cliente)' : 'Retorno (Loja)'}
                </p>
                <h2 className="mt-0.5 text-lg font-bold text-[var(--color-text-strong)]">
                  {activeDelivery.status === 'in_transit'
                    ? activeDelivery.customer_name
                    : state.settings.store_name}
                </h2>
                <address className="mt-1 flex items-start gap-1.5 text-sm not-italic text-[var(--color-text-muted)]">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-danger)]" aria-hidden="true" />
                  <span>
                    {activeDelivery.status === 'in_transit'
                      ? activeDelivery.destination_address
                      : state.settings.store_address}
                  </span>
                </address>

                {/* Botões de Navegação GPS Externa (Google Maps & Waze) */}
                <nav aria-label="Navegação externa" className="mt-3 grid grid-cols-2 gap-2">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${
                      activeDelivery.status === 'in_transit'
                        ? `${activeDelivery.dest_lat},${activeDelivery.dest_lng}`
                        : `${state.settings.store_lat},${state.settings.store_lng}`
                    }&travelmode=driving`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-[var(--color-primary-soft)] py-2 text-xs font-semibold text-[var(--color-primary)] hover:bg-blue-100"
                  >
                    <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                    Google Maps
                  </a>
                  <a
                    href={`https://waze.com/ul?ll=${
                      activeDelivery.status === 'in_transit'
                        ? `${activeDelivery.dest_lat},${activeDelivery.dest_lng}`
                        : `${state.settings.store_lat},${state.settings.store_lng}`
                    }&navigate=yes`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] py-2 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]"
                  >
                    <Navigation className="h-3.5 w-3.5 text-[var(--color-primary)]" aria-hidden="true" />
                    Waze
                  </a>
                </nav>
              </section>

              <dl className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 text-center">
                  <dt className="text-[11px] font-medium text-[var(--color-text-muted)]">KM Ida</dt>
                  <dd className="mt-1 font-mono text-xl font-bold text-[var(--color-primary)]">
                    {Number(activeDelivery.km_outbound).toFixed(2)} km
                  </dd>
                </div>
                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 text-center">
                  <dt className="text-[11px] font-medium text-[var(--color-text-muted)]">KM Volta</dt>
                  <dd className="mt-1 font-mono text-xl font-bold text-[var(--color-return)]">
                    {Number(activeDelivery.km_return).toFixed(2)} km
                  </dd>
                </div>
              </dl>
            </div>

            {activeDelivery.status === 'in_transit' ? (
              <button
                type="button"
                onClick={async () => {
                  await markDelivered(activeDelivery.id);
                  playSuccessChime();
                  await loadState();
                }}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--color-success)] py-4 text-base font-bold text-white transition hover:brightness-95"
              >
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                Marcar como Entregue
              </button>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  await completeReturnToStore(activeDelivery.id);
                  playSuccessChime();
                  await loadState();
                }}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--color-primary)] py-4 text-base font-bold text-white transition hover:bg-[var(--color-primary-hover)]"
              >
                <Navigation className="h-5 w-5" aria-hidden="true" />
                Cheguei na Loja (Voltar pra Fila)
              </button>
            )}
          </article>
        ) : (
          /* ESTADO 3: NA FILA OU OFFLINE */
          <section className="flex flex-1 flex-col items-center justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center">
            {currentCourier.status === 'in_queue' ? (
              <>
                <span className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-emerald-200 bg-[var(--color-success-soft)] font-mono text-3xl font-black text-[var(--color-success)]">
                  #{queuePosition}
                </span>
                <h2 className="mt-4 text-xl font-bold text-[var(--color-text-strong)]">
                  {queuePosition === 1
                    ? 'Você é o PONTA da fila!'
                    : `Você está em #${queuePosition} na fila`}
                </h2>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Mantenha esta tela aberta. Seu celular vai tocar assim que a loja chamar.
                </p>

                <button
                  type="button"
                  onClick={async () => {
                    await setCourierQueueStatus(currentCourier.id, 'offline');
                    await loadState();
                  }}
                  className="mt-8 flex w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-[var(--color-danger-soft)] py-3.5 text-sm font-semibold text-[var(--color-danger)] hover:bg-red-100"
                >
                  <Power className="h-4 w-4" aria-hidden="true" />
                  Sair da Fila (Ficar Offline)
                </button>
              </>
            ) : (
              <>
                <span
                  aria-hidden="true"
                  className="flex h-16 w-16 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]"
                >
                  <Power className="h-8 w-8" />
                </span>
                <h2 className="mt-4 text-xl font-bold text-[var(--color-text-strong)]">
                  Você está Offline
                </h2>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Chegou na loja? Toque abaixo para entrar na fila de entregas.
                </p>

                <button
                  type="button"
                  onClick={async () => {
                    await setCourierQueueStatus(currentCourier.id, 'in_queue');
                    await loadState();
                  }}
                  className="mt-8 w-full rounded-lg bg-[var(--color-primary)] py-4 text-base font-bold text-white transition hover:bg-[var(--color-primary-hover)]"
                >
                  Entrar na Fila Agora
                </button>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
