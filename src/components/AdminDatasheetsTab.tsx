import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Download,
  FileText,
  Link2,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Product } from '../data/catalog';

interface AdminDatasheetsTabProps {
  adminToken: string;
  products: Product[];
  downloadsById: Record<string, number>;
  onFlash: (msg: string) => void;
  onError: (msg: string) => void;
  onMutated: () => Promise<void>;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function AdminDatasheetsTab({
  adminToken,
  products,
  downloadsById,
  onFlash,
  onError,
  onMutated,
}: AdminDatasheetsTabProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'with_pdf' | 'missing_pdf'>('all');
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [editingUrlProductId, setEditingUrlProductId] = useState<string | null>(null);
  const [urlDraft, setUrlDraft] = useState('');
  const [fileNameDraft, setFileNameDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadProductRef = useRef<Product | null>(null);

  const stats = useMemo(() => {
    const withPdf = products.filter((p) => Boolean(p.technicalSheet?.url)).length;
    const totalDownloads = Object.values(downloadsById).reduce((sum, n) => sum + (n || 0), 0);
    return {
      total: products.length,
      withPdf,
      missingPdf: products.length - withPdf,
      totalDownloads,
    };
  }, [products, downloadsById]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const hasSheet = Boolean(p.technicalSheet?.url);
      if (filter === 'with_pdf' && !hasSheet) return false;
      if (filter === 'missing_pdf' && hasSheet) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.line.toLowerCase().includes(q) ||
        p.categoryLabel.toLowerCase().includes(q) ||
        (p.technicalSheet?.fileName || '').toLowerCase().includes(q) ||
        p.variants.some((v) => v.sku.toLowerCase().includes(q))
      );
    });
  }, [products, search, filter]);

  function triggerPdfUpload(product: Product) {
    pendingUploadProductRef.current = product;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const targetProduct = pendingUploadProductRef.current;
    if (!file || !targetProduct) return;

    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      onError('Selecione um arquivo no formato PDF (.pdf).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onError('O arquivo PDF deve ter no máximo 10 MB.');
      return;
    }

    setBusyProductId(targetProduct.id);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read_failed'));
        reader.readAsDataURL(file);
      });

      const uploadResp = await fetch('/api/admin/upload-pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          dataUrl,
          fileName: file.name,
        }),
      });
      const uploadData = await uploadResp.json();
      if (!uploadResp.ok) {
        onError(uploadData.error || 'Não foi possível enviar o arquivo PDF.');
        return;
      }

      const attachResp = await fetch(
        `/api/admin/catalog/${encodeURIComponent(targetProduct.id)}/datasheet`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            url: uploadData.url,
            fileName: uploadData.fileName,
            sizeBytes: uploadData.sizeBytes,
            updatedAt: uploadData.updatedAt,
            notes: targetProduct.technicalSheet?.notes || undefined,
          }),
        }
      );
      const attachData = await attachResp.json();
      if (!attachResp.ok) {
        onError(attachData.error || 'Não foi possível vincular a ficha técnica ao produto.');
        return;
      }

      await onMutated();
      onFlash(`Ficha técnica PDF vinculada a "${targetProduct.name}".`);
    } catch {
      onError('Erro de conexão ao enviar a ficha técnica.');
    } finally {
      setBusyProductId(null);
      pendingUploadProductRef.current = null;
    }
  }

  function openInlineMetaEditor(product: Product) {
    setEditingUrlProductId(product.id);
    setUrlDraft(product.technicalSheet?.url || '');
    setFileNameDraft(
      product.technicalSheet?.fileName || `Ficha-Tecnica-${product.slug}.pdf`
    );
    setNotesDraft(product.technicalSheet?.notes || '');
  }

  async function handleSaveInlineMeta(product: Product) {
    const trimmedUrl = urlDraft.trim();
    if (!trimmedUrl) {
      onError('Informe uma URL HTTPS do PDF ou envie um arquivo pelo botão Enviar PDF.');
      return;
    }

    setBusyProductId(product.id);
    try {
      const resp = await fetch(
        `/api/admin/catalog/${encodeURIComponent(product.id)}/datasheet`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            url: trimmedUrl,
            fileName: fileNameDraft.trim() || `Ficha-Tecnica-${product.slug}.pdf`,
            sizeBytes: product.technicalSheet?.sizeBytes,
            notes: notesDraft.trim() || undefined,
            updatedAt: new Date().toISOString(),
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível salvar a ficha técnica.');
        return;
      }
      setEditingUrlProductId(null);
      await onMutated();
      onFlash(`Ficha técnica de "${product.name}" atualizada.`);
    } catch {
      onError('Erro de conexão ao salvar a ficha técnica.');
    } finally {
      setBusyProductId(null);
    }
  }

  async function handleRemoveDatasheet(product: Product) {
    setBusyProductId(product.id);
    try {
      const resp = await fetch(
        `/api/admin/catalog/${encodeURIComponent(product.id)}/datasheet`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ remove: true }),
        }
      );
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        onError(data.error || 'Não foi possível remover a ficha técnica.');
        return;
      }
      if (editingUrlProductId === product.id) {
        setEditingUrlProductId(null);
      }
      await onMutated();
      onFlash(`Ficha técnica removida de "${product.name}".`);
    } catch {
      onError('Erro de conexão ao remover a ficha técnica.');
    } finally {
      setBusyProductId(null);
    }
  }

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => void handleFileSelected(e)}
        className="hidden"
      />

      {/* Header */}
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-[#111113]">
          Fichas técnicas em PDF por produto
        </h1>
        <p className="mt-0.5 text-xs text-[#71717A]">
          Envie os PDFs técnicos da linha K'enzza (composição, pH, modo de uso profissional e precauções). Assim que vinculada, a ficha aparece automaticamente para download na página do produto.
        </p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Total de produtos</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#111113] tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Com ficha técnica PDF</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
            {stats.withPdf}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Aguardando PDF</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#8C6D32] tabular-nums">
            {stats.missingPdf}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Downloads realizados</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#111113] tabular-nums">
            {stats.totalDownloads.toLocaleString('pt-BR')}
          </p>
        </div>
      </div>

      {/* Filter & Table Container */}
      <section className="rounded-xl border border-[#E6E3DD] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E3DD] p-4 sm:px-6">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar produto, linha, SKU ou nome do PDF..."
              className="h-9 w-full rounded-lg border border-[#D9D5CD] bg-white pl-9 pr-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
            />
          </div>

          <div
            className="inline-flex items-center gap-1 rounded-lg bg-[#F2F0EC] p-1"
            role="group"
            aria-label="Filtrar produtos por ficha técnica"
          >
            {(
              [
                { id: 'all', label: `Todos (${stats.total})` },
                { id: 'with_pdf', label: `Com PDF (${stats.withPdf})` },
                { id: 'missing_pdf', label: `Sem PDF (${stats.missingPdf})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === opt.id
                    ? 'bg-white text-[#111113] shadow-xs'
                    : 'text-[#52525B] hover:text-[#111113]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-[#F2F0EC]">
          {filteredProducts.map((product) => {
            const sheet = product.technicalSheet;
            const isBusy = busyProductId === product.id;
            const isEditingMeta = editingUrlProductId === product.id;
            const downloads = downloadsById[product.id] || 0;

            return (
              <div key={product.id} className="p-4 transition-colors hover:bg-[#FAF9F7] sm:px-6">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  {/* Product Identity */}
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[#E6E3DD] bg-[#EFECE6]">
                      <img
                        src={product.image}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#111113]">
                        {product.name}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#71717A]">
                        <span>{product.categoryLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{product.line}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {downloads.toLocaleString('pt-BR')} downloads
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Datasheet Status & Actions */}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between lg:justify-end">
                    <div className="min-w-0 sm:text-right">
                      {sheet?.url ? (
                        <>
                          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#15803D] sm:justify-end">
                            <FileText className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate max-w-[260px]">{sheet.fileName}</span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#71717A] tabular-nums">
                            {[
                              formatFileSize(sheet.sizeBytes),
                              sheet.updatedAt ? `Atualizada em ${formatShortDate(sheet.updatedAt)}` : '',
                              sheet.notes || '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </>
                      ) : (
                        <p className="text-xs font-medium text-[#A1A1AA]">
                          Sem ficha técnica vinculada
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => triggerPdfUpload(product)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111113] px-3 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-60 whitespace-nowrap"
                      >
                        <Upload className="h-3.5 w-3.5 text-[#C9A96E]" />
                        {isBusy
                          ? 'Enviando...'
                          : sheet?.url
                          ? 'Trocar PDF'
                          : 'Enviar PDF'}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          isEditingMeta
                            ? setEditingUrlProductId(null)
                            : openInlineMetaEditor(product)
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs font-medium text-[#111113] hover:bg-[#F2F0EC] whitespace-nowrap"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        {sheet?.url ? 'Detalhes / URL' : 'Usar URL'}
                      </button>

                      {sheet?.url && (
                        <>
                          <a
                            href={`/api/products/${encodeURIComponent(product.id)}/datasheet`}
                            download
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs font-medium text-[#111113] hover:bg-[#F2F0EC] whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5 text-[#8C6D32]" />
                            Baixar
                          </a>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRemoveDatasheet(product)}
                            aria-label={`Remover ficha técnica de ${product.name}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#FECACA] bg-white text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline URL / Revision Note Editor */}
                {isEditingMeta && (
                  <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#E6E3DD] pt-4 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-medium text-[#52525B]">
                        URL do PDF (arquivo enviado ou link HTTPS)
                      </label>
                      <input
                        type="text"
                        value={urlDraft}
                        onChange={(e) => setUrlDraft(e.target.value)}
                        placeholder="https://kenzza.com.br/fichas/produto.pdf"
                        className="mt-1 h-9 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-medium text-[#52525B]">
                        Nome do arquivo para download
                      </label>
                      <input
                        type="text"
                        value={fileNameDraft}
                        onChange={(e) => setFileNameDraft(e.target.value)}
                        placeholder="Ficha-Tecnica-Produto.pdf"
                        className="mt-1 h-9 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-medium text-[#52525B]">
                        Nota técnica / versão (exibida ao cliente)
                      </label>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="text"
                          value={notesDraft}
                          onChange={(e) => setNotesDraft(e.target.value)}
                          placeholder="Ex: Rev. 2026 · pH 3.5 · Passo a passo"
                          className="h-9 flex-1 rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveInlineMeta(product)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#111113] px-3 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-60 whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingUrlProductId(null)}
                          aria-label="Cancelar edição"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#D9D5CD] bg-white text-[#52525B] hover:bg-[#F2F0EC]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {filteredProducts.length === 0 && (
            <div className="px-6 py-12 text-center text-xs text-[#71717A]">
              Nenhum produto encontrado com os filtros selecionados.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
