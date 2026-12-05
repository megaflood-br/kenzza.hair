import { CheckCircle2, Clock, Package, X } from 'lucide-react';
import { formatBRL } from '../data/catalog';
import type { OrderRecord, UserProfile } from '../types/store';

interface OrdersDrawerProps {
  open: boolean;
  user: UserProfile | null;
  orders: OrderRecord[];
  loading: boolean;
  onClose: () => void;
  onRequestLogin: () => void;
  onSignOut: () => void;
}

export function OrdersDrawer({
  open,
  user,
  orders,
  loading,
  onClose,
  onRequestLogin,
  onSignOut,
}: OrdersDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Meus pedidos"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col bg-[#FAF9F7] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E6E3DD] px-6 py-5">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#111113]">
              Meus Pedidos
            </h2>
            {user && (
              <p className="text-xs text-[#71717A] tabular-nums">
                +55 {user.formattedPhone} ·{' '}
                {user.accountType === 'professional' ? 'Salão Profissional' : 'Consumidor'}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar pedidos"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#52525B] transition-colors hover:bg-[#EFECE6]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {!user ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <Package className="h-10 w-10 text-[#C9C4BA]" strokeWidth={1.5} />
              <p className="mt-4 font-display text-2xl font-semibold text-[#111113]">
                Acesse com seu celular
              </p>
              <p className="mt-1.5 max-w-xs text-sm text-[#71717A]">
                Entre usando o código rápido por WhatsApp ou SMS para acompanhar
                seus pedidos e compras com 1 clique.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestLogin();
                }}
                className="mt-6 rounded-lg bg-[#111113] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#27272A]"
              >
                Entrar via WhatsApp / SMS
              </button>
            </div>
          ) : loading ? (
            <p className="text-sm text-[#71717A]">Carregando histórico de pedidos...</p>
          ) : orders.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <Package className="h-10 w-10 text-[#C9C4BA]" strokeWidth={1.5} />
              <p className="mt-4 font-display text-2xl font-semibold text-[#111113]">
                Nenhum pedido ainda
              </p>
              <p className="mt-1.5 max-w-xs text-sm text-[#71717A]">
                Assim que finalizar uma compra via InfinitePay, seu comprovante e
                status de envio aparecerão aqui.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((order) => (
                <div
                  key={order.orderNsu}
                  className="rounded-xl border border-[#E6E3DD] bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#111113] tabular-nums">
                      {order.orderNsu}
                    </span>
                    {order.status === 'shipped' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Enviado{order.trackingCode ? ` · ${order.trackingCode}` : ''}
                      </span>
                    ) : order.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Pago · Preparando Envio
                      </span>
                    ) : order.status === 'cancelled' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C]">
                        Cancelado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#8C6D32]">
                        <Clock className="h-3.5 w-3.5" />
                        Aguardando Pagamento
                      </span>
                    )}
                  </div>

                  <div className="mt-3 space-y-1 border-t border-[#F2F0EC] pt-2.5 text-xs text-[#52525B]">
                    {order.items.map((it) => (
                      <div
                        key={`${it.productId}-${it.variantId}`}
                        className="flex justify-between gap-2"
                      >
                        <span className="truncate">
                          {it.quantity}x {it.name}
                        </span>
                        <span className="shrink-0 font-medium text-[#111113] tabular-nums">
                          {formatBRL(it.totalPriceCents)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-[#F2F0EC] pt-2.5 text-xs">
                    <span className="text-[#71717A]">
                      {order.paymentMethod === 'pix' ? 'Pix InfinitePay' : 'Cartão InfinitePay'}
                    </span>
                    <span className="text-sm font-bold text-[#111113] tabular-nums">
                      {formatBRL(order.totalCents)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {user && (
          <div className="border-t border-[#E6E3DD] bg-white px-6 py-4">
            <button
              type="button"
              onClick={onSignOut}
              className="w-full rounded-lg border border-[#D9D5CD] px-4 py-2.5 text-xs font-semibold text-[#52525B] transition-colors hover:border-[#111113] hover:text-[#111113]"
            >
              Sair da conta
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
