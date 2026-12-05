import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Printer,
  RefreshCw,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { formatBRL } from '../data/catalog';
import type { OrderRecord } from '../types/store';

interface AdminOrderLabelModalProps {
  order: OrderRecord;
  adminToken: string;
  onClose: () => void;
  onOrderUpdated: (updated: OrderRecord) => void;
  onFlash: (msg: string) => void;
}

const COMMON_SERVICES = [
  { id: 1, label: 'Correios PAC (ID 1)' },
  { id: 2, label: 'Correios SEDEX (ID 2)' },
  { id: 17, label: 'Correios Mini Envios (ID 17)' },
  { id: 3, label: 'Jadlog .Package (ID 3)' },
  { id: 4, label: 'Jadlog .Com (ID 4)' },
  { id: 27, label: 'Jadlog .Package Centralizado (ID 27)' },
  { id: 31, label: 'Loggi Express (ID 31)' },
];

export function AdminOrderLabelModal({
  order,
  adminToken,
  onClose,
  onOrderUpdated,
  onFlash,
}: AdminOrderLabelModalProps) {
  const [serviceId, setServiceId] = useState<number>(
    order.melhorEnvio?.serviceId || order.shippingServiceId || 1
  );
  const [invoiceKey, setInvoiceKey] = useState(order.melhorEnvio?.invoiceKey || '');
  const [loading, setLoading] = useState<'generate' | 'sync' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shipment = order.melhorEnvio;

  async function handleGenerateLabel(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading('generate');
    try {
      const resp = await fetch(
        `/api/admin/orders/${encodeURIComponent(order.orderNsu)}/melhor-envio/label`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            serviceId,
            invoiceKey: invoiceKey.replace(/\D/g, ''),
          }),
        }
      );
      const data = await resp.json();
      if (data.order) {
        onOrderUpdated(data.order);
      }
      if (!resp.ok) {
        setError(data.error || 'Não foi possível gerar a etiqueta no Melhor Envio.');
        return;
      }
      onFlash(`Etiqueta Melhor Envio gerada para o pedido ${order.orderNsu}!`);
    } catch {
      setError('Erro de conexão ao gerar etiqueta no Melhor Envio.');
    } finally {
      setLoading(null);
    }
  }

  async function handleSyncLabel() {
    setError(null);
    setLoading('sync');
    try {
      const resp = await fetch(
        `/api/admin/orders/${encodeURIComponent(order.orderNsu)}/melhor-envio/sync`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Falha ao atualizar status da etiqueta.');
        return;
      }
      if (data.order) {
        onOrderUpdated(data.order);
        onFlash('Status e rastreio da etiqueta atualizados.');
      }
    } catch {
      setError('Falha de rede ao consultar rastreio.');
    } finally {
      setLoading(null);
    }
  }

  async function handleCancelLabel() {
    setError(null);
    setLoading('cancel');
    try {
      const resp = await fetch(
        `/api/admin/orders/${encodeURIComponent(order.orderNsu)}/melhor-envio/cancel`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Não foi possível cancelar a etiqueta.');
        return;
      }
      if (data.order) {
        onOrderUpdated(data.order);
        onFlash('Etiqueta cancelada no Melhor Envio.');
      }
    } catch {
      setError('Falha de rede ao cancelar etiqueta.');
    } finally {
      setLoading(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="label-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-xl rounded-xl border border-[#E6E3DD] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E6E3DD] px-6 py-4">
          <div>
            <p className="text-[11px] font-semibold text-[#8C6D32]">
              Melhor Envio · Etiqueta Direta
            </p>
            <h2
              id="label-modal-title"
              className="font-mono text-base font-bold text-[#111113]"
            >
              Pedido {order.orderNsu}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F2F0EC] hover:text-[#111113]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-6 text-xs">
          {/* Recipient Summary */}
          <div className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-4 space-y-1">
            <p className="font-semibold text-[#111113]">{order.customerName}</p>
            <p className="text-[#52525B]">
              {order.address.street}, {order.address.number}
              {order.address.complement ? ` — ${order.address.complement}` : ''} ·{' '}
              {order.address.neighborhood}
            </p>
            <p className="text-[#52525B] font-mono tabular-nums">
              CEP {order.address.cep} · {order.address.city}/{order.address.state} · CPF/CNPJ{' '}
              {order.customerDocument}
            </p>
            <p className="pt-1 text-[11px] text-[#71717A]">
              Frete escolhido no checkout:{' '}
              <strong className="text-[#111113]">
                {order.shippingServiceName || order.shippingMethod}
              </strong>{' '}
              ({formatBRL(order.shippingCents)})
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#B91C1C]"
            >
              {error}
            </div>
          )}

          {/* Existing Shipment Status */}
          {shipment && shipment.status !== 'cancelled' ? (
            <div className="space-y-4 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
                  <CheckCircle2 className="h-4 w-4" />
                  Etiqueta Melhor Envio ({shipment.status.toUpperCase()})
                </span>
                {shipment.protocol && (
                  <span className="font-mono text-[11px] font-semibold text-[#166534]">
                    Protocolo: {shipment.protocol}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 text-[11px] text-[#166534]">
                <div>
                  <span className="block text-[#52525B]">Código de Rastreio</span>
                  <span className="font-mono text-xs font-bold text-[#111113]">
                    {shipment.trackingCode || order.trackingCode || 'Aguardando geração'}
                  </span>
                </div>
                <div>
                  <span className="block text-[#52525B]">Valor na Carteira</span>
                  <span className="font-mono text-xs font-bold text-[#111113] tabular-nums">
                    {shipment.priceCents !== undefined
                      ? formatBRL(shipment.priceCents)
                      : formatBRL(order.shippingCents)}
                  </span>
                </div>
              </div>

              {shipment.errorMessage && (
                <p className="text-[11px] text-[#B91C1C]">{shipment.errorMessage}</p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {shipment.labelUrl && (
                  <a
                    href={shipment.labelUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111113] px-4 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap"
                  >
                    <Printer className="h-3.5 w-3.5 text-[#C9A96E]" />
                    Imprimir Etiqueta (PDF)
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}

                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={() => void handleSyncLabel()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-white px-3.5 text-xs font-semibold text-[#111113] hover:border-[#111113] disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loading === 'sync' ? 'animate-spin' : ''}`}
                  />
                  Atualizar rastreio / link
                </button>

                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={() => void handleCancelLabel()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50 whitespace-nowrap"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  {loading === 'cancel' ? 'Cancelando...' : 'Cancelar etiqueta'}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleGenerateLabel} className="space-y-4">
              <div>
                <label
                  htmlFor="me-service-id"
                  className="block text-xs font-medium text-[#3F3F46]"
                >
                  Modalidade de envio (Melhor Envio)
                </label>
                <select
                  id="me-service-id"
                  value={serviceId}
                  onChange={(e) => setServiceId(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 py-2 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                >
                  {COMMON_SERVICES.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.label}
                    </option>
                  ))}
                  {!COMMON_SERVICES.some((s) => s.id === serviceId) && (
                    <option value={serviceId}>
                      {order.shippingServiceName || `Serviço Melhor Envio #${serviceId}`}
                    </option>
                  )}
                </select>
              </div>

              <div>
                <label
                  htmlFor="me-nfe-key"
                  className="block text-xs font-medium text-[#3F3F46]"
                >
                  Chave NF-e de 44 dígitos (opcional — deixe em branco para Declaração de Conteúdo)
                </label>
                <input
                  id="me-nfe-key"
                  type="text"
                  inputMode="numeric"
                  maxLength={44}
                  value={invoiceKey}
                  onChange={(e) => setInvoiceKey(e.target.value.replace(/\D/g, '').slice(0, 44))}
                  placeholder="Opcional: 44 dígitos da NF-e"
                  className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs tabular-nums focus:border-[#111113] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#F2F0EC] pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 rounded-lg border border-[#D9D5CD] px-4 text-xs font-semibold text-[#52525B] hover:text-[#111113]"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={loading !== null}
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#111113] px-5 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-60 whitespace-nowrap"
                >
                  <Truck className="h-3.5 w-3.5 text-[#C9A96E]" />
                  {loading === 'generate'
                    ? 'Emitindo etiqueta no Melhor Envio...'
                    : 'Comprar e Gerar Etiqueta PDF'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
