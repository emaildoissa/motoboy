'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Courier, Delivery, LocationPoint, StoreSettings } from '@/types';

interface LiveMapProps {
  settings: StoreSettings;
  couriers: Courier[];
  deliveries: Delivery[];
  locationPoints: LocationPoint[];
  focusedDeliveryId?: string | null;
  plannedRoutes?: Record<string, Array<{ lat: number; lng: number }>>;
  className?: string;
}

const STATUS_COLOR: Record<string, string> = {
  in_queue: '#10b981', // emerald
  called: '#f59e0b', // amber
  delivering: '#3b82f6', // blue
  returning: '#a855f7', // purple
  offline: '#64748b', // slate
};

export default function LiveMap({
  settings,
  couriers,
  deliveries,
  locationPoints,
  focusedDeliveryId,
  plannedRoutes,
  className = 'h-full w-full',
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  // Inicializa o mapa uma única vez
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [settings.store_lat, settings.store_lng],
      zoom: 14,
      zoomControl: true,
    });

    // Tiles gratuitos Esri World Street Map (sem API key e sem bloqueio em vercel.app)
    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
      }
    ).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Centraliza o mapa quando o endereço da loja é atualizado nas configurações
  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.setView([settings.store_lat, settings.store_lng], mapRef.current.getZoom(), {
      animate: true,
    });
  }, [settings.store_lat, settings.store_lng]);

  // Atualiza marcadores e trajetos em tempo real
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // 1. Pin da Loja
    const storeIcon = L.divIcon({
      className: 'custom-store-pin',
      html: `<div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:12px;background:#0f172a;border:2px solid #f59e0b;color:#f59e0b;font-weight:800;font-size:15px;box-shadow:0 8px 20px rgba(0,0,0,0.35);">🏪</div>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });
    L.marker([settings.store_lat, settings.store_lng], { icon: storeIcon })
      .bindPopup(
        `<strong>${settings.store_name}</strong><br/><span style="font-size:12px;color:#475569;">${settings.store_address}</span>`
      )
      .addTo(group);

    // 2. Destinos das entregas ativas + trajetos
    const activeDeliveries = deliveries.filter((d) =>
      ['called', 'in_transit', 'returning'].includes(d.status)
    );

    activeDeliveries.forEach((del) => {
      const isFocused = focusedDeliveryId === del.id;
      const destIcon = L.divIcon({
        className: 'custom-dest-pin',
        html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#ef4444;border:2px solid #ffffff;color:#ffffff;font-size:13px;box-shadow:0 4px 12px rgba(239,68,68,0.45);">📍</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      L.marker([del.dest_lat, del.dest_lng], { icon: destIcon })
        .bindPopup(
          `<strong>${del.customer_name}</strong><br/><span style="font-size:12px;">${del.destination_address}</span>`
        )
        .addTo(group);

      // Linha de trajeto percorrido
      const pts = locationPoints.filter((p) => p.delivery_id === del.id);
      if (pts.length > 1) {
        const outboundCoords = pts
          .filter((p) => p.phase === 'outbound')
          .map((p) => [p.lat, p.lng] as [number, number]);
        const returnCoords = pts
          .filter((p) => p.phase === 'return')
          .map((p) => [p.lat, p.lng] as [number, number]);

        if (outboundCoords.length > 1) {
          L.polyline(outboundCoords, {
            color: '#3b82f6',
            weight: isFocused ? 5 : 3.5,
            opacity: 0.9,
          }).addTo(group);
        }
        if (returnCoords.length > 1) {
          L.polyline(returnCoords, {
            color: '#a855f7',
            weight: isFocused ? 5 : 3.5,
            dashArray: '6, 6',
            opacity: 0.85,
          }).addTo(group);
        }
      } else if (plannedRoutes?.[del.id]?.length) {
        // Rota real pelas ruas (OSRM)
        L.polyline(
          plannedRoutes[del.id].map((p) => [p.lat, p.lng] as [number, number]),
          {
            color: '#38bdf8',
            weight: isFocused ? 4 : 3,
            dashArray: '6, 8',
            opacity: 0.75,
          }
        ).addTo(group);
      } else {
        // Linha guia tracejada loja -> destino
        L.polyline(
          [
            [settings.store_lat, settings.store_lng],
            [del.dest_lat, del.dest_lng],
          ],
          {
            color: '#94a3b8',
            weight: 2,
            dashArray: '5, 8',
            opacity: 0.6,
          }
        ).addTo(group);
      }
    });

    // 3. Marcadores dos Motoboys
    couriers.forEach((c) => {
      if (c.status === 'offline' || c.current_lat == null || c.current_lng == null) {
        return;
      }

      const color = STATUS_COLOR[c.status] || '#3b82f6';
      const firstName = c.name.split(' ')[0];
      const pulse =
        c.status === 'delivering' || c.status === 'called'
          ? `box-shadow:0 0 0 6px ${color}33, 0 6px 14px rgba(0,0,0,0.35);`
          : `box-shadow:0 6px 14px rgba(0,0,0,0.35);`;

      const motoIcon = L.divIcon({
        className: 'custom-moto-pin',
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
            <div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:9999px;background:${color};border:2.5px solid #ffffff;color:#fff;font-size:16px;${pulse}">
              🏍️
            </div>
            <span style="margin-top:3px;padding:1px 7px;border-radius:9999px;background:#0f172a;color:#f8fafc;font-size:11px;font-weight:700;white-space:nowrap;border:1px solid ${color};">
              ${firstName}
            </span>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      L.marker([c.current_lat, c.current_lng], { icon: motoIcon })
        .bindPopup(
          `<strong>${c.name}</strong><br/>Placa: ${c.plate || '—'}<br/>Status: <b>${c.status}</b>`
        )
        .addTo(group);
    });
  }, [settings, couriers, deliveries, locationPoints, focusedDeliveryId, plannedRoutes]);

  return <div ref={containerRef} className={className} />;
}
