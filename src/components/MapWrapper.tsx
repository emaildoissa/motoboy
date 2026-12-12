'use client';

import dynamic from 'next/dynamic';
import { Courier, Delivery, LocationPoint, StoreSettings } from '@/types';

const LiveMap = dynamic(() => import('./LiveMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-slate-900 text-slate-400 text-sm">
      Carregando mapa ao vivo...
    </div>
  ),
});

interface MapWrapperProps {
  settings: StoreSettings;
  couriers: Courier[];
  deliveries: Delivery[];
  locationPoints: LocationPoint[];
  focusedDeliveryId?: string | null;
  plannedRoutes?: Record<string, Array<{ lat: number; lng: number }>>;
  className?: string;
}

export default function MapWrapper(props: MapWrapperProps) {
  return <LiveMap {...props} />;
}
