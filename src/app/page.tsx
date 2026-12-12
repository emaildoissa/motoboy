'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bike,
  Check,
  Clock,
  Copy,
  DollarSign,
  ExternalLink,
  MapPin,
  MessageCircle,
  Navigation,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import MapWrapper from '@/components/MapWrapper';
import {
  AppState,
  addCourier,
  cancelDelivery,
  completeReturnToStore,
  deleteCourier,
  dispatchDelivery,
  fetchAppState,
  isSupabaseConfigured,
  markDelivered,
  recordCourierPosition,
  resetDemoData,
  setCourierQueueStatus,
  startDelivery,
  subscribeAppState,
  updateStoreSettings,
} from '@/lib/dataService';
import {
  AddressSuggestion,
  fetchOsrmRoute,
  formatBRL,
  searchAddressNominatim,
} from '@/lib/geo';
import { playCallAlert, playSuccessChime } from '@/lib/sound';
import { BillingMode, Courier, Delivery } from '@/types';

const PRESET_DESTINATIONS = [
  {
    label: 'Jardins (Rua Augusta)',
    address: 'Rua Augusta, 2450 - Jardins',
    lat: -23.5649,
    lng: -46.6689,
  },
  {
    label: 'Pinheiros (Faria Lima)',
    address: 'Av. Brigadeiro Faria Lima, 1800 - Pinheiros',
    lat: -23.5707,
    lng: -46.6883,
  },
  {
    label: 'Vila Mariana (Domingos de Morais)',
    address: 'Rua Domingos de Morais, 1200 - Vila Mariana',
    lat: -23.5892,
    lng: -46.6347,
  },
  {
    label: 'Consolação (Higienópolis)',
    address: 'Rua da Consolação, 2100 - Consolação',
    lat: -23.5535,
    lng: -46.6623,
  },
];

const STATUS_BADGE: Record<
  string,
  { label: string; classes: string }
> = {
  in_queue: {
    label: 'Na Fila',
    classes: 'bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]',
  },
  called: {
    label: 'Chamado',
    classes: 'bg-[#FFF7ED] text-[#CA8A04] border-[#FED7AA] animate-pulse',
  },
  delivering: {
    label: 'Em Entrega (Ida)',
    classes: 'bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]',
  },
  returning: {
    label: 'Retornando',
    classes: 'bg-purple-50 text-[#7C3AED] border-purple-200',
  },
  offline: {
    label: 'Offline',
    classes: 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]',
  },
};

export default function StoreDashboardPage() {
  const [state, setState] = useState<AppState | null>(null);
  const [rightTab, setRightTab] = useState<'queue' | 'deliveries' | 'history'>('queue');
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [showFinanceModal, setShowFinanceModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showNewCourierModal, setShowNewCourierModal] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [simulatingDeliveryId, setSimulatingDeliveryId] = useState<string | null>(null);
  const [focusedDeliveryId, setFocusedDeliveryId] = useState<string | null>(null);
  const [plannedRoutes, setPlannedRoutes] = useState<
    Record<string, Array<{ lat: number; lng: number }>>
  >({});
  const simTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Busca de endereço real (Despacho)
  const [addressSuggestions, setAddressSuggestions] = useState<AddressSuggestion[]>([]);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [routePreview, setRoutePreview] = useState<{
    distanceKm: number;
    durationMinutes: number;
  } | null>(null);

  // Busca de endereço real (Configuração da Loja)
  const [cfgStoreAddress, setCfgStoreAddress] = useState('');
  const [cfgStoreLat, setCfgStoreLat] = useState(-23.561414);
  const [cfgStoreLng, setCfgStoreLng] = useState(-46.655881);
  const [storeSuggestions, setStoreSuggestions] = useState<AddressSuggestion[]>([]);
  const [searchingStoreAddress, setSearchingStoreAddress] = useState(false);

  // Formulário de Despacho
  const [dispatchCourierId, setDispatchCourierId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [destAddress, setDestAddress] = useState(PRESET_DESTINATIONS[0].address);
  const [destLat, setDestLat] = useState(PRESET_DESTINATIONS[0].lat);
  const [destLng, setDestLng] = useState(PRESET_DESTINATIONS[0].lng);
  const [notes, setNotes] = useState('');

  // Formulário de Novo Motoboy
  const [newCourierName, setNewCourierName] = useState('');
  const [newCourierPhone, setNewCourierPhone] = useState('');
  const [newCourierPlate, setNewCourierPlate] = useState('');
  const [newCourierPin, setNewCourierPin] = useState('1234');

  // Formulário de Configurações
  const [cfgStoreName, setCfgStoreName] = useState('');
  const [cfgRatePerKm, setCfgRatePerKm] = useState('2.50');
  const [cfgMinFee, setCfgMinFee] = useState('6.00');
  const [cfgBillingMode, setCfgBillingMode] = useState<BillingMode>('round_trip');

  const loadState = useCallback(async () => {
    const data = await fetchAppState();
    setState(data);
  }, []);

  useEffect(() => {
    loadState();
    const unsub = subscribeAppState(() => {
      loadState();
    });
    return () => {
      unsub();
      if (simTimerRef.current) clearInterval(simTimerRef.current);
    };
  }, [loadState]);

  // Fila ordenada por hora de entrada (quem chegou primeiro é o #1 Ponta)
  const queuedCouriers = useMemo(() => {
    if (!state) return [];
    return state.couriers
      .filter((c) => c.status === 'in_queue')
      .sort((a, b) => {
        const ta = a.queue_joined_at ? new Date(a.queue_joined_at).getTime() : 0;
        const tb = b.queue_joined_at ? new Date(b.queue_joined_at).getTime() : 0;
        return ta - tb;
      });
  }, [state]);

  const pontaCourier: Courier | null = queuedCouriers[0] || null;

  const activeDeliveries = useMemo(() => {
    if (!state) return [];
    return state.deliveries.filter((d) =>
      ['pending', 'called', 'in_transit', 'returning'].includes(d.status)
    );
  }, [state]);

  const historyDeliveries = useMemo(() => {
    if (!state) return [];
    return state.deliveries.filter((d) =>
      ['completed', 'delivered', 'cancelled'].includes(d.status)
    );
  }, [state]);

  const handleSearchDestAddress = async () => {
    if (!destAddress.trim()) return;
    setSearchingAddress(true);
    const results = await searchAddressNominatim(destAddress);
    setAddressSuggestions(results);
    setSearchingAddress(false);
  };

  const handleSelectDestSuggestion = async (s: AddressSuggestion) => {
    setDestAddress(s.display_name);
    setDestLat(s.lat);
    setDestLng(s.lng);
    setAddressSuggestions([]);
    if (state) {
      const route = await fetchOsrmRoute(
        state.settings.store_lat,
        state.settings.store_lng,
        s.lat,
        s.lng
      );
      setRoutePreview({
        distanceKm: route.distanceKm,
        durationMinutes: route.durationMinutes,
      });
    }
  };

  const handleSearchStoreAddress = async () => {
    if (!cfgStoreAddress.trim()) return;
    setSearchingStoreAddress(true);
    const results = await searchAddressNominatim(cfgStoreAddress);
    setStoreSuggestions(results);
    setSearchingStoreAddress(false);
  };

  const kpis = useMemo(() => {
    if (!state) {
      return {
        inQueue: 0,
        activeCount: 0,
        kmOutbound: 0,
        kmReturn: 0,
        totalFee: 0,
      };
    }
    const kmOutbound = state.deliveries.reduce(
      (acc, d) => acc + Number(d.km_outbound || 0),
      0
    );
    const kmReturn = state.deliveries.reduce(
      (acc, d) => acc + Number(d.km_return || 0),
      0
    );
    const totalFee = state.deliveries.reduce(
      (acc, d) => acc + Number(d.total_fee || 0),
      0
    );
    return {
      inQueue: queuedCouriers.length,
      activeCount: activeDeliveries.length,
      kmOutbound,
      kmReturn,
      totalFee,
    };
  }, [state, queuedCouriers.length, activeDeliveries.length]);

  const financeByCourier = useMemo(() => {
    if (!state) return [];
    return state.couriers.map((c) => {
      const list = state.deliveries.filter((d) => d.courier_id === c.id);
      const kmOut = list.reduce((s, d) => s + Number(d.km_outbound || 0), 0);
      const kmRet = list.reduce((s, d) => s + Number(d.km_return || 0), 0);
      const fee = list.reduce((s, d) => s + Number(d.total_fee || 0), 0);
      return {
        courier: c,
        deliveriesCount: list.length,
        kmOut,
        kmRet,
        totalKm: kmOut + kmRet,
        fee,
      };
    });
  }, [state]);

  const openDispatchForCourier = (courierId?: string) => {
    setDispatchCourierId(courierId || pontaCourier?.id || '');
    setCustomerName('');
    setCustomerPhone('');
    setNotes('');
    setShowDispatchModal(true);
  };

  const handleDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchCourierId || !customerName.trim()) return;

    const created = await dispatchDelivery({
      courierId: dispatchCourierId,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      destinationAddress: destAddress.trim(),
      destLat,
      destLng,
      notes: notes.trim(),
    });

    playCallAlert();
    setShowDispatchModal(false);
    setRightTab('deliveries');
    setFocusedDeliveryId(created.id);
    if (state) {
      fetchOsrmRoute(
        state.settings.store_lat,
        state.settings.store_lng,
        destLat,
        destLng
      ).then((r) => {
        setPlannedRoutes((prev) => ({ ...prev, [created.id]: r.coordinates }));
      });
    }
    await loadState();
  };

  const handleCopyTrackingLink = (delivery: Delivery) => {
    const url = `${window.location.origin}/rastreio/${delivery.tracking_token}`;
    navigator.clipboard.writeText(url);
    setCopiedId(delivery.id);
    setTimeout(() => setCopiedId(null), 2200);
  };

  const handleSendWhatsApp = (delivery: Delivery) => {
    const url = `${window.location.origin}/rastreio/${delivery.tracking_token}`;
    const phone = delivery.customer_phone.replace(/\D/g, '');
    const text = encodeURIComponent(
      `Olá ${delivery.customer_name}! Seu pedido saiu para entrega. Acompanhe o motoboy ao vivo pelo link: ${url}`
    );
    const waUrl = phone
      ? `https://wa.me/55${phone}?text=${text}`
      : `https://wa.me/?text=${text}`;
    window.open(waUrl, '_blank');
  };

  /**
   * Simula a rota completa (Ida -> Entrega -> Volta -> Fila) para demonstração ao cliente!
   */
  const handleSimulateDelivery = async (delivery: Delivery) => {
    if (!state || !delivery.courier_id) return;
    if (simTimerRef.current) clearInterval(simTimerRef.current);

    setSimulatingDeliveryId(delivery.id);
    setFocusedDeliveryId(delivery.id);

    if (delivery.status === 'called') {
      await startDelivery(delivery.id);
      await loadState();
    }

    const outboundRoute = await fetchOsrmRoute(
      state.settings.store_lat,
      state.settings.store_lng,
      delivery.dest_lat,
      delivery.dest_lng
    );
    const returnRoute = await fetchOsrmRoute(
      delivery.dest_lat,
      delivery.dest_lng,
      state.settings.store_lat,
      state.settings.store_lng
    );

    setPlannedRoutes((prev) => ({
      ...prev,
      [delivery.id]: outboundRoute.coordinates,
    }));

    const samplePoints = (pts: Array<{ lat: number; lng: number }>, max = 18) => {
      if (pts.length <= max) return pts;
      const stepSize = (pts.length - 1) / (max - 1);
      return Array.from({ length: max }, (_, i) => pts[Math.round(i * stepSize)]);
    };

    const outboundPts = samplePoints(outboundRoute.coordinates, 18);
    const returnPts = samplePoints(returnRoute.coordinates, 18);

    let step = 0;
    let phase: 'outbound' | 'return' = 'outbound';

    simTimerRef.current = setInterval(async () => {
      if (phase === 'outbound') {
        const pt = outboundPts[step];
        if (pt) {
          await recordCourierPosition({
            courierId: delivery.courier_id!,
            deliveryId: delivery.id,
            lat: pt.lat,
            lng: pt.lng,
            phase: 'outbound',
          });
          await loadState();
          step++;
        } else {
          await markDelivered(delivery.id);
          playSuccessChime();
          await loadState();
          phase = 'return';
          step = 0;
        }
      } else {
        const pt = returnPts[step];
        if (pt) {
          await recordCourierPosition({
            courierId: delivery.courier_id!,
            deliveryId: delivery.id,
            lat: pt.lat,
            lng: pt.lng,
            phase: 'return',
          });
          await loadState();
          step++;
        } else {
          if (simTimerRef.current) clearInterval(simTimerRef.current);
          simTimerRef.current = null;
          await completeReturnToStore(delivery.id);
          setSimulatingDeliveryId(null);
          await loadState();
        }
      }
    }, 550);
  };

  const handleOpenSettings = () => {
    if (!state) return;
    setCfgStoreName(state.settings.store_name);
    setCfgStoreAddress(state.settings.store_address);
    setCfgStoreLat(state.settings.store_lat);
    setCfgStoreLng(state.settings.store_lng);
    setStoreSuggestions([]);
    setCfgRatePerKm(String(state.settings.rate_per_km));
    setCfgMinFee(String(state.settings.min_fee));
    setCfgBillingMode(state.settings.billing_mode);
    setShowSettingsModal(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateStoreSettings({
      store_name: cfgStoreName.trim() || 'Minha Loja',
      store_address: cfgStoreAddress.trim() || state?.settings.store_address,
      store_lat: cfgStoreLat,
      store_lng: cfgStoreLng,
      rate_per_km: Number(cfgRatePerKm) || 2.5,
      min_fee: Number(cfgMinFee) || 5.0,
      billing_mode: cfgBillingMode,
    });
    setShowSettingsModal(false);
    await loadState();
  };

  const handleAddCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourierName.trim()) return;
    await addCourier({
      name: newCourierName.trim(),
      phone: newCourierPhone.trim(),
      plate: newCourierPlate.trim().toUpperCase(),
      pin: newCourierPin.trim() || '1234',
    });
    setNewCourierName('');
    setNewCourierPhone('');
    setNewCourierPlate('');
    setNewCourierPin('1234');
    setShowNewCourierModal(false);
    await loadState();
  };

  if (!state) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-[var(--color-bg)] text-[var(--color-text-muted)]">
        Carregando Torre de Controle...
      </main>
    );
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      {/* TOPBAR SEMÂNTICA */}
      <header className="sticky top-0 z-30 border-b border-[var(--color-border)] bg-[var(--color-surface)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--color-primary)] text-white"
            >
              <Bike className="h-5 w-5 stroke-[2.25]" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-bold tracking-tight text-[var(--color-text-strong)] text-[length:var(--text-title)]">
                  {state.settings.store_name}
                </h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    isSupabaseConfigured
                      ? 'border-emerald-200 bg-[var(--color-success-soft)] text-[var(--color-success)]'
                      : 'border-amber-200 bg-[var(--color-warning-soft)] text-[var(--color-warning)]'
                  }`}
                >
                  <Radio className="h-3 w-3" aria-hidden="true" />
                  {isSupabaseConfigured ? 'Supabase Ao Vivo' : 'Modo Demo Local'}
                </span>
              </div>
              <p className="text-xs text-[var(--color-text-muted)]">
                Torre de Controle • Gestão de Motoboys & Rastreio
              </p>
            </div>
          </div>

          <nav
            aria-label="Ações principais da loja"
            className="flex flex-wrap items-center gap-2"
          >
            <a
              href="/motoboy"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-text)] transition hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-subtle)]"
            >
              <Smartphone className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
              <span>App Motoboy</span>
              <ExternalLink className="h-3 w-3 text-[var(--color-text-muted)]" aria-hidden="true" />
            </a>

            <button
              type="button"
              onClick={() => setShowFinanceModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-text)] transition hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-subtle)]"
            >
              <DollarSign className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
              Fechamento
            </button>

            <button
              type="button"
              onClick={() => setShowNewCourierModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-text)] transition hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-subtle)]"
            >
              <UserPlus className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
              Motoboy
            </button>

            <button
              type="button"
              onClick={handleOpenSettings}
              aria-label="Configurações da loja"
              className="inline-flex items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[var(--color-text-muted)] transition hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-strong)]"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>

            {!isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  loadState();
                }}
                aria-label="Resetar dados de demonstração"
                className="inline-flex items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[var(--color-text-muted)] transition hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-strong)]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => openDispatchForCourier()}
              disabled={!pontaCourier && state.couriers.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--color-primary-hover)] disabled:opacity-40"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
              Despachar Pedido
            </button>
          </nav>
        </div>
      </header>

      {/* CONTEÚDO PRINCIPAL */}
      <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-4 px-4 py-4 sm:px-6">
        {/* KPIs COM GRID INTRÍNSECO */}
        <section aria-label="Indicadores do turno">
          <h2 className="sr-only">Indicadores do turno</h2>
          <dl className="kpi-grid">
            <article className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                  Na Fila (Disponíveis)
                </dt>
                <Users className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
              </div>
              <dd className="flex items-baseline justify-between gap-2">
                <span className="font-mono font-bold text-[var(--color-text-strong)] text-[length:var(--text-kpi)]">
                  {kpis.inQueue}
                </span>
                <span className="truncate rounded-md bg-[var(--color-warning-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--color-warning)]">
                  {pontaCourier ? `Ponta: ${pontaCourier.name.split(' ')[0]}` : 'Fila vazia'}
                </span>
              </dd>
            </article>

            <article className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                  Entregas em Andamento
                </dt>
                <Navigation className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
              </div>
              <dd className="flex items-baseline justify-between gap-2">
                <span className="font-mono font-bold text-[var(--color-text-strong)] text-[length:var(--text-kpi)]">
                  {kpis.activeCount}
                </span>
                <span className="text-xs text-[var(--color-text-muted)]">
                  {state.deliveries.length} no turno
                </span>
              </dd>
            </article>

            <article className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                  KM Rodados no Turno
                </dt>
                <MapPin className="h-4 w-4 text-[var(--color-return)]" aria-hidden="true" />
              </div>
              <dd className="flex items-baseline justify-between gap-2">
                <span className="font-mono font-bold text-[var(--color-text-strong)] text-[length:var(--text-kpi)]">
                  {(kpis.kmOutbound + kpis.kmReturn).toFixed(1)} km
                </span>
                <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
                  Ida {kpis.kmOutbound.toFixed(1)} • Volta {kpis.kmReturn.toFixed(1)}
                </span>
              </dd>
            </article>

            <article className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                  Total a Pagar (Frota)
                </dt>
                <DollarSign className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
              </div>
              <dd className="flex items-baseline justify-between gap-2">
                <span className="font-mono font-bold text-[var(--color-success)] text-[length:var(--text-kpi)]">
                  {formatBRL(kpis.totalFee)}
                </span>
                <span className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  {state.settings.billing_mode === 'round_trip'
                    ? 'Ida e Volta'
                    : 'Só Ida'}
                </span>
              </dd>
            </article>
          </dl>
        </section>

        {/* MACRO-LAYOUT: MAPA + PAINEL LATERAL */}
        <div className="control-tower-grid flex-1">
          {/* MAPA AO VIVO */}
          <section
            aria-label="Mapa ao vivo da frota"
            className="relative min-h-[24rem] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] lg:min-h-[38rem]"
          >
            <h2 className="sr-only">Mapa ao vivo</h2>
            <MapWrapper
              settings={state.settings}
              couriers={state.couriers}
              deliveries={state.deliveries}
              locationPoints={state.locationPoints}
              focusedDeliveryId={focusedDeliveryId}
              plannedRoutes={plannedRoutes}
            />

            <ul
              aria-label="Legenda de status no mapa"
              className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap gap-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-3 py-2 text-[11px] font-medium text-[var(--color-text)] backdrop-blur-md"
            >
              <li className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-success)]" aria-hidden="true" />
                Na Fila
              </li>
              <li className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-warning)]" aria-hidden="true" />
                Chamado
              </li>
              <li className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-primary)]" aria-hidden="true" />
                Em Entrega
              </li>
              <li className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-return)]" aria-hidden="true" />
                Retornando
              </li>
            </ul>
          </section>

          {/* PAINEL OPERACIONAL LATERAL */}
          <aside
            aria-label="Operação da fila e entregas"
            className="flex flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]"
          >
            <nav
              aria-label="Alternar visão operacional"
              className="grid grid-cols-3 gap-1 border-b border-[var(--color-border)] bg-[var(--color-bg)] p-1.5"
            >
              <button
                type="button"
                aria-pressed={rightTab === 'queue'}
                onClick={() => setRightTab('queue')}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  rightTab === 'queue'
                    ? 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]'
                }`}
              >
                Fila ({queuedCouriers.length})
              </button>
              <button
                type="button"
                aria-pressed={rightTab === 'deliveries'}
                onClick={() => setRightTab('deliveries')}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  rightTab === 'deliveries'
                    ? 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]'
                }`}
              >
                Ativas ({activeDeliveries.length})
              </button>
              <button
                type="button"
                aria-pressed={rightTab === 'history'}
                onClick={() => setRightTab('history')}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  rightTab === 'history'
                    ? 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]'
                }`}
              >
                Histórico ({historyDeliveries.length})
              </button>
            </nav>

            <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3.5 lg:max-h-[36rem]">
              {rightTab === 'queue' ? (
                <>
                  {pontaCourier ? (
                    <article className="rounded-xl border border-blue-200 bg-[var(--color-primary-soft)] p-4">
                      <header className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
                          <Sparkles className="h-3 w-3" aria-hidden="true" /> #1 Ponta da Fila
                        </span>
                        <span className="font-mono text-xs text-[var(--color-text-muted)]">
                          {pontaCourier.plate}
                        </span>
                      </header>
                      <h2 className="mt-2.5 text-lg font-bold text-[var(--color-text-strong)]">
                        {pontaCourier.name}
                      </h2>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        Pronto na loja aguardando próximo pedido
                      </p>
                      <button
                        type="button"
                        onClick={() => openDispatchForCourier(pontaCourier.id)}
                        className="mt-3.5 flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--color-primary)] py-2.5 text-xs font-semibold text-white transition hover:bg-[var(--color-primary-hover)]"
                      >
                        <Radio className="h-4 w-4" aria-hidden="true" />
                        Chamar Ponta & Despachar Pedido
                      </button>
                    </article>
                  ) : (
                    <p className="rounded-xl border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg)] p-5 text-center text-xs text-[var(--color-text-muted)]">
                      Nenhum motoboy na fila no momento. Coloque um motoboy online abaixo ou pelo App PWA.
                    </p>
                  )}

                  <section aria-label="Frota completa" className="space-y-2 pt-1">
                    <h2 className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                      Frota Completa ({state.couriers.length})
                    </h2>
                    <ul className="space-y-2">
                      {state.couriers.map((c) => {
                        const queueIdx = queuedCouriers.findIndex((q) => q.id === c.id);
                        const badge = STATUS_BADGE[c.status] || STATUS_BADGE.offline;
                        return (
                          <li
                            key={c.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3 transition hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface)]"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                {queueIdx >= 0 && (
                                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-soft)] font-mono text-[11px] font-bold text-[var(--color-primary)]">
                                    {queueIdx + 1}
                                  </span>
                                )}
                                <h3 className="truncate text-sm font-semibold text-[var(--color-text-strong)]">
                                  {c.name}
                                </h3>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2">
                                <span
                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.classes}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
                                  PIN: {c.pin}
                                </span>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {c.status === 'offline' ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await setCourierQueueStatus(c.id, 'in_queue');
                                      await loadState();
                                    }}
                                    className="rounded-lg border border-emerald-200 bg-[var(--color-success-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-success)] hover:bg-emerald-100"
                                  >
                                    Entrar Fila
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Remover ${c.name}`}
                                    onClick={async () => {
                                      await deleteCourier(c.id);
                                      await loadState();
                                    }}
                                    className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 text-[var(--color-text-muted)] hover:border-red-200 hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </>
                              ) : c.status === 'in_queue' ? (
                                <button
                                  type="button"
                                  onClick={() => openDispatchForCourier(c.id)}
                                  className="rounded-lg border border-blue-200 bg-[var(--color-primary-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-primary)] hover:bg-blue-100"
                                >
                                  Chamar
                                </button>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                </>
              ) : rightTab === 'deliveries' ? (
                activeDeliveries.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg)] p-6 text-center text-xs text-[var(--color-text-muted)]">
                    Nenhuma entrega ativa agora. Clique em <strong>Despachar Pedido</strong> para chamar o ponta da fila.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {activeDeliveries.map((del) => {
                      const courier = state.couriers.find(
                        (c) => c.id === del.courier_id
                      );
                      const isSimulating = simulatingDeliveryId === del.id;
                      return (
                        <li key={del.id}>
                          <article
                            onClick={() => setFocusedDeliveryId(del.id)}
                            className={`cursor-pointer rounded-xl border p-3.5 transition ${
                              focusedDeliveryId === del.id
                                ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]/40'
                                : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)]'
                            }`}
                          >
                            <header className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="truncate text-sm font-bold text-[var(--color-text-strong)]">
                                  {del.customer_name}
                                </h3>
                                <p className="text-xs text-[var(--color-text-muted)]">
                                  {del.destination_address}
                                </p>
                              </div>
                              <span className="shrink-0 rounded-full bg-[var(--color-primary-soft)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--color-primary)]">
                                {del.status === 'called'
                                  ? 'Aguardando Retirada'
                                  : del.status === 'in_transit'
                                  ? 'Em Rota (Ida)'
                                  : 'Retornando'}
                              </span>
                            </header>

                            <p className="mt-2.5 flex flex-wrap items-center justify-between gap-1 rounded-lg bg-[var(--color-surface-subtle)] px-3 py-2 text-xs">
                              <span className="text-[var(--color-text)]">
                                🏍️ <strong>{courier?.name || '—'}</strong>
                              </span>
                              <span className="font-mono text-[var(--color-text-muted)]">
                                Ida: <strong>{Number(del.km_outbound).toFixed(2)}km</strong> • Volta:{' '}
                                <strong>{Number(del.km_return).toFixed(2)}km</strong>
                              </span>
                            </p>

                            <div className="mt-3 grid grid-cols-3 gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopyTrackingLink(del);
                                }}
                                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] py-1.5 text-[11px] font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]"
                              >
                                {copiedId === del.id ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 text-[var(--color-success)]" aria-hidden="true" />
                                    Copiado
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                    Link
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSendWhatsApp(del);
                                }}
                                className="flex items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-[var(--color-success-soft)] py-1.5 text-[11px] font-semibold text-[var(--color-success)] hover:bg-emerald-100"
                              >
                                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                WhatsApp
                              </button>

                              <a
                                href={`/rastreio/${del.tracking_token}`}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="flex items-center justify-center gap-1 rounded-lg border border-blue-200 bg-[var(--color-primary-soft)] py-1.5 text-[11px] font-semibold text-[var(--color-primary)] hover:bg-blue-100"
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                Ver Mapa
                              </a>
                            </div>

                            <div className="mt-2 flex gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSimulateDelivery(del);
                                }}
                                disabled={isSimulating}
                                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-[var(--color-warning-soft)] py-1.5 text-[11px] font-semibold text-[var(--color-warning)] transition hover:bg-amber-100 disabled:opacity-50"
                              >
                                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                {isSimulating
                                  ? 'Simulando GPS pelas ruas...'
                                  : 'Simular Rota Real'}
                              </button>
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  await cancelDelivery(del.id);
                                  await loadState();
                                }}
                                className="rounded-lg border border-red-200 bg-[var(--color-danger-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-danger)] hover:bg-red-100"
                              >
                                Cancelar
                              </button>
                            </div>
                          </article>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : historyDeliveries.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg)] p-6 text-center text-xs text-[var(--color-text-muted)]">
                  Nenhuma entrega concluída ainda neste turno.
                </p>
              ) : (
                <ul className="space-y-2">
                  {historyDeliveries.map((del) => {
                    const courier = state.couriers.find(
                      (c) => c.id === del.courier_id
                    );
                    return (
                      <li
                        key={del.id}
                        className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3"
                      >
                        <header className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="truncate text-xs font-bold text-[var(--color-text-strong)]">
                              {del.customer_name}
                            </h3>
                            <p className="line-clamp-1 text-[11px] text-[var(--color-text-muted)]">
                              {del.destination_address}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              del.status === 'cancelled'
                                ? 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]'
                                : 'bg-[var(--color-success-soft)] text-[var(--color-success)]'
                            }`}
                          >
                            {del.status === 'cancelled' ? 'Cancelada' : 'Concluída'}
                          </span>
                        </header>
                        <p className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[var(--color-text-muted)]">
                          <span>🏍️ {courier?.name || '—'}</span>
                          <span className="font-mono">
                            Ida {Number(del.km_outbound).toFixed(1)}km • Volta{' '}
                            {Number(del.km_return).toFixed(1)}km •{' '}
                            <strong className="text-[var(--color-success)]">
                              {formatBRL(Number(del.total_fee || 0))}
                            </strong>
                          </span>
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        </div>
      </main>

      {/* MODAL: DESPACHAR PEDIDO */}
      {showDispatchModal && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-[#E4E4E7] bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <h2 className="text-base font-bold text-[#0A0A0A]">
                Despachar Pedido & Chamar Motoboy
              </h2>
              <button
                onClick={() => setShowDispatchModal(false)}
                className="text-[#6B7280] hover:text-[#0A0A0A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleDispatchSubmit} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                  Motoboy (Ponta da Fila pré-selecionado)
                </label>
                <select
                  value={dispatchCourierId}
                  onChange={(e) => setDispatchCourierId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2.5 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                >
                  <option value="">Selecione um motoboy...</option>
                  {state.couriers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({STATUS_BADGE[c.status]?.label || c.status})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                    Nome do Cliente *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex.: João Pedro"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                    WhatsApp do Cliente
                  </label>
                  <input
                    type="text"
                    placeholder="11999998888"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                  Destinos Rápidos (para teste/demo)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_DESTINATIONS.map((p) => (
                    <button
                      type="button"
                      key={p.label}
                      onClick={() => {
                        setDestAddress(p.address);
                        setDestLat(p.lat);
                        setDestLng(p.lng);
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        destAddress === p.address
                          ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                          : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] hover:text-[#0A0A0A]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                  Endereço de Entrega (Busca real no mapa)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Ex.: Rua XV de Novembro, 500 - Curitiba"
                    value={destAddress}
                    onChange={(e) => {
                      setDestAddress(e.target.value);
                      setRoutePreview(null);
                    }}
                    className="flex-1 rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleSearchDestAddress}
                    disabled={searchingAddress}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs font-semibold text-[#2563EB] hover:bg-blue-100 disabled:opacity-50"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {searchingAddress ? '...' : 'Buscar'}
                  </button>
                </div>

                {addressSuggestions.length > 0 && (
                  <div className="mt-1.5 max-h-36 overflow-y-auto rounded-lg border border-[#E4E4E7] bg-white shadow-sm divide-y divide-[#F4F4F5]">
                    {addressSuggestions.map((s, idx) => (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => handleSelectDestSuggestion(s)}
                        className="block w-full px-3 py-2 text-left text-xs text-[#0F172A] hover:bg-[#EFF6FF]"
                      >
                        📍 {s.display_name}
                      </button>
                    ))}
                  </div>
                )}

                {routePreview && (
                  <p className="mt-1.5 font-mono text-[11px] font-semibold text-[#16A34A]">
                    ✓ Rota real calculada: {routePreview.distanceKm} km (~{routePreview.durationMinutes} min de moto)
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                  Observações (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex.: Troco para R$ 100 / Interfone 34"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDispatchModal(false)}
                  className="rounded-lg border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-semibold text-[#52525B] hover:bg-[#F4F4F5]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Tocar Alerta & Despachar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: FECHAMENTO FINANCEIRO */}
      {showFinanceModal && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl border border-[#E4E4E7] bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <div>
                <h2 className="text-base font-bold text-[#0A0A0A]">
                  Fechamento de Quilometragem & Pagamentos
                </h2>
                <p className="text-xs text-[#6B7280]">
                  Tarifa: {formatBRL(state.settings.rate_per_km)}/km • Mínimo:{' '}
                  {formatBRL(state.settings.min_fee)} • Regra:{' '}
                  <b className="text-[#2563EB]">
                    {state.settings.billing_mode === 'round_trip'
                      ? 'Ida e Volta'
                      : 'Somente Ida'}
                  </b>
                </p>
              </div>
              <button
                onClick={() => setShowFinanceModal(false)}
                className="text-[#6B7280] hover:text-[#0A0A0A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E4E4E7] text-[#6B7280]">
                    <th className="py-2">Motoboy</th>
                    <th className="py-2 text-center">Entregas</th>
                    <th className="py-2 text-right">KM Ida</th>
                    <th className="py-2 text-right">KM Volta</th>
                    <th className="py-2 text-right">Total KM</th>
                    <th className="py-2 text-right">A Pagar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F4F5]">
                  {financeByCourier.map((row) => (
                    <tr key={row.courier.id}>
                      <td className="py-2.5 font-semibold text-[#0A0A0A]">
                        {row.courier.name}
                      </td>
                      <td className="py-2.5 text-center text-[#52525B]">
                        {row.deliveriesCount}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#2563EB]">
                        {row.kmOut.toFixed(2)} km
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#7C3AED]">
                        {row.kmRet.toFixed(2)} km
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#0F172A]">
                        {row.totalKm.toFixed(2)} km
                      </td>
                      <td className="py-2.5 text-right font-mono font-bold text-[#16A34A]">
                        {formatBRL(row.fee)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#E4E4E7] pt-3">
              <div className="flex items-center gap-2 text-xs text-[#6B7280]">
                <Clock className="h-4 w-4" />
                <span>Total Geral do Turno:</span>
              </div>
              <span className="font-mono text-lg font-extrabold text-[#16A34A]">
                {formatBRL(kpis.totalFee)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NOVO MOTOBOY */}
      {showNewCourierModal && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[#E4E4E7] bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <h2 className="text-base font-bold text-[#0A0A0A]">
                Cadastrar Motoboy
              </h2>
              <button
                onClick={() => setShowNewCourierModal(false)}
                className="text-[#6B7280] hover:text-[#0A0A0A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAddCourier} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={newCourierName}
                  onChange={(e) => setNewCourierName(e.target.value)}
                  placeholder="Ex.: Marcos Vinicius"
                  className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                    Telefone
                  </label>
                  <input
                    type="text"
                    value={newCourierPhone}
                    onChange={(e) => setNewCourierPhone(e.target.value)}
                    placeholder="11999990000"
                    className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                    Placa
                  </label>
                  <input
                    type="text"
                    value={newCourierPlate}
                    onChange={(e) => setNewCourierPlate(e.target.value)}
                    placeholder="ABC-1D23"
                    className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                  PIN de Acesso Rápido (App Motoboy)
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={newCourierPin}
                  onChange={(e) => setNewCourierPin(e.target.value)}
                  className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 font-mono text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewCourierModal(false)}
                  className="rounded-lg border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-semibold text-[#52525B]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Salvar Motoboy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIGURAÇÕES */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[#E4E4E7] bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <h2 className="text-base font-bold text-[#0A0A0A]">
                Configurações da Loja & Tarifa
              </h2>
              <button
                onClick={() => setShowSettingsModal(false)}
                className="text-[#6B7280] hover:text-[#0A0A0A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSettings} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                  Nome da Loja
                </label>
                <input
                  type="text"
                  value={cfgStoreName}
                  onChange={(e) => setCfgStoreName(e.target.value)}
                  className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                  Endereço Real da Loja (centraliza o mapa)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={cfgStoreAddress}
                    onChange={(e) => setCfgStoreAddress(e.target.value)}
                    placeholder="Rua, número, cidade - UF"
                    className="flex-1 rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleSearchStoreAddress}
                    disabled={searchingStoreAddress}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs font-semibold text-[#2563EB] hover:bg-blue-100 disabled:opacity-50"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {searchingStoreAddress ? '...' : 'Buscar'}
                  </button>
                </div>
                {storeSuggestions.length > 0 && (
                  <div className="mt-1.5 max-h-32 overflow-y-auto rounded-lg border border-[#E4E4E7] bg-white shadow-sm divide-y divide-[#F4F4F5]">
                    {storeSuggestions.map((s, idx) => (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => {
                          setCfgStoreAddress(s.display_name);
                          setCfgStoreLat(s.lat);
                          setCfgStoreLng(s.lng);
                          setStoreSuggestions([]);
                        }}
                        className="block w-full px-3 py-2 text-left text-xs text-[#0F172A] hover:bg-[#EFF6FF]"
                      >
                        🏪 {s.display_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                    Valor por KM (R$)
                  </label>
                  <input
                    type="number"
                    step="0.10"
                    value={cfgRatePerKm}
                    onChange={(e) => setCfgRatePerKm(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 font-mono text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                    Taxa Mínima (R$)
                  </label>
                  <input
                    type="number"
                    step="0.50"
                    value={cfgMinFee}
                    onChange={(e) => setCfgMinFee(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 font-mono text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#52525B]">
                  Regra de Cálculo de KM
                </label>
                <select
                  value={cfgBillingMode}
                  onChange={(e) =>
                    setCfgBillingMode(e.target.value as BillingMode)
                  }
                  className="w-full rounded-lg border border-[#D4D4D8] bg-[#FAFAFA] px-3 py-2 text-sm text-[#0A0A0A] outline-none focus:border-[#2563EB] focus:bg-white"
                >
                  <option value="round_trip">Ida e Volta (KM total)</option>
                  <option value="outbound_only">Somente Ida</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="rounded-lg border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-semibold text-[#52525B]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
