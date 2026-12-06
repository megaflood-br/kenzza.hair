import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  MessageCircle,
  Package,
  Palette,
  Pencil,
  Percent,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Tags,
  Truck,
  Users,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  formatBRL,
  resolveVariantPriceCents,
  type Product,
  type ProductVariant,
} from '../data/catalog';
import {
  DEFAULT_STORE_CATEGORIES,
  DEFAULT_STORE_THEME,
  maskBrPhone,
  maskCpfCnpj,
  type AdminAnalyticsPayload,
  type AdminCustomerRecord,
  type AdminIntegrationsConfig,
  type IntegrationStatus,
  type OrderRecord,
  type SalonApprovalStatus,
  type StoreBannersConfig,
  type StoreCategoryRecord,
  type StoreSettings,
  type StoreThemeConfig,
  type SupportTicketRecord,
} from '../types/store';
import { AdminAnalyticsDashboard } from './AdminAnalyticsDashboard';
import { AdminAppearanceTab } from './AdminAppearanceTab';
import { AdminBannersTab } from './AdminBannersTab';
import { AdminCategoriesTab } from './AdminCategoriesTab';
import { AdminDatasheetsTab } from './AdminDatasheetsTab';
import { AdminMelhorEnvioSection } from './AdminMelhorEnvioSection';
import { AdminOrderLabelModal } from './AdminOrderLabelModal';
import { AdminProductEditorModal } from './AdminProductEditorModal';
import { AdminTicketsTab } from './AdminTicketsTab';

interface AdminPanelProps {
  onBackToStore: () => void;
  onCatalogMutated: () => void;
  onOpenPriceTable?: (profile: 'representante' | 'salao') => void;
}

type AdminTab =
  | 'overview'
  | 'orders'
  | 'catalog'
  | 'categories'
  | 'datasheets'
  | 'banners'
  | 'appearance'
  | 'customers'
  | 'tickets'
  | 'integrations';

interface OverviewMetrics {
  totalRevenueCents: number;
  paidOrdersCount: number;
  pendingOrdersCount: number;
  totalOrdersCount: number;
  customersCount: number;
  productsCount: number;
}

export function AdminPanel({
  onBackToStore,
  onCatalogMutated,
  onOpenPriceTable,
}: AdminPanelProps) {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [copiedTableProfile, setCopiedTableProfile] = useState<
    'representante' | 'salao' | null
  >(null);
  const [authStatus, setAuthStatus] = useState<{
    loaded: boolean;
    configured: boolean;
    source: 'env' | 'claimed' | 'unclaimed';
  }>({ loaded: false, configured: false, source: 'unclaimed' });

  // Login / Setup form state
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loadingData, setLoadingData] = useState(false);
  const [metrics, setMetrics] = useState<OverviewMetrics | null>(null);
  const [analytics, setAnalytics] = useState<AdminAnalyticsPayload | null>(null);
  const [analyticsDays, setAnalyticsDays] = useState<7 | 14 | 30>(14);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [settings, setSettings] = useState<StoreSettings>({
    professionalDiscountRate: 0.25,
    consumerMarkupPercent: 100,
    salonMarkupPercent: 50,
    salonMinOrderQuantity: 6,
    requireSalonCnpj: false,
    pixDiscountRate: 0.05,
    freeShippingThresholdCents: 29900,
    pacPriceCents: 1890,
    sedexPriceCents: 3190,
    maxInstallments: 12,
    enablePix: true,
    enableCreditCard: true,
    enableWhatsapp: true,
    enableSms: true,
  });
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const [intConfig, setIntConfig] = useState<AdminIntegrationsConfig>({
    storeName: "K'enzza Hair Professional",
    appUrl: 'https://kenzza.hair',
    infinitePayHandle: '',
    evolutionApiUrl: '',
    evolutionInstanceName: '',
    otpMessageTemplate: '',
    paidMessageTemplate: '',
    shippedMessageTemplate: '',
    melhorEnvio: {
      enabled: false,
      sandbox: true,
      fromCep: '01310100',
      senderName: "K'enzza Hair Professional",
      senderPhone: '',
      senderEmail: '',
      senderDocument: '',
      senderStateRegister: '',
      senderAddress: '',
      senderNumber: '',
      senderComplement: '',
      senderNeighborhood: '',
      senderCity: 'São Paulo',
      senderState: 'SP',
      contactEmail: 'logistica@kenzza.hair',
      enabledServices: '1,2,3,4,17',
      extraDays: 1,
      insuranceEnabled: true,
    },
  });
  const [banners, setBanners] = useState<StoreBannersConfig>({
    announcement: { enabled: true, text: '' },
    heroBanners: [],
  });
  const [categories, setCategories] = useState<StoreCategoryRecord[]>(DEFAULT_STORE_CATEGORIES);
  const [theme, setTheme] = useState<StoreThemeConfig>(DEFAULT_STORE_THEME);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [labelModalOrder, setLabelModalOrder] = useState<OrderRecord | null>(null);
  const [customers, setCustomers] = useState<AdminCustomerRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Filters & inline edits
  const [orderSearch, setOrderSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<
    'all' | 'paid' | 'pending_payment' | 'shipped' | 'cancelled'
  >('all');
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);

  // Settings draft inputs
  const [proDiscountInput, setProDiscountInput] = useState('25');
  const [salonMinQtyInput, setSalonMinQtyInput] = useState('6');
  const [requireSalonCnpjInput, setRequireSalonCnpjInput] = useState(false);
  const [pixDiscountInput, setPixDiscountInput] = useState('5');
  const [freeShipInput, setFreeShipInput] = useState('299.00');
  const [pacInput, setPacInput] = useState('18.90');
  const [sedexInput, setSedexInput] = useState('31.90');
  const [maxInstallmentsInput, setMaxInstallmentsInput] = useState('12');
  const [customerFilter, setCustomerFilter] = useState<
    'all' | 'pending' | 'approved' | 'consumer'
  >('all');

  // Bulk percentage reprice over purchase cost
  const [bulkConsumerPct, setBulkConsumerPct] = useState('100');
  const [bulkSalonPct, setBulkSalonPct] = useState('50');
  const [bulkCategory, setBulkCategory] = useState<string>('all');

  // Evolution live test phone & QR code pairing state
  const [testEvoPhone, setTestEvoPhone] = useState('');
  const [evoConnState, setEvoConnState] = useState<
    'unknown' | 'unconfigured' | 'not_found' | 'close' | 'connecting' | 'open'
  >('unknown');
  const [evoQrCode, setEvoQrCode] = useState<string | null>(null);
  const [evoPairingCode, setEvoPairingCode] = useState<string | null>(null);
  const [evoLoading, setEvoLoading] = useState<'status' | 'connect' | 'logout' | null>(null);

  // Product editor modal state (create or edit)
  const [productEditorState, setProductEditorState] = useState<{
    open: boolean;
    product: Product | null;
    variant: ProductVariant | null;
  }>({ open: false, product: null, variant: null });

  function flash(msg: string) {
    setErrorBanner(null);
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 3500);
  }

  function flashError(msg: string) {
    setFeedback(null);
    setErrorBanner(msg);
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/admin/status')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch('/api/admin/session', { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([statusData, sessionData]) => {
      if (!active) return;
      if (sessionData?.authenticated && typeof sessionData.token === 'string') {
        setAdminToken(sessionData.token);
      }
      setAuthStatus({
        loaded: true,
        configured: Boolean(statusData?.configured),
        source: statusData?.source || 'unclaimed',
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const loadAnalytics = useCallback(async (token: string, days: 7 | 14 | 30) => {
    setLoadingAnalytics(true);
    try {
      const resp = await fetch(`/api/admin/analytics?days=${days}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = (await resp.json()) as AdminAnalyticsPayload;
        setAnalytics(data);
      }
    } finally {
      setLoadingAnalytics(false);
    }
  }, []);

  const loadAllAdminData = useCallback(
    async (token: string, daysOverride?: 7 | 14 | 30) => {
      setLoadingData(true);
      try {
        const headers = { Authorization: `Bearer ${token}` };
        const targetDays = daysOverride ?? analyticsDays;
        const [overviewResp, ordersResp, customersResp, catalogResp, analyticsResp, ticketsResp] =
          await Promise.all([
            fetch('/api/admin/overview', { headers }),
            fetch('/api/admin/orders', { headers }),
            fetch('/api/admin/customers', { headers }),
            fetch('/api/catalog', { headers }),
            fetch(`/api/admin/analytics?days=${targetDays}`, { headers }),
            fetch('/api/admin/tickets', { headers }),
          ]);

        if (overviewResp.status === 401) {
          setAdminToken(null);
          setAuthError('Sessão administrativa expirada. Entre novamente.');
          return;
        }

        if (overviewResp.ok) {
          const ov = await overviewResp.json();
          setMetrics(ov.metrics);
          setSettings(ov.settings);
          setIntegrations(ov.integrations);
          if (ov.integrationsConfig) {
            setIntConfig((prev) => ({
              ...prev,
              ...ov.integrationsConfig,
              melhorEnvio: {
                ...prev.melhorEnvio,
                ...(ov.integrationsConfig.melhorEnvio || {}),
              },
            }));
          }
          if (ov.banners) {
            setBanners(ov.banners);
          }
          if (Array.isArray(ov.categories) && ov.categories.length > 0) {
            setCategories(ov.categories);
          }
          if (ov.theme && typeof ov.theme === 'object') {
            setTheme((prev) => ({ ...prev, ...ov.theme }));
          }
          setProDiscountInput(String(Math.round(ov.settings.professionalDiscountRate * 100)));
          setSalonMinQtyInput(String(ov.settings.salonMinOrderQuantity ?? 6));
          setRequireSalonCnpjInput(Boolean(ov.settings.requireSalonCnpj));
          setPixDiscountInput(String(Math.round(ov.settings.pixDiscountRate * 100)));
          setFreeShipInput((ov.settings.freeShippingThresholdCents / 100).toFixed(2));
          setPacInput(((ov.settings.pacPriceCents ?? 1890) / 100).toFixed(2));
          setSedexInput(((ov.settings.sedexPriceCents ?? 3190) / 100).toFixed(2));
          setMaxInstallmentsInput(String(ov.settings.maxInstallments ?? 12));
          setBulkConsumerPct(String(ov.settings.consumerMarkupPercent ?? 100));
          setBulkSalonPct(String(ov.settings.salonMarkupPercent ?? 50));
        }
        if (ordersResp.ok) {
          const od = await ordersResp.json();
          setOrders(Array.isArray(od.orders) ? od.orders : []);
        }
        if (customersResp.ok) {
          const cu = await customersResp.json();
          setCustomers(Array.isArray(cu.customers) ? cu.customers : []);
        }
        if (catalogResp.ok) {
          const cat = await catalogResp.json();
          const prods: Product[] = Array.isArray(cat.products) ? cat.products : [];
          setProducts(prods);
          const drafts: Record<string, string> = {};
          prods.forEach((p) => {
            p.variants.forEach((v) => {
              drafts[`${p.id}:${v.id}`] = (v.priceCents / 100).toFixed(2);
            });
          });
          setPriceDrafts(drafts);
        }
        if (analyticsResp.ok) {
          const an = (await analyticsResp.json()) as AdminAnalyticsPayload;
          setAnalytics(an);
        }
        if (ticketsResp.ok) {
          const tk = await ticketsResp.json();
          setTickets(Array.isArray(tk.tickets) ? tk.tickets : []);
        }
      } finally {
        setLoadingData(false);
      }
    },
    [analyticsDays]
  );

  useEffect(() => {
    if (adminToken) {
      void loadAllAdminData(adminToken);
    }
  }, [adminToken, loadAllAdminData]);

  function handleChangeAnalyticsDays(nextDays: 7 | 14 | 30) {
    setAnalyticsDays(nextDays);
    if (adminToken) {
      void loadAnalytics(adminToken, nextDays);
    }
  }

  async function handleSetupSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    if (password.length < 8) {
      setAuthError('A senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('As senhas digitadas não coincidem.');
      return;
    }
    setAuthLoading(true);
    try {
      const resp = await fetch('/api/admin/setup', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || 'Não foi possível definir a senha.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setAuthStatus({ loaded: true, configured: true, source: 'claimed' });
      setAdminToken(data.token);
    } catch {
      setAuthError('Falha de conexão com o servidor.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const resp = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || 'Senha incorreta.');
        return;
      }
      setPassword('');
      setAdminToken(data.token);
    } catch {
      setAuthError('Falha de conexão com o servidor.');
    } finally {
      setAuthLoading(false);
    }
  }

  function handleAdminLogout() {
    void fetch('/api/admin/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }).catch(() => {
      // Ignore network error on logout
    });
    setAdminToken(null);
  }

  async function handleUpdateOrder(
    orderNsu: string,
    status: OrderRecord['status'],
    trackingCode?: string
  ) {
    if (!adminToken) return;
    setSavingKey(orderNsu);
    try {
      const resp = await fetch(`/api/admin/orders/${encodeURIComponent(orderNsu)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status, trackingCode }),
      });
      if (resp.ok) {
        flash(`Pedido ${orderNsu} atualizado.`);
        await loadAllAdminData(adminToken);
      }
    } finally {
      setSavingKey(null);
    }
  }

  async function handleUpdateSalonStatus(
    customer: AdminCustomerRecord,
    nextStatus: SalonApprovalStatus
  ) {
    if (!adminToken) return;
    setSavingKey(customer.phone);
    try {
      const resp = await fetch(
        `/api/admin/customers/${encodeURIComponent(customer.phone)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ salonStatus: nextStatus }),
        }
      );
      if (resp.ok) {
        const labelMap: Record<SalonApprovalStatus, string> = {
          approved: 'aprovado como Salão Pro',
          rejected: 'recusado para tabela Salão Pro',
          pending: 'marcado como pendente de análise',
          none: 'alterado para Consumidor Final',
        };
        flash(`Cadastro de +55 ${customer.formattedPhone} ${labelMap[nextStatus]}.`);
        await loadAllAdminData(adminToken);
      } else {
        const data = await resp.json().catch(() => null);
        flashError(data?.error || 'Não foi possível atualizar o status do cadastro.');
      }
    } finally {
      setSavingKey(null);
    }
  }

  async function handleSaveVariant(
    productId: string,
    variantId: string,
    inStock: boolean
  ) {
    if (!adminToken) return;
    const key = `${productId}:${variantId}`;
    const parsedReais = Number((priceDrafts[key] || '0').replace(',', '.'));
    if (!Number.isFinite(parsedReais) || parsedReais < 1) {
      flashError('Informe um preço válido em reais.');
      return;
    }
    const priceCents = Math.round(parsedReais * 100);
    setSavingKey(key);
    try {
      const resp = await fetch(
        `/api/admin/catalog/${encodeURIComponent(productId)}/variants/${encodeURIComponent(
          variantId
        )}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ priceCents, inStock }),
        }
      );
      if (resp.ok) {
        flash('Produto atualizado na loja.');
        onCatalogMutated();
        await loadAllAdminData(adminToken);
      }
    } finally {
      setSavingKey(null);
    }
  }

  async function handleBulkReprice(e: FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    const consPct = Number(bulkConsumerPct.replace(',', '.'));
    const salPct = Number(bulkSalonPct.replace(',', '.'));
    if (!Number.isFinite(consPct) || consPct < 0 || !Number.isFinite(salPct) || salPct < 0) {
      flashError('Informe porcentagens válidas (0% a 1000%).');
      return;
    }

    setSavingKey('bulk-reprice');
    try {
      const resp = await fetch('/api/admin/catalog/bulk-reprice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          consumerMarkupPercent: consPct,
          salonMarkupPercent: salPct,
          category: bulkCategory,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        flashError(data.error || 'Erro ao aplicar reajuste em massa.');
        return;
      }
      if (data.settings) setSettings(data.settings);
      flash(
        `${data.updatedCount} preço(s) recalculados automaticamente sobre o Preço de Compra (Salão +${salPct}% · Consumidor +${consPct}%).`
      );
      onCatalogMutated();
      await loadAllAdminData(adminToken);
    } catch {
      flashError('Falha ao recalcular preços em massa.');
    } finally {
      setSavingKey(null);
    }
  }

  async function handleSaveSettings(
    e?: FormEvent,
    overrides?: Partial<StoreSettings>
  ) {
    if (e) e.preventDefault();
    if (!adminToken) return;
    const proRate = Number(proDiscountInput.replace(',', '.')) / 100;
    const minSalonQty = Math.floor(Number(salonMinQtyInput));
    const pixRate = Number(pixDiscountInput.replace(',', '.')) / 100;
    const freeCents = Math.round(Number(freeShipInput.replace(',', '.')) * 100);
    const pacCents = Math.round(Number(pacInput.replace(',', '.')) * 100);
    const sedexCents = Math.round(Number(sedexInput.replace(',', '.')) * 100);
    const maxInst = Number(maxInstallmentsInput);

    setSavingKey('settings');
    try {
      const resp = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          professionalDiscountRate: proRate,
          salonMinOrderQuantity: minSalonQty,
          requireSalonCnpj: overrides?.requireSalonCnpj ?? requireSalonCnpjInput,
          pixDiscountRate: pixRate,
          freeShippingThresholdCents: freeCents,
          pacPriceCents: pacCents,
          sedexPriceCents: sedexCents,
          maxInstallments: maxInst,
          enablePix: overrides?.enablePix ?? settings.enablePix,
          enableCreditCard: overrides?.enableCreditCard ?? settings.enableCreditCard,
          enableWhatsapp: overrides?.enableWhatsapp ?? settings.enableWhatsapp,
          enableSms: overrides?.enableSms ?? settings.enableSms,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        flashError(data.error || 'Erro ao salvar regras comerciais.');
        return;
      }
      setSettings(data.settings);
      setSalonMinQtyInput(String(data.settings.salonMinOrderQuantity ?? 6));
      setRequireSalonCnpjInput(Boolean(data.settings.requireSalonCnpj));
      flash('Regras comerciais, Salão Pro, frete e canais salvas.');
      onCatalogMutated();
    } finally {
      setSavingKey(null);
    }
  }

  async function handleSaveIntegrations(e: FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setSavingKey('integrations');
    try {
      const resp = await fetch('/api/admin/integrations', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(intConfig),
      });
      const data = await resp.json();
      if (!resp.ok) {
        flashError(data.error || 'Não foi possível salvar as configurações.');
        return;
      }
      if (data.integrationsConfig) setIntConfig(data.integrationsConfig);
      if (data.integrations) setIntegrations(data.integrations);
      flash('Configurações de InfinitePay, Evolution API e Melhor Envio salvas no servidor.');
      onCatalogMutated();
    } catch {
      flashError('Falha ao salvar configurações.');
    } finally {
      setSavingKey(null);
    }
  }

  async function handleTestEvolution(e: FormEvent) {
    e.preventDefault();
    if (!adminToken) return;
    setSavingKey('test-evo');
    try {
      const resp = await fetch('/api/admin/integrations/test-evolution', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ phone: testEvoPhone }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        flashError(data.error || 'Falha ao enviar teste via Evolution API.');
        return;
      }
      flash(`Mensagem de teste enviada via Evolution API para ${testEvoPhone}.`);
    } catch {
      flashError('Erro de conexão ao testar Evolution API.');
    } finally {
      setSavingKey(null);
    }
  }

  const checkEvolutionStatus = useCallback(
    async (silent = false) => {
      if (!adminToken) return;
      if (!silent) setEvoLoading('status');
      try {
        const resp = await fetch('/api/admin/evolution/status', {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        const data = await resp.json();
        if (!resp.ok) {
          if (!silent) flashError(data.error || 'Erro ao verificar status da Evolution API.');
          return;
        }
        const nextState = data.state || 'close';
        setEvoConnState(nextState);
        if (nextState === 'open') {
          setEvoQrCode((prev) => {
            if (prev) {
              flash('WhatsApp conectado com sucesso pela Evolution API!');
            }
            return null;
          });
          setEvoPairingCode(null);
        }
      } catch {
        if (!silent) flashError('Falha ao consultar o status da Evolution API.');
      } finally {
        if (!silent) setEvoLoading(null);
      }
    },
    [adminToken]
  );

  async function handleConnectEvolutionQr() {
    if (!adminToken) return;
    setEvoLoading('connect');
    setErrorBanner(null);
    try {
      // Save URL & instance name automatically if user typed them before clicking Generate QR
      if (intConfig.evolutionApiUrl.trim() && intConfig.evolutionInstanceName.trim()) {
        const saveResp = await fetch('/api/admin/integrations', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(intConfig),
        });
        if (saveResp.ok) {
          const saveData = await saveResp.json();
          if (saveData.integrationsConfig) setIntConfig(saveData.integrationsConfig);
          if (saveData.integrations) setIntegrations(saveData.integrations);
        }
      }

      const resp = await fetch('/api/admin/evolution/connect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await resp.json();
      if (!resp.ok) {
        flashError(data.error || 'Não foi possível gerar o QR Code na Evolution API.');
        return;
      }

      if (data.state === 'open') {
        setEvoConnState('open');
        setEvoQrCode(null);
        setEvoPairingCode(null);
        flash('Esta instância já está conectada ao WhatsApp.');
        return;
      }

      setEvoConnState('connecting');
      setEvoQrCode(data.qrCode || null);
      setEvoPairingCode(data.pairingCode || null);
      flash('QR Code gerado! Escaneie com o WhatsApp no seu celular.');
    } catch {
      flashError('Falha ao conectar com a Evolution API.');
    } finally {
      setEvoLoading(null);
    }
  }

  async function handleLogoutEvolution() {
    if (!adminToken) return;
    setEvoLoading('logout');
    try {
      const resp = await fetch('/api/admin/evolution/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await resp.json();
      if (!resp.ok) {
        flashError(data.error || 'Não foi possível desconectar a instância.');
        return;
      }
      setEvoConnState('close');
      setEvoQrCode(null);
      setEvoPairingCode(null);
      flash('WhatsApp desconectado. Você já pode escanear um novo QR Code.');
    } catch {
      flashError('Erro ao desconectar a instância Evolution.');
    } finally {
      setEvoLoading(null);
    }
  }

  // Check Evolution status automatically when opening the Integrations tab
  useEffect(() => {
    if (adminToken && activeTab === 'integrations') {
      void checkEvolutionStatus(true);
    }
  }, [adminToken, activeTab, checkEvolutionStatus]);

  // Auto-poll Evolution connection state every 4s while QR Code is visible
  useEffect(() => {
    if (!adminToken || activeTab !== 'integrations' || !evoQrCode) return;
    const timer = window.setInterval(() => {
      void checkEvolutionStatus(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [adminToken, activeTab, evoQrCode, checkEvolutionStatus]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderFilter !== 'all' && o.status !== orderFilter) return false;
      if (!q) return true;
      return (
        o.orderNsu.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.phone.includes(q)
      );
    });
  }, [orders, orderFilter, orderSearch]);

  // --- LOGIN / FIRST-RUN SETUP SCREEN ---
  if (!adminToken) {
    return (
      <div className="min-h-screen bg-[#FAF9F7] px-4 py-12 text-[#111113]">
        <div className="mx-auto max-w-md">
          <button
            type="button"
            onClick={onBackToStore}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#52525B] hover:text-[#111113]"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para a loja K'enzza
          </button>

          <div className="mt-6 rounded-xl border border-[#E6E3DD] bg-white p-7 sm:p-8">
            <div className="flex items-center gap-2.5 text-xs font-semibold text-[#8C6D32]">
              <Lock className="h-4 w-4" />
              <span>Administração · K'enzza Hair Professional</span>
            </div>

            {!authStatus.loaded ? (
              <p className="mt-4 text-sm text-[#71717A]">Verificando configuração...</p>
            ) : authStatus.source === 'unclaimed' ? (
              <form onSubmit={handleSetupSubmit} className="mt-4 space-y-4">
                <div>
                  <h1 className="font-display text-3xl font-semibold text-[#111113]">
                    Configurar senha do Admin
                  </h1>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
                    A variável <code className="font-mono text-[#111113]">ADMIN_PASSWORD</code>{' '}
                    ainda não está definida no <code className="font-mono text-[#111113]">.env</code>.
                    Crie uma senha temporária para acessar agora — em produção, defina{' '}
                    <code className="font-mono text-[#111113]">ADMIN_PASSWORD</code> no servidor
                    (que sempre terá prioridade).
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="admin-setup-pass"
                    className="block text-xs font-medium text-[#3F3F46]"
                  >
                    Nova senha de administrador (mín. 8 caracteres)
                  </label>
                  <input
                    id="admin-setup-pass"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-setup-confirm"
                    className="block text-xs font-medium text-[#3F3F46]"
                  >
                    Confirmar senha
                  </label>
                  <input
                    id="admin-setup-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                  />
                </div>

                {authError && (
                  <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#111113] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-60"
                >
                  <KeyRound className="h-4 w-4 text-[#C9A96E]" />
                  {authLoading ? 'Salvando...' : 'Definir senha e entrar'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLoginSubmit} className="mt-4 space-y-4">
                <div>
                  <h1 className="font-display text-3xl font-semibold text-[#111113]">
                    Entrar no Painel Admin
                  </h1>
                  <p className="mt-1.5 text-xs text-[#52525B]">
                    {authStatus.source === 'env'
                      ? 'Autenticação protegida via ADMIN_PASSWORD no .env do servidor.'
                      : 'Digite a senha de administrador definida nesta sessão.'}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="admin-login-pass"
                    className="block text-xs font-medium text-[#3F3F46]"
                  >
                    Senha de administrador
                  </label>
                  <input
                    id="admin-login-pass"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha do .env"
                    className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                  />
                </div>

                {authError && (
                  <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#111113] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-60"
                >
                  <ShieldCheck className="h-4 w-4 text-[#C9A96E]" />
                  {authLoading ? 'Verificando...' : 'Acessar painel'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- AUTHENTICATED ADMIN DASHBOARD ---
  const openTicketsCount = tickets.filter(
    (t) => t.status === 'open' || t.status === 'in_progress'
  ).length;
  const pendingSalonCount = customers.filter((c) => c.salonStatus === 'pending').length;

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
    { id: 'orders', label: 'Pedidos & Etiquetas', icon: ShoppingBag },
    { id: 'catalog', label: 'Produtos & Preços', icon: Package },
    { id: 'categories', label: 'Categorias', icon: Tags },
    { id: 'datasheets', label: 'Fichas Técnicas', icon: FileText },
    { id: 'banners', label: 'Banners da Loja', icon: ImageIcon },
    { id: 'appearance', label: 'Aparência & Logo', icon: Palette },
    {
      id: 'customers',
      label:
        pendingSalonCount > 0
          ? `Clientes & Salões (${pendingSalonCount})`
          : 'Clientes & Salões',
      icon: Users,
    },
    {
      id: 'tickets',
      label: openTicketsCount > 0 ? `Chamados (${openTicketsCount})` : 'Chamados',
      icon: LifeBuoy,
    },
    { id: 'integrations', label: 'Integrações & Frete', icon: Settings },
  ];

  const currentTabLabel =
    navItems.find((n) => n.id === activeTab)?.label || 'Visão Geral';

  return (
    <div className="flex min-h-screen bg-[#FAF9F7] text-[#111113]">
      {/* Left Sidebar (240px on desktop) */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-[#E6E3DD] bg-white lg:flex">
        <div>
          <div className="flex h-16 items-center justify-between border-b border-[#E6E3DD] px-5">
            <span className="font-display text-2xl font-bold text-[#111113]">
              K'enzza
            </span>
            <span className="text-[11px] font-semibold text-[#8C6D32]">Admin</span>
          </div>

          <nav className="space-y-1 p-3" aria-label="Menu administrativo">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#111113] text-white'
                      : 'text-[#52525B] hover:bg-[#F2F0EC] hover:text-[#111113]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-1 border-t border-[#E6E3DD] p-3">
          <button
            type="button"
            onClick={onBackToStore}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#52525B] hover:bg-[#F2F0EC] hover:text-[#111113]"
          >
            <ArrowLeft className="h-4 w-4" />
            Ver loja pública
          </button>
          <button
            type="button"
            onClick={handleAdminLogout}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
          >
            <LogOut className="h-4 w-4" />
            Sair do Admin
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Breadcrumb Bar */}
        <header className="flex h-16 items-center justify-between gap-4 border-b border-[#E6E3DD] bg-white px-4 sm:px-8">
          <div className="flex items-center gap-2 text-xs text-[#71717A] whitespace-nowrap">
            <span className="font-semibold text-[#111113]">K'enzza Admin</span>
            <span aria-hidden="true">/</span>
            <span className="text-[#111113]">{currentTabLabel}</span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => adminToken && void loadAllAdminData(adminToken)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-3 text-xs font-medium text-[#111113] hover:bg-[#F2F0EC] whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111113] px-3.5 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap shrink-0"
            >
              Abrir Loja
            </button>
          </div>
        </header>

        {/* Mobile Tab Selector */}
        <div className="flex gap-1 overflow-x-auto border-b border-[#E6E3DD] bg-white px-4 py-2 lg:hidden">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-[#111113] text-white'
                  : 'text-[#52525B] hover:bg-[#F2F0EC]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="flex-1 p-4 sm:p-8">
          {feedback && (
            <div
              role="status"
              className="mb-6 flex items-center gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-xs font-medium text-[#15803D]"
            >
              <Check className="h-4 w-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {errorBanner && (
            <div
              role="alert"
              className="mb-6 flex items-center justify-between gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-medium text-[#B91C1C]"
            >
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="text-xs underline"
              >
                Fechar
              </button>
            </div>
          )}

          {/* TAB: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-8">
              <AdminAnalyticsDashboard
                analytics={analytics}
                loading={loadingAnalytics || loadingData}
                days={analyticsDays}
                onChangeDays={handleChangeAnalyticsDays}
                onOpenDatasheets={() => setActiveTab('datasheets')}
                totalRevenueAllTimeCents={metrics?.totalRevenueCents || 0}
                totalCustomersCount={metrics?.customersCount || 0}
              />

              {/* Commercial Settings Form */}
              <form
                onSubmit={(e) => void handleSaveSettings(e)}
                className="rounded-xl border border-[#E6E3DD] bg-white p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F2F0EC] pb-4">
                  <div>
                    <h2 className="text-base font-semibold text-[#111113]">
                      Regras comerciais, frete e parcelamento
                    </h2>
                    <p className="mt-0.5 text-xs text-[#71717A]">
                      Salvas automaticamente no servidor e aplicadas de imediato no checkout InfinitePay.
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={savingKey === 'settings'}
                    className="rounded-lg bg-[#111113] px-4 py-2 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-60 whitespace-nowrap"
                  >
                    {savingKey === 'settings' ? 'Salvando...' : 'Salvar regras'}
                  </button>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="set-pro-disc"
                      className="block text-xs font-medium text-[#3F3F46]"
                    >
                      Desconto Salão Profissional (%)
                    </label>
                    <input
                      id="set-pro-disc"
                      type="number"
                      min={0}
                      max={60}
                      step={1}
                      value={proDiscountInput}
                      onChange={(e) => setProDiscountInput(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="set-pix-disc"
                      className="block text-xs font-medium text-[#3F3F46]"
                    >
                      Desconto no Pix InfinitePay (%)
                    </label>
                    <input
                      id="set-pix-disc"
                      type="number"
                      min={0}
                      max={25}
                      step={1}
                      value={pixDiscountInput}
                      onChange={(e) => setPixDiscountInput(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="set-max-inst"
                      className="block text-xs font-medium text-[#3F3F46]"
                    >
                      Parcelamento máximo (Cartão)
                    </label>
                    <select
                      id="set-max-inst"
                      value={maxInstallmentsInput}
                      onChange={(e) => setMaxInstallmentsInput(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 py-2 font-mono text-sm tabular-nums focus:border-[#111113] focus:outline-none"
                    >
                      {[1, 2, 3, 4, 6, 8, 10, 12].map((n) => (
                        <option key={n} value={n}>
                          Até {n}x sem juros
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="set-free-ship"
                      className="block text-xs font-medium text-[#3F3F46]"
                    >
                      Frete grátis a partir de (R$)
                    </label>
                    <input
                      id="set-free-ship"
                      type="text"
                      value={freeShipInput}
                      onChange={(e) => setFreeShipInput(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="set-pac"
                      className="block text-xs font-medium text-[#3F3F46]"
                    >
                      Frete base PAC (R$)
                    </label>
                    <input
                      id="set-pac"
                      type="text"
                      value={pacInput}
                      onChange={(e) => setPacInput(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="set-sedex"
                      className="block text-xs font-medium text-[#3F3F46]"
                    >
                      Frete base SEDEX (R$)
                    </label>
                    <input
                      id="set-sedex"
                      type="text"
                      value={sedexInput}
                      onChange={(e) => setSedexInput(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Salon Pro Governance Rules */}
                <div className="mt-6 border-t border-[#F2F0EC] pt-5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#8C6D32]">
                    Regras de Compra para Salão Pro (Aprovação Obrigatória)
                  </p>
                  <div className="mt-3.5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="set-salon-min-qty"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        Quantidade mínima por pedido Salão (unidades)
                      </label>
                      <input
                        id="set-salon-min-qty"
                        type="number"
                        min={1}
                        max={500}
                        step={1}
                        value={salonMinQtyInput}
                        onChange={(e) => setSalonMinQtyInput(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#111113] focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        Bloqueia finalização na tabela Salão Pro abaixo desta quantidade total de unidades.
                      </p>
                    </div>
                    <div>
                      <label
                        htmlFor="set-salon-cnpj-req"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        Campo CNPJ para cadastro e compra Salão
                      </label>
                      <select
                        id="set-salon-cnpj-req"
                        value={requireSalonCnpjInput ? 'required' : 'optional'}
                        onChange={(e) => setRequireSalonCnpjInput(e.target.value === 'required')}
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 py-2 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      >
                        <option value="optional">
                          CNPJ opcional (salão pode informar CNPJ ou CPF)
                        </option>
                        <option value="required">
                          CNPJ obrigatório (exige 14 dígitos para Salão Pro)
                        </option>
                      </select>
                      <p className="mt-1 text-[11px] text-[#71717A]">
                        Define se o salão precisa preencher CNPJ obrigatoriamente ao solicitar aprovação e finalizar pedidos.
                      </p>
                    </div>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* TAB: ORDERS */}
          {activeTab === 'orders' && (
            <div className="space-y-5">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="flex flex-wrap gap-1 rounded-lg bg-[#F2F0EC] p-1">
                  {(
                    [
                      { id: 'all', label: 'Todos' },
                      { id: 'paid', label: 'Pagos' },
                      { id: 'pending_payment', label: 'Pendentes' },
                      { id: 'shipped', label: 'Enviados' },
                      { id: 'cancelled', label: 'Cancelados' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setOrderFilter(f.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                        orderFilter === f.id
                          ? 'bg-white text-[#111113] shadow-sm'
                          : 'text-[#52525B] hover:text-[#111113]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#71717A]" />
                  <input
                    type="search"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Buscar pedido, cliente ou tel..."
                    className="h-9 w-full rounded-lg border border-[#E6E3DD] bg-white pl-9 pr-3 text-xs focus:border-[#111113] focus:outline-none"
                  />
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E6E3DD] bg-white">
                {filteredOrders.length === 0 ? (
                  <div className="p-10 text-center">
                    <p className="text-sm font-semibold text-[#111113]">
                      Nenhum pedido encontrado
                    </p>
                    <p className="mt-1 text-xs text-[#71717A]">
                      Pedidos finalizados no checkout InfinitePay aparecerão aqui em tempo real.
                    </p>
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E3DD] bg-[#FAF9F7] text-[#52525B]">
                        <th className="px-4 py-3 font-semibold">Pedido</th>
                        <th className="px-4 py-3 font-semibold">Cliente</th>
                        <th className="px-4 py-3 font-semibold">Pagamento</th>
                        <th className="px-4 py-3 text-right font-semibold">Total</th>
                        <th className="px-4 py-3 font-semibold">Status & Rastreio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F2F0EC]">
                      {filteredOrders.map((order) => (
                        <tr key={order.orderNsu} className="hover:bg-[#FAF9F7]">
                          <td className="px-4 py-3.5 align-top">
                            <span className="font-mono font-bold text-[#111113] tabular-nums">
                              {order.orderNsu}
                            </span>
                            <p className="mt-0.5 text-[11px] text-[#71717A]">
                              {order.items.length} item(ns) · {order.address.city}/{order.address.state}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <p className="font-semibold text-[#111113]">{order.customerName}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-[#71717A] tabular-nums">
                              +55 {order.phone} ·{' '}
                              {order.accountType === 'professional' ? 'Salão Pro' : 'CPF'}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 align-top text-[#52525B]">
                            {order.paymentMethod === 'pix'
                              ? 'Pix InfinitePay'
                              : `Cartão ${order.installments}x`}
                            <p className="mt-0.5 text-[11px] text-[#71717A]">
                              {order.mode === 'live' ? 'Produção' : 'Simulação'}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-right align-top font-mono font-bold text-[#111113] tabular-nums">
                            {formatBRL(order.totalCents)}
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                placeholder="Código rastreio"
                                value={trackingDrafts[order.orderNsu] ?? order.trackingCode ?? ''}
                                onChange={(e) =>
                                  setTrackingDrafts((prev) => ({
                                    ...prev,
                                    [order.orderNsu]: e.target.value,
                                  }))
                                }
                                className="h-8 w-36 rounded-md border border-[#D9D5CD] px-2 font-mono text-[11px] focus:border-[#111113] focus:outline-none"
                              />
                              <select
                                aria-label={`Status do pedido ${order.orderNsu}`}
                                value={order.status}
                                disabled={savingKey === order.orderNsu}
                                onChange={(e) =>
                                  void handleUpdateOrder(
                                    order.orderNsu,
                                    e.target.value as OrderRecord['status'],
                                    trackingDrafts[order.orderNsu] ?? order.trackingCode
                                  )
                                }
                                className="h-8 rounded-md border border-[#D9D5CD] bg-white px-2 text-xs font-medium text-[#111113]"
                              >
                                <option value="pending_payment">Aguardando Pagamento</option>
                                <option value="paid">Pago</option>
                                <option value="shipped">Enviado (+WhatsApp)</option>
                                <option value="cancelled">Cancelado</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => setLabelModalOrder(order)}
                                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                  order.melhorEnvio && order.melhorEnvio.status !== 'cancelled'
                                    ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D] hover:bg-[#DCFCE7]'
                                    : 'border-[#111113] bg-[#111113] text-white hover:bg-[#27272A]'
                                }`}
                              >
                                <Printer className="h-3.5 w-3.5" />
                                {order.melhorEnvio && order.melhorEnvio.status !== 'cancelled'
                                  ? 'Etiqueta PDF'
                                  : 'Gerar Etiqueta'}
                              </button>
                            </div>
                            {order.shippingServiceName && (
                              <p className="mt-1 text-[11px] text-[#71717A]">
                                Envio: {order.shippingServiceName} ({formatBRL(order.shippingCents)})
                              </p>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {labelModalOrder && adminToken && (
                <AdminOrderLabelModal
                  order={labelModalOrder}
                  adminToken={adminToken}
                  onClose={() => setLabelModalOrder(null)}
                  onOrderUpdated={(updated) => {
                    setOrders((prev) =>
                      prev.map((o) => (o.orderNsu === updated.orderNsu ? updated : o))
                    );
                    setLabelModalOrder(updated);
                  }}
                  onFlash={flash}
                />
              )}
            </div>
          )}

          {/* TAB: BANNERS */}
          {activeTab === 'banners' && adminToken && (
            <AdminBannersTab
              adminToken={adminToken}
              initialBanners={banners}
              onSaved={(nextBanners) => {
                setBanners(nextBanners);
                onCatalogMutated();
              }}
              onFlash={flash}
              onError={flashError}
            />
          )}

          {/* TAB: CATEGORIES */}
          {activeTab === 'categories' && adminToken && (
            <AdminCategoriesTab
              adminToken={adminToken}
              categories={categories}
              products={products}
              onCategoriesChanged={(nextCategories) => {
                setCategories(nextCategories);
                onCatalogMutated();
                void loadAllAdminData(adminToken);
              }}
              onFlash={flash}
              onError={flashError}
            />
          )}

          {/* TAB: APPEARANCE & LOGO */}
          {activeTab === 'appearance' && adminToken && (
            <AdminAppearanceTab
              adminToken={adminToken}
              initialTheme={theme}
              onSaved={(nextTheme) => {
                setTheme(nextTheme);
                onCatalogMutated();
              }}
              onFlash={flash}
              onError={flashError}
            />
          )}

          {/* TAB: CATALOG */}
          {activeTab === 'catalog' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#111113]">
                    Catálogo, Preços, Medidas e Estoque
                  </h2>
                  <p className="text-xs text-[#71717A]">
                    Cadastre ou edite produtos com EAN, SKU, Preço Distribuidor, estoque, imagem, logística de frete e descrição completa.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setProductEditorState({ open: true, product: null, variant: null })
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111113] px-4 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  Novo produto
                </button>
              </div>

              {/* Shareable Price Tables for Clients */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {(
                  [
                    {
                      profile: 'representante' as const,
                      path: '/tabela-representante',
                      title: 'Tabela Representante Comercial',
                      subtitle: 'Todos os produtos com preço Base / Distribuidor',
                    },
                    {
                      profile: 'salao' as const,
                      path: '/tabela-salao',
                      title: 'Tabela Salão Profissional',
                      subtitle: `Todos os produtos com preço Salão (+${settings.salonMarkupPercent ?? 50}%)`,
                    },
                  ]
                ).map((tbl) => {
                  const fullUrl =
                    typeof window !== 'undefined'
                      ? `${window.location.origin}${tbl.path}`
                      : tbl.path;
                  const isCopied = copiedTableProfile === tbl.profile;
                  return (
                    <div
                      key={tbl.profile}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6E3DD] bg-white px-4 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="h-3.5 w-[2.5px] rounded-full bg-[#C9A96E]" />
                          <p className="text-xs font-semibold text-[#111113]">{tbl.title}</p>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#71717A]">{tbl.subtitle}</p>
                        <p className="mt-1 font-mono text-[10.5px] text-[#8C6D32]">{tbl.path}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(fullUrl);
                            } catch {
                              const input = document.createElement('input');
                              input.value = fullUrl;
                              document.body.appendChild(input);
                              input.select();
                              document.execCommand('copy');
                              document.body.removeChild(input);
                            }
                            setCopiedTableProfile(tbl.profile);
                            window.setTimeout(() => {
                              setCopiedTableProfile((prev) =>
                                prev === tbl.profile ? null : prev
                              );
                            }, 2200);
                          }}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-[#FAF9F7] px-2.5 text-[11px] font-semibold text-[#111113] transition-colors hover:bg-[#F2EFEA]"
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#15803D]" />
                              <span className="text-[#15803D]">Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copiar link</span>
                            </>
                          )}
                        </button>
                        {onOpenPriceTable ? (
                          <button
                            type="button"
                            onClick={() => onOpenPriceTable(tbl.profile)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#111113] px-3 text-[11px] font-semibold text-[#C9A96E] transition-colors hover:bg-[#27272A]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Abrir</span>
                          </button>
                        ) : (
                          <a
                            href={tbl.path}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#111113] px-3 text-[11px] font-semibold text-[#C9A96E] transition-colors hover:bg-[#27272A]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Abrir</span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bulk Automatic Percentage Repricing Card */}
              <form
                onSubmit={handleBulkReprice}
                className="rounded-xl border border-[#D8C7A4] bg-[#FBF8F1] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#111113]">
                      <Percent className="h-4 w-4 text-[#8C6D32]" />
                      <span>Ajuste Automático de Preços em Massa (sobre Preço de Compra)</span>
                    </div>
                    <p className="mt-1 text-xs text-[#52525B]">
                      Altere a porcentagem de margem sobre o <strong>Preço de Compra (Base)</strong> para recalcular automaticamente todos os preços da loja e da tabela Salão (visível apenas para cadastros conectados).
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={savingKey === 'bulk-reprice'}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#111113] px-5 text-xs font-semibold text-[#C9A96E] transition-colors hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingKey === 'bulk-reprice' ? 'Recalculando...' : 'Aplicar % em massa'}
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="bulk-salon-pct"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-[#52525B]"
                    >
                      Margem Salão sobre Compra (%)
                    </label>
                    <input
                      id="bulk-salon-pct"
                      type="number"
                      min={0}
                      max={1000}
                      step="0.5"
                      value={bulkSalonPct}
                      onChange={(e) => setBulkSalonPct(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 font-mono text-sm font-semibold text-[#15803D] tabular-nums focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bulk-cons-pct"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-[#52525B]"
                    >
                      Margem Consumidor sobre Compra (%)
                    </label>
                    <input
                      id="bulk-cons-pct"
                      type="number"
                      min={0}
                      max={1000}
                      step="0.5"
                      value={bulkConsumerPct}
                      onChange={(e) => setBulkConsumerPct(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 font-mono text-sm font-semibold text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bulk-cat"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-[#52525B]"
                    >
                      Aplicar em
                    </label>
                    <select
                      id="bulk-cat"
                      value={bulkCategory}
                      onChange={(e) => setBulkCategory(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs font-medium text-[#111113] focus:border-[#111113] focus:outline-none"
                    >
                      <option value="all">Todos os produtos do catálogo</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          Apenas {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Live math preview */}
                <p className="mt-3 text-[11px] text-[#7A5C24] tabular-nums">
                  Exemplo em tempo real: Preço de compra <strong>R$ 16,95</strong> → Salão conectado{' '}
                  <strong>
                    {formatBRL(
                      Math.round(1695 * (1 + (Number(bulkSalonPct.replace(',', '.')) || 0) / 100))
                    )}
                  </strong>{' '}
                  (+{bulkSalonPct || 0}%) · Consumidor final{' '}
                  <strong>
                    {formatBRL(
                      Math.round(
                        1695 * (1 + (Number(bulkConsumerPct.replace(',', '.')) || 0) / 100)
                      )
                    )}
                  </strong>{' '}
                  (+{bulkConsumerPct || 0}%)
                </p>
              </form>

              <div className="overflow-x-auto rounded-xl border border-[#E6E3DD] bg-white">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E3DD] bg-[#FAF9F7] text-[#52525B]">
                      <th className="px-4 py-3 font-semibold">Produto / Categoria</th>
                      <th className="px-4 py-3 font-semibold">SKU / EAN</th>
                      <th className="px-4 py-3 text-right font-semibold">Compra (Base)</th>
                      <th className="px-4 py-3 text-right font-semibold">
                        Salão (+{settings.salonMarkupPercent ?? 50}%)
                      </th>
                      <th className="px-4 py-3 font-semibold">
                        Consumidor (+{settings.consumerMarkupPercent ?? 100}%)
                      </th>
                      <th className="px-4 py-3 font-semibold">Estoque</th>
                      <th className="px-4 py-3 text-right font-semibold">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F0EC]">
                    {products.flatMap((product) =>
                      product.variants.map((variant) => {
                        const key = `${product.id}:${variant.id}`;
                        const costCents =
                          variant.costPriceCents ?? variant.distributorPriceCents ?? 0;
                        const salonPreviewCents = resolveVariantPriceCents(
                          variant,
                          'professional',
                          settings.professionalDiscountRate
                        );
                        return (
                          <tr key={key} className="hover:bg-[#FAF9F7]">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <img
                                  src={product.image}
                                  alt={product.name}
                                  className="h-10 w-10 shrink-0 rounded-md border border-[#E6E3DD] bg-[#FAF9F7] object-contain p-0.5"
                                />
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#111113]">{product.name}</p>
                                  <p className="text-[11px] text-[#71717A]">
                                    {product.categoryLabel} · {variant.label}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-[#52525B]">
                              <p>{variant.sku}</p>
                              {variant.ean && (
                                <p className="text-[10px] text-[#A1A1AA]">EAN {variant.ean}</p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-medium text-[#8C6D32] tabular-nums">
                              {costCents > 0 ? formatBRL(costCents) : '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-semibold text-[#15803D] tabular-nums">
                              {formatBRL(salonPreviewCents)}
                            </td>
                            <td className="px-4 py-3">
                              <input
                                type="text"
                                aria-label={`Preço de ${product.name} ${variant.label}`}
                                value={priceDrafts[key] ?? (variant.priceCents / 100).toFixed(2)}
                                onChange={(e) =>
                                  setPriceDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                                }
                                className="h-8 w-24 rounded-md border border-[#D9D5CD] px-2 font-mono text-xs tabular-nums focus:border-[#111113] focus:outline-none"
                              />
                            </td>
                            <td className="px-4 py-3">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleSaveVariant(
                                    product.id,
                                    variant.id,
                                    !variant.inStock
                                  )
                                }
                                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                  variant.inStock ? 'text-[#15803D]' : 'text-[#B91C1C]'
                                }`}
                              >
                                {variant.inStock ? (
                                  <>
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    {variant.stockQuantity !== undefined
                                      ? `${variant.stockQuantity} un.`
                                      : 'Em estoque'}
                                  </>
                                ) : (
                                  <>
                                    <XCircle className="h-3.5 w-3.5" /> Esgotado
                                  </>
                                )}
                              </button>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setProductEditorState({
                                      open: true,
                                      product,
                                      variant,
                                    })
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#D9D5CD] bg-white px-2.5 text-[11px] font-semibold text-[#111113] hover:border-[#111113]"
                                >
                                  <Pencil className="h-3 w-3" />
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  disabled={savingKey === key}
                                  onClick={() =>
                                    void handleSaveVariant(
                                      product.id,
                                      variant.id,
                                      variant.inStock
                                    )
                                  }
                                  className="h-7 rounded-md bg-[#111113] px-2.5 text-[11px] font-semibold text-white hover:bg-[#27272A] disabled:opacity-50"
                                >
                                  {savingKey === key ? '...' : 'Salvar'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {productEditorState.open && adminToken && (
                <AdminProductEditorModal
                  adminToken={adminToken}
                  product={productEditorState.product}
                  variant={productEditorState.variant}
                  categories={categories}
                  professionalDiscountRate={settings.professionalDiscountRate}
                  consumerMarkupPercent={settings.consumerMarkupPercent ?? 100}
                  salonMarkupPercent={settings.salonMarkupPercent ?? 50}
                  onClose={() =>
                    setProductEditorState({ open: false, product: null, variant: null })
                  }
                  onSaved={(msg) => {
                    flash(msg);
                    onCatalogMutated();
                    void loadAllAdminData(adminToken);
                  }}
                  onDeleted={() => {
                    flash('Produto removido do catálogo.');
                    onCatalogMutated();
                    void loadAllAdminData(adminToken);
                  }}
                />
              )}
            </div>
          )}

          {/* TAB: CUSTOMERS & SALON APPROVALS */}
          {activeTab === 'customers' && (() => {
            const approvedCount = customers.filter(
              (c) => c.accountType === 'professional' && c.salonStatus === 'approved'
            ).length;
            const consumerCount = customers.filter(
              (c) => c.salonStatus !== 'pending' && c.salonStatus !== 'approved'
            ).length;
            const filteredCustomers = customers.filter((c) => {
              if (customerFilter === 'pending') return c.salonStatus === 'pending';
              if (customerFilter === 'approved') {
                return c.accountType === 'professional' && c.salonStatus === 'approved';
              }
              if (customerFilter === 'consumer') {
                return c.salonStatus !== 'pending' && c.salonStatus !== 'approved';
              }
              return true;
            });

            return (
              <div className="space-y-4">
                {pendingSalonCount > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5C98B] bg-[#FFFBEB] px-5 py-3.5 text-xs text-[#7A5C24]">
                    <div>
                      <p className="font-semibold">
                        {pendingSalonCount} solicitação(ões) de cadastro Salão Pro aguardando sua aprovação
                      </p>
                      <p className="mt-0.5 text-[11px] opacity-85">
                        Os preços exclusivos de salão permanecem bloqueados até que você aprove o cadastro abaixo.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCustomerFilter('pending')}
                      className="rounded-lg bg-[#8C6D32] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#735826] whitespace-nowrap"
                    >
                      Ver pendentes ({pendingSalonCount})
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex flex-wrap rounded-lg bg-[#EFECE6] p-1 text-xs">
                    {(
                      [
                        { id: 'all', label: `Todos (${customers.length})` },
                        { id: 'pending', label: `Pendentes Salão (${pendingSalonCount})` },
                        { id: 'approved', label: `Salões Aprovados (${approvedCount})` },
                        { id: 'consumer', label: `Consumidores (${consumerCount})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setCustomerFilter(tab.id)}
                        className={`rounded-md px-3 py-1.5 font-semibold transition-colors whitespace-nowrap ${
                          customerFilter === tab.id
                            ? 'bg-white text-[#111113] shadow-sm'
                            : 'text-[#52525B] hover:text-[#111113]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-[#71717A] tabular-nums">
                    Pedido mínimo Salão:{' '}
                    <strong className="text-[#111113]">
                      {settings.salonMinOrderQuantity ?? 6} un.
                    </strong>{' '}
                    · CNPJ:{' '}
                    <strong className="text-[#111113]">
                      {settings.requireSalonCnpj ? 'Obrigatório' : 'Opcional'}
                    </strong>
                  </p>
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#E6E3DD] bg-white">
                  {filteredCustomers.length === 0 ? (
                    <div className="p-10 text-center">
                      <p className="text-sm font-semibold text-[#111113]">
                        Nenhum cliente encontrado neste filtro
                      </p>
                      <p className="mt-1 text-xs text-[#71717A]">
                        Assim que clientes entrarem via WhatsApp/SMS ou solicitarem aprovação Salão Pro, eles aparecerão aqui.
                      </p>
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E6E3DD] bg-[#FAF9F7] text-[#52525B]">
                          <th className="px-4 py-3 font-semibold">Cliente / Salão</th>
                          <th className="px-4 py-3 font-semibold">WhatsApp / Celular</th>
                          <th className="px-4 py-3 font-semibold">CNPJ / CPF</th>
                          <th className="px-4 py-3 text-right font-semibold">Pedidos</th>
                          <th className="px-4 py-3 font-semibold">Status Salão Pro</th>
                          <th className="px-4 py-3 text-right font-semibold">Aprovação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F2F0EC]">
                        {filteredCustomers.map((customer) => {
                          const status =
                            customer.salonStatus ||
                            (customer.accountType === 'professional' ? 'approved' : 'none');
                          const isApproved =
                            customer.accountType === 'professional' && status === 'approved';
                          const docFormatted = customer.document
                            ? maskCpfCnpj(customer.document)
                            : '—';
                          const docTypeLabel =
                            customer.document?.length === 14
                              ? 'CNPJ'
                              : customer.document?.length === 11
                              ? 'CPF'
                              : '';

                          return (
                            <tr key={customer.phone} className="hover:bg-[#FAF9F7]">
                              <td className="px-4 py-3">
                                <p className="font-semibold text-[#111113]">
                                  {customer.salonName || customer.name || 'Sem nome preenchido'}
                                </p>
                                {customer.salonName && customer.name && (
                                  <p className="mt-0.5 text-[11px] text-[#71717A]">
                                    Resp.: {customer.name}
                                  </p>
                                )}
                              </td>
                              <td className="px-4 py-3 font-mono text-[#52525B] tabular-nums">
                                +55 {customer.formattedPhone}
                              </td>
                              <td className="px-4 py-3 font-mono text-[#52525B] tabular-nums">
                                <span>{docFormatted}</span>
                                {docTypeLabel && (
                                  <span className="ml-1.5 rounded bg-[#F2F0EC] px-1.5 py-0.5 font-sans text-[10px] font-semibold text-[#52525B]">
                                    {docTypeLabel}
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right font-mono tabular-nums">
                                <span className="font-semibold text-[#111113]">
                                  {customer.ordersCount}
                                </span>
                                <span className="block text-[11px] text-[#71717A]">
                                  {formatBRL(customer.totalSpentCents)}
                                </span>
                              </td>
                              <td className="px-4 py-3">
                                {status === 'pending' ? (
                                  <span className="inline-flex rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-semibold text-[#92400E]">
                                    Aguardando aprovação
                                  </span>
                                ) : isApproved ? (
                                  <span className="inline-flex rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#166534]">
                                    Salão Aprovado
                                  </span>
                                ) : status === 'rejected' ? (
                                  <span className="inline-flex rounded-full bg-[#FEE2E2] px-2.5 py-0.5 text-[11px] font-semibold text-[#991B1B]">
                                    Recusado
                                  </span>
                                ) : (
                                  <span className="inline-flex rounded-full bg-[#F2F0EC] px-2.5 py-0.5 text-[11px] font-medium text-[#52525B]">
                                    Consumidor Final
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {status === 'pending' ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={savingKey === customer.phone}
                                        onClick={() =>
                                          void handleUpdateSalonStatus(customer, 'approved')
                                        }
                                        className="rounded-md bg-[#15803D] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                                      >
                                        Aprovar Salão
                                      </button>
                                      <button
                                        type="button"
                                        disabled={savingKey === customer.phone}
                                        onClick={() =>
                                          void handleUpdateSalonStatus(customer, 'rejected')
                                        }
                                        className="rounded-md border border-[#FECACA] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] disabled:opacity-50 whitespace-nowrap"
                                      >
                                        Recusar
                                      </button>
                                    </>
                                  ) : isApproved ? (
                                    <button
                                      type="button"
                                      disabled={savingKey === customer.phone}
                                      onClick={() =>
                                        void handleUpdateSalonStatus(customer, 'none')
                                      }
                                      className="rounded-md border border-[#D9D5CD] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#52525B] transition-colors hover:border-[#B91C1C] hover:text-[#B91C1C] disabled:opacity-50 whitespace-nowrap"
                                    >
                                      Revogar Salão
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={savingKey === customer.phone}
                                      onClick={() =>
                                        void handleUpdateSalonStatus(customer, 'approved')
                                      }
                                      className="rounded-md border border-[#8C6D32] bg-[#B8965A]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[#7A5C24] transition-colors hover:bg-[#B8965A]/25 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      Aprovar Salão
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            );
          })()}

          {/* TAB: TECHNICAL DATASHEETS (PDF) */}
          {activeTab === 'datasheets' && adminToken && (
            <AdminDatasheetsTab
              adminToken={adminToken}
              products={products}
              downloadsById={analytics?.datasheetDownloadsById || {}}
              onFlash={flash}
              onError={flashError}
              onMutated={async () => {
                await loadAllAdminData(adminToken);
                onCatalogMutated();
              }}
            />
          )}

          {/* TAB: CUSTOMER SUPPORT TICKETS */}
          {activeTab === 'tickets' && adminToken && (
            <AdminTicketsTab
              adminToken={adminToken}
              tickets={tickets}
              onFlash={flash}
              onError={flashError}
              onTicketsChanged={async () => {
                await loadAllAdminData(adminToken);
              }}
            />
          )}

          {/* TAB: INFINITEPAY & EVOLUTION API CONFIGURATION */}
          {activeTab === 'integrations' && (
            <div className="space-y-6">
              {/* Editable Operational Settings Form */}
              <form
                onSubmit={handleSaveIntegrations}
                className="rounded-xl border border-[#E6E3DD] bg-white p-6 space-y-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F2F0EC] pb-4">
                  <div>
                    <h2 className="text-base font-semibold text-[#111113]">
                      Configuração InfinitePay, Evolution API & Loja
                    </h2>
                    <p className="mt-0.5 text-xs text-[#71717A]">
                      Salvo permanentemente no servidor (<code className="font-mono">data/store-config.json</code>) sem precisar editar arquivos manualmente.
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={savingKey === 'integrations'}
                    className="rounded-lg bg-[#111113] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-60 whitespace-nowrap"
                  >
                    {savingKey === 'integrations' ? 'Salvando...' : 'Salvar configurações'}
                  </button>
                </div>

                {/* InfinitePay Section */}
                <div className="space-y-4 border-b border-[#F2F0EC] pb-6">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#111113]">
                      <CreditCard className="h-4 w-4 text-[#8C6D32]" />
                      <span>InfinitePay Checkout Integrado</span>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        integrations?.infinitePayConfigured ? 'text-[#15803D]' : 'text-[#8C6D32]'
                      }`}
                    >
                      {integrations?.infinitePayConfigured ? 'Ativo' : 'Informe sua InfiniteTag'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="cfg-ip-handle"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        InfiniteTag / Handle (sem $)
                      </label>
                      <input
                        id="cfg-ip-handle"
                        type="text"
                        placeholder="ex: kenzza"
                        value={intConfig.infinitePayHandle}
                        onChange={(e) =>
                          setIntConfig((prev) => ({
                            ...prev,
                            infinitePayHandle: e.target.value,
                          }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="cfg-app-url"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        Domínio da loja (Retorno / Webhook)
                      </label>
                      <input
                        id="cfg-app-url"
                        type="url"
                        placeholder="https://kenzza.hair"
                        value={intConfig.appUrl}
                        onChange={(e) =>
                          setIntConfig((prev) => ({ ...prev, appUrl: e.target.value }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="cfg-store-name"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        Nome da loja (mensagens)
                      </label>
                      <input
                        id="cfg-store-name"
                        type="text"
                        value={intConfig.storeName}
                        onChange={(e) =>
                          setIntConfig((prev) => ({ ...prev, storeName: e.target.value }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Active Payment & Login Channels Toggles */}
                  <div className="flex flex-wrap gap-3 pt-1">
                    {(
                      [
                        { key: 'enablePix', label: 'Pix InfinitePay' },
                        { key: 'enableCreditCard', label: 'Cartão de Crédito' },
                        { key: 'enableWhatsapp', label: 'Login via WhatsApp' },
                        { key: 'enableSms', label: 'Login via SMS' },
                      ] as const
                    ).map((toggle) => (
                      <button
                        key={toggle.key}
                        type="button"
                        onClick={() =>
                          void handleSaveSettings(undefined, {
                            [toggle.key]: !settings[toggle.key],
                          })
                        }
                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                          settings[toggle.key]
                            ? 'border-[#111113] bg-[#111113] text-white'
                            : 'border-[#D9D5CD] bg-white text-[#52525B]'
                        }`}
                      >
                        {settings[toggle.key] ? (
                          <Check className="h-3.5 w-3.5 text-[#C9A96E]" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-[#A1A1AA]" />
                        )}
                        {toggle.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Evolution API Section */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#111113]">
                      <MessageCircle className="h-4 w-4 text-[#15803D]" />
                      <span>Evolution API v2 (WhatsApp OTP & Notificações)</span>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        integrations?.whatsappConfigured ? 'text-[#15803D]' : 'text-[#8C6D32]'
                      }`}
                    >
                      {integrations?.whatsappConfigured
                        ? 'Conectado'
                        : 'Falta URL/Instância ou EVOLUTION_API_KEY'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="cfg-evo-url"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        URL da Evolution API
                      </label>
                      <input
                        id="cfg-evo-url"
                        type="url"
                        placeholder="https://evolution.seudominio.com.br"
                        value={intConfig.evolutionApiUrl}
                        onChange={(e) =>
                          setIntConfig((prev) => ({
                            ...prev,
                            evolutionApiUrl: e.target.value,
                          }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="cfg-evo-inst"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        Nome da Instância
                      </label>
                      <input
                        id="cfg-evo-inst"
                        type="text"
                        placeholder="ex: kenzza-whatsapp"
                        value={intConfig.evolutionInstanceName}
                        onChange={(e) =>
                          setIntConfig((prev) => ({
                            ...prev,
                            evolutionInstanceName: e.target.value,
                          }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <div>
                      <label
                        htmlFor="tpl-otp"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        Mensagem de Login OTP ({'{{codigo}}'})
                      </label>
                      <textarea
                        id="tpl-otp"
                        rows={3}
                        value={intConfig.otpMessageTemplate}
                        onChange={(e) =>
                          setIntConfig((prev) => ({
                            ...prev,
                            otpMessageTemplate: e.target.value,
                          }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] p-2.5 text-xs focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tpl-paid"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        Mensagem Pedido Pago ({'{{pedido}}, {{total}}'})
                      </label>
                      <textarea
                        id="tpl-paid"
                        rows={3}
                        value={intConfig.paidMessageTemplate}
                        onChange={(e) =>
                          setIntConfig((prev) => ({
                            ...prev,
                            paidMessageTemplate: e.target.value,
                          }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] p-2.5 text-xs focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tpl-ship"
                        className="block text-xs font-medium text-[#3F3F46]"
                      >
                        Mensagem Rastreio ({'{{pedido}}, {{rastreio}}'})
                      </label>
                      <textarea
                        id="tpl-ship"
                        rows={3}
                        value={intConfig.shippedMessageTemplate}
                        onChange={(e) =>
                          setIntConfig((prev) => ({
                            ...prev,
                            shippedMessageTemplate: e.target.value,
                          }))
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] p-2.5 text-xs focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Melhor Envio Shipping & Labels Configuration */}
                {adminToken && (
                  <AdminMelhorEnvioSection
                    adminToken={adminToken}
                    config={intConfig.melhorEnvio}
                    tokenInEnv={Boolean(integrations?.melhorEnvioTokenInEnv)}
                    onChange={(nextMe) =>
                      setIntConfig((prev) => ({ ...prev, melhorEnvio: nextMe }))
                    }
                  />
                )}
              </form>

              {/* Direct WhatsApp QR Code Connection (Evolution API) */}
              <div className="rounded-xl border border-[#E6E3DD] bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#F2F0EC] pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <QrCode className="h-4 w-4 text-[#15803D]" />
                      <h3 className="text-sm font-semibold text-[#111113]">
                        Conectar WhatsApp via QR Code (Evolution API)
                      </h3>
                    </div>
                    <p className="mt-1 text-xs text-[#71717A]">
                      Escaneie o QR Code diretamente por aqui — se a instância ainda não existir na Evolution API, ela será criada automaticamente.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        evoConnState === 'open'
                          ? 'text-[#15803D]'
                          : evoConnState === 'connecting'
                          ? 'text-[#8C6D32]'
                          : 'text-[#71717A]'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          evoConnState === 'open'
                            ? 'bg-[#15803D]'
                            : evoConnState === 'connecting'
                            ? 'bg-[#C9A96E] animate-pulse'
                            : 'bg-[#A1A1AA]'
                        }`}
                      />
                      {evoConnState === 'open'
                        ? 'WhatsApp Conectado'
                        : evoConnState === 'connecting'
                        ? 'Aguardando leitura do QR'
                        : evoConnState === 'not_found'
                        ? 'Instância ainda não criada'
                        : evoConnState === 'unconfigured'
                        ? 'Preencha URL, instância e EVOLUTION_API_KEY'
                        : 'Desconectado'}
                    </span>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-12 md:items-center">
                  {/* Left: Instructions & Controls */}
                  <div className="space-y-4 md:col-span-7">
                    {evoConnState === 'open' ? (
                      <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-xs text-[#166534]">
                        <p className="font-semibold">
                          Instância <code className="font-mono">{intConfig.evolutionInstanceName || 'Evolution'}</code> online e pronta!
                        </p>
                        <p className="mt-1 leading-relaxed text-[#15803D]">
                          Os códigos de login OTP, confirmações de pagamento InfinitePay e rastreios de pedido já estão sendo enviados por este WhatsApp.
                        </p>
                      </div>
                    ) : (
                      <ol className="space-y-2 text-xs text-[#52525B]">
                        <li className="flex items-start gap-2">
                          <span className="font-mono font-bold text-[#111113]">1.</span>
                          <span>
                            Preencha acima a <strong>URL da Evolution API</strong> e o <strong>Nome da Instância</strong> (e garanta que <code className="font-mono text-[#111113]">EVOLUTION_API_KEY</code> esteja no <code className="font-mono text-[#111113]">.env</code>).
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="font-mono font-bold text-[#111113]">2.</span>
                          <span>
                            Clique em <strong>Gerar QR Code</strong> abaixo.
                          </span>
                        </li>
                        <li className="flex items-start gap-2">
                          <span className="font-mono font-bold text-[#111113]">3.</span>
                          <span>
                            No celular, abra o <strong>WhatsApp → Dispositivos conectados → Conectar dispositivo</strong> e aponte a câmera para o código ao lado.
                          </span>
                        </li>
                      </ol>
                    )}

                    {evoPairingCode && (
                      <div className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-4 py-3">
                        <p className="text-[11px] font-medium text-[#71717A]">
                          Código de pareamento alternativo (WhatsApp)
                        </p>
                        <p className="mt-1 font-mono text-lg font-bold tracking-widest text-[#111113] tabular-nums">
                          {evoPairingCode}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {evoConnState !== 'open' && (
                        <button
                          type="button"
                          disabled={evoLoading !== null}
                          onClick={() => void handleConnectEvolutionQr()}
                          className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#111113] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
                        >
                          <QrCode className="h-4 w-4 text-[#C9A96E]" />
                          {evoLoading === 'connect'
                            ? 'Gerando QR Code...'
                            : evoQrCode
                            ? 'Atualizar QR Code'
                            : 'Gerar QR Code para conectar'}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={evoLoading !== null}
                        onClick={() => void checkEvolutionStatus(false)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-white px-3.5 text-xs font-semibold text-[#111113] transition-colors hover:border-[#111113] disabled:opacity-50 whitespace-nowrap"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${evoLoading === 'status' ? 'animate-spin' : ''}`}
                        />
                        Verificar status
                      </button>

                      {evoConnState === 'open' && (
                        <button
                          type="button"
                          disabled={evoLoading !== null}
                          onClick={() => void handleLogoutEvolution()}
                          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3.5 text-xs font-semibold text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] disabled:opacity-50 whitespace-nowrap"
                        >
                          <WifiOff className="h-3.5 w-3.5" />
                          {evoLoading === 'logout' ? 'Desconectando...' : 'Desconectar WhatsApp'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Right: QR Code Scan Frame */}
                  <div className="flex flex-col items-center justify-center md:col-span-5">
                    {evoQrCode ? (
                      <div className="flex flex-col items-center">
                        <div className="rounded-xl border-2 border-[#111113] bg-white p-3 shadow-sm">
                          <img
                            src={evoQrCode}
                            alt="QR Code WhatsApp Evolution API"
                            className="h-56 w-56 object-contain"
                          />
                        </div>
                        <p className="mt-2.5 text-center text-[11px] text-[#71717A]">
                          Verificando leitura automaticamente a cada 4 segundos...
                        </p>
                      </div>
                    ) : evoConnState === 'open' ? (
                      <div className="flex h-52 w-52 flex-col items-center justify-center rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-5 text-center">
                        <CheckCircle2 className="h-12 w-12 text-[#15803D]" />
                        <p className="mt-3 text-xs font-semibold text-[#166534]">
                          Conectado com sucesso
                        </p>
                        <p className="mt-1 text-[11px] text-[#15803D]">
                          Sessão WhatsApp ativa
                        </p>
                      </div>
                    ) : (
                      <div className="flex h-52 w-52 flex-col items-center justify-center rounded-xl border border-dashed border-[#D9D5CD] bg-[#FAF9F7] p-5 text-center">
                        <Smartphone className="h-10 w-10 text-[#A1A1AA]" strokeWidth={1.5} />
                        <p className="mt-3 text-xs font-medium text-[#52525B]">
                          O QR Code aparecerá aqui
                        </p>
                        <p className="mt-1 text-[11px] text-[#A1A1AA]">
                          Clique em Gerar QR Code
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Live Evolution API Test Dispatch */}
              <form
                onSubmit={handleTestEvolution}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#E6E3DD] bg-white p-5 sm:flex-row sm:items-end"
              >
                <div className="flex-1">
                  <p className="text-xs font-semibold text-[#111113]">
                    Testar envio pela Evolution API
                  </p>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    Dispara uma mensagem real de verificação para o WhatsApp informado abaixo.
                  </p>
                  <input
                    type="tel"
                    inputMode="numeric"
                    placeholder="(11) 99999-9999"
                    value={testEvoPhone}
                    onChange={(e) => setTestEvoPhone(maskBrPhone(e.target.value))}
                    className="mt-2.5 h-9 w-full max-w-xs rounded-lg border border-[#D9D5CD] px-3 font-mono text-xs tabular-nums focus:border-[#111113] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingKey === 'test-evo'}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#111113] px-4 text-xs font-semibold text-[#111113] hover:bg-[#111113] hover:text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5" />
                  {savingKey === 'test-evo' ? 'Enviando...' : 'Enviar teste WhatsApp'}
                </button>
              </form>

              {/* Server-Side Secret Keys Verification (Read-only security status) */}
              <div className="rounded-xl border border-[#E6E3DD] bg-white divide-y divide-[#F2F0EC]">
                <div className="p-5">
                  <h3 className="text-sm font-semibold text-[#111113]">
                    Chaves privadas protegidas no servidor (.env)
                  </h3>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    Por segurança, chaves secretas de API ficam exclusivamente no arquivo{' '}
                    <code className="font-mono text-[#111113]">.env</code> do servidor e nunca
                    trafegam pelo navegador.
                  </p>
                </div>
                {[
                  {
                    name: 'Senha do Admin',
                    envKey: 'ADMIN_PASSWORD',
                    active: Boolean(integrations?.adminPasswordFromEnv),
                    required: 'Obrigatório em produção',
                  },
                  {
                    name: 'Chave da Evolution API',
                    envKey: 'EVOLUTION_API_KEY',
                    active: Boolean(integrations?.evolutionApiKeyInEnv),
                    required: 'Obrigatório para envio real no WhatsApp',
                  },
                  {
                    name: 'Chave da API InfinitePay',
                    envKey: 'INFINITEPAY_API_KEY',
                    active: Boolean(integrations?.infinitePayApiKeyInEnv),
                    required: 'Opcional (recursos avançados de checkout)',
                  },
                  {
                    name: 'Token Melhor Envio (Fretes e Etiquetas)',
                    envKey: 'MELHOR_ENVIO_TOKEN',
                    active: Boolean(integrations?.melhorEnvioTokenInEnv),
                    required: 'Obrigatório para cotação real e emissão de etiquetas',
                  },
                  {
                    name: 'Credenciais Twilio SMS',
                    envKey: 'TWILIO_ACCOUNT_SID · TWILIO_AUTH_TOKEN · TWILIO_FROM_NUMBER',
                    active: Boolean(integrations?.smsConfigured),
                    required: 'Opcional (apenas se usar login por SMS)',
                  },
                ].map((secret) => (
                  <div
                    key={secret.envKey}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#111113]">{secret.name}</p>
                      <p className="font-mono text-[11px] text-[#71717A]">
                        {secret.envKey} · {secret.required}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        secret.active ? 'text-[#15803D]' : 'text-[#8C6D32]'
                      }`}
                    >
                      {secret.active ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" /> Carregada do .env
                        </>
                      ) : (
                        <>
                          <Truck className="h-4 w-4" /> Definir no .env
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
