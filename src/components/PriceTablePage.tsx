import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  MessageCircle,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { formatBRL } from '../data/catalog';

export type PriceTableProfile = 'representante' | 'salao';

interface PriceTableItem {
  productId: string;
  variantId: string;
  name: string;
  variantLabel: string;
  sizeLabel: string;
  sku: string;
  inStock: boolean;
  priceCents: number;
}

interface PriceTableGroup {
  line: string;
  category: string;
  categoryLabel: string;
  items: PriceTableItem[];
}

interface PriceTablePayload {
  profile: PriceTableProfile;
  title: string;
  versionLabel: string;
  brandName: string;
  logoUrl?: string;
  logoHeightPx?: number;
  salonMinOrderQuantity?: number;
  updatedAt: string;
  categories: Array<{ id: string; label: string }>;
  groups: PriceTableGroup[];
}

interface PriceTablePageProps {
  profile: PriceTableProfile;
  onBackToStore: () => void;
}

export function PriceTablePage({ profile, onBackToStore }: PriceTablePageProps) {
  const [data, setData] = useState<PriceTablePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    const previousTitle = document.title;
    document.title =
      profile === 'representante'
        ? "Tabela Representante Comercial · K'enzza"
        : "Tabela Salão Profissional · K'enzza";
    return () => {
      document.title = previousTitle;
    };
  }, [profile]);

  useEffect(() => {
    let cancelled = false;
    async function loadTable() {
      setLoading(true);
      setError(null);
      try {
        const resp = await fetch(`/api/price-table/${encodeURIComponent(profile)}`, {
          cache: 'no-store',
        });
        if (!resp.ok) {
          throw new Error('Não foi possível carregar a tabela de preços.');
        }
        const json = (await resp.json()) as PriceTablePayload;
        if (!cancelled) {
          setData(json);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Erro ao carregar a tabela de preços.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void loadTable();
    return () => {
      cancelled = true;
    };
  }, [profile]);

  const filteredGroups = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.groups;

    return data.groups
      .map((group) => {
        const groupMatches =
          group.line.toLowerCase().includes(q) ||
          group.categoryLabel.toLowerCase().includes(q);
        if (groupMatches) {
          return group;
        }
        const matchingItems = group.items.filter(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            item.variantLabel.toLowerCase().includes(q) ||
            item.sizeLabel.toLowerCase().includes(q) ||
            item.sku.toLowerCase().includes(q)
        );
        return {
          ...group,
          items: matchingItems,
        };
      })
      .filter((group) => group.items.length > 0);
  }, [data, searchQuery]);

  const totalVisibleItems = useMemo(
    () => filteredGroups.reduce((acc, g) => acc + g.items.length, 0),
    [filteredGroups]
  );

  const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
  const shareLabel =
    profile === 'representante'
      ? 'Tabela de Preços Representante Comercial'
      : 'Tabela de Preços Salão Profissional';
  const whatsappShareHref = `https://wa.me/?text=${encodeURIComponent(
    `Olá! Segue nossa ${shareLabel} K'enzza atualizada: ${shareUrl}`
  )}`;

  async function handleCopyLink() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      // Fallback for older browsers without clipboard permission
      const tempInput = document.createElement('input');
      tempInput.value = shareUrl;
      document.body.appendChild(tempInput);
      tempInput.select();
      document.execCommand('copy');
      document.body.removeChild(tempInput);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    }
  }

  const brandWordmark = (data?.brandName || "K'ENZZA").trim().toUpperCase();
  const headerSubtitle =
    data?.title ||
    (profile === 'representante'
      ? 'TABELA REPRESENTANTE COMERCIAL'
      : 'TABELA SALÃO PROFISSIONAL');
  const versionLabel = data?.versionLabel || `V. ${new Date().getFullYear()}`;

  return (
    <div className="min-h-screen bg-[#F7F7F8] text-[#111113] antialiased">
      {/* Pure Black Editorial Top Bar */}
      <header className="sticky top-0 z-30 bg-[#0B0B0D] text-white print:static print:bg-[#0B0B0D]">
        <div className="mx-auto flex min-h-[64px] max-w-[780px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3 sm:gap-3.5">
            <button
              type="button"
              onClick={onBackToStore}
              title="Voltar para a loja"
              className="shrink-0 font-sans text-[17px] font-black tracking-[-0.02em] text-white transition-opacity hover:opacity-85 sm:text-[19px]"
            >
              {brandWordmark}
            </button>
            <span
              className="h-4 w-[1.5px] shrink-0 bg-[#C9A96E]"
              aria-hidden="true"
            />
            <span className="truncate text-[10px] font-semibold uppercase tracking-[0.2em] text-[#C9A96E] sm:text-[11px] sm:tracking-[0.22em]">
              {headerSubtitle}
            </span>
          </div>

          <span className="shrink-0 font-mono text-[11px] font-medium tracking-[0.16em] text-[#71717A]">
            {versionLabel}
          </span>
        </div>
      </header>

      {/* Main Centered Content */}
      <main className="mx-auto max-w-[780px] px-4 pb-20 pt-7 sm:px-6 sm:pt-9">
        {/* Search Bar */}
        <div className="print:hidden">
          <div className="relative flex h-[52px] items-center rounded-2xl border border-[#ECECEF] bg-white px-5 shadow-[0_10px_28px_-14px_rgba(17,17,19,0.16)] transition-shadow focus-within:border-[#D4D4D8] focus-within:shadow-[0_12px_32px_-12px_rgba(17,17,19,0.2)]">
            <Search
              className="h-4 w-4 shrink-0 text-[#A1A1AA]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Busque por linha ou produto..."
              aria-label="Buscar por linha ou produto na tabela de preços"
              className="h-full w-full bg-transparent pl-3 pr-8 text-[14px] text-[#111113] placeholder:text-[#A1A1AA] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpar busca"
                className="absolute right-4 inline-flex h-6 w-6 items-center justify-center rounded-full text-[#71717A] transition-colors hover:bg-[#F4F4F5] hover:text-[#111113]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Discreet Metadata + Share/Print Bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1 text-[11.5px] text-[#71717A]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {!loading && data && (
                <span>
                  {filteredGroups.length}{' '}
                  {filteredGroups.length === 1 ? 'linha' : 'linhas'} ·{' '}
                  {totalVisibleItems}{' '}
                  {totalVisibleItems === 1 ? 'item' : 'itens'}
                </span>
              )}
              {profile === 'salao' &&
                data?.salonMinOrderQuantity &&
                data.salonMinOrderQuantity > 1 && (
                  <span className="font-medium text-[#8C6D32]">
                    · Pedido mínimo: {data.salonMinOrderQuantity} unidades
                  </span>
                )}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex items-center gap-1.5 font-medium text-[#52525B] transition-colors hover:text-[#111113]"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#15803D]" />
                    <span className="text-[#15803D]">Link copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar link</span>
                  </>
                )}
              </button>

              <a
                href={whatsappShareHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium text-[#52525B] transition-colors hover:text-[#111113]"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>Enviar WhatsApp</span>
              </a>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 font-medium text-[#52525B] transition-colors hover:text-[#111113]"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>PDF / Imprimir</span>
              </button>
            </div>
          </div>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="mt-10 space-y-8">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="space-y-3">
                <div className="h-4 w-40 animate-pulse rounded bg-[#E4E4E7]" />
                <div className="rounded-[22px] bg-white p-6 shadow-[0_10px_28px_-14px_rgba(17,17,19,0.12)]">
                  <div className="space-y-4">
                    <div className="h-5 w-full animate-pulse rounded bg-[#F4F4F5]" />
                    <div className="h-5 w-full animate-pulse rounded bg-[#F4F4F5]" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <div className="mt-10 rounded-[22px] border border-[#FECACA] bg-white p-8 text-center shadow-sm">
            <p className="text-sm font-semibold text-[#991B1B]">{error}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex h-9 items-center rounded-lg bg-[#111113] px-4 text-xs font-semibold text-white hover:bg-[#27272A]"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {/* Empty Search State */}
        {!loading && !error && filteredGroups.length === 0 && (
          <div className="mt-10 rounded-[22px] border border-black/[0.04] bg-white px-6 py-12 text-center shadow-[0_10px_28px_-14px_rgba(17,17,19,0.12)]">
            <p className="text-sm font-semibold text-[#111113]">
              Nenhum produto encontrado para &ldquo;{searchQuery}&rdquo;.
            </p>
            <p className="mt-1 text-xs text-[#71717A]">
              Tente buscar pelo nome da linha, produto ou código SKU.
            </p>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-4 inline-flex h-9 items-center rounded-lg bg-[#111113] px-4 text-xs font-semibold text-white hover:bg-[#27272A]"
              >
                Ver tabela completa
              </button>
            )}
          </div>
        )}

        {/* Grouped Price Lists */}
        {!loading && !error && filteredGroups.length > 0 && (
          <div className="mt-8 space-y-9">
            {filteredGroups.map((group) => (
              <section key={group.line} className="break-inside-avoid">
                {/* Section Title with Sleek Gold Vertical Tick */}
                <div className="mb-3.5 flex items-center gap-3 pl-1">
                  <span
                    className="h-4 w-[2.5px] shrink-0 rounded-full bg-[#C9A96E]"
                    aria-hidden="true"
                  />
                  <h2 className="text-[12px] font-bold uppercase tracking-[0.22em] text-[#111113] sm:text-[13px]">
                    {group.line}
                  </h2>
                </div>

                {/* White Rounded Group Card */}
                <div className="overflow-hidden rounded-[22px] border border-black/[0.04] bg-white shadow-[0_12px_32px_-16px_rgba(17,17,19,0.15)] divide-y divide-[#F1F1F4]">
                  {group.items.map((item) => (
                    <div
                      key={`${item.productId}:${item.variantId}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-5 py-4 transition-colors hover:bg-[#FAFAFC] sm:gap-6 sm:px-7 sm:py-[18px]"
                    >
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold leading-snug text-[#111113] sm:text-[14.5px]">
                          {item.name}
                        </p>
                        {!item.inStock && (
                          <p className="mt-0.5 text-[11px] font-medium text-[#A1A1AA]">
                            Temporariamente indisponível
                          </p>
                        )}
                      </div>

                      <div className="flex justify-center">
                        <span className="inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-[#71717A] sm:px-3 sm:text-[10px]">
                          {item.sizeLabel}
                        </span>
                      </div>

                      <div className="min-w-[84px] text-right font-sans text-[14px] font-bold tabular-nums text-[#111113] sm:min-w-[104px] sm:text-[15px]">
                        {formatBRL(item.priceCents)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* Footer Note */}
        <footer className="mt-14 border-t border-[#E4E4E7] pt-6 text-center text-[11.5px] text-[#71717A]">
          <p>
            {brandWordmark} · {headerSubtitle} · {versionLabel}
          </p>
          <p className="mt-1 text-[11px] text-[#A1A1AA]">
            Preços em reais (BRL) sujeitos a alteração sem aviso prévio.
          </p>
          <div className="mt-5 print:hidden">
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52525B] transition-colors hover:text-[#111113]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar para a loja
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
}
