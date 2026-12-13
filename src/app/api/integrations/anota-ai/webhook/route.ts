import { NextRequest, NextResponse } from 'next/server';
import { ingestExternalOrder } from '@/lib/integrationsServer';

/**
 * Conector Nativo: Anota AI (API v2 Webhook)
 * Recebe o JSON oficial de novos pedidos da Anota AI e coloca na fila FIFO.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      _id?: string;
      shortReference?: string;
      merchant?: { name?: string };
      pageName?: string;
      customer?: { name?: string; phone?: string };
      deliveryAddress?: {
        formattedAddress?: string;
        streetName?: string;
        streetNumber?: string;
        neighborhood?: string;
        city?: string;
        complement?: string;
        reference?: string;
        coordinates?: { latitude?: number; longitude?: number };
      };
      observation?: string;
    };

    const addr = body.deliveryAddress;
    const formattedAddress =
      addr?.formattedAddress ||
      [addr?.streetName, addr?.streetNumber, addr?.neighborhood, addr?.city]
        .filter(Boolean)
        .join(', ');

    if (!formattedAddress) {
      return NextResponse.json(
        { error: 'Pedido sem deliveryAddress (ex.: retirada no balcão ignorada).' },
        { status: 200 }
      );
    }

    const notes = [addr?.complement, addr?.reference, body.observation]
      .filter(Boolean)
      .join(' • ');

    const result = await ingestExternalOrder({
      customerName: body.customer?.name || 'Cliente Anota AI',
      customerPhone: body.customer?.phone || '',
      destinationAddress: formattedAddress,
      destLat: addr?.coordinates?.latitude,
      destLng: addr?.coordinates?.longitude,
      sourceChannel: 'anota_ai',
      brandName: body.merchant?.name || body.pageName || 'Anota AI',
      externalOrderId: body.shortReference
        ? `#AA-${body.shortReference}`
        : body._id,
      notes,
      originUrl: request.nextUrl.origin,
    });

    return NextResponse.json(
      {
        ok: true,
        deliveryId: result.order.id,
        trackingUrl: `${request.nextUrl.origin}/rastreio/${result.order.tracking_token}`,
        duplicated: result.duplicated,
      },
      { status: result.duplicated ? 200 : 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao processar webhook Anota AI.' },
      { status: 500 }
    );
  }
}
