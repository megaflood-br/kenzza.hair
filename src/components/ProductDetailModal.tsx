import { useState } from 'react';
import {
  Check,
  CreditCard,
  Download,
  FileText,
  ShieldCheck,
  ShoppingBag,
  X,
  Zap,
} from 'lucide-react';
import {
  MAX_INSTALLMENTS,
  PIX_DISCOUNT_RATE,
  PROFESSIONAL_DISCOUNT_RATE,
  formatBRL,
  resolveVariantPriceCents,
  type AccountProfileType,
  type Product,
} from '../data/catalog';
import type { StoreSettings } from '../types/store';
import { ProductMedia } from './ProductMedia';
import { SafeRichText } from './SafeRichText';

interface ProductDetailModalProps {
  product: Product;
  settings?: StoreSettings;
  accountProfile: AccountProfileType;
  onClose: () => void;
  onAddToCart: (productId: string, variantId: string, quantity: number) => void;
  onBuyNow: (productId: string, variantId: string, quantity: number) => void;
}

export function ProductDetailModal({
  product,
  settings,
  accountProfile,
  onClose,
  onAddToCart,
  onBuyNow,
}: ProductDetailModalProps) {
  const proDiscountRate = settings?.professionalDiscountRate ?? PROFESSIONAL_DISCOUNT_RATE;
  const pixDiscountRate = settings?.pixDiscountRate ?? PIX_DISCOUNT_RATE;
  const maxInstallments = settings?.maxInstallments ?? MAX_INSTALLMENTS;
  const [selectedVariantId, setSelectedVariantId] = useState(product.variants[0].id);
  const [quantity, setQuantity] = useState(1);

  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) || product.variants[0];
  const unitPriceCents = resolveVariantPriceCents(
    selectedVariant,
    accountProfile,
    proDiscountRate
  );
  const pixPriceCents = Math.round(unitPriceCents * (1 - pixDiscountRate));
  const installmentCents = Math.round(unitPriceCents / maxInstallments);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
      onClick={onClose}
    >
      <div
        className="relative max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-xl bg-[#FAF9F7] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar detalhes do produto"
          className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-[#111113] transition-colors hover:bg-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left Gallery */}
          <div className="bg-[#EFECE6] lg:col-span-6 lg:sticky lg:top-0">
            <ProductMedia
              src={product.image}
              secondarySrc={product.secondaryImage}
              isBundle={product.isBundle}
              alt={product.name}
              aspectClass="aspect-[4/3] lg:aspect-auto lg:h-full lg:min-h-[540px]"
            />
          </div>

          {/* Right Contiguous Purchase Module */}
          <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-6">
            <div className="space-y-6">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#71717A]">
                  <span>{product.categoryLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{product.line}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">SKU {selectedVariant.sku}</span>
                  {selectedVariant.ean && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">EAN {selectedVariant.ean}</span>
                    </>
                  )}
                </div>
                <h2
                  id="pdp-title"
                  className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#111113] sm:text-4xl"
                >
                  {product.name}
                </h2>
                {product.detailedDescription ? (
                  <SafeRichText
                    html={product.detailedDescription}
                    className="mt-3 text-sm leading-relaxed text-[#52525B]"
                  />
                ) : (
                  <p className="mt-2.5 text-sm leading-relaxed text-[#52525B]">
                    {product.description}
                  </p>
                )}
              </div>

              {/* Price block */}
              <div className="border-y border-[#E6E3DD] py-4">
                <div className="flex flex-wrap items-baseline gap-3">
                  <span className="text-2xl font-bold text-[#111113] tabular-nums">
                    {formatBRL(unitPriceCents)}
                  </span>
                  {accountProfile === 'professional' ? (
                    <span className="text-sm text-[#8C6D32] line-through tabular-nums">
                      {formatBRL(selectedVariant.priceCents)}
                    </span>
                  ) : selectedVariant.compareAtCents ? (
                    <span className="text-sm text-[#A1A1AA] line-through tabular-nums">
                      {formatBRL(selectedVariant.compareAtCents)}
                    </span>
                  ) : null}
                  {accountProfile === 'professional' && (
                    <span className="text-xs font-semibold text-[#8C6D32]">
                      Tabela Salão Pro
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-xs text-[#3F3F46] tabular-nums">
                  <strong className="font-semibold text-[#15803D]">
                    {formatBRL(pixPriceCents)} no Pix
                  </strong>{' '}
                  ({Math.round(pixDiscountRate * 100)}% OFF via InfinitePay) ou até{' '}
                  {maxInstallments}x de {formatBRL(installmentCents)} sem juros no cartão.
                </p>
              </div>

              {/* Variant Selector */}
              <div className="space-y-2.5">
                <span className="block text-xs font-semibold text-[#3F3F46]">
                  Selecione a apresentação / nuance
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {product.variants.map((variant) => {
                    const isSelected = variant.id === selectedVariant.id;
                    const vPrice = resolveVariantPriceCents(
                      variant,
                      accountProfile,
                      proDiscountRate
                    );
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => setSelectedVariantId(variant.id)}
                        className={`rounded-lg border px-3.5 py-3 text-left transition-colors ${
                          isSelected
                            ? 'border-[#111113] bg-white text-[#111113]'
                            : 'border-[#E6E3DD] bg-transparent text-[#52525B] hover:border-[#C7C2B8]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#111113]">
                            {variant.label}
                          </span>
                          <span className="text-xs font-semibold text-[#111113] tabular-nums">
                            {formatBRL(vPrice)}
                          </span>
                        </div>
                        <span className="mt-0.5 block text-[11px] text-[#71717A]">
                          {variant.detail}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quantity & Purchase Actions */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center gap-3">
                  <div className="inline-flex h-11 items-center rounded-lg border border-[#D9D5CD] bg-white">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      aria-label="Diminuir quantidade"
                      className="flex h-full w-10 items-center justify-center text-base font-medium text-[#111113] hover:bg-[#F2F0EC]"
                    >
                      -
                    </button>
                    <span className="w-9 text-center text-sm font-semibold text-[#111113] tabular-nums">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                      aria-label="Aumentar quantidade"
                      className="flex h-full w-10 items-center justify-center text-base font-medium text-[#111113] hover:bg-[#F2F0EC]"
                    >
                      +
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onBuyNow(product.id, selectedVariant.id, quantity);
                    }}
                    className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[#111113] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#27272A] whitespace-nowrap"
                  >
                    <Zap className="h-4 w-4 text-[#C9A96E]" />
                    Comprar agora · {formatBRL(unitPriceCents * quantity)}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onAddToCart(product.id, selectedVariant.id, quantity);
                    onClose();
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-[#111113] bg-transparent px-5 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#111113] hover:text-white"
                >
                  <ShoppingBag className="h-4 w-4" />
                  Adicionar à sacola
                </button>
              </div>

              {/* Technical Datasheet PDF Download */}
              {product.technicalSheet?.url && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6E3DD] bg-white px-4 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FAF9F7] text-[#8C6D32]">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111113]">
                        Ficha Técnica Oficial (PDF)
                      </p>
                      <p className="truncate text-[11px] text-[#71717A] tabular-nums">
                        {product.technicalSheet.notes ||
                          product.technicalSheet.fileName}
                        {product.technicalSheet.sizeBytes
                          ? ` · ${
                              product.technicalSheet.sizeBytes >= 1024 * 1024
                                ? `${(
                                    product.technicalSheet.sizeBytes /
                                    (1024 * 1024)
                                  )
                                    .toFixed(1)
                                    .replace('.', ',')} MB`
                                : `${Math.max(
                                    1,
                                    Math.round(product.technicalSheet.sizeBytes / 1024)
                                  )} KB`
                            }`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <a
                    href={`/api/products/${encodeURIComponent(product.id)}/datasheet`}
                    download
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#111113] bg-white px-3.5 text-xs font-semibold text-[#111113] transition-colors hover:bg-[#111113] hover:text-white whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Baixar PDF
                  </a>
                </div>
              )}

              {/* Highlights & Usage */}
              <div className="space-y-4 border-t border-[#E6E3DD] pt-5 text-xs text-[#52525B]">
                <div>
                  <h3 className="font-semibold text-[#111113]">Benefícios técnicos</h3>
                  <ul className="mt-2 space-y-1.5">
                    {product.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8C6D32]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h3 className="font-semibold text-[#111113]">Modo de uso</h3>
                  <p className="mt-1 leading-relaxed">{product.usage}</p>
                </div>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-[11px] text-[#71717A]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#8C6D32]" />
                    Pagamento seguro InfinitePay
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CreditCard className="h-3.5 w-3.5 text-[#8C6D32]" />
                    Pix instantâneo ou {maxInstallments}x cartão
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
