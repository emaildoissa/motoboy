import { NextRequest, NextResponse } from 'next/server';
import {
  getIfoodAccessToken,
  getServerSupabase,
  ingestExternalOrder,
} from '@/lib/integrationsServer';

/**
 * Conector Nativo: iFood Polling Oficial
 * Executa: OAuth -> GET /events:polling -> GET /orders/{id} -> Fila -> POST /events/acknowledgment
 */
export async function POST(request: NextRequest) {
  const supabase = getServerSupabase();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase não configurado.' }, { status: 503 });
  }

  const { data: integrations } = await supabase
    .from('channel_integrations')
    .select('*')
    .eq('provider', 'ifood')
    .eq('enabled', true);

  if (!integrations || integrations.length === 0) {
    return NextResponse.json({
      synced: 0,
      message: 'Nenhuma integração iFood ativa cadastrada.',
    });
  }

  let totalImported = 0;
  const errors: string[] = [];

  for (const integ of integrations) {
    if (!integ.client_id || !integ.client_secret) continue;
    try {
      const token = await getIfoodAccessToken(integ);
      const pollRes = await fetch(
        'https://merchant-api.ifood.com.br/events/v1.0/events:polling',
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (pollRes.status === 204) {
        await supabase
          .from('channel_integrations')
          .update({ last_sync_at: new Date().toISOString() })
          .eq('id', integ.id);
        continue;
      }

      if (!pollRes.ok) {
        errors.push(`Polling iFood (${integ.brand_name}): HTTP ${pollRes.status}`);
        continue;
      }

      const events = (await pollRes.json()) as Array<{
        id: string;
        code: string;
        orderId: string;
      }>;

      const ackIds: Array<{ id: string }> = [];

      for (const ev of events) {
        ackIds.push({ id: ev.id });
        if (ev.code === 'PLC' || ev.code === 'CFM') {
          const ordRes = await fetch(
            `https://merchant-api.ifood.com.br/order/v1.0/orders/${ev.orderId}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (!ordRes.ok) continue;
          const ord = (await ordRes.json()) as {
            id: string;
            displayId?: string;
            customer?: { name?: string; phone?: { number?: string } };
            delivery?: {
              deliveryAddress?: {
                formattedAddress?: string;
                coordinates?: { latitude?: number; longitude?: number };
              };
            };
          };

          const addr = ord.delivery?.deliveryAddress;
          if (!addr?.formattedAddress) continue;

          const res = await ingestExternalOrder({
            customerName: ord.customer?.name || 'Cliente iFood',
            customerPhone: ord.customer?.phone?.number || '',
            destinationAddress: addr.formattedAddress,
            destLat: addr.coordinates?.latitude,
            destLng: addr.coordinates?.longitude,
            sourceChannel: 'ifood',
            brandName: integ.brand_name,
            externalOrderId: ord.id,
            notes: ord.displayId ? `Pedido iFood #${ord.displayId}` : '',
            originUrl: request.nextUrl.origin,
          });
          if (!res.duplicated) totalImported++;
        }
      }

      if (ackIds.length > 0) {
        await fetch(
          'https://merchant-api.ifood.com.br/events/v1.0/events/acknowledgment',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(ackIds),
          }
        );
      }

      await supabase
        .from('channel_integrations')
        .update({ last_sync_at: new Date().toISOString() })
        .eq('id', integ.id);
    } catch (err) {
      errors.push(
        `${integ.brand_name}: ${err instanceof Error ? err.message : 'erro desconhecido'}`
      );
    }
  }

  return NextResponse.json({ synced: totalImported, errors });
}
