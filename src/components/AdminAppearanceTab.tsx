import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Palette,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Trash2,
  Type,
  Upload,
  User,
} from 'lucide-react';
import {
  DEFAULT_STORE_THEME,
  FONT_PAIRING_META,
  getContrastTextColor,
  type StoreThemeConfig,
  type ThemeBorderRadius,
  type ThemeButtonStyle,
  type ThemeCardStyle,
  type ThemeFontPairing,
} from '../types/store';

interface AdminAppearanceTabProps {
  adminToken: string;
  initialTheme: StoreThemeConfig;
  onSaved: (nextTheme: StoreThemeConfig) => void;
  onFlash: (message: string) => void;
  onError: (message: string) => void;
}

const COLOR_PRESETS: Array<{
  id: string;
  name: string;
  subtitle: string;
  colors: Pick<
    StoreThemeConfig,
    | 'primaryColor'
    | 'accentColor'
    | 'backgroundColor'
    | 'surfaceColor'
    | 'textColor'
    | 'headerBgColor'
    | 'announcementBgColor'
  >;
}> = [
  {
    id: 'kenzza_editorial',
    name: "K'enzza Editorial",
    subtitle: 'Preto ônix, dourado champanhe e papel quente',
    colors: {
      primaryColor: '#111113',
      accentColor: '#C9A96E',
      backgroundColor: '#FAF9F7',
      surfaceColor: '#FFFFFF',
      textColor: '#111113',
      headerBgColor: '#FAF9F7',
      announcementBgColor: '#111113',
    },
  },
  {
    id: 'atelier_rose',
    name: 'Atelier Rose',
    subtitle: 'Vinho profundo, rosé metálico e marfim suave',
    colors: {
      primaryColor: '#2B1D22',
      accentColor: '#C2858C',
      backgroundColor: '#FDFBFA',
      surfaceColor: '#FFFFFF',
      textColor: '#23171B',
      headerBgColor: '#FDFBFA',
      announcementBgColor: '#2B1D22',
    },
  },
  {
    id: 'botanical_salon',
    name: 'Botanical Salon',
    subtitle: 'Verde floresta, ouro fosco e linho natural',
    colors: {
      primaryColor: '#1B3027',
      accentColor: '#B8975A',
      backgroundColor: '#F7F9F7',
      surfaceColor: '#FFFFFF',
      textColor: '#16241E',
      headerBgColor: '#F7F9F7',
      announcementBgColor: '#1B3027',
    },
  },
  {
    id: 'noir_studio',
    name: 'Noir Studio',
    subtitle: 'Grafite absoluto, dourado vivo e branco puro',
    colors: {
      primaryColor: '#09090B',
      accentColor: '#D4AF37',
      backgroundColor: '#F4F4F5',
      surfaceColor: '#FFFFFF',
      textColor: '#09090B',
      headerBgColor: '#FFFFFF',
      announcementBgColor: '#09090B',
    },
  },
];

const COLOR_FIELDS: Array<{
  key: keyof Pick<
    StoreThemeConfig,
    | 'primaryColor'
    | 'accentColor'
    | 'backgroundColor'
    | 'surfaceColor'
    | 'textColor'
    | 'headerBgColor'
    | 'announcementBgColor'
  >;
  label: string;
  hint: string;
}> = [
  {
    key: 'primaryColor',
    label: 'Cor Primária',
    hint: 'Botões principais, abas ativas e sacola',
  },
  {
    key: 'accentColor',
    label: 'Cor de Destaque',
    hint: 'Detalhes dourados, selos e ícones',
  },
  {
    key: 'backgroundColor',
    label: 'Fundo da Loja',
    hint: 'Cor de fundo geral das páginas',
  },
  {
    key: 'surfaceColor',
    label: 'Superfície dos Cards',
    hint: 'Fundo dos cartões de produtos e painéis',
  },
  {
    key: 'textColor',
    label: 'Texto Principal',
    hint: 'Títulos, preços e descrições principais',
  },
  {
    key: 'headerBgColor',
    label: 'Fundo do Cabeçalho',
    hint: 'Barra superior fixa com logo e menu',
  },
  {
    key: 'announcementBgColor',
    label: 'Barra de Avisos (Topo)',
    hint: 'Faixa promocional acima do menu',
  },
];

export function AdminAppearanceTab({
  adminToken,
  initialTheme,
  onSaved,
  onFlash,
  onError,
}: AdminAppearanceTabProps) {
  const [draft, setDraft] = useState<StoreThemeConfig>(initialTheme);
  const [logoBroken, setLogoBroken] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(initialTheme);
    setLogoBroken(false);
  }, [initialTheme]);

  async function handleLogoFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      onError('A imagem da logo deve ter no máximo 4 MB.');
      return;
    }
    setUploadingLogo(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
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
        onError(data.error || 'Não foi possível enviar a logo.');
        return;
      }
      setDraft((prev) => ({ ...prev, logoUrl: data.url }));
      setLogoBroken(false);
      onFlash('Logo enviada. Clique em "Salvar aparência" para aplicar na loja.');
    } catch {
      onError('Erro ao fazer upload da logo.');
    } finally {
      setUploadingLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const resp = await fetch('/api/admin/theme', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(draft),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível salvar a aparência.');
        return;
      }
      onSaved(data.theme);
      onFlash('Identidade visual, cores e estilos atualizados na loja.');
    } catch {
      onError('Falha de comunicação ao salvar aparência.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setResetting(true);
    try {
      const resp = await fetch('/api/admin/theme/reset', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível restaurar o tema padrão.');
        return;
      }
      setDraft(data.theme);
      setLogoBroken(false);
      onSaved(data.theme);
      onFlash("Tema padrão K'enzza restaurado com sucesso.");
    } catch {
      onError('Falha de comunicação ao restaurar tema padrão.');
    } finally {
      setResetting(false);
    }
  }

  const fontMeta =
    FONT_PAIRING_META[draft.fontPairing] || FONT_PAIRING_META.editorial_luxury;
  const previewRadius =
    draft.borderRadius === 'sharp'
      ? '4px'
      : draft.borderRadius === 'rounded'
      ? '18px'
      : '12px';
  const previewBtnRadius =
    draft.buttonStyle === 'pill'
      ? '9999px'
      : draft.borderRadius === 'sharp'
      ? '4px'
      : '8px';
  const primaryContrast = getContrastTextColor(draft.primaryColor);
  const announcementContrast = getContrastTextColor(draft.announcementBgColor);
  const headerContrast = getContrastTextColor(draft.headerBgColor);

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#111113]">
            Aparência, Logo, Cores e Estilos da Loja
          </h2>
          <p className="mt-0.5 text-xs text-[#71717A]">
            Personalize a identidade visual da vitrine pública com pré-visualização em tempo real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={resetting || saving}
            onClick={() => void handleReset()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-white px-3.5 text-xs font-medium text-[#52525B] hover:bg-[#F2F0EC] hover:text-[#111113] disabled:opacity-50 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {resetting ? 'Restaurando...' : 'Restaurar padrão'}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111113] px-5 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
          >
            <Check className="h-3.5 w-3.5 text-[#C9A96E]" />
            {saving ? 'Salvando...' : 'Salvar aparência'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* LEFT COLUMN: Controls (7 cols) */}
        <div className="space-y-6 xl:col-span-7">
          {/* 1. Logo & Marca */}
          <section className="rounded-xl border border-[#E6E3DD] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#111113]">
              Logo e Nome da Marca
            </h3>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Envie sua logo em PNG transparente, JPG ou WEBP, ou utilize a tipografia oficial da marca.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="theme-brand-name"
                  className="block text-xs font-medium text-[#3F3F46]"
                >
                  Nome exibido (Wordmark)
                </label>
                <input
                  id="theme-brand-name"
                  type="text"
                  maxLength={60}
                  value={draft.brandName}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, brandName: e.target.value }))
                  }
                  placeholder="K'enzza"
                  className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm font-medium text-[#111113] focus:border-[#111113] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="theme-logo-height"
                  className="flex items-center justify-between text-xs font-medium text-[#3F3F46]"
                >
                  <span>Altura da logo no topo</span>
                  <span className="font-mono text-[#71717A] tabular-nums">
                    {draft.logoHeightPx}px
                  </span>
                </label>
                <input
                  id="theme-logo-height"
                  type="range"
                  min={22}
                  max={56}
                  value={draft.logoHeightPx}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      logoHeightPx: Number(e.target.value),
                    }))
                  }
                  className="mt-3 w-full accent-[#111113]"
                />
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <label
                htmlFor="theme-logo-url"
                className="block text-xs font-medium text-[#3F3F46]"
              >
                Arquivo ou URL da logo
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="theme-logo-url"
                  type="text"
                  value={draft.logoUrl}
                  onChange={(e) => {
                    setLogoBroken(false);
                    setDraft((prev) => ({ ...prev, logoUrl: e.target.value }));
                  }}
                  placeholder="https://... ou envie um arquivo PNG/WEBP"
                  className="h-10 min-w-[200px] flex-1 rounded-lg border border-[#D9D5CD] px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleLogoFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#111113] bg-white px-3.5 text-xs font-semibold text-[#111113] hover:bg-[#111113] hover:text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingLogo ? 'Enviando...' : 'Enviar logo'}
                </button>
                {draft.logoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({ ...prev, logoUrl: '' }));
                      setLogoBroken(false);
                    }}
                    className="inline-flex h-10 items-center gap-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 text-xs font-medium text-[#B91C1C] hover:bg-[#FEE2E2]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover
                  </button>
                )}
              </div>

              {draft.logoUrl && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#3F3F46]">
                  <input
                    type="checkbox"
                    checked={draft.showBrandTextWithLogo}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        showBrandTextWithLogo: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded border-[#D9D5CD] accent-[#111113]"
                  />
                  <span>Exibir também o nome da marca ao lado da logo</span>
                </label>
              )}
            </div>
          </section>

          {/* 2. Paletas e Cores */}
          <section className="rounded-xl border border-[#E6E3DD] bg-white p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#111113]">
              <Palette className="h-4 w-4 text-[#8C6D32]" />
              <span>Paletas prontas e cores personalizadas</span>
            </div>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Escolha uma paleta curada em 1 clique ou ajuste cada cor individualmente.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {COLOR_PRESETS.map((preset) => {
                const isSelected =
                  draft.primaryColor.toUpperCase() === preset.colors.primaryColor &&
                  draft.accentColor.toUpperCase() === preset.colors.accentColor &&
                  draft.backgroundColor.toUpperCase() === preset.colors.backgroundColor;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        ...preset.colors,
                      }))
                    }
                    className={`flex items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors ${
                      isSelected
                        ? 'border-[#111113] bg-[#FAF9F7]'
                        : 'border-[#E6E3DD] bg-white hover:border-[#A1A1AA]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111113]">
                        {preset.name}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-[#71717A]">
                        {preset.subtitle}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span
                        className="h-5 w-5 rounded border border-black/10"
                        style={{ backgroundColor: preset.colors.primaryColor }}
                      />
                      <span
                        className="h-5 w-5 rounded border border-black/10"
                        style={{ backgroundColor: preset.colors.accentColor }}
                      />
                      <span
                        className="h-5 w-5 rounded border border-black/10"
                        style={{ backgroundColor: preset.colors.backgroundColor }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3.5 border-t border-[#F2F0EC] pt-5 sm:grid-cols-2">
              {COLOR_FIELDS.map((field) => {
                const val = draft[field.key];
                const pickerVal = /^#[0-9A-Fa-f]{6}$/.test(val)
                  ? val
                  : DEFAULT_STORE_THEME[field.key];
                return (
                  <div
                    key={field.key}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#EFECE6] bg-[#FAF9F7] p-3"
                  >
                    <div className="min-w-0">
                      <label
                        htmlFor={`color-${field.key}`}
                        className="block text-xs font-semibold text-[#111113]"
                      >
                        {field.label}
                      </label>
                      <p className="truncate text-[11px] text-[#71717A]">
                        {field.hint}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <input
                        id={`color-${field.key}`}
                        type="color"
                        value={pickerVal}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            [field.key]: e.target.value.toUpperCase(),
                          }))
                        }
                        className="h-8 w-8 cursor-pointer rounded border border-[#D9D5CD] bg-white p-0.5"
                      />
                      <input
                        type="text"
                        aria-label={`Código hexadecimal de ${field.label}`}
                        maxLength={7}
                        value={val}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            [field.key]: e.target.value.toUpperCase(),
                          }))
                        }
                        className="h-8 w-20 rounded border border-[#D9D5CD] bg-white px-2 font-mono text-xs text-[#111113] uppercase focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3. Tipografia e Estilos */}
          <section className="rounded-xl border border-[#E6E3DD] bg-white p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#111113]">
              <Type className="h-4 w-4 text-[#8C6D32]" />
              <span>Tipografia, Bordas e Estilo dos Componentes</span>
            </div>

            {/* Font Pairings */}
            <div className="mt-4">
              <p className="text-xs font-medium text-[#3F3F46]">
                Combinação de fontes
              </p>
              <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {(Object.keys(FONT_PAIRING_META) as ThemeFontPairing[]).map((key) => {
                  const meta = FONT_PAIRING_META[key];
                  const active = draft.fontPairing === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, fontPairing: key }))
                      }
                      className={`rounded-lg border p-3.5 text-left transition-colors ${
                        active
                          ? 'border-[#111113] bg-[#FAF9F7]'
                          : 'border-[#E6E3DD] bg-white hover:border-[#A1A1AA]'
                      }`}
                    >
                      <p
                        className="text-lg font-semibold leading-tight text-[#111113]"
                        style={{ fontFamily: meta.displayCss }}
                      >
                        {draft.brandName || "K'enzza"}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-[#111113]">
                        {meta.label}
                      </p>
                      <p
                        className="mt-0.5 text-[11px] text-[#71717A]"
                        style={{ fontFamily: meta.sansCss }}
                      >
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Geometry Controls */}
            <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#F2F0EC] pt-5 sm:grid-cols-3">
              <div>
                <p className="text-xs font-medium text-[#3F3F46]">
                  Arredondamento
                </p>
                <div className="mt-2 flex gap-1 rounded-lg bg-[#F2F0EC] p-1">
                  {(
                    [
                      { id: 'sharp', label: 'Reto' },
                      { id: 'balanced', label: 'Padrão' },
                      { id: 'rounded', label: 'Suave' },
                    ] as Array<{ id: ThemeBorderRadius; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, borderRadius: opt.id }))
                      }
                      className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
                        draft.borderRadius === opt.id
                          ? 'bg-white text-[#111113] shadow-xs'
                          : 'text-[#52525B] hover:text-[#111113]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-[#3F3F46]">
                  Estilo dos cards
                </p>
                <div className="mt-2 flex gap-1 rounded-lg bg-[#F2F0EC] p-1">
                  {(
                    [
                      { id: 'bordered', label: 'Borda' },
                      { id: 'elevated', label: 'Sombra' },
                      { id: 'minimal', label: 'Clean' },
                    ] as Array<{ id: ThemeCardStyle; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, cardStyle: opt.id }))
                      }
                      className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
                        draft.cardStyle === opt.id
                          ? 'bg-white text-[#111113] shadow-xs'
                          : 'text-[#52525B] hover:text-[#111113]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-[#3F3F46]">
                  Formato dos botões
                </p>
                <div className="mt-2 flex gap-1 rounded-lg bg-[#F2F0EC] p-1">
                  {(
                    [
                      { id: 'classic', label: 'Clássico' },
                      { id: 'pill', label: 'Pílula' },
                    ] as Array<{ id: ThemeButtonStyle; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, buttonStyle: opt.id }))
                      }
                      className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
                        draft.buttonStyle === opt.id
                          ? 'bg-white text-[#111113] shadow-xs'
                          : 'text-[#52525B] hover:text-[#111113]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: Sticky Live Preview (5 cols) */}
        <div className="xl:col-span-5">
          <div className="sticky top-6 overflow-hidden rounded-xl border border-[#E6E3DD] bg-white">
            <div className="flex items-center justify-between border-b border-[#EFECE6] px-4 py-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111113]">
                <Sparkles className="h-3.5 w-3.5 text-[#8C6D32]" />
                Pré-visualização em tempo real
              </span>
              <span className="text-[11px] text-[#71717A]">Vitrine pública</span>
            </div>

            {/* Simulated Mini Storefront */}
            <div
              className="transition-colors"
              style={{
                backgroundColor: draft.backgroundColor,
                color: draft.textColor,
                fontFamily: fontMeta.sansCss,
              }}
            >
              {/* Announcement Bar */}
              <div
                className="px-3 py-2 text-center text-[10px] font-medium"
                style={{
                  backgroundColor: draft.announcementBgColor,
                  color: announcementContrast,
                }}
              >
                Frete grátis acima de R$ 299,00 · 5% OFF no Pix
              </div>

              {/* Header */}
              <div
                className="flex items-center justify-between gap-3 border-b border-black/10 px-4 py-3"
                style={{
                  backgroundColor: draft.headerBgColor,
                  color: headerContrast,
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {draft.logoUrl && !logoBroken ? (
                    <img
                      src={draft.logoUrl}
                      alt={draft.brandName || "K'enzza"}
                      referrerPolicy="no-referrer"
                      onError={() => setLogoBroken(true)}
                      style={{ height: `${Math.min(40, draft.logoHeightPx)}px` }}
                      className="w-auto max-w-[130px] object-contain"
                    />
                  ) : null}
                  {(!draft.logoUrl || logoBroken || draft.showBrandTextWithLogo) && (
                    <span
                      className="truncate text-lg font-bold tracking-tight"
                      style={{ fontFamily: fontMeta.displayCss }}
                    >
                      {draft.brandName || "K'enzza"}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="flex h-7 w-7 items-center justify-center rounded-md border border-black/15 bg-white/80 text-[#111113]">
                    <User className="h-3.5 w-3.5" />
                  </span>
                  <span
                    className="inline-flex h-7 items-center gap-1.5 px-2.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: draft.primaryColor,
                      color: primaryContrast,
                      borderRadius: previewBtnRadius,
                    }}
                  >
                    <ShoppingBag
                      className="h-3 w-3"
                      style={{ color: draft.accentColor }}
                    />
                    Sacola (1)
                  </span>
                </div>
              </div>

              {/* Preview Body */}
              <div className="space-y-4 p-5">
                <div>
                  <p
                    className="text-[11px] font-semibold"
                    style={{ color: draft.accentColor }}
                  >
                    Catálogo Oficial · Salão Pro
                  </p>
                  <h4
                    className="mt-1 text-2xl font-semibold leading-tight"
                    style={{ fontFamily: fontMeta.displayCss }}
                  >
                    Linhas Profissionais &amp; Home Care
                  </h4>
                </div>

                {/* Preview Product Card */}
                <div
                  className="p-4 transition-all"
                  style={{
                    backgroundColor: draft.surfaceColor,
                    borderRadius: previewRadius,
                    border:
                      draft.cardStyle === 'bordered'
                        ? '1px solid rgba(17,17,19,0.12)'
                        : draft.cardStyle === 'minimal'
                        ? '1px solid transparent'
                        : '1px solid rgba(17,17,19,0.06)',
                    boxShadow:
                      draft.cardStyle === 'elevated'
                        ? '0 10px 24px -10px rgba(17,17,19,0.16)'
                        : 'none',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px] opacity-70">
                    <span>Tratamentos · Engenharia Capilar</span>
                    <span
                      className="font-semibold"
                      style={{ color: draft.accentColor }}
                    >
                      Mais Vendido
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold">
                    All Impact Spell Reconstructor 300ml
                  </p>
                  <p className="mt-1 text-xs opacity-70">
                    Reconstrução molecular imediata para fios sensibilizados.
                  </p>
                  <div className="mt-4 flex items-center justify-between gap-2">
                    <span className="font-mono text-base font-bold tabular-nums">
                      R$ 77,44
                    </span>
                    <span
                      className="inline-flex h-8 items-center px-3.5 text-xs font-semibold"
                      style={{
                        backgroundColor: draft.primaryColor,
                        color: primaryContrast,
                        borderRadius: previewBtnRadius,
                      }}
                    >
                      Adicionar
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
