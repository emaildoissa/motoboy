'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bike,
  Check,
  Clock,
  Copy,
  DollarSign,
  Download,
  ExternalLink,
  Inbox,
  MapPin,
  MessageCircle,
  Navigation,
  Play,
  Plug,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import MapWrapper from '@/components/MapWrapper';
import {
  AppState,
  addCourier,
  assignPendingOrderToCourier,
  cancelDelivery,
  completeReturnToStore,
  deleteCourier,
  deleteIntegration,
  dispatchDelivery,
  enqueueOrder,
  fetchAppState,
  fetchIntegrations,
  isSupabaseConfigured,
  markDelivered,
  recordCourierPosition,
  resetDemoData,
  saveIntegration,
  setCourierQueueStatus,
  startDelivery,
  subscribeAppState,
  updateStoreSettings,
} from '@/lib/dataService';
import {
  AddressSuggestion,
  DEFAULT_BRANDS,
  DEFAULT_PRICE_TIERS,
  fetchOsrmRoute,
  formatBRL,
  searchAddressNominatim,
} from '@/lib/geo';
import { playCallAlert, playSuccessChime } from '@/lib/sound';
import {
  BillingMode,
  ChannelIntegration,
  Courier,
  Delivery,
  IntegrationProvider,
  OrderSourceChannel,
  PriceTier,
  PricingMode,
} from '@/types';

const CHANNEL_META: Record<
  OrderSourceChannel,
  { label: string; classes: string; prefix: string }
> = {
  ifood: {
    label: 'iFood',
    classes: 'bg-red-50 text-red-700 border-red-200',
    prefix: 'IF',
  },
  anota_ai: {
    label: 'Anota AI',
    classes: 'bg-blue-50 text-blue-700 border-blue-200',
    prefix: 'AA',
  },
  '99food': {
    label: '99Food',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    prefix: '99',
  },
  saipos: {
    label: 'Saipos',
    classes: 'bg-purple-50 text-purple-700 border-purple-200',
    prefix: 'SP',
  },
  whatsapp: {
    label: 'WhatsApp',
    classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    prefix: 'WA',
  },
  manual: {
    label: 'Manual',
    classes: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    prefix: 'MN',
  },
};

const STATUS_BADGE: Record<string, { label: string; classes: string }> = {
  in_queue: {
    label: 'Na Fila',
    classes: 'bg-[var(--color-success-soft)] text-[var(--color-success)] border-emerald-200',
  },
  called: {
    label: 'Chamado',
    classes: 'bg-[var(--color-warning-soft)] text-[var(--color-warning)] border-amber-200 animate-pulse',
  },
  delivering: {
    label: 'Em Entrega (Ida)',
    classes: 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] border-blue-200',
  },
  returning: {
    label: 'Retornando',
    classes: 'bg-purple-50 text-[var(--color-return)] border-purple-200',
  },
  offline: {
    label: 'Offline',
    classes: 'bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)] border-[var(--color-border)]',
  },
};

const DEMO_NAMES = [
  'Camila Rodrigues',
  'Gabriel Martins',
  'Juliana Pereira',
  'Pedro Henrique',
  'Larissa Gomes',
  'Thiago Alves',
];

const DEMO_STREETS = [
  'Av. Central, 420',
  'Rua das Flores, 815',
  'Rua Bento Gonçalves, 1190',
  'Av. Independência, 640',
  'Rua 7 de Setembro, 305',
];

function formatMinutesAgo(iso: string): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (diffMin === 0) return 'agora';
  return `há ${diffMin} min`;
}

export default function StoreDashboardPage() {
  const [state, setState] = useState<AppState | null>(null);
  const [rightTab, setRightTab] = useState<'orders' | 'queue' | 'deliveries' | 'history'>('orders');
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [showFinanceModal, setShowFinanceModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showNewCourierModal, setShowNewCourierModal] = useState(false);
  const [showIntegrationsModal, setShowIntegrationsModal] = useState(false);
  const [integrations, setIntegrations] = useState<ChannelIntegration[]>([]);
  const [intBrand, setIntBrand] = useState('');
  const [intProvider, setIntProvider] = useState<IntegrationProvider>('saipos_opendelivery');
  const [intClientId, setIntClientId] = useState('');
  const [intClientSecret, setIntClientSecret] = useState('');
  const [intMerchantId, setIntMerchantId] = useState('');
  const [intCallbackUrl, setIntCallbackUrl] = useState('');
  const [intFeedback, setIntFeedback] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [simulatingIds, setSimulatingIds] = useState<string[]>([]);
  const [focusedDeliveryId, setFocusedDeliveryId] = useState<string | null>(null);
  const [plannedRoutes, setPlannedRoutes] = useState<
    Record<string, Array<{ lat: number; lng: number }>>
  >({});
  const [financePeriod, setFinancePeriod] = useState<'today' | 'yesterday' | '7d' | 'all'>('today');
  const simCancelledRef = useRef<boolean>(false);

  // Formulário de Novo Pedido / Despacho Manual
  const [dispatchCourierId, setDispatchCourierId] = useState('');
  const [dispatchChannel, setDispatchChannel] = useState<OrderSourceChannel>('manual');
  const [dispatchBrand, setDispatchBrand] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [destAddress, setDestAddress] = useState('');
  const [destLat, setDestLat] = useState(-23.5649);
  const [destLng, setDestLng] = useState(-46.6689);
  const [notes, setNotes] = useState('');
  const [addressSuggestions, setAddressSuggestions] = useState<AddressSuggestion[]>([]);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [routePreview, setRoutePreview] = useState<{
    distanceKm: number;
    durationMinutes: number;
  } | null>(null);

  // Formulário de Novo Motoboy
  const [newCourierName, setNewCourierName] = useState('');
  const [newCourierPhone, setNewCourierPhone] = useState('');
  const [newCourierPlate, setNewCourierPlate] = useState('');
  const [newCourierPin, setNewCourierPin] = useState('1234');

  // Formulário de Configurações 100% Variáveis
  const [cfgStoreName, setCfgStoreName] = useState('');
  const [cfgStoreAddress, setCfgStoreAddress] = useState('');
  const [cfgStoreLat, setCfgStoreLat] = useState(-23.561414);
  const [cfgStoreLng, setCfgStoreLng] = useState(-46.655881);
  const [storeSuggestions, setStoreSuggestions] = useState<AddressSuggestion[]>([]);
  const [searchingStoreAddress, setSearchingStoreAddress] = useState(false);
  const [cfgRatePerKm, setCfgRatePerKm] = useState('2.50');
  const [cfgMinFee, setCfgMinFee] = useState('6.00');
  const [cfgBillingMode, setCfgBillingMode] = useState<BillingMode>('outbound_only');
  const [cfgPricingMode, setCfgPricingMode] = useState<PricingMode>('tiers');
  const [cfgPriceTiers, setCfgPriceTiers] = useState<PriceTier[]>(DEFAULT_PRICE_TIERS);
  const [cfgBrands, setCfgBrands] = useState<string[]>(DEFAULT_BRANDS);
  const [newBrandInput, setNewBrandInput] = useState('');
  const [cfgWebhookUrl, setCfgWebhookUrl] = useState('');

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
      simCancelledRef.current = true;
    };
  }, [loadState]);

  // Fila de motoboys (FIFO — quem chegou primeiro é o #1 Ponta)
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

  // Fila de pedidos aguardando despacho (FIFO — "a tele que saiu primeiro" no topo!)
  const pendingOrders = useMemo(() => {
    if (!state) return [];
    return state.deliveries
      .filter((d) => d.status === 'pending')
      .sort(
        (a, b) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
  }, [state]);

  const activeDeliveries = useMemo(() => {
    if (!state) return [];
    return state.deliveries.filter((d) =>
      ['called', 'in_transit', 'returning'].includes(d.status)
    );
  }, [state]);

  const historyDeliveries = useMemo(() => {
    if (!state) return [];
    return state.deliveries.filter((d) =>
      ['completed', 'delivered', 'cancelled'].includes(d.status)
    );
  }, [state]);

  const kpis = useMemo(() => {
    if (!state) {
      return {
        pendingCount: 0,
        inQueue: 0,
        activeCount: 0,
        kmOutbound: 0,
        kmReturn: 0,
        totalFee: 0,
      };
    }
    const nonCancelled = state.deliveries.filter((d) => d.status !== 'cancelled');
    const kmOutbound = nonCancelled.reduce(
      (acc, d) => acc + Number(d.km_outbound || 0),
      0
    );
    const kmReturn = nonCancelled.reduce(
      (acc, d) => acc + Number(d.km_return || 0),
      0
    );
    const totalFee = nonCancelled
      .filter((d) => d.status !== 'pending')
      .reduce((acc, d) => acc + Number(d.total_fee || 0), 0);
    return {
      pendingCount: pendingOrders.length,
      inQueue: queuedCouriers.length,
      activeCount: activeDeliveries.length,
      kmOutbound,
      kmReturn,
      totalFee,
    };
  }, [state, pendingOrders.length, queuedCouriers.length, activeDeliveries.length]);

  // Filtro de período no Relatório Financeiro
  const filteredFinanceDeliveries = useMemo(() => {
    if (!state) return [];
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
    const startOf7d = startOfToday - 7 * 24 * 60 * 60 * 1000;

    return state.deliveries.filter((d) => {
      if (d.status === 'cancelled' || d.status === 'pending') return false;
      const ts = new Date(d.created_at).getTime();
      if (financePeriod === 'today') return ts >= startOfToday;
      if (financePeriod === 'yesterday') return ts >= startOfYesterday && ts < startOfToday;
      if (financePeriod === '7d') return ts >= startOf7d;
      return true;
    });
  }, [state, financePeriod]);

  const financeByCourier = useMemo(() => {
    if (!state) return [];
    return state.couriers.map((c) => {
      const list = filteredFinanceDeliveries.filter((d) => d.courier_id === c.id);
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
  }, [state, filteredFinanceDeliveries]);

  const financeGrandTotal = useMemo(
    () => financeByCourier.reduce((s, r) => s + r.fee, 0),
    [financeByCourier]
  );

  // Simula chegada instantânea de um pedido externo (iFood / Anota AI / 99 / Saipos) perto da loja!
  const handleSimulateIncomingOrder = async () => {
    if (!state) return;
    const channels: OrderSourceChannel[] = ['ifood', 'anota_ai', '99food', 'saipos'];
    const channel = channels[Math.floor(Math.random() * channels.length)];
    const brands = state.settings.brands.length > 0 ? state.settings.brands : DEFAULT_BRANDS;
    const brand = brands[Math.floor(Math.random() * brands.length)];
    const name = DEMO_NAMES[Math.floor(Math.random() * DEMO_NAMES.length)];
    const street = DEMO_STREETS[Math.floor(Math.random() * DEMO_STREETS.length)];

    // Gera destino realista entre 1.5 km e 6.5 km ao redor da loja configurada
    const angle = Math.random() * Math.PI * 2;
    const distDeg = 0.014 + Math.random() * 0.042;
    const dLat = state.settings.store_lat + Math.cos(angle) * distDeg;
    const dLng = state.settings.store_lng + Math.sin(angle) * distDeg;

    const code = `#${CHANNEL_META[channel].prefix}-${Math.floor(1000 + Math.random() * 8999)}`;

    await enqueueOrder({
      customerName: name,
      customerPhone: '51999990000',
      destinationAddress: street,
      destLat: dLat,
      destLng: dLng,
      sourceChannel: channel,
      brandName: brand,
      externalOrderId: code,
      notes: 'Pedido recebido automaticamente via integração',
    });

    playSuccessChime();
    setRightTab('orders');
    await loadState();
  };

  // 1-Clique: Despacha o pedido da fila para o #1 Ponta!
  const handleDispatchPendingToPonta = async (delivery: Delivery) => {
    if (!state || !pontaCourier) return;
    await assignPendingOrderToCourier(delivery.id, pontaCourier.id);
    playCallAlert();
    setFocusedDeliveryId(delivery.id);
    setRightTab('deliveries');

    fetchOsrmRoute(
      state.settings.store_lat,
      state.settings.store_lng,
      delivery.dest_lat,
      delivery.dest_lng
    ).then((r) => {
      setPlannedRoutes((prev) => ({ ...prev, [delivery.id]: r.coordinates }));
    });
    await loadState();
  };

  const openDispatchForCourier = (courierId?: string) => {
    setDispatchCourierId(courierId || pontaCourier?.id || '');
    setDispatchChannel('manual');
    setDispatchBrand(state?.settings.brands[0] || state?.settings.store_name || 'Loja Principal');
    setCustomerName('');
    setCustomerPhone('');
    setDestAddress('');
    setRoutePreview(null);
    setAddressSuggestions([]);
    setNotes('');
    setShowDispatchModal(true);
  };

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

  const handleDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !destAddress.trim()) return;

    const lat = destLat || (state?.settings.store_lat ?? -23.5614) + 0.015;
    const lng = destLng || (state?.settings.store_lng ?? -46.6558) + 0.015;

    if (!dispatchCourierId) {
      // Sem motoboy selecionado -> joga na fila de pedidos aguardando despacho
      await enqueueOrder({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        destinationAddress: destAddress.trim(),
        destLat: lat,
        destLng: lng,
        sourceChannel: dispatchChannel,
        brandName: dispatchBrand || 'Loja Principal',
        estimatedKm: routePreview?.distanceKm,
        notes: notes.trim(),
      });
      setShowDispatchModal(false);
      setRightTab('orders');
      await loadState();
      return;
    }

    const created = await dispatchDelivery({
      courierId: dispatchCourierId,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      destinationAddress: destAddress.trim(),
      destLat: lat,
      destLng: lng,
      sourceChannel: dispatchChannel,
      brandName: dispatchBrand || 'Loja Principal',
      estimatedKm: routePreview?.distanceKm,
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
        lat,
        lng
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
      `Olá ${delivery.customer_name}! Seu pedido (${delivery.brand_name}) saiu para entrega. Acompanhe o motoboy ao vivo: ${url}`
    );
    const waUrl = phone
      ? `https://wa.me/55${phone}?text=${text}`
      : `https://wa.me/?text=${text}`;
    window.open(waUrl, '_blank');
  };

  const handleSendCourierSummaryWhatsApp = (row: (typeof financeByCourier)[number]) => {
    const phone = row.courier.phone.replace(/\D/g, '');
    const text = encodeURIComponent(
      `Fechamento ${state?.settings.store_name}\nMotoboy: ${row.courier.name}\nEntregas: ${row.deliveriesCount}\nKM Ida: ${row.kmOut.toFixed(1)} km | Volta: ${row.kmRet.toFixed(1)} km\nTotal a receber: ${formatBRL(row.fee)}`
    );
    const waUrl = phone
      ? `https://wa.me/55${phone}?text=${text}`
      : `https://wa.me/?text=${text}`;
    window.open(waUrl, '_blank');
  };

  const handleExportCsv = () => {
    const header = 'Motoboy,Entregas,KM_Ida,KM_Volta,Total_KM,Valor_BRL\n';
    const rows = financeByCourier
      .map(
        (r) =>
          `"${r.courier.name}",${r.deliveriesCount},${r.kmOut.toFixed(2)},${r.kmRet.toFixed(2)},${r.totalKm.toFixed(2)},${r.fee.toFixed(2)}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fechamento-motoboys-${financePeriod}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runSingleDeliverySimulation = async (
    delivery: Delivery,
    storeLat: number,
    storeLng: number,
    initialDelayMs = 0
  ) => {
    if (!delivery.courier_id) return;
    setSimulatingIds((prev) =>
      prev.includes(delivery.id) ? prev : [...prev, delivery.id]
    );

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    try {
      if (initialDelayMs > 0) await sleep(initialDelayMs);
      if (simCancelledRef.current) return;

      if (delivery.status === 'called') {
        await startDelivery(delivery.id);
        await loadState();
      }

      const [outboundRoute, returnRoute] = await Promise.all([
        fetchOsrmRoute(storeLat, storeLng, delivery.dest_lat, delivery.dest_lng),
        fetchOsrmRoute(delivery.dest_lat, delivery.dest_lng, storeLat, storeLng),
      ]);

      setPlannedRoutes((prev) => ({
        ...prev,
        [delivery.id]: outboundRoute.coordinates,
      }));

      const samplePoints = (pts: Array<{ lat: number; lng: number }>, max = 12) => {
        if (pts.length <= max) return pts;
        const stepSize = (pts.length - 1) / (max - 1);
        return Array.from({ length: max }, (_, i) => pts[Math.round(i * stepSize)]);
      };

      const outboundPts = samplePoints(outboundRoute.coordinates, 12);
      const returnPts = samplePoints(returnRoute.coordinates, 12);

      // Fase 1: IDA pelas ruas reais
      if (delivery.status !== 'returning') {
        for (const pt of outboundPts) {
          if (simCancelledRef.current) return;
          await recordCourierPosition({
            courierId: delivery.courier_id,
            deliveryId: delivery.id,
            lat: pt.lat,
            lng: pt.lng,
            phase: 'outbound',
          });
          await sleep(360);
        }

        if (simCancelledRef.current) return;
        await markDelivered(delivery.id);
        await loadState();
        await sleep(500);
      }

      // Fase 2: VOLTA para a loja
      for (const pt of returnPts) {
        if (simCancelledRef.current) return;
        await recordCourierPosition({
          courierId: delivery.courier_id,
          deliveryId: delivery.id,
          lat: pt.lat,
          lng: pt.lng,
          phase: 'return',
        });
        await sleep(360);
      }

      if (simCancelledRef.current) return;
      await completeReturnToStore(delivery.id);
      await loadState();
    } finally {
      setSimulatingIds((prev) => prev.filter((id) => id !== delivery.id));
    }
  };

  const handleSimulateDelivery = async (delivery: Delivery) => {
    if (!state || !delivery.courier_id || simulatingIds.includes(delivery.id)) return;
    simCancelledRef.current = false;
    setFocusedDeliveryId(delivery.id);
    await runSingleDeliverySimulation(
      delivery,
      state.settings.store_lat,
      state.settings.store_lng,
      0
    );
    if (!simCancelledRef.current) playSuccessChime();
  };

  /**
   * Simula uma operação real de Dark Kitchen com 4 entregas simultâneas
   * (iFood, Anota AI, 99Food e Saipos) andando ao mesmo tempo no mapa!
   */
  const handleSimulateFullOperation = async () => {
    if (!state) return;

    if (simulatingIds.length > 0) {
      simCancelledRef.current = true;
      setSimulatingIds([]);
      return;
    }

    simCancelledRef.current = false;
    const storeLat = state.settings.store_lat;
    const storeLng = state.settings.store_lng;
    const brands =
      state.settings.brands.length > 0 ? state.settings.brands : DEFAULT_BRANDS;

    // 1. Garante 4 motoboys disponíveis (reutiliza existentes e cria os faltantes)
    let availableCouriers = state.couriers.filter(
      (c) => c.status === 'in_queue' || c.status === 'offline'
    );

    const demoPool = [
      { name: 'Carlos Silva', phone: '51998881111', plate: 'ABC-1D23', pin: '1111' },
      { name: 'Rafael Costa', phone: '51998882222', plate: 'DEF-4E56', pin: '2222' },
      { name: 'Diego Oliveira', phone: '51998883333', plate: 'GHI-7F89', pin: '3333' },
      { name: 'Bruno Santos', phone: '51998884444', plate: 'JKL-0G12', pin: '4444' },
    ];

    for (let i = 0; availableCouriers.length < 4 && i < demoPool.length; i++) {
      const candidate = demoPool[i];
      if (!state.couriers.some((c) => c.name === candidate.name)) {
        const created = await addCourier(candidate);
        availableCouriers = [...availableCouriers, created];
      }
    }

    const chosenCouriers = availableCouriers.slice(0, 4);
    for (const c of chosenCouriers) {
      if (c.status === 'offline') {
        await setCourierQueueStatus(c.id, 'in_queue', {
          lat: storeLat,
          lng: storeLng,
        });
      }
    }

    // 2. Cria e despacha 4 pedidos em 4 direções diferentes (1 de cada canal)
    const scenarios: Array<{
      channel: OrderSourceChannel;
      customer: string;
      address: string;
      dLat: number;
      dLng: number;
    }> = [
      {
        channel: 'ifood',
        customer: 'Camila Rodrigues',
        address: 'Zona Norte • Av. Central, 420',
        dLat: 0.022,
        dLng: 0.014,
      },
      {
        channel: 'anota_ai',
        customer: 'Gabriel Martins',
        address: 'Zona Leste • Rua das Flores, 815',
        dLat: -0.012,
        dLng: 0.026,
      },
      {
        channel: '99food',
        customer: 'Juliana Pereira',
        address: 'Zona Sul • Av. Independência, 640',
        dLat: -0.025,
        dLng: -0.015,
      },
      {
        channel: 'saipos',
        customer: 'Pedro Henrique',
        address: 'Zona Oeste • Rua 7 de Setembro, 305',
        dLat: 0.016,
        dLng: -0.024,
      },
    ];

    const createdDeliveries: Delivery[] = [];
    for (let i = 0; i < chosenCouriers.length; i++) {
      const sc = scenarios[i];
      const courier = chosenCouriers[i];
      const code = `#${CHANNEL_META[sc.channel].prefix}-${Math.floor(
        1000 + Math.random() * 8999
      )}`;
      const del = await dispatchDelivery({
        courierId: courier.id,
        customerName: sc.customer,
        customerPhone: '51999990000',
        destinationAddress: sc.address,
        destLat: storeLat + sc.dLat,
        destLng: storeLng + sc.dLng,
        sourceChannel: sc.channel,
        brandName: brands[i % brands.length],
        externalOrderId: code,
        notes: 'Simulação simultânea multi-canal',
      });
      createdDeliveries.push(del);
    }

    setRightTab('deliveries');
    await loadState();

    // 3. Roda as 4 motos simultaneamente no mapa (com início escalonado)
    await Promise.all(
      createdDeliveries.map((del, idx) =>
        runSingleDeliverySimulation(del, storeLat, storeLng, idx * 650)
      )
    );

    if (!simCancelledRef.current) {
      playSuccessChime();
    }
  };

  const handleOpenIntegrations = async () => {
    setIntBrand(state?.settings.brands[0] || state?.settings.store_name || 'Loja Principal');
    setIntFeedback('');
    const list = await fetchIntegrations();
    setIntegrations(list);
    setShowIntegrationsModal(true);
  };

  const handleSaveIntegration = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveIntegration({
      brand_name: intBrand || 'Loja Principal',
      provider: intProvider,
      client_id: intClientId.trim(),
      client_secret: intClientSecret.trim(),
      merchant_id: intMerchantId.trim(),
      callback_url: intCallbackUrl.trim(),
    });
    setIntClientId('');
    setIntClientSecret('');
    setIntMerchantId('');
    setIntCallbackUrl('');
    const list = await fetchIntegrations();
    setIntegrations(list);
    setIntFeedback('Integração salva com sucesso!');
  };

  const handleTestSaiposWebhook = async () => {
    setIntFeedback('Enviando payload Open Delivery para /api/integrations/saipos/webhook...');
    const res = await fetch('/api/integrations/saipos/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: `SP-${Math.floor(1000 + Math.random() * 8999)}`,
        merchant: { name: state?.settings.brands[0] || 'Saipos Principal' },
        customer: { name: 'Teste Saipos Open Delivery', phone: { number: '51999998888' } },
        deliveryAddress: {
          formattedAddress: state?.settings.store_address || 'Av. Paulista, 1500',
          coordinates: {
            latitude: (state?.settings.store_lat ?? -23.5614) + 0.018,
            longitude: (state?.settings.store_lng ?? -46.6558) + 0.015,
          },
        },
        notes: 'Payload oficial padrão Open Delivery (Abrasel)',
      }),
    });
    if (res.ok) {
      setIntFeedback('✓ Pedido recebido pelo conector nativo Saipos/Open Delivery e colocado na fila!');
      setRightTab('orders');
      await loadState();
    } else {
      const err = await res.json().catch(() => ({}));
      setIntFeedback(`Erro: ${err.error || res.status}`);
    }
  };

  const handleSyncIfoodNow = async () => {
    setIntFeedback('Consultando polling oficial do iFood...');
    const res = await fetch('/api/integrations/ifood/sync', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setIntFeedback(
      data.errors?.length
        ? `Aviso: ${data.errors.join(' | ')}`
        : `✓ Sincronização iFood concluída (${data.synced || 0} novos pedidos).`
    );
    await loadState();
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
    setCfgPricingMode(state.settings.pricing_mode);
    setCfgPriceTiers(
      state.settings.price_tiers.length > 0
        ? state.settings.price_tiers
        : DEFAULT_PRICE_TIERS
    );
    setCfgBrands(
      state.settings.brands.length > 0 ? state.settings.brands : DEFAULT_BRANDS
    );
    setCfgWebhookUrl(state.settings.webhook_url || '');
    setShowSettingsModal(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTiers = cfgPriceTiers
      .map((t) => ({ max_km: Number(t.max_km) || 1, price: Number(t.price) || 0 }))
      .sort((a, b) => a.max_km - b.max_km);

    await updateStoreSettings({
      store_name: cfgStoreName.trim() || 'Minha Loja',
      store_address: cfgStoreAddress.trim() || state?.settings.store_address,
      store_lat: cfgStoreLat,
      store_lng: cfgStoreLng,
      rate_per_km: Number(cfgRatePerKm) || 2.5,
      min_fee: Number(cfgMinFee) || 5.0,
      billing_mode: cfgBillingMode,
      pricing_mode: cfgPricingMode,
      price_tiers: cleanedTiers.length > 0 ? cleanedTiers : DEFAULT_PRICE_TIERS,
      brands: cfgBrands.length > 0 ? cfgBrands : DEFAULT_BRANDS,
      webhook_url: cfgWebhookUrl.trim(),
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
        Carregando Hub de Entregas...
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
                Hub Multi-Canal • {state.settings.brands.length} marcas •{' '}
                {state.settings.pricing_mode === 'tiers' ? 'Tabela por Faixas de KM' : 'Tarifa por KM'}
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
              onClick={handleOpenIntegrations}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-text)] transition hover:bg-[var(--color-surface-subtle)]"
            >
              <Plug className="h-4 w-4 text-[var(--color-return)]" aria-hidden="true" />
              <span>Integrações</span>
            </button>

            <button
              type="button"
              onClick={handleOpenSettings}
              aria-label="Configurações, Tabela de Preços e Marcas"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs font-semibold text-[var(--color-text)] transition hover:bg-[var(--color-surface-subtle)]"
            >
              <Settings className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />
              <span>Config</span>
            </button>

            {!isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  loadState();
                }}
                aria-label="Resetar dados de demonstração"
                className="inline-flex items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[var(--color-text-muted)] transition hover:bg-[var(--color-surface-subtle)]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => openDispatchForCourier()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--color-primary-hover)]"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
              Novo Pedido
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
                  Pedidos Aguardando
                </dt>
                <Inbox className="h-4 w-4 text-[var(--color-warning)]" aria-hidden="true" />
              </div>
              <dd className="flex items-baseline justify-between gap-2">
                <span className="font-mono font-bold text-[var(--color-text-strong)] text-[length:var(--text-kpi)]">
                  {kpis.pendingCount}
                </span>
                <span className="text-xs text-[var(--color-text-muted)]">
                  {kpis.activeCount} em rota agora
                </span>
              </dd>
            </article>

            <article className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                  Motoboys na Fila
                </dt>
                <Users className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
              </div>
              <dd className="flex items-baseline justify-between gap-2">
                <span className="font-mono font-bold text-[var(--color-text-strong)] text-[length:var(--text-kpi)]">
                  {kpis.inQueue}
                </span>
                <span className="truncate rounded-md bg-[var(--color-primary-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--color-primary)]">
                  {pontaCourier ? `Ponta: ${pontaCourier.name.split(' ')[0]}` : 'Fila vazia'}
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
                  {state.settings.pricing_mode === 'tiers' ? 'Faixas KM' : 'Por KM'}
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
            className="relative h-[26rem] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] lg:h-[38rem]"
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
            aria-label="Operação multi-canal da fila e entregas"
            className="flex flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]"
          >
            <nav
              aria-label="Alternar visão operacional"
              className="grid grid-cols-4 gap-1 border-b border-[var(--color-border)] bg-[var(--color-bg)] p-1.5"
            >
              <button
                type="button"
                aria-pressed={rightTab === 'orders'}
                onClick={() => setRightTab('orders')}
                className={`rounded-lg py-2 text-[11px] font-semibold transition ${
                  rightTab === 'orders'
                    ? 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]'
                }`}
              >
                Pedidos ({pendingOrders.length})
              </button>
              <button
                type="button"
                aria-pressed={rightTab === 'queue'}
                onClick={() => setRightTab('queue')}
                className={`rounded-lg py-2 text-[11px] font-semibold transition ${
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
                className={`rounded-lg py-2 text-[11px] font-semibold transition ${
                  rightTab === 'deliveries'
                    ? 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]'
                }`}
              >
                Rota ({activeDeliveries.length})
              </button>
              <button
                type="button"
                aria-pressed={rightTab === 'history'}
                onClick={() => setRightTab('history')}
                className={`rounded-lg py-2 text-[11px] font-semibold transition ${
                  rightTab === 'history'
                    ? 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]'
                }`}
              >
                Hist. ({historyDeliveries.length})
              </button>
            </nav>

            <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3.5 lg:max-h-[34.5rem]">
              {/* ABA 1: FILA DE PEDIDOS MULTI-CANAL (FIFO) */}
              {rightTab === 'orders' ? (
                <>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={handleSimulateIncomingOrder}
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-blue-300 bg-[var(--color-primary-soft)] py-2 text-[11px] font-semibold text-[var(--color-primary)] transition hover:bg-blue-100"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      +1 Pedido (Fila)
                    </button>
                    <button
                      type="button"
                      onClick={handleSimulateFullOperation}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-[11px] font-semibold transition ${
                        simulatingIds.length > 0
                          ? 'border-red-200 bg-[var(--color-danger-soft)] text-[var(--color-danger)] hover:bg-red-100'
                          : 'border-emerald-200 bg-[var(--color-success-soft)] text-[var(--color-success)] hover:bg-emerald-100'
                      }`}
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      {simulatingIds.length > 0
                        ? `Parar (${simulatingIds.length} ativas)`
                        : 'Simular 4 Entregas'}
                    </button>
                  </div>

                  {pendingOrders.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg)] p-6 text-center text-xs text-[var(--color-text-muted)]">
                      Nenhum pedido aguardando motoboy. Clique acima para simular um pedido entrando dos canais ou use <strong>Novo Pedido</strong>.
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {pendingOrders.map((ord, idx) => {
                        const ch = CHANNEL_META[ord.source_channel] || CHANNEL_META.manual;
                        return (
                          <li key={ord.id}>
                            <article
                              className={`rounded-xl border p-3.5 ${
                                idx === 0
                                  ? 'border-blue-300 bg-[var(--color-primary-soft)]/35'
                                  : 'border-[var(--color-border)] bg-[var(--color-surface)]'
                              }`}
                            >
                              <header className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {idx === 0 && (
                                    <span className="rounded-md bg-[var(--color-primary)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                                      1º da Fila
                                    </span>
                                  )}
                                  <span
                                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${ch.classes}`}
                                  >
                                    {ch.label}
                                  </span>
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-text)]">
                                    <Store className="h-3 w-3 text-[var(--color-text-muted)]" aria-hidden="true" />
                                    {ord.brand_name}
                                  </span>
                                </div>
                                <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
                                  {formatMinutesAgo(ord.created_at)}
                                </span>
                              </header>

                              <h3 className="mt-2 text-sm font-bold text-[var(--color-text-strong)]">
                                {ord.customer_name}{' '}
                                <span className="font-mono text-xs font-normal text-[var(--color-text-muted)]">
                                  {ord.external_order_id}
                                </span>
                              </h3>
                              <p className="text-xs text-[var(--color-text-muted)]">
                                {ord.destination_address}
                              </p>

                              <div className="mt-2 flex items-center justify-between rounded-lg bg-[var(--color-surface-subtle)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--color-text-muted)]">
                                <span>Distância est.: ~{Number(ord.estimated_km).toFixed(1)} km</span>
                                <strong className="text-[var(--color-success)]">
                                  Taxa: {formatBRL(Number(ord.total_fee || 0))}
                                </strong>
                              </div>

                              <div className="mt-2.5 flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={!pontaCourier}
                                  onClick={() => handleDispatchPendingToPonta(ord)}
                                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--color-primary)] py-2 text-xs font-semibold text-white transition hover:bg-[var(--color-primary-hover)] disabled:opacity-40"
                                >
                                  <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                                  {pontaCourier
                                    ? `Despachar p/ #1 ${pontaCourier.name.split(' ')[0]}`
                                    : 'Sem motoboy na fila'}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await cancelDelivery(ord.id);
                                    await loadState();
                                  }}
                                  className="rounded-lg border border-red-200 bg-[var(--color-danger-soft)] px-2.5 py-2 text-[11px] font-semibold text-[var(--color-danger)] hover:bg-red-100"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </article>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              ) : rightTab === 'queue' ? (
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
                        Chamar Ponta & Despachar Manual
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
                    Nenhuma entrega em rota agora. Despache um pedido da fila para acompanhar no mapa.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {activeDeliveries.map((del) => {
                      const courier = state.couriers.find(
                        (c) => c.id === del.courier_id
                      );
                      const ch = CHANNEL_META[del.source_channel] || CHANNEL_META.manual;
                      const isSimulating = simulatingIds.includes(del.id);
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
                                <div className="mb-1 flex flex-wrap items-center gap-1.5">
                                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${ch.classes}`}>
                                    {ch.label}
                                  </span>
                                  <span className="text-[11px] font-semibold text-[var(--color-text-muted)]">
                                    {del.brand_name}
                                  </span>
                                </div>
                                <h3 className="truncate text-sm font-bold text-[var(--color-text-strong)]">
                                  {del.customer_name}
                                </h3>
                                <p className="text-xs text-[var(--color-text-muted)]">
                                  {del.destination_address}
                                </p>
                              </div>
                              <span className="shrink-0 rounded-full bg-[var(--color-primary-soft)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--color-primary)]">
                                {del.status === 'called'
                                  ? 'Chamado'
                                  : del.status === 'in_transit'
                                  ? 'Em Rota'
                                  : 'Retornando'}
                              </span>
                            </header>

                            <p className="mt-2.5 flex flex-wrap items-center justify-between gap-1 rounded-lg bg-[var(--color-surface-subtle)] px-3 py-2 text-xs">
                              <span className="text-[var(--color-text)]">
                                🏍️ <strong>{courier?.name || '—'}</strong>
                              </span>
                              <span className="font-mono text-[var(--color-text-muted)]">
                                Ida: <strong>{Number(del.km_outbound).toFixed(2)}km</strong> •{' '}
                                <strong className="text-[var(--color-success)]">
                                  {formatBRL(Number(del.total_fee || 0))}
                                </strong>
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
                                  simCancelledRef.current = true;
                                  setSimulatingIds([]);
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
                    const ch = CHANNEL_META[del.source_channel] || CHANNEL_META.manual;
                    return (
                      <li
                        key={del.id}
                        className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3"
                      >
                        <header className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="mb-1 flex items-center gap-1.5">
                              <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${ch.classes}`}>
                                {ch.label}
                              </span>
                              <span className="truncate text-[10px] text-[var(--color-text-muted)]">
                                {del.brand_name}
                              </span>
                            </div>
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

      {/* MODAL: NOVO PEDIDO / DESPACHO */}
      {showDispatchModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispatch-title"
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xl">
            <header className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
              <h2 id="dispatch-title" className="text-base font-bold text-[var(--color-text-strong)]">
                Novo Pedido & Despacho
              </h2>
              <button
                type="button"
                aria-label="Fechar modal"
                onClick={() => setShowDispatchModal(false)}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>

            <form onSubmit={handleDispatchSubmit} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="disp-channel" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                    Canal de Origem
                  </label>
                  <select
                    id="disp-channel"
                    value={dispatchChannel}
                    onChange={(e) => setDispatchChannel(e.target.value as OrderSourceChannel)}
                    className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                  >
                    <option value="manual">Manual / Balcão</option>
                    <option value="ifood">iFood</option>
                    <option value="anota_ai">Anota AI</option>
                    <option value="99food">99Food</option>
                    <option value="saipos">Saipos</option>
                    <option value="whatsapp">WhatsApp</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="disp-brand" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                    Marca / CNPJ (Dark Kitchen)
                  </label>
                  <select
                    id="disp-brand"
                    value={dispatchBrand}
                    onChange={(e) => setDispatchBrand(e.target.value)}
                    className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                  >
                    {state.settings.brands.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="disp-courier" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                  Motoboy (deixe vazio para enviar à Fila de Pedidos)
                </label>
                <select
                  id="disp-courier"
                  value={dispatchCourierId}
                  onChange={(e) => setDispatchCourierId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2.5 text-sm text-[var(--color-text-strong)]"
                >
                  <option value="">Enviar para Fila de Pedidos (aguardar motoboy)</option>
                  {state.couriers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({STATUS_BADGE[c.status]?.label || c.status})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="disp-customer" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                    Nome do Cliente *
                  </label>
                  <input
                    id="disp-customer"
                    type="text"
                    required
                    placeholder="Ex.: João Pedro"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                  />
                </div>
                <div>
                  <label htmlFor="disp-phone" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                    WhatsApp do Cliente
                  </label>
                  <input
                    id="disp-phone"
                    type="tel"
                    placeholder="51999998888"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="disp-address" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                  Endereço de Entrega (Busca real no mapa) *
                </label>
                <div className="flex gap-2">
                  <input
                    id="disp-address"
                    type="text"
                    required
                    placeholder="Rua, número, bairro, cidade"
                    value={destAddress}
                    onChange={(e) => {
                      setDestAddress(e.target.value);
                      setRoutePreview(null);
                    }}
                    className="flex-1 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                  />
                  <button
                    type="button"
                    onClick={handleSearchDestAddress}
                    disabled={searchingAddress}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-[var(--color-primary-soft)] px-3 py-2 text-xs font-semibold text-[var(--color-primary)] hover:bg-blue-100 disabled:opacity-50"
                  >
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    {searchingAddress ? '...' : 'Buscar'}
                  </button>
                </div>

                {addressSuggestions.length > 0 && (
                  <ul className="mt-1.5 max-h-36 divide-y divide-[var(--color-surface-subtle)] overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
                    {addressSuggestions.map((s, idx) => (
                      <li key={idx}>
                        <button
                          type="button"
                          onClick={() => handleSelectDestSuggestion(s)}
                          className="block w-full px-3 py-2 text-left text-xs text-[var(--color-text)] hover:bg-[var(--color-primary-soft)]"
                        >
                          📍 {s.display_name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {routePreview && (
                  <p className="mt-1.5 font-mono text-[11px] font-semibold text-[var(--color-success)]">
                    ✓ Rota real: {routePreview.distanceKm} km (~{routePreview.durationMinutes} min)
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="disp-notes" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                  Observações (opcional)
                </label>
                <input
                  id="disp-notes"
                  type="text"
                  placeholder="Ex.: Troco para R$ 100 / Interfone 34"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDispatchModal(false)}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-muted)] hover:bg-[var(--color-surface-subtle)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--color-primary)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
                >
                  {dispatchCourierId ? 'Tocar Alerta & Despachar' : 'Colocar na Fila de Pedidos'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: FECHAMENTO FINANCEIRO COM FILTRO DE PERÍODO, CSV E WHATSAPP */}
      {showFinanceModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="finance-title"
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xl">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
              <div>
                <h2 id="finance-title" className="text-base font-bold text-[var(--color-text-strong)]">
                  Relatório & Fechamento por Motoboy
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Modelo ativo:{' '}
                  <strong className="text-[var(--color-primary)]">
                    {state.settings.pricing_mode === 'tiers'
                      ? 'Tabela por Faixas de KM'
                      : `${formatBRL(state.settings.rate_per_km)}/km (mín. ${formatBRL(state.settings.min_fee)})`}
                  </strong>{' '}
                  • {state.settings.billing_mode === 'round_trip' ? 'Ida e Volta' : 'Somente Ida'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar relatório"
                onClick={() => setShowFinanceModal(false)}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <nav aria-label="Filtrar período" className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['today', 'Hoje'],
                    ['yesterday', 'Ontem'],
                    ['7d', 'Últimos 7 dias'],
                    ['all', 'Tudo'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={financePeriod === key}
                    onClick={() => setFinancePeriod(key)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      financePeriod === key
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                        : 'border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Exportar CSV
              </button>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
                    <th className="py-2">Motoboy</th>
                    <th className="py-2 text-center">Entregas</th>
                    <th className="py-2 text-right">KM Ida</th>
                    <th className="py-2 text-right">KM Volta</th>
                    <th className="py-2 text-right">A Pagar</th>
                    <th className="py-2 text-right">Resumo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-surface-subtle)]">
                  {financeByCourier.map((row) => (
                    <tr key={row.courier.id}>
                      <td className="py-2.5 font-semibold text-[var(--color-text-strong)]">
                        {row.courier.name}
                      </td>
                      <td className="py-2.5 text-center font-mono text-[var(--color-text-muted)]">
                        {row.deliveriesCount}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[var(--color-primary)]">
                        {row.kmOut.toFixed(2)} km
                      </td>
                      <td className="py-2.5 text-right font-mono text-[var(--color-return)]">
                        {row.kmRet.toFixed(2)} km
                      </td>
                      <td className="py-2.5 text-right font-mono font-bold text-[var(--color-success)]">
                        {formatBRL(row.fee)}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleSendCourierSummaryWhatsApp(row)}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-[var(--color-success-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--color-success)] hover:bg-emerald-100"
                        >
                          <MessageCircle className="h-3 w-3" aria-hidden="true" />
                          WhatsApp
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <footer className="mt-4 flex items-center justify-between border-t border-[var(--color-border)] pt-3">
              <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span>Total no período selecionado:</span>
              </div>
              <span className="font-mono text-lg font-extrabold text-[var(--color-success)]">
                {formatBRL(financeGrandTotal)}
              </span>
            </footer>
          </div>
        </div>
      )}

      {/* MODAL: NOVO MOTOBOY */}
      {showNewCourierModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="courier-modal-title"
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xl">
            <header className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
              <h2 id="courier-modal-title" className="text-base font-bold text-[var(--color-text-strong)]">
                Cadastrar Motoboy
              </h2>
              <button
                type="button"
                aria-label="Fechar modal"
                onClick={() => setShowNewCourierModal(false)}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>
            <form onSubmit={handleAddCourier} className="mt-4 space-y-3">
              <div>
                <label htmlFor="nc-name" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                  Nome Completo *
                </label>
                <input
                  id="nc-name"
                  type="text"
                  required
                  value={newCourierName}
                  onChange={(e) => setNewCourierName(e.target.value)}
                  placeholder="Ex.: Marcos Vinicius"
                  className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="nc-phone" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                    WhatsApp
                  </label>
                  <input
                    id="nc-phone"
                    type="tel"
                    value={newCourierPhone}
                    onChange={(e) => setNewCourierPhone(e.target.value)}
                    placeholder="51999990000"
                    className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                  />
                </div>
                <div>
                  <label htmlFor="nc-plate" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                    Placa
                  </label>
                  <input
                    id="nc-plate"
                    type="text"
                    value={newCourierPlate}
                    onChange={(e) => setNewCourierPlate(e.target.value)}
                    placeholder="ABC-1D23"
                    className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="nc-pin" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                  PIN de Acesso Rápido (App Motoboy)
                </label>
                <input
                  id="nc-pin"
                  type="text"
                  maxLength={6}
                  value={newCourierPin}
                  onChange={(e) => setNewCourierPin(e.target.value)}
                  className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 font-mono text-sm text-[var(--color-text-strong)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewCourierModal(false)}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-muted)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--color-primary)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
                >
                  Salvar Motoboy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIGURAÇÕES 100% VARIÁVEIS (FAIXAS DE KM + MARCAS + API) */}
      {showSettingsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-title"
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xl">
            <header className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
              <h2 id="settings-title" className="text-base font-bold text-[var(--color-text-strong)]">
                Configurações da Operação, Tabela de Preços & Marcas
              </h2>
              <button
                type="button"
                aria-label="Fechar configurações"
                onClick={() => setShowSettingsModal(false)}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>

            <form onSubmit={handleSaveSettings} className="mt-4 space-y-4">
              {/* LOJA */}
              <fieldset className="space-y-3 rounded-xl border border-[var(--color-border)] p-3.5">
                <legend className="px-1 text-xs font-bold text-[var(--color-text-strong)]">
                  Dados da Cozinha / Base
                </legend>
                <div>
                  <label htmlFor="cfg-name" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                    Nome da Operação / Dark Kitchen
                  </label>
                  <input
                    id="cfg-name"
                    type="text"
                    value={cfgStoreName}
                    onChange={(e) => setCfgStoreName(e.target.value)}
                    className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-address" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                    Endereço Real da Base (centraliza o mapa)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="cfg-address"
                      type="text"
                      value={cfgStoreAddress}
                      onChange={(e) => setCfgStoreAddress(e.target.value)}
                      placeholder="Rua, número, cidade - UF"
                      className="flex-1 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                    />
                    <button
                      type="button"
                      onClick={handleSearchStoreAddress}
                      disabled={searchingStoreAddress}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-[var(--color-primary-soft)] px-3 py-2 text-xs font-semibold text-[var(--color-primary)] hover:bg-blue-100"
                    >
                      <Search className="h-3.5 w-3.5" aria-hidden="true" />
                      {searchingStoreAddress ? '...' : 'Buscar'}
                    </button>
                  </div>
                  {storeSuggestions.length > 0 && (
                    <ul className="mt-1.5 max-h-32 divide-y divide-[var(--color-surface-subtle)] overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
                      {storeSuggestions.map((s, idx) => (
                        <li key={idx}>
                          <button
                            type="button"
                            onClick={() => {
                              setCfgStoreAddress(s.display_name);
                              setCfgStoreLat(s.lat);
                              setCfgStoreLng(s.lng);
                              setStoreSuggestions([]);
                            }}
                            className="block w-full px-3 py-2 text-left text-xs text-[var(--color-text)] hover:bg-[var(--color-primary-soft)]"
                          >
                            🏪 {s.display_name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </fieldset>

              {/* TABELA DE PREÇOS VARIÁVEL */}
              <fieldset className="space-y-3 rounded-xl border border-[var(--color-border)] p-3.5">
                <legend className="px-1 text-xs font-bold text-[var(--color-text-strong)]">
                  Tabela de Pagamento do Motoboy
                </legend>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="cfg-pmode" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                      Modelo de Preço
                    </label>
                    <select
                      id="cfg-pmode"
                      value={cfgPricingMode}
                      onChange={(e) => setCfgPricingMode(e.target.value as PricingMode)}
                      className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                    >
                      <option value="tiers">Tabela por Faixas de KM</option>
                      <option value="per_km">Valor Fixo por KM</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cfg-bmode" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                      Medição da Distância
                    </label>
                    <select
                      id="cfg-bmode"
                      value={cfgBillingMode}
                      onChange={(e) => setCfgBillingMode(e.target.value as BillingMode)}
                      className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text-strong)]"
                    >
                      <option value="outbound_only">Somente Ida</option>
                      <option value="round_trip">Ida e Volta</option>
                    </select>
                  </div>
                </div>

                {cfgPricingMode === 'tiers' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--color-text-muted)]">
                        Faixas configuráveis (KM máximo → Valor em R$)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCfgPriceTiers((prev) => [
                            ...prev,
                            { max_km: 10, price: 14 },
                          ])
                        }
                        className="rounded-md border border-blue-200 bg-[var(--color-primary-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--color-primary)]"
                      >
                        + Faixa
                      </button>
                    </div>
                    {cfgPriceTiers.map((tier, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="text-xs text-[var(--color-text-muted)]">Até</span>
                        <input
                          type="number"
                          step="0.5"
                          aria-label={`KM máximo da faixa ${idx + 1}`}
                          value={tier.max_km}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setCfgPriceTiers((prev) =>
                              prev.map((t, i) => (i === idx ? { ...t, max_km: val } : t))
                            );
                          }}
                          className="w-24 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--color-text-strong)]"
                        />
                        <span className="text-xs text-[var(--color-text-muted)]">km = R$</span>
                        <input
                          type="number"
                          step="0.50"
                          aria-label={`Valor em reais da faixa ${idx + 1}`}
                          value={tier.price}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setCfgPriceTiers((prev) =>
                              prev.map((t, i) => (i === idx ? { ...t, price: val } : t))
                            );
                          }}
                          className="w-24 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--color-text-strong)]"
                        />
                        {cfgPriceTiers.length > 1 && (
                          <button
                            type="button"
                            aria-label="Remover faixa"
                            onClick={() =>
                              setCfgPriceTiers((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded-md p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="cfg-rate" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                        Valor por KM (R$)
                      </label>
                      <input
                        id="cfg-rate"
                        type="number"
                        step="0.10"
                        value={cfgRatePerKm}
                        onChange={(e) => setCfgRatePerKm(e.target.value)}
                        className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 font-mono text-sm text-[var(--color-text-strong)]"
                      />
                    </div>
                    <div>
                      <label htmlFor="cfg-min" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                        Taxa Mínima (R$)
                      </label>
                      <input
                        id="cfg-min"
                        type="number"
                        step="0.50"
                        value={cfgMinFee}
                        onChange={(e) => setCfgMinFee(e.target.value)}
                        className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 font-mono text-sm text-[var(--color-text-strong)]"
                      />
                    </div>
                  </div>
                )}
              </fieldset>

              {/* MARCAS / CNPJS DA DARK KITCHEN */}
              <fieldset className="space-y-2.5 rounded-xl border border-[var(--color-border)] p-3.5">
                <legend className="px-1 text-xs font-bold text-[var(--color-text-strong)]">
                  Marcas / CNPJs da Dark Kitchen
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {cfgBrands.map((b) => (
                    <span
                      key={b}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--color-text)]"
                    >
                      {b}
                      {cfgBrands.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remover marca ${b}`}
                          onClick={() => setCfgBrands((prev) => prev.filter((x) => x !== b))}
                          className="text-[var(--color-text-muted)] hover:text-[var(--color-danger)]"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Nova marca"
                    placeholder="Ex.: Temakeria Express"
                    value={newBrandInput}
                    onChange={(e) => setNewBrandInput(e.target.value)}
                    className="flex-1 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-1.5 text-xs text-[var(--color-text-strong)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = newBrandInput.trim();
                      if (!val || cfgBrands.includes(val)) return;
                      setCfgBrands((prev) => [...prev, val]);
                      setNewBrandInput('');
                    }}
                    className="rounded-lg border border-blue-200 bg-[var(--color-primary-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-primary)]"
                  >
                    + Marca
                  </button>
                </div>
              </fieldset>

              {/* INTEGRAÇÕES API & WEBHOOK */}
              <fieldset className="space-y-2 rounded-xl border border-[var(--color-border)] p-3.5">
                <legend className="px-1 text-xs font-bold text-[var(--color-text-strong)]">
                  Integrações Externas (API & Webhook)
                </legend>
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  Endpoint para receber pedidos (iFood / Anota AI / Saipos / n8n):
                </p>
                <code className="block rounded-lg bg-[var(--color-surface-subtle)] px-3 py-2 font-mono text-[11px] text-[var(--color-primary)]">
                  POST {typeof window !== 'undefined' ? window.location.origin : ''}/api/orders
                </code>
                <div>
                  <label htmlFor="cfg-webhook" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                    Webhook de Saída (notifica o canal ao despachar/entregar)
                  </label>
                  <input
                    id="cfg-webhook"
                    type="url"
                    placeholder="https://seu-n8n-ou-sistema.com/webhook/despacho"
                    value={cfgWebhookUrl}
                    onChange={(e) => setCfgWebhookUrl(e.target.value)}
                    className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 font-mono text-xs text-[var(--color-text-strong)]"
                  />
                </div>
              </fieldset>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-text-muted)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--color-primary)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
                >
                  Salvar Configurações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: INTEGRAÇÕES NATIVAS (SAIPOS OPEN DELIVERY, IFOOD, ANOTA AI) */}
      {showIntegrationsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="integrations-title"
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xl">
            <header className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
              <div>
                <h2 id="integrations-title" className="text-base font-bold text-[var(--color-text-strong)]">
                  Conectores Nativos (Zero Terceiros)
                </h2>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Saipos (Open Delivery), iFood Developer e Anota AI v2 direto no seu servidor
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar integrações"
                onClick={() => setShowIntegrationsModal(false)}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>

            <div className="mt-4 space-y-4">
              {/* Endpoints Oficiais Prontos */}
              <section className="space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5">
                <h3 className="text-xs font-bold text-[var(--color-text-strong)]">
                  Webhooks Nativos do Seu Sistema (copie e cole nos portais oficiais)
                </h3>
                <div className="space-y-1.5 font-mono text-[11px]">
                  <p className="rounded-lg bg-[var(--color-surface)] px-2.5 py-1.5 border border-[var(--color-border)]">
                    <strong className="text-[var(--color-return)]">Saipos / Open Delivery:</strong>{' '}
                    {typeof window !== 'undefined' ? window.location.origin : ''}/api/integrations/saipos/webhook
                  </p>
                  <p className="rounded-lg bg-[var(--color-surface)] px-2.5 py-1.5 border border-[var(--color-border)]">
                    <strong className="text-[var(--color-primary)]">Anota AI v2:</strong>{' '}
                    {typeof window !== 'undefined' ? window.location.origin : ''}/api/integrations/anota-ai/webhook
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleTestSaiposWebhook}
                    className="rounded-lg border border-purple-200 bg-purple-50 px-3 py-1.5 text-xs font-semibold text-[var(--color-return)] hover:bg-purple-100"
                  >
                    Testar Webhook Saipos (Open Delivery) Agora
                  </button>
                  <button
                    type="button"
                    onClick={handleSyncIfoodNow}
                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    Rodar Polling iFood Agora
                  </button>
                </div>
                {intFeedback && (
                  <p role="status" className="text-xs font-semibold text-[var(--color-success)]">
                    {intFeedback}
                  </p>
                )}
              </section>

              {/* Cadastrar Nova Credencial por Marca/CNPJ */}
              <form
                onSubmit={handleSaveIntegration}
                className="space-y-3 rounded-xl border border-[var(--color-border)] p-3.5"
              >
                <h3 className="text-xs font-bold text-[var(--color-text-strong)]">
                  Conectar Credenciais Oficiais por Marca / CNPJ
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="int-provider" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                      Plataforma
                    </label>
                    <select
                      id="int-provider"
                      value={intProvider}
                      onChange={(e) => setIntProvider(e.target.value as IntegrationProvider)}
                      className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-xs text-[var(--color-text-strong)]"
                    >
                      <option value="saipos_opendelivery">Saipos (Open Delivery)</option>
                      <option value="ifood">iFood Developer</option>
                      <option value="anota_ai">Anota AI (v2)</option>
                      <option value="99food">99Food</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="int-brand" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                      Marca / CNPJ
                    </label>
                    <select
                      id="int-brand"
                      value={intBrand}
                      onChange={(e) => setIntBrand(e.target.value)}
                      className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-xs text-[var(--color-text-strong)]"
                    >
                      {state.settings.brands.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="int-cid" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                      Client ID
                    </label>
                    <input
                      id="int-cid"
                      type="text"
                      placeholder="OAuth Client ID"
                      value={intClientId}
                      onChange={(e) => setIntClientId(e.target.value)}
                      className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 font-mono text-xs text-[var(--color-text-strong)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="int-csec" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                      Client Secret
                    </label>
                    <input
                      id="int-csec"
                      type="password"
                      placeholder="OAuth Client Secret"
                      value={intClientSecret}
                      onChange={(e) => setIntClientSecret(e.target.value)}
                      className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 font-mono text-xs text-[var(--color-text-strong)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="int-mid" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                      Merchant ID / x-page-id
                    </label>
                    <input
                      id="int-mid"
                      type="text"
                      placeholder="ID da loja no canal"
                      value={intMerchantId}
                      onChange={(e) => setIntMerchantId(e.target.value)}
                      className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 font-mono text-xs text-[var(--color-text-strong)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="int-cb" className="mb-1 block text-xs font-semibold text-[var(--color-text-muted)]">
                      Callback URL (Open Delivery / Saipos)
                    </label>
                    <input
                      id="int-cb"
                      type="url"
                      placeholder="https://..."
                      value={intCallbackUrl}
                      onChange={(e) => setIntCallbackUrl(e.target.value)}
                      className="w-full rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 font-mono text-xs text-[var(--color-text-strong)]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="rounded-lg bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
                >
                  Salvar Conector
                </button>
              </form>

              {/* Lista de Conectores Salvos */}
              {integrations.length > 0 && (
                <ul className="space-y-2">
                  {integrations.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-xs"
                    >
                      <div>
                        <strong className="text-[var(--color-text-strong)]">
                          {item.brand_name}
                        </strong>{' '}
                        • <span className="font-mono text-[var(--color-primary)]">{item.provider}</span>
                        {item.merchant_id && (
                          <span className="ml-2 font-mono text-[11px] text-[var(--color-text-muted)]">
                            ID: {item.merchant_id}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label="Remover integração"
                        onClick={async () => {
                          await deleteIntegration(item.id);
                          setIntegrations(await fetchIntegrations());
                        }}
                        className="rounded-md p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
