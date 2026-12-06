import type { AccountProfileType } from '../data/catalog';

export interface SavedAddress {
  cep: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
}

export interface UserProfile {
  phone: string;
  formattedPhone: string;
  name: string;
  salonName?: string;
  email: string;
  document: string;
  accountType: AccountProfileType;
  savedAddress?: SavedAddress;
}

export interface CartItem {
  productId: string;
  variantId: string;
  quantity: number;
}

export interface ShippingQuoteOption {
  id: string;
  provider: 'melhor_envio' | 'fallback' | 'free';
  serviceId?: number;
  carrier: string;
  label: string;
  days: string;
  deliveryDays: number;
  priceCents: number;
  originalPriceCents?: number;
  companyPicture?: string;
  available: boolean;
}

export interface ShippingOption {
  id: 'free' | 'pac' | 'sedex';
  label: string;
  days: string;
  priceCents: number;
  available: boolean;
}

export interface CepLookupResult {
  cep: string;
  street: string;
  neighborhood: string;
  city: string;
  state: string;
  manualEntry?: boolean;
  shippingProvider?: 'melhor_envio' | 'fallback';
  shippingQuotes?: ShippingQuoteOption[];
  shippingOptions: {
    free: ShippingOption;
    pac: ShippingOption;
    sedex: ShippingOption;
  };
}

export interface OrderItemRecord {
  productId: string;
  variantId: string;
  sku: string;
  name: string;
  variantLabel: string;
  quantity: number;
  unitPriceCents: number;
  totalPriceCents: number;
}

export interface MelhorEnvioShipmentRecord {
  orderId: string;
  protocol?: string;
  serviceId: number;
  serviceName: string;
  carrier: string;
  status: 'cart' | 'pending' | 'released' | 'posted' | 'delivered' | 'cancelled' | 'error';
  labelUrl?: string;
  trackingCode?: string;
  priceCents?: number;
  invoiceKey?: string;
  createdAt: string;
  updatedAt?: string;
  errorMessage?: string;
}

export interface OrderRecord {
  orderNsu: string;
  phone: string;
  customerName: string;
  customerDocument: string;
  accountType: AccountProfileType;
  paymentMethod: 'pix' | 'credit_card';
  installments: number;
  shippingMethod: string;
  shippingProvider?: 'melhor_envio' | 'fallback' | 'free';
  shippingServiceId?: number;
  shippingServiceName?: string;
  shippingCarrier?: string;
  shippingDays?: string;
  shippingCents: number;
  subtotalCents: number;
  pixDiscountCents: number;
  totalCents: number;
  items: OrderItemRecord[];
  address: SavedAddress;
  status: 'pending_payment' | 'paid' | 'shipped' | 'cancelled';
  trackingCode?: string;
  melhorEnvio?: MelhorEnvioShipmentRecord;
  mode: 'live' | 'sandbox';
  checkoutUrl?: string;
  transactionNsu?: string;
  createdAt: string;
  paidAt?: string;
}

export interface StoreSettings {
  professionalDiscountRate: number;
  consumerMarkupPercent: number;
  salonMarkupPercent: number;
  pixDiscountRate: number;
  freeShippingThresholdCents: number;
  pacPriceCents: number;
  sedexPriceCents: number;
  maxInstallments: number;
  enablePix: boolean;
  enableCreditCard: boolean;
  enableWhatsapp: boolean;
  enableSms: boolean;
}

export interface MelhorEnvioConfig {
  enabled: boolean;
  sandbox: boolean;
  fromCep: string;
  senderName: string;
  senderPhone: string;
  senderEmail: string;
  senderDocument: string;
  senderStateRegister: string;
  senderAddress: string;
  senderNumber: string;
  senderComplement: string;
  senderNeighborhood: string;
  senderCity: string;
  senderState: string;
  contactEmail: string;
  enabledServices: string;
  extraDays: number;
  insuranceEnabled: boolean;
}

export interface AdminIntegrationsConfig {
  storeName: string;
  appUrl: string;
  infinitePayHandle: string;
  evolutionApiUrl: string;
  evolutionInstanceName: string;
  otpMessageTemplate: string;
  paidMessageTemplate: string;
  shippedMessageTemplate: string;
  melhorEnvio: MelhorEnvioConfig;
}

export interface IntegrationStatus {
  infinitePayConfigured: boolean;
  infinitePayApiKeyInEnv: boolean;
  infinitePayWebhookSecretInEnv: boolean;
  whatsappConfigured: boolean;
  evolutionApiKeyInEnv: boolean;
  whatsappProvider?: string;
  smsConfigured: boolean;
  melhorEnvioConfigured: boolean;
  melhorEnvioTokenInEnv: boolean;
  melhorEnvioSandbox: boolean;
  adminPasswordFromEnv?: boolean;
}

export type BannerCtaAction =
  | 'catalog'
  | 'tratamentos'
  | 'coloracao'
  | 'home_care'
  | 'salon_login'
  | 'custom_url';

export interface HeroBannerItem {
  id: string;
  active: boolean;
  order: number;
  layout: 'split' | 'full_image';
  showTextOverlay: boolean;
  kicker: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaAction: BannerCtaAction;
  ctaUrl?: string;
  imageUrl: string;
  mobileImageUrl?: string;
}

export interface AnnouncementBannerConfig {
  enabled: boolean;
  text: string;
}

export interface StoreBannersConfig {
  announcement: AnnouncementBannerConfig;
  heroBanners: HeroBannerItem[];
}

export interface AdminCustomerRecord extends UserProfile {
  createdAt: string;
  lastLoginAt: string;
  ordersCount: number;
  totalSpentCents: number;
}

export interface DailyAnalyticsPoint {
  date: string;
  label: string;
  visits: number;
  productViews: number;
  cartAdds: number;
  checkoutsStarted: number;
  ordersCount: number;
  paidOrdersCount: number;
  revenueCents: number;
  datasheetDownloads: number;
}

export interface TopProductMetric {
  productId: string;
  name: string;
  categoryLabel: string;
  views: number;
  unitsSold: number;
  revenueCents: number;
  datasheetDownloads: number;
  hasTechnicalSheet: boolean;
}

export interface AdminAnalyticsPayload {
  days: number;
  summary: {
    totalVisits: number;
    totalProductViews: number;
    totalCartAdds: number;
    totalCheckoutsStarted: number;
    totalOrders: number;
    paidOrders: number;
    revenueCents: number;
    averageOrderValueCents: number;
    conversionRatePercent: number;
    totalDatasheetDownloads: number;
    productsWithSheetCount: number;
    totalProductsCount: number;
  };
  dailySeries: DailyAnalyticsPoint[];
  paymentBreakdown: Array<{ name: string; count: number; revenueCents: number }>;
  profileBreakdown: Array<{ name: string; count: number; revenueCents: number }>;
  categoryBreakdown: Array<{ category: string; revenueCents: number; units: number }>;
  topProducts: TopProductMetric[];
  datasheetDownloadsById: Record<string, number>;
}

export type SupportTicketCategory =
  | 'pedido_entrega'
  | 'troca_devolucao'
  | 'produto_tecnico'
  | 'cadastro_salao'
  | 'pagamento'
  | 'outro';

export type SupportTicketStatus = 'open' | 'in_progress' | 'answered' | 'resolved';

export interface SupportTicketMessage {
  id: string;
  sender: 'customer' | 'admin';
  senderName: string;
  body: string;
  createdAt: string;
}

export interface SupportTicketRecord {
  id: string;
  protocol: string;
  phone: string;
  formattedPhone: string;
  customerName: string;
  customerEmail?: string;
  category: SupportTicketCategory;
  subject: string;
  orderNsu?: string;
  status: SupportTicketStatus;
  messages: SupportTicketMessage[];
  createdAt: string;
  updatedAt: string;
}

export function maskBrPhone(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function maskCep(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function maskCpfCnpj(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2');
  }
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}
