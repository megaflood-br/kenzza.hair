import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  FolderPlus,
  Image as ImageIcon,
  Pencil,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Product } from '../data/catalog';
import type { StoreCategoryRecord } from '../types/store';

interface AdminCategoriesTabProps {
  adminToken: string;
  categories: StoreCategoryRecord[];
  products: Product[];
  onCategoriesChanged: (nextCategories: StoreCategoryRecord[]) => void;
  onFlash: (message: string) => void;
  onError: (message: string) => void;
}

function slugPreview(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export function AdminCategoriesTab({
  adminToken,
  categories,
  products,
  onCategoriesChanged,
  onFlash,
  onError,
}: AdminCategoriesTabProps) {
  const [newLabel, setNewLabel] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [newDescription, setNewDescription] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newActive, setNewActive] = useState(true);
  const [newShowInHeader, setNewShowInHeader] = useState(false);
  const [creating, setCreating] = useState(false);
  const [uploadingFor, setUploadingFor] = useState<'new' | string | null>(null);
  const newFileRef = useRef<HTMLInputElement | null>(null);
  const editFileRef = useRef<HTMLInputElement | null>(null);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editSubtitle, setEditSubtitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Inline delete confirmation state
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState<string>('');

  const productCountByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.category, (map.get(p.category) || 0) + 1);
    }
    return map;
  }, [products]);

  const activeCount = categories.filter((c) => c.active).length;
  const headerCount = categories.filter((c) => c.active && c.showInHeader).length;

  async function uploadCategoryImage(file: File, target: 'new' | string) {
    if (file.size > 4 * 1024 * 1024) {
      onError('A imagem da categoria deve ter no máximo 4 MB.');
      return;
    }
    setUploadingFor(target);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler imagem'));
        reader.readAsDataURL(file);
      });
      const resp = await fetch('/api/admin/upload-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ dataUrl, fileName: file.name }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível enviar a imagem.');
        return;
      }
      if (target === 'new') {
        setNewImageUrl(data.url);
      } else {
        setEditImageUrl(data.url);
      }
      onFlash('Foto da categoria enviada. Clique em Salvar para confirmar.');
    } catch {
      onError('Erro ao fazer upload da imagem da categoria.');
    } finally {
      setUploadingFor(null);
      if (newFileRef.current) newFileRef.current.value = '';
      if (editFileRef.current) editFileRef.current.value = '';
    }
  }

  function handleFileInput(e: ChangeEvent<HTMLInputElement>, target: 'new' | string) {
    const file = e.target.files?.[0];
    if (file) {
      void uploadCategoryImage(file, target);
    }
  }

  async function handleCreateCategory(e: FormEvent) {
    e.preventDefault();
    const label = newLabel.trim();
    if (label.length < 2) {
      onError('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    setCreating(true);
    try {
      const resp = await fetch('/api/admin/categories', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          label,
          subtitle: newSubtitle.trim(),
          id: slugTouched && newSlug.trim() ? newSlug.trim() : slugPreview(label),
          description: newDescription.trim(),
          imageUrl: newImageUrl.trim(),
          active: newActive,
          showInHeader: newShowInHeader,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível criar a categoria.');
        return;
      }
      onCategoriesChanged(data.categories);
      setNewLabel('');
      setNewSubtitle('');
      setNewSlug('');
      setSlugTouched(false);
      setNewDescription('');
      setNewImageUrl('');
      setNewActive(true);
      setNewShowInHeader(false);
      onFlash(`Categoria "${data.category.label}" criada com sucesso.`);
    } catch {
      onError('Falha de comunicação ao criar categoria.');
    } finally {
      setCreating(false);
    }
  }

  function startEdit(cat: StoreCategoryRecord) {
    setEditingId(cat.id);
    setEditLabel(cat.label);
    setEditSubtitle(cat.subtitle || '');
    setEditDescription(cat.description || '');
    setEditImageUrl(cat.imageUrl || '');
    setDeletingId(null);
  }

  async function handleSaveEdit(categoryId: string) {
    if (editLabel.trim().length < 2) {
      onError('O nome da categoria deve ter pelo menos 2 caracteres.');
      return;
    }
    setBusyId(categoryId);
    try {
      const resp = await fetch(`/api/admin/categories/${encodeURIComponent(categoryId)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          label: editLabel.trim(),
          subtitle: editSubtitle.trim(),
          description: editDescription.trim(),
          imageUrl: editImageUrl.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível atualizar a categoria.');
        return;
      }
      onCategoriesChanged(data.categories);
      setEditingId(null);
      onFlash(`Categoria "${data.category.label}" atualizada.`);
    } catch {
      onError('Erro de conexão ao salvar categoria.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleField(
    cat: StoreCategoryRecord,
    field: 'active' | 'showInHeader'
  ) {
    setBusyId(cat.id);
    try {
      const resp = await fetch(`/api/admin/categories/${encodeURIComponent(cat.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ [field]: !cat[field] }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível atualizar a categoria.');
        return;
      }
      onCategoriesChanged(data.categories);
      onFlash(
        field === 'active'
          ? `Categoria "${cat.label}" ${!cat.active ? 'ativada' : 'ocultada'} na vitrine.`
          : `Categoria "${cat.label}" ${
              !cat.showInHeader ? 'adicionada ao' : 'removida do'
            } menu superior.`
      );
    } catch {
      onError('Erro de conexão ao atualizar categoria.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleMove(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= categories.length) return;
    const reordered = [...categories];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    setBusyId(moved.id);
    try {
      const resp = await fetch('/api/admin/categories/reorder', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ orderedIds: reordered.map((c) => c.id) }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível reordenar categorias.');
        return;
      }
      onCategoriesChanged(data.categories);
    } catch {
      onError('Falha ao salvar nova ordem das categorias.');
    } finally {
      setBusyId(null);
    }
  }

  function openDeleteConfirm(cat: StoreCategoryRecord) {
    setDeletingId(cat.id);
    setEditingId(null);
    const fallback = categories.find((c) => c.id !== cat.id);
    setReassignTargetId(fallback?.id || '');
  }

  async function handleConfirmDelete(cat: StoreCategoryRecord) {
    setBusyId(cat.id);
    try {
      const query = reassignTargetId
        ? `?reassignTo=${encodeURIComponent(reassignTargetId)}`
        : '';
      const resp = await fetch(
        `/api/admin/categories/${encodeURIComponent(cat.id)}${query}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível excluir a categoria.');
        return;
      }
      onCategoriesChanged(data.categories);
      setDeletingId(null);
      onFlash(
        data.movedCount > 0
          ? `Categoria "${cat.label}" removida e ${data.movedCount} produto(s) movido(s).`
          : `Categoria "${cat.label}" removida.`
      );
    } catch {
      onError('Erro de conexão ao excluir categoria.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-[#111113]">
          Gerenciamento de Categorias e Fotos da Home
        </h2>
        <p className="mt-0.5 text-xs text-[#71717A]">
          Defina nome, subtítulo dourado, foto vertical exibida nos cards da página inicial, ordem e visibilidade de cada categoria.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-4">
          <p className="text-xs text-[#71717A]">Total de categorias</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#111113] tabular-nums">
            {categories.length}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-4">
          <p className="text-xs text-[#71717A]">Ativas na vitrine</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
            {activeCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-4">
          <p className="text-xs text-[#71717A]">No menu superior</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#8C6D32] tabular-nums">
            {headerCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-4">
          <p className="text-xs text-[#71717A]">Produtos no catálogo</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#111113] tabular-nums">
            {products.length}
          </p>
        </div>
      </div>

      {/* Create New Category Form */}
      <form
        onSubmit={handleCreateCategory}
        className="rounded-xl border border-[#E6E3DD] bg-white p-5"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-[#111113]">
          <FolderPlus className="h-4 w-4 text-[#8C6D32]" />
          <span>Nova categoria com foto</span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-3">
            <label
              htmlFor="new-cat-label"
              className="block text-xs font-medium text-[#3F3F46]"
            >
              Título no card
            </label>
            <input
              id="new-cat-label"
              type="text"
              required
              maxLength={50}
              placeholder="Ex: Cachos"
              value={newLabel}
              onChange={(e) => {
                setNewLabel(e.target.value);
                if (!slugTouched) {
                  setNewSlug(slugPreview(e.target.value));
                }
              }}
              className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="new-cat-sub"
              className="block text-xs font-medium text-[#3F3F46]"
            >
              Subtítulo dourado (card)
            </label>
            <input
              id="new-cat-sub"
              type="text"
              maxLength={60}
              placeholder="Ex: Definição"
              value={newSubtitle}
              onChange={(e) => setNewSubtitle(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="new-cat-slug"
              className="block text-xs font-medium text-[#3F3F46]"
            >
              Identificador
            </label>
            <input
              id="new-cat-slug"
              type="text"
              maxLength={40}
              placeholder="cachos"
              value={newSlug}
              onChange={(e) => {
                setSlugTouched(true);
                setNewSlug(slugPreview(e.target.value));
              }}
              className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 font-mono text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="new-cat-img"
              className="block text-xs font-medium text-[#3F3F46]"
            >
              Foto vertical do card (3:4)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="new-cat-img"
                type="text"
                placeholder="Envie uma imagem ou cole URL"
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
                className="h-10 min-w-0 flex-1 rounded-lg border border-[#D9D5CD] px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
              />
              <input
                ref={newFileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => handleFileInput(e, 'new')}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingFor === 'new'}
                onClick={() => newFileRef.current?.click()}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-[#111113] bg-white px-3 text-xs font-semibold text-[#111113] hover:bg-[#111113] hover:text-white disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploadingFor === 'new' ? '...' : 'Foto'}
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-[#F2F0EC] pt-4">
          <div className="flex flex-wrap items-center gap-5 text-xs text-[#3F3F46]">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={newActive}
                onChange={(e) => setNewActive(e.target.checked)}
                className="h-4 w-4 rounded border-[#D9D5CD] accent-[#111113]"
              />
              <span>Ativa na vitrine da home</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={newShowInHeader}
                onChange={(e) => setNewShowInHeader(e.target.checked)}
                className="h-4 w-4 rounded border-[#D9D5CD] accent-[#111113]"
              />
              <span>Exibir no menu &ldquo;Para seu cabelo&rdquo;</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#111113] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
          >
            <FolderPlus className="h-3.5 w-3.5 text-[#C9A96E]" />
            {creating ? 'Adicionando...' : 'Adicionar categoria'}
          </button>
        </div>
      </form>

      {/* Existing Categories Table */}
      <div className="overflow-hidden rounded-xl border border-[#E6E3DD] bg-white">
        <div className="border-b border-[#EFECE6] px-5 py-3.5">
          <p className="text-xs font-semibold text-[#111113]">
            Cards de categorias na página inicial ({categories.length})
          </p>
        </div>

        <div className="divide-y divide-[#F2F0EC]">
          {categories.map((cat, idx) => {
            const count = productCountByCategory.get(cat.id) || 0;
            const isEditing = editingId === cat.id;
            const isDeleting = deletingId === cat.id;
            const isBusy = busyId === cat.id;

            return (
              <div key={cat.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  {/* Left: Reorder + Thumbnail + Info */}
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="flex flex-col gap-1 pt-0.5">
                      <button
                        type="button"
                        disabled={idx === 0 || isBusy}
                        onClick={() => void handleMove(idx, -1)}
                        aria-label={`Mover ${cat.label} para cima`}
                        className="flex h-6 w-6 items-center justify-center rounded border border-[#E6E3DD] text-[#52525B] hover:bg-[#F2F0EC] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === categories.length - 1 || isBusy}
                        onClick={() => void handleMove(idx, 1)}
                        aria-label={`Mover ${cat.label} para baixo`}
                        className="flex h-6 w-6 items-center justify-center rounded border border-[#E6E3DD] text-[#52525B] hover:bg-[#F2F0EC] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>

                    {/* Portrait Thumbnail Preview */}
                    <div className="h-14 w-11 shrink-0 overflow-hidden rounded-lg border border-[#E6E3DD] bg-[#18181B]">
                      {(isEditing ? editImageUrl : cat.imageUrl) ? (
                        <img
                          src={isEditing ? editImageUrl : cat.imageUrl}
                          alt={cat.label}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#71717A]">
                          <ImageIcon className="h-4 w-4" />
                        </div>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="flex-1 space-y-2.5">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          <input
                            type="text"
                            value={editLabel}
                            maxLength={50}
                            onChange={(e) => setEditLabel(e.target.value)}
                            placeholder="Título no card"
                            className="h-9 rounded-lg border border-[#111113] px-3 text-sm font-medium text-[#111113] focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editSubtitle}
                            maxLength={60}
                            onChange={(e) => setEditSubtitle(e.target.value)}
                            placeholder="Subtítulo dourado (ex: Home Care)"
                            className="h-9 rounded-lg border border-[#D9D5CD] px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editDescription}
                            maxLength={180}
                            onChange={(e) => setEditDescription(e.target.value)}
                            placeholder="Descrição breve (opcional)"
                            className="h-9 rounded-lg border border-[#D9D5CD] px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={editImageUrl}
                            onChange={(e) => setEditImageUrl(e.target.value)}
                            placeholder="URL da foto do card ou envie arquivo"
                            className="h-9 min-w-[200px] flex-1 rounded-lg border border-[#D9D5CD] px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                          />
                          <input
                            ref={editFileRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={(e) => handleFileInput(e, cat.id)}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={uploadingFor === cat.id}
                            onClick={() => editFileRef.current?.click()}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-[#FAF9F7] px-3 text-xs font-semibold text-[#111113] hover:bg-[#EFECE6]"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            {uploadingFor === cat.id ? 'Enviando...' : 'Trocar foto'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveEdit(cat.id)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111113] px-3.5 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#D9D5CD] px-3 text-xs font-medium text-[#52525B] hover:bg-[#F2F0EC]"
                          >
                            <X className="h-3.5 w-3.5" />
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#111113]">
                            {cat.label}
                          </span>
                          {cat.subtitle && (
                            <>
                              <span aria-hidden="true" className="text-[#D4D4D8]">
                                ·
                              </span>
                              <span className="text-xs font-medium text-[#8C6D32]">
                                {cat.subtitle}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true" className="text-[#D4D4D8]">
                            ·
                          </span>
                          <span className="font-mono text-[11px] text-[#71717A]">
                            {cat.id}
                          </span>
                          <span aria-hidden="true" className="text-[#D4D4D8]">
                            ·
                          </span>
                          <span className="text-xs text-[#52525B] tabular-nums">
                            {count} {count === 1 ? 'produto' : 'produtos'}
                          </span>
                        </div>
                        {cat.description && (
                          <p className="mt-0.5 text-xs text-[#71717A]">
                            {cat.description}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right: Toggles + Edit/Delete */}
                  {!isEditing && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleField(cat, 'showInHeader')}
                        className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          cat.showInHeader
                            ? 'border-[#C9A96E] bg-[#FBF8F1] text-[#8C6D32]'
                            : 'border-[#E6E3DD] bg-white text-[#71717A] hover:text-[#111113]'
                        }`}
                      >
                        {cat.showInHeader ? 'No menu topo' : 'Fora do menu'}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleField(cat, 'active')}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          cat.active
                            ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                            : 'border-[#E6E3DD] bg-[#F4F4F5] text-[#71717A]'
                        }`}
                      >
                        {cat.active ? (
                          <>
                            <Eye className="h-3.5 w-3.5" />
                            Ativa
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3.5 w-3.5" />
                            Oculta
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => startEdit(cat)}
                        aria-label={`Editar ${cat.label}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E6E3DD] text-[#52525B] hover:border-[#111113] hover:text-[#111113]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || categories.length <= 1}
                        onClick={() => openDeleteConfirm(cat)}
                        aria-label={`Excluir ${cat.label}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E6E3DD] text-[#B91C1C] hover:border-[#FECACA] hover:bg-[#FEF2F2] disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Inline Delete Confirmation & Reassignment */}
                {isDeleting && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs">
                    <div className="space-y-1">
                      <p className="font-semibold text-[#991B1B]">
                        Confirmar exclusão de &ldquo;{cat.label}&rdquo;?
                      </p>
                      {count > 0 ? (
                        <div className="flex flex-wrap items-center gap-2 text-[#7F1D1D]">
                          <span>Mover {count} produto(s) vinculados para:</span>
                          <select
                            value={reassignTargetId}
                            onChange={(e) => setReassignTargetId(e.target.value)}
                            className="h-7 rounded border border-[#FCA5A5] bg-white px-2 text-xs font-medium text-[#111113]"
                          >
                            {categories
                              .filter((c) => c.id !== cat.id)
                              .map((other) => (
                                <option key={other.id} value={other.id}>
                                  {other.label}
                                </option>
                              ))}
                          </select>
                        </div>
                      ) : (
                        <p className="text-[#7F1D1D]">
                          Nenhum produto vinculado a esta categoria.
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleConfirmDelete(cat)}
                        className="h-8 rounded-md bg-[#B91C1C] px-3 text-xs font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50"
                      >
                        Confirmar exclusão
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingId(null)}
                        className="h-8 rounded-md border border-[#D9D5CD] bg-white px-3 text-xs font-medium text-[#111113] hover:bg-[#FAF9F7]"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
