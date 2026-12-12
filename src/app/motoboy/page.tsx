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

  // Captura de GPS contínua + Piloto Automático (Geofencing Zero-Touch)
  useEffect(() => {
    const isOnline = currentCourier && currentCourier.status !== 'offline';

    if (!isOnline || typeof navigator === 'undefined' || !('geolocation' in navigator)) {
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
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setGpsError('');

        await recordCourierPosition({
          courierId: currentCourier.id,
          deliveryId:
            activeDelivery &&
            (activeDelivery.status === 'in_transit' ||
              activeDelivery.status === 'returning')
              ? activeDelivery.id
              : undefined,
          lat,
          lng,
          phase:
            activeDelivery?.status === 'returning' ? 'return' : 'outbound',
        });

        // Geofencing Automático (Zero-Touch)
        if (autoPilot && state && activeDelivery && !geofenceLockRef.current) {
          const distToStore = haversineKm(
            lat,
            lng,
            state.settings.store_lat,
            state.settings.store_lng
          );
          const distToCustomer = haversineKm(
            lat,
            lng,
            activeDelivery.dest_lat,
            activeDelivery.dest_lng
          );

          if (
            activeDelivery.status === 'called' &&
            distToStore >= GEO_LEAVE_STORE_KM
          ) {
            geofenceLockRef.current = true;
            await startDelivery(activeDelivery.id);
            setAutoEventMsg('Saída da loja detectada — entrega iniciada automaticamente!');
            setTimeout(() => {
              geofenceLockRef.current = false;
            }, 4000);
          } else if (
            activeDelivery.status === 'in_transit' &&
            distToCustomer <= GEO_ARRIVE_CUSTOMER_KM
          ) {
            geofenceLockRef.current = true;
            await markDelivered(activeDelivery.id);
            playSuccessChime();
            setAutoEventMsg('Chegada no cliente detectada — entrega finalizada automaticamente!');
            setTimeout(() => {
              geofenceLockRef.current = false;
            }, 4000);
          } else if (
            activeDelivery.status === 'returning' &&
            distToStore <= GEO_ARRIVE_STORE_KM
          ) {
            geofenceLockRef.current = true;
            await completeReturnToStore(activeDelivery.id);
            playSuccessChime();
            setAutoEventMsg('Retorno à loja detectado — você voltou para a fila!');
            setTimeout(() => {
              geofenceLockRef.current = false;
            }, 4000);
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
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [currentCourier, activeDelivery, autoPilot, state, loadState]);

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
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
        Carregando App do Motoboy...
      </div>
    );
  }

  // TELA DE LOGIN RÁPIDO
  if (!currentCourier) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-5 text-slate-100">
        <div className="w-full max-w-sm rounded-3xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg shadow-amber-500/20">
            <Bike className="h-7 w-7 stroke-[2.5]" />
          </div>
          <h1 className="mt-4 text-center text-xl font-extrabold text-white">
            App do Motoboy
          </h1>
          <p className="mt-1 text-center text-xs text-slate-400">
            {state.settings.store_name}
          </p>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                Selecione seu nome
              </label>
              <select
                required
                value={selectedLoginId}
                onChange={(e) => {
                  setSelectedLoginId(e.target.value);
                  setLoginError('');
                }}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-sm text-white outline-none focus:border-amber-500"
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
              <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                PIN (opcional no demo)
              </label>
              <input
                type="password"
                inputMode="numeric"
                placeholder="Ex.: 1111"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-sm text-white outline-none focus:border-amber-500"
              />
            </div>

            {loginError && (
              <p className="text-xs font-semibold text-red-400">{loginError}</p>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-amber-500 py-3.5 text-sm font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400"
            >
              Entrar no Turno
            </button>
          </form>
        </div>
      </div>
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
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-slate-950 text-slate-100">
      {/* HEADER MOBILE */}
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-slate-950">
            <Bike className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-white">
              {currentCourier.name}
            </h1>
            <p className="text-[11px] text-slate-400">
              {myTodayDeliveries.length} entregas •{' '}
              <span className="font-semibold text-emerald-400">
                {formatBRL(myTodayEarnings)}
              </span>
            </p>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="rounded-lg border border-slate-800 p-2 text-slate-400 hover:text-white"
          title="Sair"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </header>

      <main className="flex flex-1 flex-col gap-3 p-4">
        {/* Barra de Status: Piloto Automático GPS + Wake Lock */}
        {currentCourier.status !== 'offline' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-[11px]">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  gpsActive ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              <span className="font-semibold text-slate-200">
                {gpsActive ? 'GPS Ativo' : 'Aguardando GPS'}
              </span>
              {wakeLockActive && (
                <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] text-amber-300">
                  Tela Ligada
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setAutoPilot((v) => !v)}
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                autoPilot
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-800 text-slate-400 border border-slate-700'
              }`}
            >
              Piloto Automático: {autoPilot ? 'ON' : 'OFF'}
            </button>
          </div>
        )}

        {gpsError && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            ⚠️ {gpsError}
          </div>
        )}

        {autoEventMsg && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300">
            ✨ {autoEventMsg}
          </div>
        )}
        {/* ESTADO 1: CHAMADO PELA LOJA (ALERTA VISUAL + SONORO) */}
        {currentCourier.status === 'called' && activeDelivery ? (
          <div className="flex flex-1 flex-col justify-between rounded-3xl border-2 border-amber-400 bg-gradient-to-b from-amber-500/25 to-slate-900 p-6 shadow-2xl shadow-amber-500/20">
            <div className="text-center">
              <div className="mx-auto flex h-20 w-20 animate-bounce items-center justify-center rounded-full bg-amber-500 text-slate-950">
                <BellRing className="h-10 w-10" />
              </div>
              <span className="mt-4 inline-block rounded-full bg-amber-500 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-slate-950">
                Sua vez! Venha retirar
              </span>
              <h2 className="mt-3 text-2xl font-extrabold text-white">
                {activeDelivery.customer_name}
              </h2>
              <p className="mt-1 text-sm text-slate-200">
                {activeDelivery.destination_address}
              </p>
              {activeDelivery.notes && (
                <p className="mt-2 rounded-xl bg-slate-950/60 p-2.5 text-xs text-amber-200">
                  Obs.: {activeDelivery.notes}
                </p>
              )}
            </div>

            <button
              onClick={async () => {
                await startDelivery(activeDelivery.id);
                await loadState();
              }}
              className="mt-6 w-full rounded-2xl bg-emerald-500 py-4 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/30 active:scale-[0.99]"
            >
              Retirei o Pedido • Iniciar Entrega
            </button>
          </div>
        ) : activeDelivery &&
          (activeDelivery.status === 'in_transit' ||
            activeDelivery.status === 'returning') ? (
          /* ESTADO 2: EM ROTA (IDA OU VOLTA) */
          <div className="flex flex-1 flex-col justify-between rounded-3xl border border-blue-500/40 bg-slate-900 p-5">
            <div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-3 py-1 text-xs font-bold text-blue-300">
                  <Radio className="h-3.5 w-3.5 animate-pulse" />
                  {activeDelivery.status === 'in_transit'
                    ? 'Em Entrega (Contando KM Ida)'
                    : 'Retornando para a Loja'}
                </span>
                <span className="text-[11px] text-emerald-400">
                  {gpsActive ? 'GPS Ativo' : 'GPS Aguardando'}
                </span>
              </div>

              <div className="mt-5 rounded-2xl bg-slate-950 p-4">
                <p className="text-xs text-slate-400">
                  {activeDelivery.status === 'in_transit' ? 'Destino (Cliente)' : 'Retorno (Loja)'}
                </p>
                <h2 className="text-lg font-bold text-white">
                  {activeDelivery.status === 'in_transit'
                    ? activeDelivery.customer_name
                    : state.settings.store_name}
                </h2>
                <p className="mt-1 flex items-start gap-1.5 text-sm text-slate-300">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  {activeDelivery.status === 'in_transit'
                    ? activeDelivery.destination_address
                    : state.settings.store_address}
                </p>

                {/* Botões de Navegação GPS Externa (Google Maps & Waze) */}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${
                      activeDelivery.status === 'in_transit'
                        ? `${activeDelivery.dest_lat},${activeDelivery.dest_lng}`
                        : `${state.settings.store_lat},${state.settings.store_lng}`
                    }&travelmode=driving`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-500/15 py-2 text-xs font-bold text-blue-300"
                  >
                    <Navigation className="h-3.5 w-3.5" />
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
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 py-2 text-xs font-bold text-cyan-300"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Waze
                  </a>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-slate-950 p-3.5 text-center">
                  <p className="text-[11px] text-slate-400">KM Ida</p>
                  <p className="mt-1 font-mono text-xl font-extrabold text-blue-400">
                    {Number(activeDelivery.km_outbound).toFixed(2)} km
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-950 p-3.5 text-center">
                  <p className="text-[11px] text-slate-400">KM Volta</p>
                  <p className="mt-1 font-mono text-xl font-extrabold text-purple-400">
                    {Number(activeDelivery.km_return).toFixed(2)} km
                  </p>
                </div>
              </div>
            </div>

            {activeDelivery.status === 'in_transit' ? (
              <button
                onClick={async () => {
                  await markDelivered(activeDelivery.id);
                  playSuccessChime();
                  await loadState();
                }}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-4 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/25"
              >
                <CheckCircle2 className="h-5 w-5" />
                Marcar como Entregue
              </button>
            ) : (
              <button
                onClick={async () => {
                  await completeReturnToStore(activeDelivery.id);
                  playSuccessChime();
                  await loadState();
                }}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 py-4 text-base font-extrabold text-slate-950 shadow-lg shadow-amber-500/25"
              >
                <Navigation className="h-5 w-5" />
                Cheguei na Loja (Voltar pra Fila)
              </button>
            )}
          </div>
        ) : (
          /* ESTADO 3: NA FILA OU OFFLINE */
          <div className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-slate-800 bg-slate-900/70 p-6 text-center">
            {currentCourier.status === 'in_queue' ? (
              <>
                <div className="flex h-24 w-24 items-center justify-center rounded-full border-4 border-emerald-500/40 bg-emerald-500/15 text-3xl font-black text-emerald-400">
                  #{queuePosition}
                </div>
                <h2 className="mt-4 text-xl font-extrabold text-white">
                  {queuePosition === 1
                    ? 'Você é o PONTA da fila!'
                    : `Você está em #${queuePosition} na fila`}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Mantenha esta tela aberta. Seu celular vai tocar assim que a loja chamar.
                </p>

                <button
                  onClick={async () => {
                    await setCourierQueueStatus(currentCourier.id, 'offline');
                    await loadState();
                  }}
                  className="mt-8 flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-950 py-3.5 text-sm font-bold text-slate-300"
                >
                  <Power className="h-4 w-4 text-red-400" />
                  Sair da Fila (Ficar Offline)
                </button>
              </>
            ) : (
              <>
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-800 text-slate-400">
                  <Power className="h-9 w-9" />
                </div>
                <h2 className="mt-4 text-xl font-extrabold text-white">
                  Você está Offline
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Chegou na loja? Toque abaixo para entrar na fila de entregas.
                </p>

                <button
                  onClick={async () => {
                    await setCourierQueueStatus(currentCourier.id, 'in_queue');
                    await loadState();
                  }}
                  className="mt-8 w-full rounded-2xl bg-emerald-500 py-4 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/25"
                >
                  Entrar na Fila Agora
                </button>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
