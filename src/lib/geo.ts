import { BillingMode, PriceTier, PricingMode } from '@/types';

export const DEFAULT_PRICE_TIERS: PriceTier[] = [
  { max_km: 3, price: 6.0 },
  { max_km: 5, price: 8.0 },
  { max_km: 7, price: 10.0 },
  { max_km: 999, price: 12.0 },
];

export const DEFAULT_BRANDS: string[] = [
  'Pizzaria do Chef',
  'Burger House',
  'Sushi Express',
];

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Calcula a distância em quilômetros entre duas coordenadas (fórmula de Haversine).
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Filtra ruído de GPS: ignora micro-oscilações (< 8 metros) e saltos irreais (> 2 km em um único tick).
 */
export function isValidGpsStep(distanceKm: number): boolean {
  return distanceKm >= 0.008 && distanceKm <= 2.0;
}

/**
 * Calcula o valor a pagar ao motoboy com base na configuração da loja:
 * - Modo 'tiers': usa a tabela progressiva de faixas de KM (ex.: até 3km = R$6, até 5km = R$8...).
 * - Modo 'per_km': usa km × valor_por_km respeitando a taxa mínima.
 */
export function calculateDeliveryFee(
  kmOutbound: number,
  kmReturn: number,
  ratePerKm: number,
  minFee: number,
  billingMode: BillingMode,
  pricingMode: PricingMode = 'per_km',
  priceTiers: PriceTier[] = DEFAULT_PRICE_TIERS,
  fallbackEstimatedKm = 0
): number {
  const measuredKm =
    billingMode === 'round_trip' ? kmOutbound + kmReturn : kmOutbound;
  const billableKm = measuredKm > 0 ? measuredKm : fallbackEstimatedKm;

  if (pricingMode === 'tiers' && priceTiers.length > 0) {
    const sorted = [...priceTiers].sort((a, b) => a.max_km - b.max_km);
    const matched =
      sorted.find((t) => billableKm <= t.max_km) || sorted[sorted.length - 1];
    return Number(Number(matched.price).toFixed(2));
  }

  const raw = billableKm * ratePerKm;
  return Number(Math.max(minFee, raw).toFixed(2));
}

/**
 * Estima tempo de chegada (em minutos) usando velocidade média urbana (~28 km/h)
 * ou OSRM público quando disponível.
 */
export function estimateEtaMinutes(distanceKm: number): number {
  if (distanceKm <= 0.05) return 1;
  const avgSpeedKmH = 28;
  return Math.max(1, Math.ceil((distanceKm / avgSpeedKmH) * 60));
}

/**
 * Gera uma rota interpolada entre origem e destino para o modo Simulador de Demonstração.
 */
export function generateSimulatedRoute(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number,
  steps = 20
): Array<{ lat: number; lng: number }> {
  const points: Array<{ lat: number; lng: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Leve curvatura para parecer uma rua real
    const curve = Math.sin(t * Math.PI) * 0.0012;
    points.push({
      lat: startLat + (endLat - startLat) * t + curve,
      lng: startLng + (endLng - startLng) * t - curve * 0.7,
    });
  }
  return points;
}

/**
 * Gera um token curto e amigável para o link de rastreio do cliente.
 */
export function generateTrackingToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let token = '';
  for (let i = 0; i < 6; i++) {
    token += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return token;
}

/**
 * Formata moeda em Real (BRL).
 */
export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

export interface AddressSuggestion {
  display_name: string;
  lat: number;
  lng: number;
}

/**
 * Busca endereços reais no Brasil usando Nominatim (OpenStreetMap — gratuito, sem API key).
 */
export async function searchAddressNominatim(
  query: string
): Promise<AddressSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=br&limit=5&q=${encodeURIComponent(
      trimmed
    )}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      display_name: string;
      lat: string;
      lon: string;
    }>;
    return data.map((item) => ({
      display_name: item.display_name,
      lat: Number(item.lat),
      lng: Number(item.lon),
    }));
  } catch {
    return [];
  }
}

export interface OsrmRouteResult {
  coordinates: Array<{ lat: number; lng: number }>;
  distanceKm: number;
  durationMinutes: number;
}

/**
 * Calcula rota real seguindo as ruas via OSRM público (gratuito).
 * Em caso de falha, faz fallback automático para rota interpolada + Haversine.
 */
export async function fetchOsrmRoute(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number
): Promise<OsrmRouteResult> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('OSRM unavailable');
    const data = (await res.json()) as {
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: { coordinates: Array<[number, number]> };
      }>;
    };
    const route = data.routes?.[0];
    if (!route) throw new Error('No route found');

    const coordinates = route.geometry.coordinates.map(([lng, lat]) => ({
      lat,
      lng,
    }));
    return {
      coordinates,
      distanceKm: Number((route.distance / 1000).toFixed(2)),
      durationMinutes: Math.max(1, Math.ceil(route.duration / 60)),
    };
  } catch {
    const dist = haversineKm(startLat, startLng, endLat, endLng);
    return {
      coordinates: generateSimulatedRoute(startLat, startLng, endLat, endLng, 16),
      distanceKm: Number(dist.toFixed(2)),
      durationMinutes: estimateEtaMinutes(dist),
    };
  }
}
