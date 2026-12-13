import { NextRequest, NextResponse } from 'next/server';
import { getIfoodAccessToken, getServerSupabase } from '@/lib/integrationsServer';

/**
 * Disparo Bidirecional Nativo:
 * Quando o operador despacha ou entrega um pedido no painel,
 * notifica oficialmente o canal de origem (iFood /dispatch ou Saipos Open Delivery callback).
 */
export async function POST(request: NextRequest) {
  const supabase = getServerSupabase();
  if (!supabase) {
    return NextResponse.json({ ok: false, reason: 'Supabase não configurado.' });
  }

  try {
    const body = (await request.json()) as {
      deliveryId: string;
      event: 'DISPATCHED' | 'DELIVERED';
      courierName?: string;
    };

    const { data: del } = await supabase
      .from('deliveries')
      .select('*')
      .eq('id', body.deliveryId)
      .single();

    if (!del) {
      return NextResponse.json({ ok: false, reason: 'Entrega não encontrada.' }, { status: 404 });
    }

    const providerMap: Record<string, string> = {
      ifood: 'ifood',
      saipos: 'saipos_opendelivery',
      anota_ai: 'anota_ai',
      '99food': '99food',
    };
    const provider = providerMap[del.source_channel];
    if (!provider) {
      return NextResponse.json({ ok: true, skipped: 'Canal manual' });
    }

    const { data: integ } = await supabase
      .from('channel_integrations')
      .select('*')
      .eq('provider', provider)
      .eq('enabled', true)
      .limit(1)
      .maybeSingle();

    if (!integ) {
      return NextResponse.json({ ok: true, skipped: 'Sem integração ativa para o canal' });
    }

    // 1. iFood oficial: POST /order/v1.0/orders/{id}/dispatch
    if (provider === 'ifood' && body.event === 'DISPATCHED' && integ.client_id && integ.client_secret) {
      const token = await getIfoodAccessToken(integ);
      const res = await fetch(
        `https://merchant-api.ifood.com.br/order/v1.0/orders/${del.external_order_id}/dispatch`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }
      );
      return NextResponse.json({ ok: res.ok, provider: 'ifood', status: res.status });
    }

    // 2. Saipos / Open Delivery callback oficial
    if (provider === 'saipos_opendelivery' && integ.callback_url) {
      const res = await fetch(integ.callback_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: body.event === 'DISPATCHED' ? 'GOING_TO_ORIGIN' : 'DELIVERED',
          orderId: del.external_order_id,
          trackingUrl: `${request.nextUrl.origin}/rastreio/${del.tracking_token}`,
          courierName: body.courierName || '',
          timestamp: new Date().toISOString(),
        }),
      });
      return NextResponse.json({ ok: res.ok, provider: 'saipos_opendelivery', status: res.status });
    }

    return NextResponse.json({ ok: true, provider, note: 'Evento registrado.' });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Erro no dispatch nativo' },
      { status: 500 }
    );
  }
}
