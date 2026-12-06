import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bold,
  Box,
  Download,
  FileText,
  Image as ImageIcon,
  Italic,
  List,
  ListOrdered,
  RemoveFormatting,
  Trash2,
  Underline,
  Upload,
  X,
} from 'lucide-react';
import type {
  Product,
  ProductCategory,
  ProductTechnicalSheet,
  ProductVariant,
} from '../data/catalog';
import { DEFAULT_STORE_CATEGORIES, type StoreCategoryRecord } from '../types/store';

interface AdminProductEditorModalProps {
  adminToken: string;
  product: Product | null; // null = creating new product
  variant?: ProductVariant | null;
  categories?: StoreCategoryRecord[];
  professionalDiscountRate: number;
  consumerMarkupPercent: number;
  salonMarkupPercent: number;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDeleted?: (productId: string) => void;
}

function centsToBrInput(cents?: number): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents) || cents <= 0) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

function parseBrInputToCents(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/\./g, '').replace(',', '.');
  if (!cleaned) return undefined;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.round(num * 100);
}

function normalizePastedOrSavedHtml(raw: string): string {
  const doc = new DOMParser().parseFromString(raw || '', 'text/html');
  const allowed = new Set([
    'P',
    'BR',
    'B',
    'STRONG',
    'I',
    'EM',
    'U',
    'H2',
    'H3',
    'H4',
    'UL',
    'OL',
    'LI',
    'DIV',
  ]);

  function cloneClean(node: Node): Node | null {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'SVG') {
      return null;
    }
    if (!allowed.has(tag)) {
      const frag = document.createDocumentFragment();
      Array.from(el.childNodes).forEach((child) => {
        const cleaned = cloneClean(child);
        if (cleaned) frag.appendChild(cleaned);
      });
      return frag;
    }
    const cleanEl = document.createElement(tag.toLowerCase());
    Array.from(el.childNodes).forEach((child) => {
      const cleaned = cloneClean(child);
      if (cleaned) cleanEl.appendChild(cleaned);
    });
    return cleanEl;
  }

  const wrapper = document.createElement('div');
  Array.from(doc.body.childNodes).forEach((child) => {
    const cleaned = cloneClean(child);
    if (cleaned) wrapper.appendChild(cleaned);
  });
  return wrapper.innerHTML;
}

export function AdminProductEditorModal({
  adminToken,
  product,
  variant,
  categories,
  consumerMarkupPercent,
  salonMarkupPercent,
  onClose,
  onSaved,
  onDeleted,
}: AdminProductEditorModalProps) {
  const availableCategories =
    categories && categories.length > 0 ? categories : DEFAULT_STORE_CATEGORIES;
  const targetVariant = variant || product?.variants[0] || null;
  const isEditing = Boolean(product);

  const initialCostCents =
    targetVariant?.costPriceCents ??
    targetVariant?.distributorPriceCents ??
    (targetVariant
      ? Math.max(100, Math.round(targetVariant.priceCents / (1 + consumerMarkupPercent / 100)))
      : undefined);

  const initialSalonCents =
    targetVariant?.salonPriceCents ??
    (initialCostCents
      ? Math.max(100, Math.round(initialCostCents * (1 + salonMarkupPercent / 100)))
      : undefined);

  const [name, setName] = useState(product?.name || '');
  const [category, setCategory] = useState<ProductCategory>(
    product?.category || availableCategories[0]?.id || 'home_care'
  );
  const [line, setLine] = useState(product?.line || 'Linha Profissional');
  const [variantLabel, setVariantLabel] = useState(targetVariant?.label || '300 ml');
  const [ean, setEan] = useState(targetVariant?.ean || '');
  const [sku, setSku] = useState(targetVariant?.sku || '');
  const [costPrice, setCostPrice] = useState(centsToBrInput(initialCostCents));
  const [salonPrice, setSalonPrice] = useState(centsToBrInput(initialSalonCents));
  const [consumerPrice, setConsumerPrice] = useState(centsToBrInput(targetVariant?.priceCents));

  function handleCostPriceChange(nextRaw: string) {
    setCostPrice(nextRaw);
    const parsedCost = parseBrInputToCents(nextRaw);
    if (parsedCost && parsedCost >= 100) {
      const calcSalon = Math.max(100, Math.round(parsedCost * (1 + salonMarkupPercent / 100)));
      const calcConsumer = Math.max(
        100,
        Math.round(parsedCost * (1 + consumerMarkupPercent / 100))
      );
      setSalonPrice(centsToBrInput(calcSalon));
      setConsumerPrice(centsToBrInput(calcConsumer));
    }
  }
  const [stockQuantity, setStockQuantity] = useState(
    targetVariant?.stockQuantity !== undefined
      ? String(targetVariant.stockQuantity)
      : targetVariant?.inStock === false
      ? '0'
      : '48'
  );
  const [image, setImage] = useState(product?.image || '');
  const [selectedFileName, setSelectedFileName] = useState('Nenhum arquivo escolhido');
  const [uploadingImage, setUploadingImage] = useState(false);

  // Technical datasheet PDF state
  const [technicalSheet, setTechnicalSheet] = useState<ProductTechnicalSheet | null>(
    product?.technicalSheet || null
  );
  const [sheetNotes, setSheetNotes] = useState(product?.technicalSheet?.notes || '');
  const [uploadingPdf, setUploadingPdf] = useState(false);

  // Logistics & dimensions
  const [weightKg, setWeightKg] = useState(
    product?.weightKg !== undefined ? product.weightKg.toFixed(3) : '0.300'
  );
  const [widthCm, setWidthCm] = useState(
    product?.widthCm !== undefined ? product.widthCm.toFixed(2) : '11.00'
  );
  const [heightCm, setHeightCm] = useState(
    product?.heightCm !== undefined ? product.heightCm.toFixed(2) : '17.00'
  );
  const [lengthCm, setLengthCm] = useState(
    product?.lengthCm !== undefined ? product.lengthCm.toFixed(2) : '11.00'
  );

  // Rich description editor
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const [blockFormat, setBlockFormat] = useState<'p' | 'h3' | 'h4'>('p');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Populate contentEditable safely on mount via DOM nodes
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const sourceHtml =
      product?.detailedDescription ||
      (product?.description ? `<p>${product.description}</p>` : '');
    const cleanHtml = normalizePastedOrSavedHtml(sourceHtml);
    const parsed = new DOMParser().parseFromString(cleanHtml, 'text/html');
    el.replaceChildren(...Array.from(parsed.body.childNodes).map((n) => document.importNode(n, true)));
  }, [product]);

  function execRichCmd(command: string, value?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
  }

  function handleBlockFormatChange(nextTag: 'p' | 'h3' | 'h4') {
    setBlockFormat(nextTag);
    execRichCmd('formatBlock', `<${nextTag}>`);
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      setError('Escolha uma imagem PNG, JPG ou WEBP.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError('A imagem deve ter no máximo 3 MB.');
      return;
    }

    setSelectedFileName(file.name);
    setUploadingImage(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read_error'));
        reader.readAsDataURL(file);
      });

      const resp = await fetch('/api/admin/upload-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ dataUrl }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Erro ao enviar imagem.');
        return;
      }
      setImage(data.url);
    } catch {
      setError('Não foi possível enviar a imagem para o servidor.');
    } finally {
      setUploadingImage(false);
    }
  }

  async function handlePdfSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setError('Selecione um documento PDF válido (.pdf).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('A ficha técnica em PDF deve ter no máximo 10 MB.');
      return;
    }

    setUploadingPdf(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read_error'));
        reader.readAsDataURL(file);
      });

      const resp = await fetch('/api/admin/upload-pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ dataUrl, fileName: file.name }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Erro ao enviar o PDF da ficha técnica.');
        return;
      }
      setTechnicalSheet({
        url: data.url,
        fileName: data.fileName,
        sizeBytes: data.sizeBytes,
        updatedAt: data.updatedAt,
        notes: sheetNotes.trim() || undefined,
      });
    } catch {
      setError('Não foi possível enviar o PDF para o servidor.');
    } finally {
      setUploadingPdf(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const costCents = parseBrInputToCents(costPrice);
    const salonCents = parseBrInputToCents(salonPrice);
    const consCents = parseBrInputToCents(consumerPrice);

    if (!name.trim()) {
      setError('Informe o nome do produto.');
      return;
    }
    if (!costCents && !consCents) {
      setError('Informe o Preço de Compra (Base) ou o Preço Consumidor.');
      return;
    }

    const detailedHtml = editorRef.current
      ? normalizePastedOrSavedHtml(editorRef.current.innerHTML)
      : '';

    const payload = {
      name: name.trim(),
      category,
      line: line.trim() || 'Linha Profissional',
      variantId: targetVariant?.id,
      variantLabel: variantLabel.trim() || 'Unidade',
      ean: ean.trim(),
      sku: sku.trim(),
      costPriceCents: costCents,
      distributorPriceCents: costCents,
      salonPriceCents:
        salonCents ??
        (costCents
          ? Math.max(100, Math.round(costCents * (1 + salonMarkupPercent / 100)))
          : undefined),
      priceCents:
        consCents ??
        (costCents
          ? Math.max(100, Math.round(costCents * (1 + consumerMarkupPercent / 100)))
          : undefined),
      stockQuantity: Number.parseInt(stockQuantity || '0', 10),
      image: image.trim() || undefined,
      weightKg,
      widthCm,
      heightCm,
      lengthCm,
      detailedDescription: detailedHtml,
      technicalSheet: technicalSheet
        ? {
            ...technicalSheet,
            notes: sheetNotes.trim() || undefined,
          }
        : null,
    };

    setSaving(true);
    try {
      const endpoint = isEditing
        ? `/api/admin/catalog/${encodeURIComponent(product!.id)}`
        : '/api/admin/catalog';
      const resp = await fetch(endpoint, {
        method: isEditing ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Erro ao salvar produto.');
        return;
      }
      onSaved(
        isEditing
          ? `Produto "${data.product.name}" atualizado com sucesso.`
          : `Produto "${data.product.name}" cadastrado com sucesso.`
      );
      onClose();
    } catch {
      setError('Falha de comunicação com o servidor.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!product) return;
    setDeleting(true);
    setError(null);
    try {
      const resp = await fetch(`/api/admin/catalog/${encodeURIComponent(product.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Não foi possível excluir o produto.');
        return;
      }
      onDeleted?.(product.id);
      onClose();
    } catch {
      setError('Erro de conexão ao excluir produto.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/55 p-4 backdrop-blur-[2px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-editor-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="my-4 w-full max-w-4xl rounded-2xl border border-[#E6E3DD] bg-[#FAF9F7] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E6E3DD] bg-white px-6 py-4 rounded-t-2xl">
          <div>
            <h2
              id="product-editor-title"
              className="font-display text-2xl font-semibold text-[#111113]"
            >
              {isEditing ? 'Editar Produto' : 'Cadastrar Novo Produto'}
            </h2>
            <p className="text-xs text-[#71717A]">
              EAN, SKU, preço distribuidor e consumidor, estoque, foto, medidas de frete e descrição completa.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar editor"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F2F0EC]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-medium text-[#B91C1C]"
            >
              {error}
            </div>
          )}

          {/* Top Row: Product Name + Category */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-8">
              <label
                htmlFor="pe-name"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
              >
                Nome do Produto
              </label>
              <input
                id="pe-name"
                type="text"
                required
                placeholder="Ex: Ecotherapy Active Prolong Máscara 300ml"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 text-sm font-medium text-[#111113] focus:border-[#111113] focus:outline-none"
              />
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="pe-category"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
              >
                Categoria
              </label>
              <select
                id="pe-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ProductCategory)}
                className="mt-1.5 h-11 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 text-sm font-medium text-[#111113] focus:border-[#111113] focus:outline-none"
              >
                {availableCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                    {!cat.active ? ' (Oculta)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Middle Section: Left Data Fields + Right Product Image Card */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
            <div className="space-y-4 md:col-span-8">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pe-ean"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                  >
                    Código EAN (Barcode)
                  </label>
                  <input
                    id="pe-ean"
                    type="text"
                    inputMode="numeric"
                    placeholder="Ex: 7891234567890"
                    value={ean}
                    onChange={(e) => setEan(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 font-mono text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pe-sku"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                  >
                    SKU / Referência
                  </label>
                  <input
                    id="pe-sku"
                    type="text"
                    placeholder="Ex: 487"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 font-mono text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pe-dist-price"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                  >
                    Preço de Compra / Distribuidor (Base) R$
                  </label>
                  <input
                    id="pe-dist-price"
                    type="text"
                    inputMode="decimal"
                    placeholder="16,95"
                    value={costPrice}
                    onChange={(e) => handleCostPriceChange(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 font-mono text-sm font-semibold text-[#8C6D32] tabular-nums focus:border-[#111113] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pe-stock"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                  >
                    Estoque Atual
                  </label>
                  <input
                    id="pe-stock"
                    type="number"
                    min={0}
                    max={100000}
                    placeholder="48"
                    value={stockQuantity}
                    onChange={(e) => setStockQuantity(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 font-mono text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pe-salon-price"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                  >
                    Preço Salão (+{salonMarkupPercent}% auto) R$
                  </label>
                  <input
                    id="pe-salon-price"
                    type="text"
                    inputMode="decimal"
                    placeholder="Calculado pelo %"
                    value={salonPrice}
                    onChange={(e) => setSalonPrice(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 font-mono text-sm font-semibold text-[#15803D] tabular-nums focus:border-[#111113] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pe-cons-price"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                  >
                    Preço Consumidor (+{consumerMarkupPercent}% auto) R$
                  </label>
                  <input
                    id="pe-cons-price"
                    type="text"
                    inputMode="decimal"
                    placeholder="Calculado pelo %"
                    value={consumerPrice}
                    onChange={(e) => setConsumerPrice(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 font-mono text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="pe-variant"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                    >
                      Apresentação / Volume
                    </label>
                    <input
                      id="pe-variant"
                      type="text"
                      placeholder="Ex: 300 ml · Home Care"
                      value={variantLabel}
                      onChange={(e) => setVariantLabel(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pe-line"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                    >
                      Linha / Coleção
                    </label>
                    <input
                      id="pe-line"
                      type="text"
                      placeholder="Ex: Ecotherapy Active Prolong"
                      value={line}
                      onChange={(e) => setLine(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-xl border border-[#E6E3DD] bg-white px-4 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Product Image Upload Card */}
            <div className="flex flex-col rounded-2xl border border-[#E6E3DD] bg-white p-4 md:col-span-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                Imagem do Produto
              </span>

              <div className="mt-3 flex h-52 w-full items-center justify-center overflow-hidden rounded-xl border border-[#F2F0EC] bg-[#FAF9F7]">
                {image ? (
                  <img
                    src={image}
                    alt={name || 'Prévia do produto'}
                    className="h-full w-full object-contain p-2"
                  />
                ) : (
                  <div className="flex flex-col items-center text-center text-[#A1A1AA]">
                    <ImageIcon className="h-10 w-10" strokeWidth={1.3} />
                    <span className="mt-2 text-xs">Sem imagem selecionada</span>
                  </div>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleFileSelect(e)}
                className="hidden"
              />

              <div className="mt-3 flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={uploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#111113] px-4 text-[11px] font-semibold uppercase tracking-wide text-white transition-colors hover:bg-[#27272A] disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingImage ? 'Enviando...' : 'Escolher arquivo'}
                </button>
                <span className="truncate text-[11px] text-[#71717A]">{selectedFileName}</span>
              </div>
            </div>
          </div>

          {/* Logistics & Dimensions Card (for Shipping) */}
          <div className="rounded-2xl border border-[#E6E3DD] bg-white p-5">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
              <Box className="h-4 w-4 text-[#8C6D32]" />
              <span>Logística e Medidas (Para Frete)</span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <label
                  htmlFor="pe-weight"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                >
                  Peso (kg)
                </label>
                <input
                  id="pe-weight"
                  type="text"
                  inputMode="decimal"
                  placeholder="0.300"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 font-mono text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="pe-width"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                >
                  Largura (cm)
                </label>
                <input
                  id="pe-width"
                  type="text"
                  inputMode="decimal"
                  placeholder="11.00"
                  value={widthCm}
                  onChange={(e) => setWidthCm(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 font-mono text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="pe-height"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                >
                  Altura (cm)
                </label>
                <input
                  id="pe-height"
                  type="text"
                  inputMode="decimal"
                  placeholder="17.00"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 font-mono text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="pe-length"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]"
                >
                  Comprimento (cm)
                </label>
                <input
                  id="pe-length"
                  type="text"
                  inputMode="decimal"
                  placeholder="11.00"
                  value={lengthCm}
                  onChange={(e) => setLengthCm(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-[#E6E3DD] bg-[#FAF9F7] px-3.5 font-mono text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Technical Datasheet PDF Section */}
          <div className="rounded-2xl border border-[#E6E3DD] bg-[#FAF9F7] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#111113]">
                <FileText className="h-4 w-4 text-[#8C6D32]" />
                <span>Ficha Técnica do Produto (PDF)</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => void handlePdfSelect(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingPdf}
                  onClick={() => pdfInputRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#111113] px-3 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5 text-[#C9A96E]" />
                  {uploadingPdf
                    ? 'Enviando PDF...'
                    : technicalSheet
                    ? 'Substituir PDF'
                    : 'Enviar PDF'}
                </button>
                {technicalSheet && product && (
                  <a
                    href={`/api/products/${encodeURIComponent(product.id)}/datasheet`}
                    download
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D9D5CD] bg-white px-2.5 text-xs font-medium text-[#111113] hover:bg-[#F2F0EC]"
                  >
                    <Download className="h-3.5 w-3.5 text-[#8C6D32]" />
                    Baixar
                  </a>
                )}
                {technicalSheet && (
                  <button
                    type="button"
                    onClick={() => {
                      setTechnicalSheet(null);
                      setSheetNotes('');
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#FECACA] bg-white px-2.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>

            {technicalSheet ? (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[#E6E3DD] bg-white px-3 py-2 text-xs">
                  <p className="font-semibold text-[#15803D] truncate">
                    {technicalSheet.fileName}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#71717A] tabular-nums">
                    PDF pronto · será exibido para download na página do produto
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="pe-sheet-notes"
                    className="block text-[11px] font-medium text-[#52525B]"
                  >
                    Nota técnica / revisão (opcional)
                  </label>
                  <input
                    id="pe-sheet-notes"
                    type="text"
                    placeholder="Ex: Rev. 2026 · pH 3.5 · Modo de uso"
                    value={sheetNotes}
                    onChange={(e) => setSheetNotes(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E6E3DD] bg-white px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <p className="mt-2 text-xs text-[#71717A]">
                Nenhum PDF anexado. Envie a ficha técnica em PDF (até 10 MB) para liberar o botão de download na página pública do produto.
              </p>
            )}
          </div>

          {/* Detailed Description Rich Text Editor */}
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
              Descrição Detalhada
            </span>

            <div className="mt-2 overflow-hidden rounded-2xl border border-[#E6E3DD] bg-white">
              {/* Formatting Toolbar */}
              <div className="flex flex-wrap items-center gap-1 border-b border-[#E6E3DD] bg-[#FAF9F7] px-3 py-2">
                <select
                  aria-label="Estilo do texto"
                  value={blockFormat}
                  onChange={(e) =>
                    handleBlockFormatChange(e.target.value as 'p' | 'h3' | 'h4')
                  }
                  className="h-8 rounded-md border border-[#E6E3DD] bg-white px-2.5 text-xs font-medium text-[#111113] focus:border-[#111113] focus:outline-none"
                >
                  <option value="p">Normal</option>
                  <option value="h3">Título</option>
                  <option value="h4">Subtítulo</option>
                </select>

                <span className="mx-1 h-4 w-px bg-[#D9D5CD]" aria-hidden="true" />

                <button
                  type="button"
                  title="Negrito"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execRichCmd('bold');
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#3F3F46] hover:bg-[#EFECE6] hover:text-[#111113]"
                >
                  <Bold className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Itálico"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execRichCmd('italic');
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#3F3F46] hover:bg-[#EFECE6] hover:text-[#111113]"
                >
                  <Italic className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Sublinhado"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execRichCmd('underline');
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#3F3F46] hover:bg-[#EFECE6] hover:text-[#111113]"
                >
                  <Underline className="h-4 w-4" />
                </button>

                <span className="mx-1 h-4 w-px bg-[#D9D5CD]" aria-hidden="true" />

                <button
                  type="button"
                  title="Lista numerada"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execRichCmd('insertOrderedList');
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#3F3F46] hover:bg-[#EFECE6] hover:text-[#111113]"
                >
                  <ListOrdered className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Lista com marcadores"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execRichCmd('insertUnorderedList');
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#3F3F46] hover:bg-[#EFECE6] hover:text-[#111113]"
                >
                  <List className="h-4 w-4" />
                </button>

                <span className="mx-1 h-4 w-px bg-[#D9D5CD]" aria-hidden="true" />

                <button
                  type="button"
                  title="Limpar formatação"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    execRichCmd('removeFormat');
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-[#3F3F46] hover:bg-[#EFECE6] hover:text-[#111113]"
                >
                  <RemoveFormatting className="h-4 w-4" />
                </button>
              </div>

              {/* Editable Rich Text Canvas */}
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                aria-label="Descrição detalhada do produto"
                className="min-h-[180px] p-4 text-sm leading-relaxed text-[#3F3F46] focus:outline-none [&_h3]:mb-1.5 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-[#111113] [&_h4]:mt-3 [&_h4]:mb-1 [&_h4]:text-xs [&_h4]:font-bold [&_h4]:uppercase [&_h4]:tracking-wide [&_h4]:text-[#111113] [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-semibold [&_strong]:text-[#111113] [&_b]:font-semibold [&_b]:text-[#111113]"
              />
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E3DD] bg-white px-6 py-4 rounded-b-2xl">
          <div>
            {isEditing && (
              <button
                type="button"
                disabled={deleting || saving}
                onClick={() => void handleDelete()}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#FECACA] px-3.5 text-xs font-semibold text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deleting ? 'Excluindo...' : 'Excluir produto'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-xl px-5 text-xs font-semibold uppercase tracking-wider text-[#52525B] transition-colors hover:bg-[#F2F0EC] hover:text-[#111113]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || uploadingImage || uploadingPdf}
              className="h-11 rounded-xl bg-[#111113] px-7 text-xs font-semibold uppercase tracking-wider text-[#C9A96E] transition-colors hover:bg-[#27272A] disabled:opacity-50"
            >
              {saving
                ? 'Salvando...'
                : isEditing
                ? 'Atualizar Produto'
                : 'Cadastrar Produto'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
