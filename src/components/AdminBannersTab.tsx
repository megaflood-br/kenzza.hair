import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BannerCtaAction,
  HeroBannerItem,
  StoreBannersConfig,
} from '../types/store';

interface AdminBannersTabProps {
  adminToken: string;
  initialBanners: StoreBannersConfig;
  onSaved: (next: StoreBannersConfig) => void;
  onFlash: (msg: string) => void;
  onError: (msg: string) => void;
}

const DEFAULT_BANNER_IMAGE = '/src/assets/images/hero_kenzza_salon_1796348734133.jpg';

const CTA_ACTIONS: Array<{ value: BannerCtaAction; label: string }> = [
  { value: 'catalog', label: 'Rolar para o Catálogo' },
  { value: 'tratamentos', label: 'Filtrar: Tratamentos' },
  { value: 'coloracao', label: 'Filtrar: Coloração' },
  { value: 'home_care', label: 'Filtrar: Home Care' },
  { value: 'salon_login', label: 'Abrir Login Salão Pro' },
  { value: 'custom_url', label: 'Link personalizado (https://)' },
];

export function AdminBannersTab({
  adminToken,
  initialBanners,
  onSaved,
  onFlash,
  onError,
}: AdminBannersTabProps) {
  const [announcementEnabled, setAnnouncementEnabled] = useState(
    initialBanners.announcement.enabled
  );
  const [announcementText, setAnnouncementText] = useState(
    initialBanners.announcement.text
  );
  const [heroBanners, setHeroBanners] = useState<HeroBannerItem[]>(
    initialBanners.heroBanners.length > 0
      ? initialBanners.heroBanners
      : [
          {
            id: 'hero-principal-kenzza',
            active: true,
            order: 0,
            layout: 'split',
            showTextOverlay: true,
            kicker: "K'enzza Hair Professional · kenzza.com.br",
            title: 'Engenharia capilar de salão com compra em segundos.',
            subtitle:
              'Reconstrução molecular, coloração KColor e nutrição botânica Ecotherapy.',
            ctaLabel: 'Explorar catálogo',
            ctaAction: 'catalog',
            imageUrl: DEFAULT_BANNER_IMAGE,
          },
        ]
  );
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function updateBanner(index: number, patch: Partial<HeroBannerItem>) {
    setHeroBanners((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  }

  function handleAddBanner() {
    if (heroBanners.length >= 10) {
      onError('Limite máximo de 10 banners atingido.');
      return;
    }
    const newBanner: HeroBannerItem = {
      id: `banner-${Date.now().toString(36)}`,
      active: true,
      order: heroBanners.length,
      layout: 'full_image',
      showTextOverlay: true,
      kicker: "Campanha K'enzza",
      title: 'Nova Campanha Profissional',
      subtitle: 'Condições exclusivas para consumidor final e salões conectados.',
      ctaLabel: 'Ver produtos',
      ctaAction: 'catalog',
      imageUrl: DEFAULT_BANNER_IMAGE,
    };
    setHeroBanners((prev) => [...prev, newBanner]);
  }

  function handleMoveBanner(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= heroBanners.length) return;
    setHeroBanners((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next.map((b, i) => ({ ...b, order: i }));
    });
  }

  function handleDeleteBanner(index: number) {
    if (heroBanners.length <= 1) {
      onError('Mantenha pelo menos 1 banner configurado na loja.');
      return;
    }
    setHeroBanners((prev) =>
      prev.filter((_, i) => i !== index).map((b, i) => ({ ...b, order: i }))
    );
  }

  async function handleImageUpload(
    index: number,
    field: 'imageUrl' | 'mobileImageUrl',
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onError('Formato inválido. Envie PNG, JPG ou WEBP.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      onError('A imagem do banner deve ter no máximo 3 MB.');
      return;
    }

    const key = `${index}:${field}`;
    setUploadingKey(key);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo.'));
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
      if (!resp.ok || !data.url) {
        onError(data.error || 'Não foi possível enviar a imagem do banner.');
        return;
      }
      updateBanner(index, { [field]: data.url });
      onFlash('Imagem enviada com sucesso. Clique em Salvar banners para publicar.');
    } catch {
      onError('Falha ao enviar a imagem do banner.');
    } finally {
      setUploadingKey(null);
    }
  }

  async function handleSaveAll(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: StoreBannersConfig = {
        announcement: {
          enabled: announcementEnabled,
          text: announcementText.trim(),
        },
        heroBanners: heroBanners.map((b, i) => ({ ...b, order: i })),
      };
      const resp = await fetch('/api/admin/banners', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Erro ao salvar banners.');
        return;
      }
      onSaved(data.banners);
      onFlash('Banners da loja salvos e publicados no frontend.');
    } catch {
      onError('Erro de conexão ao salvar banners.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSaveAll} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#111113]">
            Banners do Frontend & Barra de Aviso
          </h2>
          <p className="mt-0.5 text-xs text-[#71717A]">
            Personalize a barra superior e os banners principais da loja (com suporte a carrossel, arte cheia ou layout editorial).
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleAddBanner}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-white px-3.5 text-xs font-semibold text-[#111113] transition-colors hover:border-[#111113] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Novo banner
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111113] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5 text-[#C9A96E]" />
            {saving ? 'Salvando...' : 'Salvar banners'}
          </button>
        </div>
      </div>

      {/* Top Announcement Bar Config */}
      <div className="rounded-xl border border-[#E6E3DD] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F2F0EC] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#111113]">
              Barra de aviso superior
            </h3>
            <p className="text-xs text-[#71717A]">
              Faixa preta fina exibida acima do menu principal da loja.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAnnouncementEnabled((prev) => !prev)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              announcementEnabled
                ? 'border-[#111113] bg-[#111113] text-white'
                : 'border-[#D9D5CD] bg-white text-[#52525B]'
            }`}
          >
            {announcementEnabled ? (
              <>
                <Eye className="h-3.5 w-3.5 text-[#C9A96E]" /> Visível
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5" /> Oculta
              </>
            )}
          </button>
        </div>

        <div>
          <label
            htmlFor="banner-announcement-text"
            className="block text-xs font-medium text-[#3F3F46]"
          >
            Texto personalizado (deixe vazio para usar o texto automático de frete grátis e Pix)
          </label>
          <input
            id="banner-announcement-text"
            type="text"
            maxLength={220}
            value={announcementText}
            onChange={(e) => setAnnouncementText(e.target.value)}
            placeholder="Ex: Frete grátis acima de R$ 299,00 · Envio imediato via Melhor Envio"
            className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
          />
        </div>
      </div>

      {/* Hero Banners List */}
      <div className="space-y-4">
        {heroBanners.map((banner, index) => (
          <div
            key={banner.id}
            className="rounded-xl border border-[#E6E3DD] bg-white p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F2F0EC] pb-3.5">
              <div className="flex items-center gap-2.5 text-xs">
                <span className="font-mono font-bold text-[#111113]">
                  Banner {String(index + 1).padStart(2, '0')}
                </span>
                <span aria-hidden="true" className="text-[#D4D4D8]">
                  ·
                </span>
                <span className={banner.active ? 'font-semibold text-[#15803D]' : 'text-[#71717A]'}>
                  {banner.active ? 'Ativo na vitrine' : 'Oculto'}
                </span>
                <span aria-hidden="true" className="text-[#D4D4D8]">
                  ·
                </span>
                <span className="text-[#71717A]">
                  {banner.layout === 'full_image' ? 'Imagem cheia' : 'Editorial Split'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => handleMoveBanner(index, -1)}
                  title="Mover para cima"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DD] text-[#52525B] hover:border-[#111113] hover:text-[#111113] disabled:opacity-40"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={index === heroBanners.length - 1}
                  onClick={() => handleMoveBanner(index, 1)}
                  title="Mover para baixo"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E3DD] text-[#52525B] hover:border-[#111113] hover:text-[#111113] disabled:opacity-40"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateBanner(index, { active: !banner.active })}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    banner.active
                      ? 'border-[#111113] bg-[#111113] text-white'
                      : 'border-[#D9D5CD] bg-white text-[#52525B]'
                  }`}
                >
                  {banner.active ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {banner.active ? 'Ativo' : 'Oculto'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteBanner(index)}
                  title="Remover banner"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left: Images & Visual Preview */}
              <div className="space-y-4 lg:col-span-5">
                <div className="overflow-hidden rounded-lg border border-[#E6E3DD] bg-[#18181B]">
                  {banner.imageUrl ? (
                    <img
                      src={banner.imageUrl}
                      alt={banner.title || `Preview Banner ${index + 1}`}
                      referrerPolicy="no-referrer"
                      className="aspect-[16/9] w-full object-cover"
                    />
                  ) : (
                    <div className="flex aspect-[16/9] w-full items-center justify-center text-[#A1A1AA]">
                      <ImageIcon className="h-8 w-8" />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#111113] px-3.5 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap">
                    <Upload className="h-3.5 w-3.5 text-[#C9A96E]" />
                    {uploadingKey === `${index}:imageUrl`
                      ? 'Enviando...'
                      : 'Enviar imagem Desktop'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={uploadingKey !== null}
                      onChange={(e) => void handleImageUpload(index, 'imageUrl', e)}
                    />
                  </label>

                  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs font-semibold text-[#111113] hover:border-[#111113] whitespace-nowrap">
                    <Upload className="h-3.5 w-3.5 text-[#8C6D32]" />
                    {uploadingKey === `${index}:mobileImageUrl`
                      ? 'Enviando...'
                      : banner.mobileImageUrl
                      ? 'Trocar Mobile'
                      : 'Imagem Mobile (opcional)'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={uploadingKey !== null}
                      onChange={(e) => void handleImageUpload(index, 'mobileImageUrl', e)}
                    />
                  </label>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#52525B]">
                    URL da imagem Desktop (PNG, JPG ou WEBP)
                  </label>
                  <input
                    type="text"
                    value={banner.imageUrl}
                    onChange={(e) => updateBanner(index, { imageUrl: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-1.5 font-mono text-[11px] text-[#111113] focus:border-[#111113] focus:outline-none"
                  />
                </div>

                {banner.mobileImageUrl && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#52525B]">
                    <span className="truncate font-mono">
                      Mobile: {banner.mobileImageUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateBanner(index, { mobileImageUrl: undefined })}
                      className="text-[#B91C1C] underline shrink-0"
                    >
                      Remover mobile
                    </button>
                  </div>
                )}
              </div>

              {/* Right: Content & Layout Controls */}
              <div className="space-y-4 lg:col-span-7">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#3F3F46]">
                      Estilo de exibição
                    </label>
                    <select
                      value={banner.layout}
                      onChange={(e) =>
                        updateBanner(index, {
                          layout: e.target.value as 'split' | 'full_image',
                        })
                      }
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 py-2 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                    >
                      <option value="split">Editorial Split (Fundo escuro + Foto)</option>
                      <option value="full_image">Banner Imagem Cheia (Largura total)</option>
                    </select>
                  </div>

                  <div className="flex items-end">
                    <label className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 text-xs font-medium text-[#111113]">
                      <input
                        type="checkbox"
                        checked={banner.showTextOverlay}
                        onChange={(e) =>
                          updateBanner(index, { showTextOverlay: e.target.checked })
                        }
                        className="h-4 w-4 accent-[#111113]"
                      />
                      Exibir textos e botão sobre o banner
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#3F3F46]">
                      Subtítulo superior (Kicker)
                    </label>
                    <input
                      type="text"
                      maxLength={90}
                      value={banner.kicker}
                      onChange={(e) => updateBanner(index, { kicker: e.target.value })}
                      placeholder="Ex: K'enzza Hair Professional · Lançamento"
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#3F3F46]">
                      Texto do botão (CTA)
                    </label>
                    <input
                      type="text"
                      maxLength={50}
                      value={banner.ctaLabel}
                      onChange={(e) => updateBanner(index, { ctaLabel: e.target.value })}
                      placeholder="Ex: Explorar catálogo"
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#3F3F46]">
                    Título principal
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={banner.title}
                    onChange={(e) => updateBanner(index, { title: e.target.value })}
                    placeholder="Ex: Engenharia capilar de salão com compra em segundos."
                    className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs font-medium text-[#111113] focus:border-[#111113] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#3F3F46]">
                    Descrição
                  </label>
                  <textarea
                    rows={2}
                    maxLength={320}
                    value={banner.subtitle}
                    onChange={(e) => updateBanner(index, { subtitle: e.target.value })}
                    className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#3F3F46]">
                      Ação ao clicar no banner / botão
                    </label>
                    <select
                      value={banner.ctaAction}
                      onChange={(e) =>
                        updateBanner(index, {
                          ctaAction: e.target.value as BannerCtaAction,
                        })
                      }
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 py-2 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                    >
                      {CTA_ACTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {banner.ctaAction === 'custom_url' && (
                    <div>
                      <label className="block text-xs font-medium text-[#3F3F46]">
                        Link de destino (https:// ou #catalogo)
                      </label>
                      <input
                        type="text"
                        value={banner.ctaUrl || ''}
                        onChange={(e) => updateBanner(index, { ctaUrl: e.target.value })}
                        placeholder="https://kenzza.hair/#catalogo"
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </form>
  );
}
