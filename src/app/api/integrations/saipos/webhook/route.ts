import { NextRequest, NextResponse } from 'next/server';
import { ingestExternalOrder } from '@/lib/integrationsServer';

/**
 * Conector Nativo: Saipos / Open Delivery (Abrasel)
 * Recebe solicitações de entrega no padrão Open Delivery (saipos-api-logistica.readme.io)
 * e joga direto na fila de despacho do painel.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      orderId?: string;
      orderDisplayId?: string;
      merchant?: { name?: string };
      brand_name?: string;
      customer?: { name?: string; phone?: { number?: string } | string };
      deliveryAddress?: {
        formattedAddress?: string;
        streetName?: string;
        streetNumber?: string;
        neighborhood?: string;
        city?: string;
        coordinates?: { latitude?: number; longitude?: number };
      };
      // Compatibilidade simplificada para testes manuais
      customer_name?: string;
      destination_address?: string;
      notes?: string;
    };

    const addr = body.deliveryAddress;
    const formattedAddress =
      addr?.formattedAddress ||
      [addr?.streetName, addr?.streetNumber, addr?.neighborhood, addr?.city]
        .filter(Boolean)
        .join(', ') ||
      body.destination_address ||
      '';

    const customerName =
      body.customer?.name || body.customer_name || 'Cliente Saipos';

    if (!formattedAddress) {
      return NextResponse.json(
        { error: 'Endereço de entrega (deliveryAddress) ausente no payload Open Delivery.' },
        { status: 400 }
      );
    }

    const phone =
      typeof body.customer?.phone === 'string'
        ? body.customer.phone
        : body.customer?.phone?.number || '';

    const result = await ingestExternalOrder({
      customerName,
      customerPhone: phone,
      destinationAddress: formattedAddress,
      destLat: addr?.coordinates?.latitude,
      destLng: addr?.coordinates?.longitude,
      sourceChannel: 'saipos',
      brandName: body.merchant?.name || body.brand_name || 'Saipos / Open Delivery',
      externalOrderId: body.orderId || body.orderDisplayId || undefined,
      notes: body.notes || '',
      originUrl: request.nextUrl.origin,
    });

    return NextResponse.json(
      {
        status: 'ACCEPTED',
        deliveryId: result.order.id,
        trackingUrl: `${request.nextUrl.origin}/rastreio/${result.order.tracking_token}`,
        duplicated: result.duplicated,
      },
      { status: result.duplicated ? 200 : 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao processar webhook Saipos/Open Delivery.' },
      { status: 500 }
    );
  }
}
