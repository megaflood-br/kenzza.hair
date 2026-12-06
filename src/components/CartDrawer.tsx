import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, Truck, X } from 'lucide-react';
import {
  FREE_SHIPPING_THRESHOLD_CENTS,
  PIX_DISCOUNT_RATE,
  PRODUCTS,
  PROFESSIONAL_DISCOUNT_RATE,
  formatBRL,
  resolveVariantPriceCents,
  type AccountProfileType,
  type Product,
} from '../data/catalog';
import type { CartItem, StoreSettings } from '../types/store';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  products?: Product[];
  settings?: StoreSettings;
  accountProfile: AccountProfileType;
  onClose: () => void;
  onUpdateQty: (productId: string, variantId: string, delta: number) => void;
  onRemoveItem: (productId: string, variantId: string) => void;
  onProceedCheckout: () => void;
}

export function CartDrawer({
  open,
  items,
  products = PRODUCTS,
  settings,
  accountProfile,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onProceedCheckout,
}: CartDrawerProps) {
  if (!open) return null;

  const proDiscountRate = settings?.professionalDiscountRate ?? PROFESSIONAL_DISCOUNT_RATE;
  const pixDiscountRate = settings?.pixDiscountRate ?? PIX_DISCOUNT_RATE;
  const freeThresholdCents =
    settings?.freeShippingThresholdCents ?? FREE_SHIPPING_THRESHOLD_CENTS;

  const resolved = items
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      const variant = product?.variants.find((v) => v.id === item.variantId);
      if (!product || !variant) return null;
      const unitPriceCents = resolveVariantPriceCents(
        variant,
        accountProfile,
        proDiscountRate
      );
      return {
        ...item,
        product,
        variant,
        unitPriceCents,
        lineTotalCents: unitPriceCents * item.quantity,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const totalUnits = resolved.reduce((acc, i) => acc + i.quantity, 0);
  const salonMinQty = settings?.salonMinOrderQuantity ?? 6;
  const remainingSalonUnits =
    accountProfile === 'professional' && salonMinQty > 1
      ? Math.max(0, salonMinQty - totalUnits)
      : 0;
  const subtotalCents = resolved.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const pixTotalCents = Math.round(subtotalCents * (1 - pixDiscountRate));
  const remainingForFreeShipping = Math.max(0, freeThresholdCents - subtotalCents);
  const freeShippingProgress =
    freeThresholdCents <= 0
      ? 100
      : Math.min(100, Math.round((subtotalCents / freeThresholdCents) * 100));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Sacola de compras"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col bg-[#FAF9F7] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E6E3DD] px-6 py-5">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#111113]">
              Sua Sacola
            </h2>
            <p className="text-xs text-[#71717A] tabular-nums">
              {resolved.reduce((acc, i) => acc + i.quantity, 0)} item(ns) ·{' '}
              {accountProfile === 'professional'
                ? 'Tabela Salão Profissional'
                : 'Consumidor Final'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar sacola"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#52525B] transition-colors hover:bg-[#EFECE6] hover:text-[#111113]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Free shipping meter */}
        {resolved.length > 0 && (
          <div className="border-b border-[#E6E3DD] bg-white px-6 py-3.5">
            <div className="flex items-center gap-2 text-xs text-[#3F3F46]">
              <Truck className="h-4 w-4 shrink-0 text-[#8C6D32]" />
              {remainingForFreeShipping === 0 ? (
                <span className="font-semibold text-[#15803D]">
                  Você desbloqueou Frete Grátis K'enzza neste pedido.
                </span>
              ) : (
                <span className="tabular-nums">
                  Faltam{' '}
                  <strong className="font-semibold text-[#111113]">
                    {formatBRL(remainingForFreeShipping)}
                  </strong>{' '}
                  para Frete Grátis.
                </span>
              )}
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE6]">
              <div
                className="h-full rounded-full bg-[#B8965A] transition-all duration-300"
                style={{ width: `${freeShippingProgress}%` }}
              />
            </div>
            {accountProfile === 'professional' && salonMinQty > 1 && (
              <div
                className={`mt-3 rounded-lg border px-3 py-2 text-[11px] tabular-nums ${
                  remainingSalonUnits > 0
                    ? 'border-[#E5C98B] bg-[#FFFBEB] text-[#7A5C24]'
                    : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
                }`}
              >
                {remainingSalonUnits > 0 ? (
                  <span>
                    <strong>Pedido mínimo Salão Pro:</strong> {totalUnits} de {salonMinQty}{' '}
                    unidades (adicione mais <strong>{remainingSalonUnits}</strong> para
                    finalizar nesta tabela).
                  </span>
                ) : (
                  <span>
                    <strong>Pedido mínimo Salão Pro atingido</strong> ({totalUnits}/{salonMinQty}{' '}
                    unidades).
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Items */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {resolved.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <ShoppingBag className="h-10 w-10 text-[#C9C4BA]" strokeWidth={1.5} />
              <p className="mt-4 font-display text-2xl font-semibold text-[#111113]">
                Sua sacola está vazia
              </p>
              <p className="mt-1.5 max-w-xs text-sm text-[#71717A]">
                Explore nossas linhas de reconstrução, coloração KColor e
                tratamento profissional.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-6 rounded-lg bg-[#111113] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#27272A]"
              >
                Continuar comprando
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-[#E6E3DD]">
              {resolved.map((item) => (
                <li
                  key={`${item.productId}-${item.variantId}`}
                  className="flex gap-4 py-4 first:pt-0"
                >
                  <img
                    src={item.product.image}
                    alt={item.product.name}
                    referrerPolicy="no-referrer"
                    className="h-20 w-20 shrink-0 rounded-lg bg-[#EFECE6] object-cover"
                  />
                  <div className="flex min-w-0 flex-1 flex-col justify-between">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#111113]">
                          {item.product.name}
                        </p>
                        <p className="mt-0.5 text-xs text-[#71717A]">
                          {item.variant.label}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.productId, item.variantId)}
                        aria-label={`Remover ${item.product.name}`}
                        className="p-1 text-[#A1A1AA] transition-colors hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <div className="inline-flex h-8 items-center rounded-md border border-[#D9D5CD] bg-white">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateQty(item.productId, item.variantId, -1)
                          }
                          aria-label="Reduzir quantidade"
                          className="flex h-full w-7 items-center justify-center text-[#111113] hover:bg-[#F2F0EC]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-7 text-center text-xs font-semibold text-[#111113] tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateQty(item.productId, item.variantId, 1)
                          }
                          aria-label="Aumentar quantidade"
                          className="flex h-full w-7 items-center justify-center text-[#111113] hover:bg-[#F2F0EC]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <span className="text-sm font-semibold text-[#111113] tabular-nums">
                        {formatBRL(item.lineTotalCents)}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Footer */}
        {resolved.length > 0 && (
          <div className="border-t border-[#E6E3DD] bg-white px-6 py-5">
            <div className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between text-[#52525B]">
                <span>Subtotal</span>
                <span className="font-semibold text-[#111113] tabular-nums">
                  {formatBRL(subtotalCents)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-[#15803D]">
                <span>Com 5% OFF no Pix (InfinitePay)</span>
                <span className="font-semibold tabular-nums">
                  {formatBRL(pixTotalCents)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onProceedCheckout}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#111113] px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#27272A]"
            >
              Finalizar com InfinitePay
              <ArrowRight className="h-4 w-4" />
            </button>
            <p className="mt-2.5 text-center text-[11px] text-[#71717A]">
              Checkout expresso · Login por código via WhatsApp ou SMS
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
