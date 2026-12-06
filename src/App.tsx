import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  LifeBuoy,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  Search,
  ShieldCheck,
  ShoppingBag,
  User,
  X,
} from 'lucide-react';
import {
  FREE_SHIPPING_THRESHOLD_CENTS,
  MAX_INSTALLMENTS,
  PIX_DISCOUNT_RATE,
  PRODUCTS,
  PROFESSIONAL_DISCOUNT_RATE,
  formatBRL,
  resolveVariantPriceCents,
  type AccountProfileType,
  type Product,
  type ProductCategory,
} from './data/catalog';
import { AdminPanel } from './components/AdminPanel';
import { CartDrawer } from './components/CartDrawer';
import {
  CustomerAccountModal,
  type CustomerAccountTab,
} from './components/CustomerAccountModal';
import { ExpressCheckout } from './components/ExpressCheckout';
import { OtpAuthPanel } from './components/OtpAuthPanel';
import { ProductDetailModal } from './components/ProductDetailModal';
import { ProductMedia } from './components/ProductMedia';
import {
  DEFAULT_STORE_CATEGORIES,
  DEFAULT_STORE_THEME,
  FONT_PAIRING_META,
  getContrastTextColor,
  type CartItem,
  type HeroBannerItem,
  type OrderRecord,
  type StoreBannersConfig,
  type StoreCategoryRecord,
  type StoreSettings,
  type StoreThemeConfig,
  type UserProfile,
} from './types/store';

const HERO_IMAGE = '/src/assets/images/hero_kenzza_salon_1796348734133.jpg';

const DEFAULT_HERO_BANNER: HeroBannerItem = {
  id: 'hero-principal-kenzza',
  active: true,
  order: 0,
  layout: 'split',
  showTextOverlay: true,
  kicker: "K'enzza Hair Professional · kenzza.com.br",
  title: 'Engenharia capilar de salão com compra em segundos.',
  subtitle:
    'Reconstrução molecular, coloração KColor e nutrição botânica Ecotherapy. Entre sem senha via WhatsApp ou SMS e finalize com Pix ou 12x seguros na InfinitePay.',
  ctaLabel: 'Explorar catálogo',
  ctaAction: 'catalog',
  imageUrl: HERO_IMAGE,
};

export default function App() {
  const [view, setView] = useState<'store' | 'checkout' | 'admin'>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'store'
  );
  const [catalogProducts, setCatalogProducts] = useState<Product[]>(PRODUCTS);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>({
    professionalDiscountRate: PROFESSIONAL_DISCOUNT_RATE,
    consumerMarkupPercent: 100,
    salonMarkupPercent: 50,
    pixDiscountRate: PIX_DISCOUNT_RATE,
    freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
    pacPriceCents: 1890,
    sedexPriceCents: 3190,
    maxInstallments: MAX_INSTALLMENTS,
    enablePix: true,
    enableCreditCard: true,
    enableWhatsapp: true,
    enableSms: true,
  });

  const [storeBanners, setStoreBanners] = useState<StoreBannersConfig>({
    announcement: { enabled: true, text: '' },
    heroBanners: [DEFAULT_HERO_BANNER],
  });
  const [storeCategories, setStoreCategories] = useState<StoreCategoryRecord[]>(
    DEFAULT_STORE_CATEGORIES
  );
  const [storeTheme, setStoreTheme] = useState<StoreThemeConfig>(DEFAULT_STORE_THEME);
  const [logoBroken, setLogoBroken] = useState(false);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [showAnnouncement, setShowAnnouncement] = useState(true);
  const [activeCategory, setActiveCategory] = useState<'all' | ProductCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [accountProfile, setAccountProfile] = useState<AccountProfileType>('consumer');

  // Auth held strictly in React memory (never localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authDefaultProfile, setAuthDefaultProfile] =
    useState<AccountProfileType>('consumer');

  // Shopping bag, PDP modal, orders drawer
  const [cart, setCart] = useState<CartItem[]>([
    { productId: 'all-impact-spell', variantId: 'all-impact-300ml', quantity: 1 },
  ]);
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<CustomerAccountTab>('profile');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [failedBannerIds, setFailedBannerIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!accountMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  // Salon pricing is strictly locked unless customer account is connected
  const isSalonConnected = Boolean(user && authToken && user.accountType === 'professional');
  const effectiveProfile: AccountProfileType =
    isSalonConnected && accountProfile === 'professional' ? 'professional' : 'consumer';

  const fetchLiveCatalog = useCallback(async (tokenOverride?: string | null) => {
    try {
      const tokenToUse = tokenOverride !== undefined ? tokenOverride : authToken;
      const resp = await fetch(
        '/api/catalog',
        tokenToUse ? { headers: { Authorization: `Bearer ${tokenToUse}` } } : undefined
      );
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.products)) setCatalogProducts(data.products);
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          setStoreCategories(data.categories);
        }
        if (data.theme && typeof data.theme === 'object') {
          setStoreTheme((prev) => ({ ...prev, ...data.theme }));
          setLogoBroken(false);
        }
        if (data.settings) setStoreSettings(data.settings);
        if (data.banners && typeof data.banners === 'object') {
          setStoreBanners({
            announcement: {
              enabled: data.banners.announcement?.enabled !== false,
              text: String(data.banners.announcement?.text || ''),
            },
            heroBanners:
              Array.isArray(data.banners.heroBanners) && data.banners.heroBanners.length > 0
                ? data.banners.heroBanners
                : [DEFAULT_HERO_BANNER],
          });
          setActiveSlideIndex(0);
        }
      }
    } catch {
      // Keep initial fallback catalog
    }
  }, [authToken]);

  // Apply dynamic store theme CSS variables cleanly on document root
  useEffect(() => {
    const root = document.documentElement;
    const isHex = (v: string) => /^#[0-9A-Fa-f]{6}$/.test(v);
    const primary = isHex(storeTheme.primaryColor) ? storeTheme.primaryColor : '#111113';
    const accent = isHex(storeTheme.accentColor) ? storeTheme.accentColor : '#C9A96E';
    const bg = isHex(storeTheme.backgroundColor) ? storeTheme.backgroundColor : '#FAF9F7';
    const surface = isHex(storeTheme.surfaceColor) ? storeTheme.surfaceColor : '#FFFFFF';
    const text = isHex(storeTheme.textColor) ? storeTheme.textColor : '#111113';
    const headerBg = isHex(storeTheme.headerBgColor) ? storeTheme.headerBgColor : '#FAF9F7';
    const annBg = isHex(storeTheme.announcementBgColor)
      ? storeTheme.announcementBgColor
      : '#111113';
    const fontMeta =
      FONT_PAIRING_META[storeTheme.fontPairing] || FONT_PAIRING_META.editorial_luxury;
    const cardRadius =
      storeTheme.borderRadius === 'sharp'
        ? '4px'
        : storeTheme.borderRadius === 'rounded'
        ? '18px'
        : '12px';
    const btnRadius =
      storeTheme.buttonStyle === 'pill'
        ? '9999px'
        : storeTheme.borderRadius === 'sharp'
        ? '4px'
        : '8px';

    root.style.setProperty('--store-bg', bg);
    root.style.setProperty('--store-surface', surface);
    root.style.setProperty('--store-primary', primary);
    root.style.setProperty('--store-primary-contrast', getContrastTextColor(primary));
    root.style.setProperty('--store-accent', accent);
    root.style.setProperty('--store-text', text);
    root.style.setProperty('--store-header-bg', headerBg);
    root.style.setProperty('--store-announcement-bg', annBg);
    root.style.setProperty('--store-radius', cardRadius);
    root.style.setProperty('--store-btn-radius', btnRadius);
    root.style.setProperty('--store-font-display', fontMeta.displayCss);
    root.style.setProperty('--store-font-sans', fontMeta.sansCss);
  }, [storeTheme]);

  useEffect(() => {
    void fetchLiveCatalog();
  }, [fetchLiveCatalog]);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/session', { credentials: 'include' })
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data) => {
        if (!active || !data?.authenticated || !data.token || !data.user) return;
        setAuthToken(data.token);
        setUser(data.user);
        setAccountProfile(data.user.accountType);
      })
      .catch(() => {
        // Ignore network errors on initial silent session restore
      });
    return () => {
      active = false;
    };
  }, []);

  const trackStoreEvent = useCallback(
    (type: 'page_view' | 'product_view' | 'add_to_cart', productId?: string) => {
      void fetch('/api/analytics/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, ...(productId ? { productId } : {}) }),
        keepalive: true,
      }).catch(() => {
        // Non-blocking telemetry
      });
    },
    []
  );

  useEffect(() => {
    if (view === 'store') {
      trackStoreEvent('page_view');
    }
  }, [view, trackStoreEvent]);

  useEffect(() => {
    if (selectedProduct?.id) {
      trackStoreEvent('product_view', selectedProduct.id);
    }
  }, [selectedProduct?.id, trackStoreEvent]);

  const activeHeroBanners = useMemo(() => {
    const visible = storeBanners.heroBanners.filter((b) => b.active);
    return visible.length > 0 ? visible : [DEFAULT_HERO_BANNER];
  }, [storeBanners.heroBanners]);

  useEffect(() => {
    if (activeHeroBanners.length <= 1 || view !== 'store') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      setActiveSlideIndex((prev) => (prev + 1) % activeHeroBanners.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [activeHeroBanners.length, view]);

  function handleBannerAction(banner: HeroBannerItem) {
    if (banner.ctaAction === 'tratamentos') {
      navigateToCategory('tratamentos');
    } else if (banner.ctaAction === 'coloracao') {
      navigateToCategory('coloracao');
    } else if (banner.ctaAction === 'home_care') {
      navigateToCategory('home_care');
    } else if (banner.ctaAction === 'salon_login') {
      void handleSelectPricingProfile('professional');
    } else if (banner.ctaAction === 'custom_url' && banner.ctaUrl) {
      if (banner.ctaUrl.startsWith('#')) {
        document
          .getElementById(banner.ctaUrl.slice(1))
          ?.scrollIntoView({ behavior: 'smooth' });
      } else if (banner.ctaUrl.startsWith('/') && !banner.ctaUrl.startsWith('//')) {
        window.history.pushState({}, '', banner.ctaUrl);
      } else if (banner.ctaUrl.startsWith('https://')) {
        const link = document.createElement('a');
        link.href = banner.ctaUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.click();
      }
    } else {
      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
    }
  }

  useEffect(() => {
    function handlePopState() {
      setView(window.location.pathname.startsWith('/admin') ? 'admin' : 'store');
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function navigateView(nextView: 'store' | 'checkout' | 'admin') {
    setView(nextView);
    const targetPath = nextView === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const totalCartItems = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalogProducts.filter((product) => {
      const matchesCategory =
        activeCategory === 'all' || product.category === activeCategory;
      if (!matchesCategory) return false;
      if (!q) return true;
      return (
        product.name.toLowerCase().includes(q) ||
        product.line.toLowerCase().includes(q) ||
        product.shortDescription.toLowerCase().includes(q) ||
        product.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, catalogProducts, searchQuery]);

  function showToast(message: string) {
    setToastMessage(message);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === message ? null : prev));
    }, 2800);
  }

  const loadUserOrders = useCallback(async (token: string) => {
    setOrdersLoading(true);
    try {
      const resp = await fetch('/api/orders', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        setOrders(Array.isArray(data.orders) ? data.orders : []);
      }
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const handleRefreshOrders = useCallback(() => {
    if (authToken) {
      void loadUserOrders(authToken);
    }
  }, [authToken, loadUserOrders]);

  useEffect(() => {
    if (accountModalOpen && authToken) {
      void loadUserOrders(authToken);
    }
  }, [accountModalOpen, authToken, loadUserOrders]);

  function openAccountModal(tab: CustomerAccountTab) {
    setAccountModalTab(tab);
    setAccountModalOpen(true);
  }

  function handleUserUpdated(nextUser: UserProfile) {
    setUser(nextUser);
    setAccountProfile(nextUser.accountType);
    if (authToken) {
      void fetchLiveCatalog(authToken);
    }
  }

  function handleAuthenticated(token: string, nextUser: UserProfile) {
    setAuthToken(token);
    setUser(nextUser);
    setAccountProfile(nextUser.accountType);
    setAuthModalOpen(false);
    showToast(
      nextUser.accountType === 'professional'
        ? `Cadastro Salão conectado em +55 ${nextUser.formattedPhone} · Preços exclusivos liberados.`
        : `Acesso confirmado em +55 ${nextUser.formattedPhone}`
    );
    void fetchLiveCatalog(token);
    void loadUserOrders(token);
  }

  async function handleSelectPricingProfile(nextProfile: AccountProfileType) {
    if (nextProfile === 'consumer') {
      setAccountProfile('consumer');
      return;
    }

    // Must be connected to view or activate Salon prices
    if (!user || !authToken) {
      setAuthDefaultProfile('professional');
      setAuthModalOpen(true);
      showToast('Conecte seu cadastro via WhatsApp ou SMS para liberar os preços de Salão.');
      return;
    }

    if (user.accountType !== 'professional') {
      try {
        const resp = await fetch('/api/auth/profile', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ accountType: 'professional' }),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.user) setUser(data.user);
        }
      } catch {
        // Keep trying catalog fetch
      }
    }

    setAccountProfile('professional');
    await fetchLiveCatalog(authToken);
    showToast('Tabela Salão conectada e liberada.');
  }

  function handleSignOut() {
    void fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }).catch(() => {
      // Ignore logout network error
    });
    setAuthToken(null);
    setUser(null);
    setAccountProfile('consumer');
    setOrders([]);
    setAccountModalOpen(false);
    void fetchLiveCatalog(null);
    showToast('Você saiu da sua conta. Exibindo preços para consumidor final.');
  }

  function addToCart(productId: string, variantId: string, quantity = 1) {
    trackStoreEvent('add_to_cart', productId);
    setCart((prev) => {
      const existing = prev.find(
        (item) => item.productId === productId && item.variantId === variantId
      );
      if (existing) {
        return prev.map((item) =>
          item.productId === productId && item.variantId === variantId
            ? { ...item, quantity: Math.min(20, item.quantity + quantity) }
            : item
        );
      }
      return [...prev, { productId, variantId, quantity }];
    });
    showToast('Produto adicionado à sacola.');
  }

  function updateCartQty(productId: string, variantId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((item) =>
          item.productId === productId && item.variantId === variantId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  }

  function removeCartItem(productId: string, variantId: string) {
    setCart((prev) =>
      prev.filter(
        (item) => !(item.productId === productId && item.variantId === variantId)
      )
    );
  }

  function handleBuyNow(productId: string, variantId: string, quantity = 1) {
    addToCart(productId, variantId, quantity);
    setSelectedProduct(null);
    setCartOpen(false);
    setView('checkout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleOrderPaid(order: OrderRecord) {
    setCart([]);
    setOrders((prev) => [order, ...prev.filter((o) => o.orderNsu !== order.orderNsu)]);
  }

  function navigateToCategory(cat: 'all' | ProductCategory) {
    setView('store');
    setActiveCategory(cat);
    window.setTimeout(() => {
      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
    }, 40);
  }

  if (view === 'admin') {
    return (
      <AdminPanel
        onBackToStore={() => navigateView('store')}
        onCatalogMutated={() => void fetchLiveCatalog()}
      />
    );
  }

  const pixDiscountPercent = Math.round(storeSettings.pixDiscountRate * 100);

  const currentBanner =
    activeHeroBanners[activeSlideIndex % activeHeroBanners.length] || DEFAULT_HERO_BANNER;

  const visibleCategories = storeCategories.filter((c) => c.active);
  const headerCategories = visibleCategories.filter((c) => c.showInHeader).slice(0, 4);
  const filterCategories: Array<{ id: 'all' | ProductCategory; label: string }> = [
    { id: 'all', label: 'Todos' },
    ...visibleCategories.map((c) => ({ id: c.id, label: c.label })),
  ];
  const announcementTextColor = getContrastTextColor(storeTheme.announcementBgColor);
  const headerTextColor = getContrastTextColor(storeTheme.headerBgColor);
  const brandLabel = storeTheme.brandName?.trim() || "K'enzza";
  const hasVisibleLogo = Boolean(storeTheme.logoUrl && !logoBroken);

  const productCardStyleClass =
    storeTheme.cardStyle === 'elevated'
      ? 'border border-black/5 shadow-md hover:shadow-lg'
      : storeTheme.cardStyle === 'minimal'
      ? 'border border-transparent hover:border-black/10'
      : 'border border-[#E6E3DD] hover:shadow-md';

  return (
    <div className="min-h-screen bg-[var(--store-bg)] text-[var(--store-text)]">
      {/* Slim Dismissible Announcement Bar (<= 36px, editable in /admin -> Banners) */}
      {showAnnouncement && storeBanners.announcement.enabled && (
        <div
          className="bg-[var(--store-announcement-bg)]"
          style={{ color: announcementTextColor }}
        >
          <div className="mx-auto flex h-9 max-w-[1440px] items-center justify-between px-4 text-xs sm:px-8">
            <span className="w-6 shrink-0" aria-hidden="true" />
            <p className="truncate text-center font-medium tracking-wide tabular-nums">
              {storeBanners.announcement.text.trim()
                ? storeBanners.announcement.text.trim()
                : `Frete grátis acima de ${formatBRL(
                    storeSettings.freeShippingThresholdCents
                  )} · ${pixDiscountPercent}% OFF no Pix ou até ${
                    storeSettings.maxInstallments
                  }x via InfinitePay`}
            </p>
            <button
              type="button"
              onClick={() => setShowAnnouncement(false)}
              aria-label="Dispensar aviso"
              className="flex h-6 w-6 shrink-0 items-center justify-center opacity-70 transition-opacity hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Strict 3-Zone Top Bar Contract */}
      <header
        className="sticky top-0 z-40 border-b border-black/10 bg-[var(--store-header-bg)]/95 backdrop-blur-sm"
        style={{ color: headerTextColor }}
      >
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-8">
          {/* Zone 1: Brand Logo or Single-Line Wordmark */}
          <button
            type="button"
            onClick={() => {
              setView('store');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            {hasVisibleLogo && (
              <img
                src={storeTheme.logoUrl}
                alt={brandLabel}
                referrerPolicy="no-referrer"
                onError={() => setLogoBroken(true)}
                style={{ height: `${storeTheme.logoHeightPx}px` }}
                className="w-auto max-w-[180px] object-contain"
              />
            )}
            {(!hasVisibleLogo || storeTheme.showBrandTextWithLogo) && (
              <span className="font-display text-2xl font-bold tracking-tight">
                {brandLabel}
              </span>
            )}
          </button>

          {/* Zone 2: Dynamic Storefront Category Navigation */}
          <nav
            aria-label="Navegação principal"
            className="hidden items-center gap-7 text-sm font-medium opacity-80 md:flex"
          >
            {headerCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => navigateToCategory(cat.id)}
                className="transition-opacity hover:opacity-100 whitespace-nowrap shrink-0"
              >
                {cat.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setView('store');
                void handleSelectPricingProfile('professional');
                if (user) {
                  window.setTimeout(() => {
                    document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
                  }, 40);
                }
              }}
              className="transition-opacity hover:opacity-100 whitespace-nowrap shrink-0"
            >
              Salão Pro
            </button>
          </nav>

          {/* Zone 3: Account Icon Submenu + Shopping Bag */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                aria-label={user ? 'Abrir menu da conta' : 'Entrar ou acessar conta'}
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                title={user ? `Minha Conta · ${user.name || user.formattedPhone}` : 'Minha Conta'}
                className={`relative inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-colors ${
                  accountMenuOpen
                    ? 'border-[#111113] bg-[#111113] text-white'
                    : 'border-[#E6E3DD] bg-white text-[#111113] hover:border-[#111113]'
                }`}
              >
                <User className="h-4 w-4" />
                {user && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#C9A96E] ring-2 ring-white"
                  />
                )}
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  aria-label="Menu da conta"
                  className="absolute right-0 top-[calc(100%+8px)] z-50 w-64 overflow-hidden rounded-xl border border-[#E6E3DD] bg-white shadow-xl"
                >
                  {user ? (
                    <>
                      <div className="border-b border-[#EFECE6] bg-[#FAF9F7] px-4 py-3">
                        <p className="truncate text-sm font-semibold text-[#111113]">
                          {user.name?.trim() || "Cliente K'enzza"}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-[#71717A]">
                          +55 {user.formattedPhone} ·{' '}
                          {user.accountType === 'professional' ? 'Salão Pro' : 'Consumidor'}
                        </p>
                      </div>

                      <div className="py-1.5">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            openAccountModal('profile');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-[#111113] transition-colors hover:bg-[#FAF9F7]"
                        >
                          <User className="h-4 w-4 text-[#71717A]" />
                          Minha Conta
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            openAccountModal('address');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-[#111113] transition-colors hover:bg-[#FAF9F7]"
                        >
                          <MapPin className="h-4 w-4 text-[#71717A]" />
                          Meu Endereço
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            openAccountModal('orders');
                          }}
                          className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm font-medium text-[#111113] transition-colors hover:bg-[#FAF9F7]"
                        >
                          <span className="flex items-center gap-3">
                            <Package className="h-4 w-4 text-[#71717A]" />
                            Meus Pedidos
                          </span>
                          {orders.length > 0 && (
                            <span className="text-xs font-semibold text-[#71717A] tabular-nums">
                              {orders.length}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            openAccountModal('support');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-[#111113] transition-colors hover:bg-[#FAF9F7]"
                        >
                          <LifeBuoy className="h-4 w-4 text-[#71717A]" />
                          Chamados e Suporte
                        </button>
                      </div>

                      <div className="border-t border-[#EFECE6] py-1.5">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            handleSignOut();
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-[#991B1B] transition-colors hover:bg-[#FEF2F2]"
                        >
                          <LogOut className="h-4 w-4" />
                          Sair da conta
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="border-b border-[#EFECE6] bg-[#FAF9F7] px-4 py-3">
                        <p className="text-sm font-semibold text-[#111113]">
                          Sua conta K&apos;enzza
                        </p>
                        <p className="mt-0.5 text-xs text-[#71717A]">
                          Entre via WhatsApp ou SMS sem senha
                        </p>
                      </div>

                      <div className="px-3 pt-3 pb-1.5">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            setAuthDefaultProfile('consumer');
                            setAuthModalOpen(true);
                          }}
                          className="flex h-9 w-full items-center justify-center rounded-lg bg-[#111113] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#27272A]"
                        >
                          Entrar ou cadastrar
                        </button>
                      </div>

                      <div className="py-1.5">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            openAccountModal('profile');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-[#111113] transition-colors hover:bg-[#FAF9F7]"
                        >
                          <User className="h-4 w-4 text-[#71717A]" />
                          Minha Conta
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            openAccountModal('orders');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-[#111113] transition-colors hover:bg-[#FAF9F7]"
                        >
                          <Package className="h-4 w-4 text-[#71717A]" />
                          Meus Pedidos
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            openAccountModal('support');
                          }}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-medium text-[#111113] transition-colors hover:bg-[#FAF9F7]"
                        >
                          <LifeBuoy className="h-4 w-4 text-[#71717A]" />
                          Chamados e Suporte
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-[var(--store-btn-radius)] bg-[var(--store-primary)] px-4 text-xs font-semibold text-[var(--store-primary-contrast)] transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="h-4 w-4 text-[var(--store-accent)]" />
              <span className="tabular-nums">Sacola ({totalCartItems})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      {view === 'checkout' ? (
        <main>
          <ExpressCheckout
            items={cart}
            products={catalogProducts}
            settings={storeSettings}
            authToken={authToken}
            user={user}
            accountProfile={effectiveProfile}
            onAuthenticated={handleAuthenticated}
            onChangeProfile={(next) => void handleSelectPricingProfile(next)}
            onBackToStore={() => navigateView('store')}
            onOrderPaid={handleOrderPaid}
          />
        </main>
      ) : (
        <main>
          {/* Section 1: Dynamic Admin-Configurable Hero Banner Showcase */}
          <section className="relative bg-[#0E0E11] text-[#FAF9F7]">
            {currentBanner.layout === 'full_image' ? (
              <div className="relative mx-auto min-h-[380px] max-w-[1440px] overflow-hidden bg-[#18181B] lg:min-h-[540px]">
                {!failedBannerIds[currentBanner.id] ? (
                  <picture>
                    {currentBanner.mobileImageUrl && (
                      <source
                        media="(max-width: 767px)"
                        srcSet={currentBanner.mobileImageUrl}
                      />
                    )}
                    <img
                      src={currentBanner.imageUrl}
                      alt={currentBanner.title || "Banner K'enzza Hair Professional"}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedBannerIds((prev) => ({ ...prev, [currentBanner.id]: true }))
                      }
                      onClick={
                        !currentBanner.showTextOverlay
                          ? () => handleBannerAction(currentBanner)
                          : undefined
                      }
                      className={`h-full min-h-[380px] w-full object-cover lg:min-h-[540px] ${
                        !currentBanner.showTextOverlay ? 'cursor-pointer' : ''
                      }`}
                    />
                  </picture>
                ) : (
                  <div className="flex min-h-[380px] w-full items-center justify-center bg-gradient-to-br from-[#18181B] to-[#0E0E11] p-8 text-center lg:min-h-[540px]">
                    <span className="font-display text-3xl text-[#C9A96E]">
                      {currentBanner.title || "K'enzza Hair Professional"}
                    </span>
                  </div>
                )}

                {currentBanner.showTextOverlay && (
                  <div className="absolute inset-0 flex items-center bg-gradient-to-r from-black/80 via-black/45 to-transparent">
                    <div className="max-w-2xl px-6 py-12 sm:px-12 lg:px-16">
                      {currentBanner.kicker && (
                        <p className="text-xs font-medium tracking-wide text-[#C9A96E]">
                          {currentBanner.kicker}
                        </p>
                      )}
                      {currentBanner.title && (
                        <h1 className="mt-3 font-display text-4xl font-semibold leading-[1.08] tracking-tight text-white [text-wrap:balance] sm:text-5xl lg:text-[3.5rem]">
                          {currentBanner.title}
                        </h1>
                      )}
                      {currentBanner.subtitle && (
                        <p className="mt-4 max-w-lg text-base leading-relaxed text-[#E4E4E7]">
                          {currentBanner.subtitle}
                        </p>
                      )}
                      {currentBanner.ctaLabel && (
                        <div className="mt-7">
                          <button
                            type="button"
                            onClick={() => handleBannerAction(currentBanner)}
                            className="inline-flex h-12 items-center gap-2 rounded-lg bg-[#FAF9F7] px-6 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#EAE6DE] whitespace-nowrap"
                          >
                            {currentBanner.ctaLabel}
                            <ArrowRight className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mx-auto grid max-w-[1440px] grid-cols-1 items-stretch lg:grid-cols-12">
                <div className="flex flex-col justify-center px-6 py-14 sm:px-10 lg:col-span-6 lg:px-14 lg:py-20">
                  {currentBanner.kicker && (
                    <p className="text-xs font-medium tracking-wide text-[#C9A96E]">
                      {currentBanner.kicker}
                    </p>
                  )}
                  <h1 className="mt-4 max-w-xl font-display text-4xl font-semibold leading-[1.08] tracking-tight text-white [text-wrap:balance] sm:text-5xl lg:text-[3.5rem]">
                    {currentBanner.title ||
                      'Engenharia capilar de salão com compra em segundos.'}
                  </h1>
                  {currentBanner.subtitle && (
                    <p className="mt-5 max-w-lg text-base leading-relaxed text-[#D4D4D8]">
                      {currentBanner.subtitle}
                    </p>
                  )}

                  <div className="mt-8 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => handleBannerAction(currentBanner)}
                      className="inline-flex h-12 items-center gap-2 rounded-lg bg-[#FAF9F7] px-6 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#EAE6DE] whitespace-nowrap"
                    >
                      {currentBanner.ctaLabel || 'Explorar catálogo'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        user ? openAccountModal('profile') : setAuthModalOpen(true)
                      }
                      className="inline-flex h-12 items-center gap-2 rounded-lg border border-white/25 px-5 text-sm font-medium text-white transition-colors hover:border-white/60 whitespace-nowrap"
                    >
                      <MessageCircle className="h-4 w-4 text-[#C9A96E]" />
                      {user ? 'Minha conta verificada' : 'Entrar via WhatsApp / SMS'}
                    </button>
                  </div>

                  {/* Claim-adjacent concise proof strip */}
                  <div className="mt-10 grid grid-cols-3 gap-6 border-t border-white/10 pt-6 text-xs">
                    <div>
                      <p className="font-semibold text-white">Login sem senha</p>
                      <p className="mt-0.5 text-[#A1A1AA]">Código via WhatsApp ou SMS</p>
                    </div>
                    <div>
                      <p className="font-semibold text-white">Tabela Salão Exclusiva</p>
                      <p className="mt-0.5 text-[#A1A1AA]">
                        Conecte seu cadastro para liberar
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-white">InfinitePay</p>
                      <p className="mt-0.5 text-[#A1A1AA]">
                        Pix {pixDiscountPercent}% OFF ou até {storeSettings.maxInstallments}x
                      </p>
                    </div>
                  </div>
                </div>

                <div className="relative min-h-[320px] bg-[#18181B] lg:col-span-6 lg:min-h-[540px]">
                  {!failedBannerIds[currentBanner.id] ? (
                    <picture>
                      {currentBanner.mobileImageUrl && (
                        <source
                          media="(max-width: 767px)"
                          srcSet={currentBanner.mobileImageUrl}
                        />
                      )}
                      <img
                        src={currentBanner.imageUrl}
                        alt={
                          currentBanner.title ||
                          "Linha profissional K'enzza Hair Professional em frascos preto fosco e dourado escovado"
                        }
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedBannerIds((prev) => ({
                            ...prev,
                            [currentBanner.id]: true,
                          }))
                        }
                        className="h-full w-full object-cover"
                      />
                    </picture>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#18181B] to-[#0E0E11] p-8 text-center">
                      <span className="font-display text-3xl text-[#C9A96E]">
                        K'enzza Hair Professional
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Minimal Carousel Navigation when 2+ banners are active */}
            {activeHeroBanners.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Banner anterior"
                  onClick={() =>
                    setActiveSlideIndex(
                      (prev) =>
                        (prev - 1 + activeHeroBanners.length) % activeHeroBanners.length
                    )
                  }
                  className="absolute left-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white transition-colors hover:bg-black/80"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-label="Próximo banner"
                  onClick={() =>
                    setActiveSlideIndex((prev) => (prev + 1) % activeHeroBanners.length)
                  }
                  className="absolute right-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white transition-colors hover:bg-black/80"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
                <div className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2">
                  {activeHeroBanners.map((b, idx) => (
                    <button
                      key={b.id}
                      type="button"
                      aria-label={`Ir para banner ${idx + 1}`}
                      onClick={() => setActiveSlideIndex(idx)}
                      className={`h-1.5 rounded-full transition-all ${
                        idx === activeSlideIndex % activeHeroBanners.length
                          ? 'w-7 bg-[#C9A96E]'
                          : 'w-2 bg-white/40 hover:bg-white/70'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </section>

          {/* Section 2: Featured Collection & Conversion Catalog */}
          <section id="catalogo" className="mx-auto max-w-[1440px] px-4 py-16 sm:px-8 lg:py-20">
            <div className="flex flex-col justify-between gap-6 border-b border-[#E6E3DD] pb-8 lg:flex-row lg:items-end">
              <div>
                <p className="text-xs font-medium text-[var(--store-accent)]">
                  Catálogo Oficial {brandLabel}
                </p>
                <h2 className="mt-1.5 font-display text-3xl font-semibold tracking-tight text-[var(--store-text)] sm:text-4xl">
                  Linhas Profissionais &amp; Home Care
                </h2>
              </div>

              {/* Customer Profile Switcher (Salon prices locked until connected) */}
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-medium text-[#52525B]">
                  Tabela de preços:
                </span>
                <div className="inline-flex rounded-lg bg-[#EFECE6] p-1">
                  <button
                    type="button"
                    onClick={() => void handleSelectPricingProfile('consumer')}
                    className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      effectiveProfile === 'consumer'
                        ? 'bg-[var(--store-surface)] text-[var(--store-text)] shadow-sm'
                        : 'text-[#52525B] hover:text-[var(--store-text)]'
                    }`}
                  >
                    Consumidor Final
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSelectPricingProfile('professional')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      effectiveProfile === 'professional'
                        ? 'bg-[var(--store-primary)] text-[var(--store-primary-contrast)] shadow-sm'
                        : 'text-[#52525B] hover:text-[var(--store-text)]'
                    }`}
                  >
                    {!isSalonConnected && (
                      <Lock className="h-3 w-3 text-[var(--store-accent)]" />
                    )}
                    {isSalonConnected
                      ? 'Tabela Salão (Conectado)'
                      : 'Preços Salão · Conectar'}
                  </button>
                </div>
              </div>
            </div>

            {/* Interactive Filter Tabs + Search */}
            <div className="mt-6 flex flex-col justify-between gap-4 md:flex-row md:items-center">
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#F2F0EC] p-1">
                {filterCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id)}
                    className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeCategory === cat.id
                        ? 'bg-[var(--store-surface)] text-[var(--store-text)] shadow-sm'
                        : 'text-[#52525B] hover:text-[var(--store-text)]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-72">
                <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-[#71717A]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar produto, linha ou nuance..."
                  aria-label="Buscar produtos no catálogo"
                  className="h-10 w-full rounded-lg border border-[#E6E3DD] bg-white pl-10 pr-4 text-xs text-[#111113] placeholder:text-[#A1A1AA] focus:border-[#111113] focus:outline-none"
                />
              </div>
            </div>

            {/* 3-Column Product Grid */}
            {filteredProducts.length === 0 ? (
              <div className="mt-12 rounded-xl border border-[#E6E3DD] bg-white p-12 text-center">
                <p className="font-display text-2xl font-semibold text-[#111113]">
                  Nenhum produto encontrado
                </p>
                <p className="mt-1.5 text-sm text-[#71717A]">
                  Tente outro termo ou limpe os filtros de categoria.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setActiveCategory('all');
                    setSearchQuery('');
                  }}
                  className="mt-5 rounded-lg bg-[#111113] px-5 py-2.5 text-xs font-semibold text-white"
                >
                  Ver catálogo completo
                </button>
              </div>
            ) : (
              <div className="mt-8 grid grid-cols-1 gap-7 sm:grid-cols-2 lg:grid-cols-3">
                {filteredProducts.map((product) => {
                  const defaultVariant = product.variants[0];
                  const unitPriceCents = resolveVariantPriceCents(
                    defaultVariant,
                    effectiveProfile,
                    storeSettings.professionalDiscountRate
                  );
                  const pixPriceCents = Math.round(
                    unitPriceCents * (1 - storeSettings.pixDiscountRate)
                  );
                  const installmentCents = Math.round(
                    unitPriceCents / storeSettings.maxInstallments
                  );

                  return (
                    <article
                      key={product.id}
                      className={`group flex flex-col overflow-hidden rounded-[var(--store-radius)] bg-[var(--store-surface)] transition-transform duration-200 hover:-translate-y-0.5 ${productCardStyleClass}`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedProduct(product)}
                        className="block w-full text-left focus-visible:outline-none"
                      >
                        <ProductMedia
                          src={product.image}
                          secondarySrc={product.secondaryImage}
                          isBundle={product.isBundle}
                          alt={product.name}
                          aspectClass="aspect-[4/3]"
                        />
                      </button>

                      <div className="flex flex-1 flex-col justify-between p-5">
                        <div>
                          {/* Clean unboxed metadata (Zero-Pill Rule) */}
                          <div className="flex items-center justify-between gap-2 text-xs text-[#71717A]">
                            <span>
                              {product.categoryLabel} · {product.line}
                              {product.technicalSheet?.url ? ' · Ficha PDF' : ''}
                            </span>
                            {product.tag && (
                              <span className="font-semibold text-[var(--store-accent)]">
                                {product.tag}
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setSelectedProduct(product)}
                            className="mt-2 block text-left"
                          >
                            <h3 className="text-base font-semibold text-[var(--store-text)] transition-colors group-hover:text-[var(--store-accent)]">
                              {product.name}
                            </h3>
                          </button>
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#52525B]">
                            {product.shortDescription}
                          </p>
                        </div>

                        <div className="mt-5 border-t border-[#F2F0EC] pt-4">
                          <div className="flex items-baseline justify-between gap-2">
                            <div className="flex items-baseline gap-2">
                              <span className="text-lg font-bold text-[var(--store-text)] tabular-nums">
                                {formatBRL(unitPriceCents)}
                              </span>
                              {effectiveProfile === 'professional' ? (
                                <span className="text-xs text-[#A1A1AA] line-through tabular-nums">
                                  {formatBRL(defaultVariant.priceCents)}
                                </span>
                              ) : defaultVariant.compareAtCents ? (
                                <span className="text-xs text-[#A1A1AA] line-through tabular-nums">
                                  {formatBRL(defaultVariant.compareAtCents)}
                                </span>
                              ) : null}
                            </div>
                            <span className="text-[11px] text-[#71717A]">
                              {defaultVariant.label.split('·')[0].trim()}
                            </span>
                          </div>

                          <p className="mt-1 text-[11px] text-[#52525B] tabular-nums">
                            <span className="font-semibold text-[#15803D]">
                              {formatBRL(pixPriceCents)} no Pix
                            </span>{' '}
                            · ou {storeSettings.maxInstallments}x de {formatBRL(installmentCents)}
                          </p>

                          <div className="mt-4 grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                addToCart(product.id, defaultVariant.id, 1)
                              }
                              className="h-10 rounded-[var(--store-btn-radius)] border border-[#D9D5CD] bg-[var(--store-surface)] px-3 text-xs font-semibold text-[var(--store-text)] transition-colors hover:border-[var(--store-primary)] whitespace-nowrap"
                            >
                              + Sacola
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleBuyNow(product.id, defaultVariant.id, 1)
                              }
                              className="h-10 rounded-[var(--store-btn-radius)] bg-[var(--store-primary)] px-3 text-xs font-semibold text-[var(--store-primary-contrast)] transition-opacity hover:opacity-90 whitespace-nowrap"
                            >
                              Comprar agora
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 3: Craftsmanship, Fast Login & InfinitePay Conversion Architecture */}
          <section className="border-t border-[#E6E3DD] bg-[#F2F0EC]">
            <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-10 px-4 py-16 sm:px-8 lg:grid-cols-12 lg:py-20">
              <div className="lg:col-span-5">
                <p className="text-xs font-medium text-[#8C6D32]">
                  Experiência de Alta Conversão
                </p>
                <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#111113] sm:text-4xl [text-wrap:balance]">
                  Projetada para compras rápidas sem fricção.
                </h2>
                <p className="mt-4 text-sm leading-relaxed text-[#52525B]">
                  Mantemos a identidade sofisticada da K'enzza Hair Professional,
                  eliminando cadastros longos e senhas esquecidas para maximizar
                  a conversão tanto no celular quanto no desktop.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-8 sm:grid-cols-3 lg:col-span-7">
                <div className="border-t border-[#D9D5CD] pt-5">
                  <MessageCircle className="h-5 w-5 text-[#8C6D32]" />
                  <h3 className="mt-3 text-sm font-semibold text-[#111113]">
                    01. Login por WhatsApp ou SMS
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
                    Acesso em segundos com código único de 6 dígitos. Na segunda
                    compra, endereço e perfil CPF/CNPJ já aparecem preenchidos.
                  </p>
                </div>

                <div className="border-t border-[#D9D5CD] pt-5">
                  <CreditCard className="h-5 w-5 text-[#8C6D32]" />
                  <h3 className="mt-3 text-sm font-semibold text-[#111113]">
                    02. Checkout InfinitePay
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
                    Integração direta com a API InfinitePay para Pix com 5% OFF
                    instantâneo e cartão de crédito em até 12x com validação segura.
                  </p>
                </div>

                <div className="border-t border-[#D9D5CD] pt-5">
                  <ShieldCheck className="h-5 w-5 text-[#8C6D32]" />
                  <h3 className="mt-3 text-sm font-semibold text-[#111113]">
                    03. Tabela Direta Salão Pro
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
                    Profissionais da beleza e salões conectados desbloqueiam a
                    tabela exclusiva de salão em linhas técnicas de 1L e colorações KColor.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </main>
      )}

      {/* Section 4: Quiet Editorial Footer */}
      <footer className="border-t border-[#E6E3DD] bg-[var(--store-bg)]">
        <div className="mx-auto flex max-w-[1440px] flex-col justify-between gap-6 px-4 py-10 text-xs text-[#71717A] sm:flex-row sm:items-center sm:px-8">
          <div>
            <div className="flex items-center gap-2">
              {hasVisibleLogo && (
                <img
                  src={storeTheme.logoUrl}
                  alt={brandLabel}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoBroken(true)}
                  style={{ height: `${Math.min(32, storeTheme.logoHeightPx)}px` }}
                  className="w-auto max-w-[150px] object-contain"
                />
              )}
              {(!hasVisibleLogo || storeTheme.showBrandTextWithLogo) && (
                <span className="font-display text-xl font-bold text-[var(--store-text)]">
                  {brandLabel}
                </span>
              )}
            </div>
            <p className="mt-1">
              © 2026 {brandLabel} Hair Professional · kenzza.com.br · Todos os direitos reservados.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <span>
              Pagamentos via InfinitePay (Pix e Cartão até {storeSettings.maxInstallments}x)
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => (user ? openAccountModal('profile') : setAuthModalOpen(true))}
              className="font-medium text-[#111113] hover:underline"
            >
              {user ? 'Minha Conta' : 'Acesso WhatsApp / SMS'}
            </button>
            <button
              type="button"
              onClick={() => openAccountModal('orders')}
              className="font-medium text-[#111113] hover:underline"
            >
              Acompanhar Pedido
            </button>
            <button
              type="button"
              onClick={() => openAccountModal('support')}
              className="font-medium text-[#111113] hover:underline"
            >
              Abrir Chamado
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => navigateView('admin')}
              className="font-medium text-[#71717A] hover:text-[#111113] hover:underline"
            >
              Painel Admin
            </button>
          </div>
        </div>
      </footer>

      {/* Passwordless Login Modal */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Entrar via WhatsApp ou SMS"
          onClick={() => setAuthModalOpen(false)}
        >
          <div
            className="relative w-full max-w-md rounded-xl bg-[#FAF9F7] p-6 shadow-2xl sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setAuthModalOpen(false)}
              aria-label="Fechar janela de login"
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#EFECE6]"
            >
              <X className="h-5 w-5" />
            </button>
            <OtpAuthPanel
              defaultProfile={authDefaultProfile}
              onAuthenticated={handleAuthenticated}
              enableWhatsapp={storeSettings.enableWhatsapp}
              enableSms={storeSettings.enableSms}
            />
          </div>
        </div>
      )}

      {/* Product Detail Modal */}
      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          settings={storeSettings}
          accountProfile={effectiveProfile}
          onClose={() => setSelectedProduct(null)}
          onAddToCart={addToCart}
          onBuyNow={handleBuyNow}
        />
      )}

      {/* Slide-Over Shopping Bag */}
      <CartDrawer
        open={cartOpen}
        items={cart}
        products={catalogProducts}
        settings={storeSettings}
        accountProfile={effectiveProfile}
        onClose={() => setCartOpen(false)}
        onUpdateQty={updateCartQty}
        onRemoveItem={removeCartItem}
        onProceedCheckout={() => {
          setCartOpen(false);
          navigateView('checkout');
        }}
      />

      {/* Full Customer Account Portal (Profile, Address, Orders, Support Tickets) */}
      <CustomerAccountModal
        open={accountModalOpen}
        initialTab={accountModalTab}
        authToken={authToken}
        user={user}
        orders={orders}
        ordersLoading={ordersLoading}
        onClose={() => setAccountModalOpen(false)}
        onRequestLogin={() => setAuthModalOpen(true)}
        onUserUpdated={handleUserUpdated}
        onRefreshOrders={handleRefreshOrders}
        onSignOut={handleSignOut}
      />

      {/* Non-intrusive bottom toast */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-lg bg-[#111113] px-4 py-3 text-xs font-medium text-white shadow-lg"
        >
          <Check className="h-4 w-4 text-[#C9A96E]" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
