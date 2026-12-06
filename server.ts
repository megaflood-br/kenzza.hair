import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  FREE_SHIPPING_THRESHOLD_CENTS,
  PIX_DISCOUNT_RATE,
  PRODUCTS,
  PROFESSIONAL_DISCOUNT_RATE,
  formatBRL,
  resolveVariantPriceCents,
  type AccountProfileType,
  type Product,
  type ProductCategory,
  type ProductTechnicalSheet,
  type ProductVariant,
} from './src/data/catalog.ts';
import {
  DEFAULT_STORE_CATEGORIES,
  DEFAULT_STORE_THEME,
  type StoreCategoryRecord,
  type StoreThemeConfig,
  type ThemeBorderRadius,
  type ThemeButtonStyle,
  type ThemeCardStyle,
  type ThemeFontPairing,
} from './src/types/store.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const INFINITEPAY_API_BASE = 'https://api.checkout.infinitepay.io';
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_COOLDOWN_MS = 20 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RATE_WINDOW_MS = 15 * 60 * 1000;
const OTP_MAX_REQUESTS_PER_WINDOW = 6;
const SESSION_TTL_DAYS = 30;
const SESSION_MAX_AGE_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;
const SESSION_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;
const USER_SESSION_COOKIE = 'kenzza_session';
const ADMIN_SESSION_COOKIE = 'kenzza_admin_session';

export interface SavedAddress {
  cep: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
}

type SalonApprovalStatus = 'none' | 'pending' | 'approved' | 'rejected';

interface UserRecord {
  phone: string;
  name: string;
  salonName?: string;
  email: string;
  document: string;
  accountType: AccountProfileType;
  salonStatus: SalonApprovalStatus;
  salonRequestedAt?: string;
  salonApprovedAt?: string;
  salonReviewNote?: string;
  savedAddress?: SavedAddress;
  createdAt: string;
  lastLoginAt: string;
}

function isApprovedSalonUser(user: UserRecord | undefined): boolean {
  return Boolean(user && user.accountType === 'professional' && user.salonStatus === 'approved');
}

function isValidCnpjDigits(digits: string): boolean {
  return /^\d{14}$/.test(digits) && !/^(\d)\1{13}$/.test(digits);
}

function isValidCpfDigits(digits: string): boolean {
  return /^\d{11}$/.test(digits) && !/^(\d)\1{10}$/.test(digits);
}

type SupportTicketCategory =
  | 'pedido_entrega'
  | 'troca_devolucao'
  | 'produto_tecnico'
  | 'cadastro_salao'
  | 'pagamento'
  | 'outro';

type SupportTicketStatus = 'open' | 'in_progress' | 'answered' | 'resolved';

interface SupportTicketMessage {
  id: string;
  sender: 'customer' | 'admin';
  senderName: string;
  body: string;
  createdAt: string;
}

interface SupportTicketRecord {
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

interface OtpChallenge {
  challengeId: string;
  phone: string;
  channel: 'whatsapp' | 'sms';
  salt: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  consumed: boolean;
}

interface OrderItemRecord {
  productId: string;
  variantId: string;
  sku: string;
  name: string;
  variantLabel: string;
  quantity: number;
  unitPriceCents: number;
  totalPriceCents: number;
}

interface MelhorEnvioShipmentRecord {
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

interface OrderRecord {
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
  slug?: string;
  createdAt: string;
  paidAt?: string;
}

interface AuthenticatedRequest extends Request {
  userPhone?: string;
  isAdmin?: boolean;
}

// In-memory runtime stores (server-authoritative)
const users = new Map<string, UserRecord>();
const otpChallenges = new Map<string, OtpChallenge>();
const phoneOtpTimestamps = new Map<string, number[]>();
const orders = new Map<string, OrderRecord>();
const tickets = new Map<string, SupportTicketRecord>();

// Fixed server-side persistence path for NON-SECRET operational config only
// (never stores API keys, tokens, or passwords on disk)
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const SHEETS_DIR = path.resolve(DATA_DIR, 'sheets');
const STORE_CONFIG_PATH = path.resolve(DATA_DIR, 'store-config.json');
const ORDERS_PATH = path.resolve(DATA_DIR, 'orders.json');
const USERS_PATH = path.resolve(DATA_DIR, 'users.json');
const TICKETS_PATH = path.resolve(DATA_DIR, 'tickets.json');
const ANALYTICS_PATH = path.resolve(DATA_DIR, 'analytics.json');

interface StoreSettingsState {
  professionalDiscountRate: number;
  consumerMarkupPercent: number;
  salonMarkupPercent: number;
  salonMinOrderQuantity: number;
  requireSalonCnpj: boolean;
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

interface MelhorEnvioConfigState {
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

interface IntegrationsConfigState {
  storeName: string;
  appUrl: string;
  infinitePayHandle: string;
  evolutionApiUrl: string;
  evolutionInstanceName: string;
  otpMessageTemplate: string;
  paidMessageTemplate: string;
  shippedMessageTemplate: string;
  melhorEnvio: MelhorEnvioConfigState;
}

type BannerCtaAction =
  | 'catalog'
  | 'tratamentos'
  | 'coloracao'
  | 'home_care'
  | 'salon_login'
  | 'custom_url';

interface HeroBannerItemState {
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

interface StoreBannersState {
  announcement: {
    enabled: boolean;
    text: string;
  };
  heroBanners: HeroBannerItemState[];
}

interface ShippingQuoteOptionServer {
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

// Mutable live catalog & store settings (managed via /admin)
const catalogProducts: Product[] = structuredClone(PRODUCTS);
const storeSettings: StoreSettingsState = {
  professionalDiscountRate: PROFESSIONAL_DISCOUNT_RATE,
  consumerMarkupPercent: 100,
  salonMarkupPercent: 50,
  salonMinOrderQuantity: 6,
  requireSalonCnpj: false,
  pixDiscountRate: PIX_DISCOUNT_RATE,
  freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
  pacPriceCents: 1890,
  sedexPriceCents: 3190,
  maxInstallments: 12,
  enablePix: true,
  enableCreditCard: true,
  enableWhatsapp: true,
  enableSms: true,
};

const integrationsConfig: IntegrationsConfigState = {
  storeName: "K'enzza Hair Professional",
  appUrl: process.env.APP_URL?.trim() || 'https://kenzza.hair',
  infinitePayHandle: (process.env.INFINITEPAY_HANDLE?.trim() || '').replace(/^\$/, ''),
  evolutionApiUrl: process.env.EVOLUTION_API_URL?.trim() || '',
  evolutionInstanceName: process.env.EVOLUTION_INSTANCE_NAME?.trim() || '',
  otpMessageTemplate:
    "*{{loja}}*\n\nSeu código de acesso rápido é: *{{codigo}}*\n\nVálido por 5 minutos. Não compartilhe este código.",
  paidMessageTemplate:
    "*{{loja}}*\n\nPagamento confirmado para o pedido *{{pedido}}*!\nTotal pago: *{{total}}*\nEntrega: {{endereco}}\n\nSeu pedido já está em separação.",
  shippedMessageTemplate:
    "*{{loja}}*\n\nSeu pedido *{{pedido}}* foi enviado!\nCódigo de rastreio: *{{rastreio}}*\nDestino: {{endereco}}",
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
};

const DEFAULT_HERO_IMAGE = '/src/assets/images/hero_kenzza_salon_1796348734133.jpg';
const DEFAULT_HERO_SLIDE_1 = '/src/assets/images/hero_slide_blindagem_1796522306966.jpg';

const storeBanners: StoreBannersState = {
  announcement: {
    enabled: false,
    text: '',
  },
  heroBanners: [
    {
      id: 'hero-blindagem-kenzza',
      active: true,
      order: 0,
      layout: 'full_image',
      showTextOverlay: true,
      kicker: "K'enzza Hair Professional · Alta Performance",
      title: 'Blindagem invisível e proteção máxima.',
      subtitle:
        'Sérum e tratamentos de alta performance com silicones nobres e ativos reconstrutores que blindam a fibra capilar sem pesar nos fios.',
      ctaLabel: 'Compre agora',
      ctaAction: 'catalog',
      imageUrl: DEFAULT_HERO_SLIDE_1,
    },
    {
      id: 'hero-principal-kenzza',
      active: true,
      order: 1,
      layout: 'split',
      showTextOverlay: true,
      kicker: "K'enzza Hair Professional · Salão Pro",
      title: 'Engenharia capilar de salão com compra em segundos.',
      subtitle:
        'Reconstrução molecular, coloração KColor e nutrição botânica Ecotherapy. Entre sem senha via WhatsApp ou SMS e finalize com Pix ou 12x seguros na InfinitePay.',
      ctaLabel: 'Explorar catálogo',
      ctaAction: 'catalog',
      imageUrl: DEFAULT_HERO_IMAGE,
    },
  ],
};

const storeCategories: StoreCategoryRecord[] = structuredClone(DEFAULT_STORE_CATEGORIES);
const storeTheme: StoreThemeConfig = structuredClone(DEFAULT_STORE_THEME);

const BLOCKED_CATEGORY_IDS = new Set(['__proto__', 'constructor', 'prototype', 'all', 'reorder']);
const ALLOWED_FONT_PAIRINGS = new Set<ThemeFontPairing>([
  'editorial_luxury',
  'classic_boutique',
  'high_fashion',
  'modern_studio',
]);
const ALLOWED_BORDER_RADII = new Set<ThemeBorderRadius>(['sharp', 'balanced', 'rounded']);
const ALLOWED_CARD_STYLES = new Set<ThemeCardStyle>(['bordered', 'elevated', 'minimal']);
const ALLOWED_BUTTON_STYLES = new Set<ThemeButtonStyle>(['classic', 'pill']);

function isValidHexColor(val: unknown): val is string {
  return typeof val === 'string' && /^#[0-9A-Fa-f]{6}$/.test(val.trim());
}

function normalizeCategorySlug(raw: string): string {
  const base = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  if (!base || base.length < 2 || BLOCKED_CATEGORY_IDS.has(base)) return '';
  return base;
}

function findCategoryById(id: string): StoreCategoryRecord | undefined {
  return storeCategories.find((c) => c.id === id);
}

function getSortedCategories(onlyActive = false): StoreCategoryRecord[] {
  return [...storeCategories]
    .filter((c) => (onlyActive ? c.active : true))
    .sort((a, b) => a.order - b.order);
}

function applySanitizedTheme(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const t = raw as Record<string, unknown>;
  if (typeof t.brandName === 'string' && t.brandName.trim()) {
    storeTheme.brandName = t.brandName.trim().slice(0, 60);
  }
  if (typeof t.logoUrl === 'string') {
    const trimmedLogo = t.logoUrl.trim();
    if (trimmedLogo === '') {
      storeTheme.logoUrl = '';
    } else if (isAllowedProductImageUrl(trimmedLogo)) {
      storeTheme.logoUrl = trimmedLogo;
    }
  }
  if (typeof t.logoHeightPx === 'number' && Number.isFinite(t.logoHeightPx)) {
    storeTheme.logoHeightPx = Math.max(20, Math.min(64, Math.round(t.logoHeightPx)));
  }
  if (typeof t.showBrandTextWithLogo === 'boolean') {
    storeTheme.showBrandTextWithLogo = t.showBrandTextWithLogo;
  }
  if (isValidHexColor(t.primaryColor)) storeTheme.primaryColor = t.primaryColor.trim().toUpperCase();
  if (isValidHexColor(t.accentColor)) storeTheme.accentColor = t.accentColor.trim().toUpperCase();
  if (isValidHexColor(t.backgroundColor)) storeTheme.backgroundColor = t.backgroundColor.trim().toUpperCase();
  if (isValidHexColor(t.surfaceColor)) storeTheme.surfaceColor = t.surfaceColor.trim().toUpperCase();
  if (isValidHexColor(t.textColor)) storeTheme.textColor = t.textColor.trim().toUpperCase();
  if (isValidHexColor(t.headerBgColor)) storeTheme.headerBgColor = t.headerBgColor.trim().toUpperCase();
  if (isValidHexColor(t.announcementBgColor)) {
    storeTheme.announcementBgColor = t.announcementBgColor.trim().toUpperCase();
  }
  if (
    typeof t.fontPairing === 'string' &&
    ALLOWED_FONT_PAIRINGS.has(t.fontPairing as ThemeFontPairing)
  ) {
    storeTheme.fontPairing = t.fontPairing as ThemeFontPairing;
  }
  if (
    typeof t.borderRadius === 'string' &&
    ALLOWED_BORDER_RADII.has(t.borderRadius as ThemeBorderRadius)
  ) {
    storeTheme.borderRadius = t.borderRadius as ThemeBorderRadius;
  }
  if (
    typeof t.cardStyle === 'string' &&
    ALLOWED_CARD_STYLES.has(t.cardStyle as ThemeCardStyle)
  ) {
    storeTheme.cardStyle = t.cardStyle as ThemeCardStyle;
  }
  if (
    typeof t.buttonStyle === 'string' &&
    ALLOWED_BUTTON_STYLES.has(t.buttonStyle as ThemeButtonStyle)
  ) {
    storeTheme.buttonStyle = t.buttonStyle as ThemeButtonStyle;
  }
}

function loadPersistedStoreConfig(): void {
  try {
    if (!STORE_CONFIG_PATH.startsWith(DATA_DIR + path.sep)) return;
    if (!fs.existsSync(STORE_CONFIG_PATH)) return;
    const raw = fs.readFileSync(STORE_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as {
      settings?: Partial<StoreSettingsState>;
      integrations?: Partial<IntegrationsConfigState> & {
        melhorEnvio?: Partial<MelhorEnvioConfigState>;
      };
      banners?: Partial<StoreBannersState>;
      products?: Product[];
    };
    if (parsed.settings && typeof parsed.settings === 'object') {
      const s = parsed.settings;
      if (typeof s.professionalDiscountRate === 'number' && s.professionalDiscountRate >= 0 && s.professionalDiscountRate <= 0.6) {
        storeSettings.professionalDiscountRate = s.professionalDiscountRate;
      }
      if (typeof s.consumerMarkupPercent === 'number' && s.consumerMarkupPercent >= 0 && s.consumerMarkupPercent <= 1000) {
        storeSettings.consumerMarkupPercent = Math.round(s.consumerMarkupPercent * 100) / 100;
      }
      if (typeof s.salonMarkupPercent === 'number' && s.salonMarkupPercent >= 0 && s.salonMarkupPercent <= 1000) {
        storeSettings.salonMarkupPercent = Math.round(s.salonMarkupPercent * 100) / 100;
      }
      if (
        Number.isInteger(s.salonMinOrderQuantity) &&
        (s.salonMinOrderQuantity as number) >= 1 &&
        (s.salonMinOrderQuantity as number) <= 500
      ) {
        storeSettings.salonMinOrderQuantity = s.salonMinOrderQuantity as number;
      }
      if (typeof s.requireSalonCnpj === 'boolean') {
        storeSettings.requireSalonCnpj = s.requireSalonCnpj;
      }
      if (typeof s.pixDiscountRate === 'number' && s.pixDiscountRate >= 0 && s.pixDiscountRate <= 0.25) {
        storeSettings.pixDiscountRate = s.pixDiscountRate;
      }
      if (Number.isInteger(s.freeShippingThresholdCents) && (s.freeShippingThresholdCents as number) >= 0) {
        storeSettings.freeShippingThresholdCents = s.freeShippingThresholdCents as number;
      }
      if (Number.isInteger(s.pacPriceCents) && (s.pacPriceCents as number) >= 0) {
        storeSettings.pacPriceCents = s.pacPriceCents as number;
      }
      if (Number.isInteger(s.sedexPriceCents) && (s.sedexPriceCents as number) >= 0) {
        storeSettings.sedexPriceCents = s.sedexPriceCents as number;
      }
      if (Number.isInteger(s.maxInstallments) && (s.maxInstallments as number) >= 1 && (s.maxInstallments as number) <= 12) {
        storeSettings.maxInstallments = s.maxInstallments as number;
      }
      if (typeof s.enablePix === 'boolean') storeSettings.enablePix = s.enablePix;
      if (typeof s.enableCreditCard === 'boolean') storeSettings.enableCreditCard = s.enableCreditCard;
      if (!storeSettings.enablePix && !storeSettings.enableCreditCard) storeSettings.enablePix = true;
      if (typeof s.enableWhatsapp === 'boolean') storeSettings.enableWhatsapp = s.enableWhatsapp;
      if (typeof s.enableSms === 'boolean') storeSettings.enableSms = s.enableSms;
      if (!storeSettings.enableWhatsapp && !storeSettings.enableSms) storeSettings.enableWhatsapp = true;
    }
    if (parsed.integrations && typeof parsed.integrations === 'object') {
      if (typeof parsed.integrations.storeName === 'string') {
        integrationsConfig.storeName = parsed.integrations.storeName.slice(0, 80);
      }
      if (typeof parsed.integrations.appUrl === 'string') {
        integrationsConfig.appUrl = parsed.integrations.appUrl.slice(0, 200);
      }
      if (typeof parsed.integrations.infinitePayHandle === 'string') {
        integrationsConfig.infinitePayHandle = parsed.integrations.infinitePayHandle
          .replace(/^\$/, '')
          .slice(0, 50);
      }
      if (typeof parsed.integrations.evolutionApiUrl === 'string') {
        integrationsConfig.evolutionApiUrl = parsed.integrations.evolutionApiUrl.slice(0, 240);
      }
      if (typeof parsed.integrations.evolutionInstanceName === 'string') {
        integrationsConfig.evolutionInstanceName =
          parsed.integrations.evolutionInstanceName.slice(0, 80);
      }
      if (typeof parsed.integrations.otpMessageTemplate === 'string') {
        integrationsConfig.otpMessageTemplate =
          parsed.integrations.otpMessageTemplate.slice(0, 500);
      }
      if (typeof parsed.integrations.paidMessageTemplate === 'string') {
        integrationsConfig.paidMessageTemplate =
          parsed.integrations.paidMessageTemplate.slice(0, 500);
      }
      if (typeof parsed.integrations.shippedMessageTemplate === 'string') {
        integrationsConfig.shippedMessageTemplate =
          parsed.integrations.shippedMessageTemplate.slice(0, 500);
      }
      if (parsed.integrations.melhorEnvio && typeof parsed.integrations.melhorEnvio === 'object') {
        const me = parsed.integrations.melhorEnvio;
        if (typeof me.enabled === 'boolean') integrationsConfig.melhorEnvio.enabled = me.enabled;
        if (typeof me.sandbox === 'boolean') integrationsConfig.melhorEnvio.sandbox = me.sandbox;
        if (typeof me.fromCep === 'string') {
          integrationsConfig.melhorEnvio.fromCep = me.fromCep.replace(/\D/g, '').slice(0, 8);
        }
        if (typeof me.senderName === 'string') integrationsConfig.melhorEnvio.senderName = me.senderName.slice(0, 100);
        if (typeof me.senderPhone === 'string') integrationsConfig.melhorEnvio.senderPhone = me.senderPhone.replace(/\D/g, '').slice(0, 13);
        if (typeof me.senderEmail === 'string') integrationsConfig.melhorEnvio.senderEmail = me.senderEmail.slice(0, 120);
        if (typeof me.senderDocument === 'string') integrationsConfig.melhorEnvio.senderDocument = me.senderDocument.replace(/\D/g, '').slice(0, 14);
        if (typeof me.senderStateRegister === 'string') integrationsConfig.melhorEnvio.senderStateRegister = me.senderStateRegister.slice(0, 30);
        if (typeof me.senderAddress === 'string') integrationsConfig.melhorEnvio.senderAddress = me.senderAddress.slice(0, 120);
        if (typeof me.senderNumber === 'string') integrationsConfig.melhorEnvio.senderNumber = me.senderNumber.slice(0, 20);
        if (typeof me.senderComplement === 'string') integrationsConfig.melhorEnvio.senderComplement = me.senderComplement.slice(0, 80);
        if (typeof me.senderNeighborhood === 'string') integrationsConfig.melhorEnvio.senderNeighborhood = me.senderNeighborhood.slice(0, 80);
        if (typeof me.senderCity === 'string') integrationsConfig.melhorEnvio.senderCity = me.senderCity.slice(0, 80);
        if (typeof me.senderState === 'string') integrationsConfig.melhorEnvio.senderState = me.senderState.toUpperCase().slice(0, 2);
        if (typeof me.contactEmail === 'string') integrationsConfig.melhorEnvio.contactEmail = me.contactEmail.slice(0, 120);
        if (typeof me.enabledServices === 'string') integrationsConfig.melhorEnvio.enabledServices = me.enabledServices.slice(0, 80);
        if (typeof me.extraDays === 'number' && Number.isFinite(me.extraDays) && me.extraDays >= 0 && me.extraDays <= 30) {
          integrationsConfig.melhorEnvio.extraDays = Math.floor(me.extraDays);
        }
        if (typeof me.insuranceEnabled === 'boolean') integrationsConfig.melhorEnvio.insuranceEnabled = me.insuranceEnabled;
      }
    }
    if (parsed.banners && typeof parsed.banners === 'object') {
      if (parsed.banners.announcement && typeof parsed.banners.announcement === 'object') {
        if (typeof parsed.banners.announcement.enabled === 'boolean') {
          storeBanners.announcement.enabled = parsed.banners.announcement.enabled;
        }
        if (typeof parsed.banners.announcement.text === 'string') {
          storeBanners.announcement.text = parsed.banners.announcement.text.slice(0, 220);
        }
      }
      if (Array.isArray(parsed.banners.heroBanners) && parsed.banners.heroBanners.length > 0) {
        storeBanners.heroBanners.splice(0, storeBanners.heroBanners.length, ...parsed.banners.heroBanners);
      }
    }
    if (Array.isArray(parsed.products) && parsed.products.length > 0) {
      catalogProducts.splice(0, catalogProducts.length, ...parsed.products);
    }
    if (Array.isArray((parsed as Record<string, unknown>).categories)) {
      const rawCats = (parsed as Record<string, unknown>).categories as unknown[];
      const seen = new Set<string>();
      const validCats: StoreCategoryRecord[] = [];
      for (let i = 0; i < rawCats.length; i++) {
        const item = rawCats[i] as Partial<StoreCategoryRecord> | null;
        if (!item || typeof item !== 'object') continue;
        const id = normalizeCategorySlug(String(item.id || ''));
        const label = typeof item.label === 'string' ? item.label.trim().slice(0, 50) : '';
        if (!id || !label || seen.has(id)) continue;
        seen.add(id);
        const defaultMatch = DEFAULT_STORE_CATEGORIES.find((d) => d.id === id);
        const persistedImg =
          typeof item.imageUrl === 'string' && isAllowedProductImageUrl(item.imageUrl.trim())
            ? item.imageUrl.trim()
            : defaultMatch?.imageUrl || '';
        validCats.push({
          id,
          label,
          subtitle:
            typeof item.subtitle === 'string' && item.subtitle.trim()
              ? item.subtitle.trim().slice(0, 60)
              : defaultMatch?.subtitle || '',
          description:
            typeof item.description === 'string' ? item.description.trim().slice(0, 180) : '',
          imageUrl: persistedImg,
          active: item.active !== false,
          showInHeader: Boolean(item.showInHeader),
          order: typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : i,
        });
      }
      if (validCats.length > 0) {
        validCats.sort((a, b) => a.order - b.order);
        validCats.forEach((c, idx) => {
          c.order = idx;
        });
        storeCategories.splice(0, storeCategories.length, ...validCats);
      }
    }
    if ((parsed as Record<string, unknown>).theme) {
      applySanitizedTheme((parsed as Record<string, unknown>).theme);
    }
  } catch {
    // Fall back gracefully to default config if file is unreadable
  }
}

function savePersistedStoreConfig(): void {
  try {
    if (!STORE_CONFIG_PATH.startsWith(DATA_DIR + path.sep)) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // Explicitly whitelist ONLY non-secret operational fields (never API keys/tokens)
    const payload = {
      settings: storeSettings,
      integrations: {
        storeName: integrationsConfig.storeName,
        appUrl: integrationsConfig.appUrl,
        infinitePayHandle: integrationsConfig.infinitePayHandle,
        evolutionApiUrl: integrationsConfig.evolutionApiUrl,
        evolutionInstanceName: integrationsConfig.evolutionInstanceName,
        otpMessageTemplate: integrationsConfig.otpMessageTemplate,
        paidMessageTemplate: integrationsConfig.paidMessageTemplate,
        shippedMessageTemplate: integrationsConfig.shippedMessageTemplate,
        melhorEnvio: { ...integrationsConfig.melhorEnvio },
      },
      banners: storeBanners,
      categories: storeCategories,
      theme: storeTheme,
      products: catalogProducts,
    };
    fs.writeFileSync(STORE_CONFIG_PATH, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

function loadPersistedOrders(): void {
  try {
    if (!ORDERS_PATH.startsWith(DATA_DIR + path.sep)) return;
    if (!fs.existsSync(ORDERS_PATH)) return;
    const raw = fs.readFileSync(ORDERS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as OrderRecord[];
    if (Array.isArray(parsed)) {
      for (const order of parsed) {
        if (order && typeof order.orderNsu === 'string') {
          orders.set(order.orderNsu, order);
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

function savePersistedOrders(): void {
  try {
    if (!ORDERS_PATH.startsWith(DATA_DIR + path.sep)) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const allOrders = Array.from(orders.values());
    fs.writeFileSync(ORDERS_PATH, JSON.stringify(allOrders, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

function loadPersistedUsers(): void {
  try {
    if (!USERS_PATH.startsWith(DATA_DIR + path.sep)) return;
    if (!fs.existsSync(USERS_PATH)) return;
    const raw = fs.readFileSync(USERS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as UserRecord[];
    if (Array.isArray(parsed)) {
      for (const user of parsed) {
        if (user && typeof user.phone === 'string' && /^\d{10,11}$/.test(user.phone)) {
          const rawStatus = (user as Partial<UserRecord>).salonStatus;
          const resolvedSalonStatus: SalonApprovalStatus =
            rawStatus === 'approved' ||
            rawStatus === 'pending' ||
            rawStatus === 'rejected' ||
            rawStatus === 'none'
              ? rawStatus
              : user.accountType === 'professional'
              ? 'approved'
              : 'none';
          users.set(user.phone, {
            phone: user.phone,
            name: typeof user.name === 'string' ? user.name.slice(0, 100) : '',
            salonName: typeof user.salonName === 'string' ? user.salonName.slice(0, 100) : undefined,
            email: typeof user.email === 'string' ? user.email.slice(0, 120) : '',
            document: typeof user.document === 'string' ? user.document.replace(/\D/g, '').slice(0, 14) : '',
            accountType: resolvedSalonStatus === 'approved' ? 'professional' : 'consumer',
            salonStatus: resolvedSalonStatus,
            salonRequestedAt:
              typeof user.salonRequestedAt === 'string' ? user.salonRequestedAt : undefined,
            salonApprovedAt:
              typeof user.salonApprovedAt === 'string' ? user.salonApprovedAt : undefined,
            salonReviewNote:
              typeof user.salonReviewNote === 'string'
                ? user.salonReviewNote.slice(0, 240)
                : undefined,
            savedAddress:
              user.savedAddress && typeof user.savedAddress === 'object'
                ? user.savedAddress
                : undefined,
            createdAt: typeof user.createdAt === 'string' ? user.createdAt : new Date().toISOString(),
            lastLoginAt: typeof user.lastLoginAt === 'string' ? user.lastLoginAt : new Date().toISOString(),
          });
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

function savePersistedUsers(): void {
  try {
    if (!USERS_PATH.startsWith(DATA_DIR + path.sep)) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const allUsers = Array.from(users.values());
    fs.writeFileSync(USERS_PATH, JSON.stringify(allUsers, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

interface DailyAnalyticsBucket {
  visits: number;
  productViews: number;
  cartAdds: number;
  checkoutsStarted: number;
  datasheetDownloads: number;
}

interface PersistedAnalyticsState {
  daily: Record<string, DailyAnalyticsBucket>;
  productViewsById: Record<string, number>;
  datasheetDownloadsById: Record<string, number>;
}

const analyticsState: PersistedAnalyticsState = {
  daily: {},
  productViewsById: {},
  datasheetDownloadsById: {},
};
const analyticsRateTimestamps = new Map<string, number[]>();

function getSaoPauloDateKey(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getOrCreateDailyBucket(dateKey: string): DailyAnalyticsBucket {
  if (!analyticsState.daily[dateKey]) {
    analyticsState.daily[dateKey] = {
      visits: 0,
      productViews: 0,
      cartAdds: 0,
      checkoutsStarted: 0,
      datasheetDownloads: 0,
    };
  }
  return analyticsState.daily[dateKey];
}

function loadPersistedAnalytics(): void {
  try {
    if (!ANALYTICS_PATH.startsWith(DATA_DIR + path.sep)) return;
    if (!fs.existsSync(ANALYTICS_PATH)) return;
    const raw = fs.readFileSync(ANALYTICS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedAnalyticsState>;
    if (parsed.daily && typeof parsed.daily === 'object') {
      for (const [dateKey, bucket] of Object.entries(parsed.daily)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && bucket && typeof bucket === 'object') {
          analyticsState.daily[dateKey] = {
            visits: Math.max(0, Number(bucket.visits) || 0),
            productViews: Math.max(0, Number(bucket.productViews) || 0),
            cartAdds: Math.max(0, Number(bucket.cartAdds) || 0),
            checkoutsStarted: Math.max(0, Number(bucket.checkoutsStarted) || 0),
            datasheetDownloads: Math.max(0, Number(bucket.datasheetDownloads) || 0),
          };
        }
      }
    }
    if (parsed.productViewsById && typeof parsed.productViewsById === 'object') {
      for (const [pid, count] of Object.entries(parsed.productViewsById)) {
        const n = Math.max(0, Number(count) || 0);
        if (pid && n > 0) analyticsState.productViewsById[pid] = n;
      }
    }
    if (parsed.datasheetDownloadsById && typeof parsed.datasheetDownloadsById === 'object') {
      for (const [pid, count] of Object.entries(parsed.datasheetDownloadsById)) {
        const n = Math.max(0, Number(count) || 0);
        if (pid && n > 0) analyticsState.datasheetDownloadsById[pid] = n;
      }
    }
  } catch {
    // Non-fatal
  }
}

function savePersistedAnalytics(): void {
  try {
    if (!ANALYTICS_PATH.startsWith(DATA_DIR + path.sep)) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // Keep at most 180 most recent days to prevent unbounded growth
    const keys = Object.keys(analyticsState.daily).sort();
    if (keys.length > 180) {
      for (const oldKey of keys.slice(0, keys.length - 180)) {
        delete analyticsState.daily[oldKey];
      }
    }
    fs.writeFileSync(ANALYTICS_PATH, JSON.stringify(analyticsState, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

function recordAnalyticsEvent(
  type: 'page_view' | 'product_view' | 'add_to_cart' | 'checkout_start' | 'datasheet_download',
  productId?: string
): void {
  const dateKey = getSaoPauloDateKey();
  const bucket = getOrCreateDailyBucket(dateKey);
  if (type === 'page_view') bucket.visits += 1;
  else if (type === 'product_view') {
    bucket.productViews += 1;
    if (productId && catalogProducts.some((p) => p.id === productId)) {
      analyticsState.productViewsById[productId] =
        (analyticsState.productViewsById[productId] || 0) + 1;
    }
  } else if (type === 'add_to_cart') bucket.cartAdds += 1;
  else if (type === 'checkout_start') bucket.checkoutsStarted += 1;
  else if (type === 'datasheet_download') {
    bucket.datasheetDownloads += 1;
    if (productId && catalogProducts.some((p) => p.id === productId)) {
      analyticsState.datasheetDownloadsById[productId] =
        (analyticsState.datasheetDownloadsById[productId] || 0) + 1;
    }
  }
  savePersistedAnalytics();
}

function buildAdminAnalyticsPayload(daysParam: number) {
  const days = daysParam === 7 || daysParam === 30 ? daysParam : 14;
  const now = new Date();
  const dateKeys: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    dateKeys.push(getSaoPauloDateKey(d));
  }
  const dateSet = new Set(dateKeys);

  const ordersByDate = new Map<
    string,
    { ordersCount: number; paidOrdersCount: number; revenueCents: number }
  >();
  for (const key of dateKeys) {
    ordersByDate.set(key, { ordersCount: 0, paidOrdersCount: 0, revenueCents: 0 });
  }

  let periodOrders = 0;
  let periodPaidOrders = 0;
  let periodRevenueCents = 0;

  let pixCount = 0;
  let pixRevenueCents = 0;
  let cardCount = 0;
  let cardRevenueCents = 0;

  let consumerCount = 0;
  let consumerRevenueCents = 0;
  let salonCount = 0;
  let salonRevenueCents = 0;

  const productSales = new Map<string, { units: number; revenueCents: number }>();
  const categorySales = new Map<string, { units: number; revenueCents: number }>();

  for (const order of orders.values()) {
    const orderDate = getSaoPauloDateKey(new Date(order.createdAt));
    const isPaid = order.status === 'paid' || order.status === 'shipped';
    const inRange = dateSet.has(orderDate);

    if (inRange) {
      const agg = ordersByDate.get(orderDate);
      if (agg) {
        agg.ordersCount += 1;
        if (isPaid) {
          agg.paidOrdersCount += 1;
          agg.revenueCents += order.totalCents;
        }
      }
      periodOrders += 1;
      if (isPaid) {
        periodPaidOrders += 1;
        periodRevenueCents += order.totalCents;
      }

      if (order.paymentMethod === 'pix') {
        pixCount += 1;
        if (isPaid) pixRevenueCents += order.totalCents;
      } else {
        cardCount += 1;
        if (isPaid) cardRevenueCents += order.totalCents;
      }

      if (order.accountType === 'professional') {
        salonCount += 1;
        if (isPaid) salonRevenueCents += order.totalCents;
      } else {
        consumerCount += 1;
        if (isPaid) consumerRevenueCents += order.totalCents;
      }

      if (isPaid) {
        for (const item of order.items) {
          const cur = productSales.get(item.productId) || { units: 0, revenueCents: 0 };
          cur.units += item.quantity;
          cur.revenueCents += item.totalPriceCents;
          productSales.set(item.productId, cur);

          const prod = catalogProducts.find((p) => p.id === item.productId);
          const catLabel = prod?.categoryLabel || 'Outros';
          const catCur = categorySales.get(catLabel) || { units: 0, revenueCents: 0 };
          catCur.units += item.quantity;
          catCur.revenueCents += item.totalPriceCents;
          categorySales.set(catLabel, catCur);
        }
      }
    }
  }

  let totalVisits = 0;
  let totalProductViews = 0;
  let totalCartAdds = 0;
  let totalCheckoutsStarted = 0;
  let totalDatasheetDownloads = 0;

  const dailySeries = dateKeys.map((dateKey) => {
    const b = analyticsState.daily[dateKey] || {
      visits: 0,
      productViews: 0,
      cartAdds: 0,
      checkoutsStarted: 0,
      datasheetDownloads: 0,
    };
    const o = ordersByDate.get(dateKey) || {
      ordersCount: 0,
      paidOrdersCount: 0,
      revenueCents: 0,
    };
    totalVisits += b.visits;
    totalProductViews += b.productViews;
    totalCartAdds += b.cartAdds;
    totalCheckoutsStarted += b.checkoutsStarted;
    totalDatasheetDownloads += b.datasheetDownloads;

    const [, month, day] = dateKey.split('-');
    return {
      date: dateKey,
      label: `${day}/${month}`,
      visits: b.visits,
      productViews: b.productViews,
      cartAdds: b.cartAdds,
      checkoutsStarted: b.checkoutsStarted,
      ordersCount: o.ordersCount,
      paidOrdersCount: o.paidOrdersCount,
      revenueCents: o.revenueCents,
      datasheetDownloads: b.datasheetDownloads,
    };
  });

  const averageOrderValueCents =
    periodPaidOrders > 0 ? Math.round(periodRevenueCents / periodPaidOrders) : 0;
  const conversionRatePercent =
    totalVisits > 0 ? Math.round((periodPaidOrders / totalVisits) * 10000) / 100 : 0;

  const topProducts = catalogProducts
    .map((p) => {
      const sales = productSales.get(p.id) || { units: 0, revenueCents: 0 };
      return {
        productId: p.id,
        name: p.name,
        categoryLabel: p.categoryLabel,
        views: analyticsState.productViewsById[p.id] || 0,
        unitsSold: sales.units,
        revenueCents: sales.revenueCents,
        datasheetDownloads: analyticsState.datasheetDownloadsById[p.id] || 0,
        hasTechnicalSheet: Boolean(p.technicalSheet?.url),
      };
    })
    .sort(
      (a, b) =>
        b.revenueCents - a.revenueCents ||
        b.unitsSold - a.unitsSold ||
        b.views - a.views ||
        b.datasheetDownloads - a.datasheetDownloads
    )
    .slice(0, 8);

  const categoryBreakdown = Array.from(categorySales.entries())
    .map(([category, val]) => ({
      category,
      revenueCents: val.revenueCents,
      units: val.units,
    }))
    .sort((a, b) => b.revenueCents - a.revenueCents);

  return {
    days,
    summary: {
      totalVisits,
      totalProductViews,
      totalCartAdds,
      totalCheckoutsStarted,
      totalOrders: periodOrders,
      paidOrders: periodPaidOrders,
      revenueCents: periodRevenueCents,
      averageOrderValueCents,
      conversionRatePercent,
      totalDatasheetDownloads,
      productsWithSheetCount: catalogProducts.filter((p) => Boolean(p.technicalSheet?.url)).length,
      totalProductsCount: catalogProducts.length,
    },
    dailySeries,
    paymentBreakdown: [
      { name: 'Pix InfinitePay', count: pixCount, revenueCents: pixRevenueCents },
      { name: 'Cartão de Crédito', count: cardCount, revenueCents: cardRevenueCents },
    ],
    profileBreakdown: [
      { name: 'Consumidor Final', count: consumerCount, revenueCents: consumerRevenueCents },
      { name: 'Salão Profissional', count: salonCount, revenueCents: salonRevenueCents },
    ],
    categoryBreakdown,
    topProducts,
    datasheetDownloadsById: { ...analyticsState.datasheetDownloadsById },
  };
}

function isPdfMagicBytes(buf: Buffer): boolean {
  return (
    buf.length >= 5 &&
    buf[0] === 0x25 && // %
    buf[1] === 0x50 && // P
    buf[2] === 0x44 && // D
    buf[3] === 0x46 && // F
    buf[4] === 0x2d // -
  );
}

function sanitizePdfFileName(raw: unknown, fallback = 'ficha-tecnica.pdf'): string {
  if (typeof raw !== 'string') return fallback;
  const base = raw
    .replace(/[/\\]/g, ' ')
    .replace(/[^\p{L}\p{N}._\- ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110);
  if (!base) return fallback;
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function sanitizeContentDispositionFilename(raw: string): string {
  const ascii = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);
  const safe = ascii || 'ficha-tecnica-kenzza.pdf';
  return safe.toLowerCase().endsWith('.pdf') ? safe : `${safe}.pdf`;
}

function isAllowedDatasheetUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const v = value.trim();
  if (!v || v.length > 500) return false;
  if (/^\/uploads\/sheets\/[0-9a-f-]{36}\.pdf$/.test(v)) return true;
  if (isSafeHttpsUrl(v)) {
    try {
      const parsed = new URL(v);
      return !isPrivateOrLoopbackHost(parsed.hostname);
    } catch {
      return false;
    }
  }
  return false;
}

function sanitizeTechnicalSheetInput(raw: unknown): ProductTechnicalSheet | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Record<string, unknown>;
  if (!isAllowedDatasheetUrl(candidate.url)) return undefined;
  const sizeNum =
    candidate.sizeBytes !== undefined && Number.isFinite(Number(candidate.sizeBytes))
      ? Math.max(0, Math.min(20 * 1024 * 1024, Math.floor(Number(candidate.sizeBytes))))
      : undefined;
  const notes =
    typeof candidate.notes === 'string' && candidate.notes.trim()
      ? candidate.notes.trim().slice(0, 180)
      : undefined;
  return {
    url: candidate.url.trim(),
    fileName: sanitizePdfFileName(candidate.fileName),
    ...(sizeNum ? { sizeBytes: sizeNum } : {}),
    updatedAt:
      typeof candidate.updatedAt === 'string' && candidate.updatedAt
        ? candidate.updatedAt
        : new Date().toISOString(),
    ...(notes ? { notes } : {}),
  };
}

function cleanupUnusedLocalSheet(oldUrl?: string): void {
  if (!oldUrl || !/^\/uploads\/sheets\/[0-9a-f-]{36}\.pdf$/.test(oldUrl)) return;
  const stillUsed = catalogProducts.some((p) => p.technicalSheet?.url === oldUrl);
  if (stillUsed) return;
  const filename = oldUrl.slice('/uploads/sheets/'.length);
  const targetPath = path.resolve(SHEETS_DIR, filename);
  if (!targetPath.startsWith(SHEETS_DIR + path.sep)) return;
  try {
    if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
  } catch {
    // Non-fatal
  }
}

const VALID_TICKET_CATEGORIES = new Set<SupportTicketCategory>([
  'pedido_entrega',
  'troca_devolucao',
  'produto_tecnico',
  'cadastro_salao',
  'pagamento',
  'outro',
]);

const VALID_TICKET_STATUSES = new Set<SupportTicketStatus>([
  'open',
  'in_progress',
  'answered',
  'resolved',
]);

function loadPersistedTickets(): void {
  try {
    if (!TICKETS_PATH.startsWith(DATA_DIR + path.sep)) return;
    if (!fs.existsSync(TICKETS_PATH)) return;
    const raw = fs.readFileSync(TICKETS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as SupportTicketRecord[];
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item.id === 'string' && typeof item.phone === 'string') {
          tickets.set(item.id, {
            id: item.id,
            protocol: typeof item.protocol === 'string' ? item.protocol : item.id,
            phone: item.phone,
            formattedPhone:
              typeof item.formattedPhone === 'string'
                ? item.formattedPhone
                : formatBrPhoneDisplay(item.phone),
            customerName: typeof item.customerName === 'string' ? item.customerName : '',
            customerEmail: typeof item.customerEmail === 'string' ? item.customerEmail : undefined,
            category: VALID_TICKET_CATEGORIES.has(item.category) ? item.category : 'outro',
            subject: typeof item.subject === 'string' ? item.subject.slice(0, 120) : 'Chamado',
            orderNsu: typeof item.orderNsu === 'string' ? item.orderNsu.slice(0, 60) : undefined,
            status: VALID_TICKET_STATUSES.has(item.status) ? item.status : 'open',
            messages: Array.isArray(item.messages) ? item.messages : [],
            createdAt:
              typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
            updatedAt:
              typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
          });
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

function savePersistedTickets(): void {
  try {
    if (!TICKETS_PATH.startsWith(DATA_DIR + path.sep)) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const all = Array.from(tickets.values());
    fs.writeFileSync(TICKETS_PATH, JSON.stringify(all, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

loadPersistedStoreConfig();
loadPersistedOrders();
loadPersistedUsers();
loadPersistedAnalytics();
loadPersistedTickets();

// Ensure every catalog variant has an explicit purchase cost & salon price initialized
function ensureVariantPricingDefaults(): void {
  const consumerFactor = 1 + storeSettings.consumerMarkupPercent / 100;
  const salonFactor = 1 + storeSettings.salonMarkupPercent / 100;
  for (const product of catalogProducts) {
    for (const variant of product.variants) {
      if (typeof variant.costPriceCents !== 'number' || variant.costPriceCents < 100) {
        variant.costPriceCents =
          typeof variant.distributorPriceCents === 'number' && variant.distributorPriceCents >= 100
            ? variant.distributorPriceCents
            : Math.max(100, Math.round(variant.priceCents / Math.max(1, consumerFactor)));
      }
      variant.distributorPriceCents = variant.costPriceCents;
      if (typeof variant.salonPriceCents !== 'number' || variant.salonPriceCents < 100) {
        variant.salonPriceCents = Math.max(100, Math.round(variant.costPriceCents * salonFactor));
      }
    }
  }
}

ensureVariantPricingDefaults();

function getActiveInfinitePayHandle(): string {
  const fromAdmin = integrationsConfig.infinitePayHandle.trim().replace(/^\$/, '');
  if (fromAdmin) return fromAdmin;
  return (process.env.INFINITEPAY_HANDLE?.trim() || '').replace(/^\$/, '');
}

function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => vars[key] ?? '');
}

// Admin credential state (.env ADMIN_PASSWORD always takes priority)
let claimedAdminCredential: { salt: string; hash: string } | null = null;
const adminLoginAttempts = new Map<string, number[]>();
const ADMIN_SESSION_TTL_MS = SESSION_TTL_MS;
const ADMIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_MAX_ATTEMPTS_PER_WINDOW = 8;
const ENV_PASSWORD_COMPARE_SALT = crypto.randomBytes(16).toString('hex');

function findLiveCatalogVariant(productId: string, variantId: string) {
  const product = catalogProducts.find((p) => p.id === productId);
  if (!product) return null;
  const variant = product.variants.find((v) => v.id === variantId);
  if (!variant) return null;
  return { product, variant };
}

function getLiveUnitPriceCents(
  variant: Pick<ProductVariant, 'priceCents' | 'distributorPriceCents'>,
  profile: AccountProfileType
): number {
  return resolveVariantPriceCents(variant, profile, storeSettings.professionalDiscountRate);
}

function sanitizeRichTextHtml(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 12000);
  if (!trimmed) return '';
  // Strip script/style blocks completely first
  let cleaned = trimmed
    .replace(/<(script|style|iframe|object|embed|svg)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  // Keep only allowlisted formatting tags with ALL attributes stripped
  const allowedTags = new Set([
    'p',
    'br',
    'b',
    'strong',
    'i',
    'em',
    'u',
    'h2',
    'h3',
    'h4',
    'ul',
    'ol',
    'li',
    'div',
  ]);
  cleaned = cleaned.replace(/<\/?([a-zA-Z0-9]+)(?:\s[^>]*)?>/g, (match, tagName: string) => {
    const lower = tagName.toLowerCase();
    if (!allowedTags.has(lower)) return '';
    const isClosing = match.startsWith('</');
    if (lower === 'br') return '<br />';
    return isClosing ? `</${lower}>` : `<${lower}>`;
  });
  return cleaned;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h2|h3|h4)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAllowedProductImageUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const v = value.trim();
  if (!v || v.length > 500) return false;
  if (/^\/uploads\/[0-9a-f-]{36}\.(png|jpg|webp)$/.test(v)) return true;
  if (/^\/(src\/assets|assets)\/[a-zA-Z0-9._/-]+\.(png|jpg|jpeg|webp)$/.test(v) && !v.includes('..')) {
    return true;
  }
  if (isSafeHttpsUrl(v)) {
    try {
      const parsed = new URL(v);
      return !isPrivateOrLoopbackHost(parsed.hostname);
    } catch {
      return false;
    }
  }
  return false;
}

function detectImageExtensionFromMagicBytes(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function isEnvAdminPasswordSet(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD?.trim());
}

function signAdminSessionToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      iat: Date.now(),
      exp: Date.now() + ADMIN_SESSION_TTL_MS,
    })
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function verifyAdminSessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return (
      parsed?.role === 'admin' &&
      typeof parsed?.exp === 'number' &&
      Date.now() <= parsed.exp
    );
  } catch {
    return false;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function setSessionCookie(res: Response, name: string, value: string): void {
  res.append(
    'Set-Cookie',
    `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}`
  );
}

function clearSessionCookie(res: Response, name: string): void {
  res.append(
    'Set-Cookie',
    `${name}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`
  );
}

function verifySameOriginOrCustomHeader(req: Request): boolean {
  const customHeader =
    typeof req.headers['x-requested-with'] === 'string' &&
    req.headers['x-requested-with'].trim().length > 0;
  const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const rawHostHeader =
    (typeof req.headers['x-forwarded-host'] === 'string' &&
      req.headers['x-forwarded-host'].split(',')[0].trim()) ||
    (typeof req.headers.host === 'string' ? req.headers.host.trim() : '');

  if (rawOrigin) {
    try {
      const originHost = new URL(rawOrigin).host.toLowerCase();
      if (rawHostHeader && originHost === rawHostHeader.toLowerCase()) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
  return customHeader;
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Acesso administrativo não autenticado.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!verifyAdminSessionToken(token)) {
    res.status(401).json({ error: 'Sessão administrativa expirada ou inválida.' });
    return;
  }
  req.isAdmin = true;
  next();
}

function normalizeBrPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2);
  }
  if (digits.length !== 10 && digits.length !== 11) {
    return null;
  }
  return digits;
}

function formatBrPhoneDisplay(digits: string): string {
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
}

function hashOtp(code: string, salt: string): string {
  return crypto.scryptSync(code, salt, 32).toString('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signSessionToken(phone: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: phone,
      iat: Date.now(),
      exp: Date.now() + SESSION_TTL_MS,
    })
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      typeof parsed?.sub !== 'string' ||
      typeof parsed?.exp !== 'number' ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão não autenticada. Faça login via WhatsApp ou SMS.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const phone = verifySessionToken(token);
  if (!phone) {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Solicite um novo código.' });
    return;
  }
  req.userPhone = phone;
  next();
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) {
    return true;
  }
  const match172 = /^172\.(\d+)\./.exec(host);
  if (match172) {
    const secondOctet = Number(match172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) return true;
  }
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  return false;
}

function getEvolutionConfig(): {
  baseUrl: string;
  instanceName: string;
  apiKey: string;
} | null {
  const rawUrl =
    integrationsConfig.evolutionApiUrl.trim() || process.env.EVOLUTION_API_URL?.trim();
  const instanceName =
    integrationsConfig.evolutionInstanceName.trim() ||
    process.env.EVOLUTION_INSTANCE_NAME?.trim();
  const apiKey = process.env.EVOLUTION_API_KEY?.trim();

  if (!rawUrl || !instanceName || !apiKey) return null;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return null;
    const baseUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    return { baseUrl, instanceName, apiKey };
  } catch {
    return null;
  }
}

async function sendEvolutionWhatsAppText(phone: string, text: string): Promise<boolean> {
  const config = getEvolutionConfig();
  if (!config) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const endpoint = `${config.baseUrl}/message/sendText/${encodeURIComponent(
      config.instanceName
    )}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: config.apiKey,
      },
      body: JSON.stringify({
        number: `55${phone}`,
        text,
        delay: 600,
        linkPreview: false,
      }),
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function notifyOrderPaidViaWhatsApp(order: OrderRecord): void {
  if (!getEvolutionConfig()) return;
  const msg = renderTemplate(integrationsConfig.paidMessageTemplate, {
    loja: integrationsConfig.storeName,
    pedido: order.orderNsu,
    total: formatBRL(order.totalCents),
    endereco: `${order.address.street}, ${order.address.number} — ${order.address.city}/${order.address.state}`,
  });

  void sendEvolutionWhatsAppText(order.phone, msg);
}

async function dispatchExternalOtp(
  phone: string,
  channel: 'whatsapp' | 'sms',
  code: string
): Promise<{
  status: 'delivered' | 'preview' | 'provider_error';
  provider: 'evolution_api' | 'twilio_sms' | 'preview';
}> {
  const e164 = `+55${phone}`;

  if (channel === 'whatsapp') {
    if (getEvolutionConfig()) {
      const text = renderTemplate(integrationsConfig.otpMessageTemplate, {
        loja: integrationsConfig.storeName,
        codigo: code,
      });
      const ok = await sendEvolutionWhatsAppText(phone, text);
      return {
        status: ok ? 'delivered' : 'provider_error',
        provider: 'evolution_api',
      };
    }
  }

  if (channel === 'sms') {
    const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    const fromNumber = process.env.TWILIO_FROM_NUMBER?.trim();
    if (sid && authToken && fromNumber) {
      try {
        const auth = Buffer.from(`${sid}:${authToken}`).toString('base64');
        const form = new URLSearchParams({
          To: e164,
          From: fromNumber,
          Body: `${integrationsConfig.storeName}: seu código de verificação é ${code}. Expira em 5 min.`,
        });
        const response = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: form.toString(),
          }
        );
        return {
          status: response.ok ? 'delivered' : 'provider_error',
          provider: 'twilio_sms',
        };
      } catch {
        return { status: 'provider_error', provider: 'twilio_sms' };
      }
    }
  }

  return { status: 'preview', provider: 'preview' };
}

function notifyOrderShippedViaWhatsApp(order: OrderRecord): void {
  if (!getEvolutionConfig()) return;
  const msg = renderTemplate(integrationsConfig.shippedMessageTemplate, {
    loja: integrationsConfig.storeName,
    pedido: order.orderNsu,
    rastreio: order.trackingCode || 'Em atualização',
    endereco: `${order.address.city}/${order.address.state}`,
  });

  void sendEvolutionWhatsAppText(order.phone, msg);
}

function getMelhorEnvioBaseUrl(): string {
  // Strictly allowlisted Melhor Envio hosts (no arbitrary URLs, prevents SSRF)
  return integrationsConfig.melhorEnvio.sandbox
    ? 'https://sandbox.melhorenvio.com.br'
    : 'https://melhorenvio.com.br';
}

function getMelhorEnvioToken(): string {
  return process.env.MELHOR_ENVIO_TOKEN?.trim() || '';
}

function isMelhorEnvioConfigured(): boolean {
  const me = integrationsConfig.melhorEnvio;
  return Boolean(me.enabled && getMelhorEnvioToken() && /^\d{8}$/.test(me.fromCep));
}

function isSafeMelhorEnvioUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'melhorenvio.com.br' || host.endsWith('.melhorenvio.com.br');
  } catch {
    return false;
  }
}

function isSafeBannerCtaUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 400) return false;
  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return true;
  }
  if (isSafeHttpsUrl(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return !isPrivateOrLoopbackHost(parsed.hostname);
    } catch {
      return false;
    }
  }
  return false;
}

async function melhorEnvioRequest(
  apiPath: string,
  method: 'GET' | 'POST' | 'DELETE',
  body?: unknown,
  timeoutMs = 12000
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | unknown[] | null }> {
  const token = getMelhorEnvioToken();
  if (!token) return { ok: false, status: 400, data: null };

  const baseUrl = getMelhorEnvioBaseUrl();
  const contact = integrationsConfig.melhorEnvio.contactEmail.trim() || 'contato@kenzza.hair';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}${apiPath}`, {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'User-Agent': `KenzzaHair (${contact})`,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const text = await response.text();
    let parsed: Record<string, unknown> | unknown[] | null = null;
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown> | unknown[]) : null;
    } catch {
      parsed = { raw: text.slice(0, 400) };
    }
    return { ok: response.ok, status: response.status, data: parsed };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function buildPackageProductsFromItems(
  items: Array<{ product: Product; variant: ProductVariant; quantity: number; unitPriceCents: number }>
) {
  return items.map(({ product, variant, quantity, unitPriceCents }) => {
    const weight = Math.max(0.1, Number(product.weightKg) || 0.35);
    const width = Math.max(11, Math.round(Number(product.widthCm) || 12));
    const height = Math.max(2, Math.round(Number(product.heightCm) || 16));
    const length = Math.max(16, Math.round(Number(product.lengthCm) || 16));
    const insuranceValue = integrationsConfig.melhorEnvio.insuranceEnabled
      ? Math.max(1, Number((unitPriceCents / 100).toFixed(2)))
      : 0;
    return {
      id: `${product.id}-${variant.id}`,
      width,
      height,
      length,
      weight,
      insurance_value: insuranceValue,
      quantity,
    };
  });
}

function buildFallbackShippingQuotes(
  cepDigits: string,
  subtotalCents: number
): {
  quotes: ShippingQuoteOptionServer[];
  shippingOptions: ReturnType<typeof calculateShippingOptions>;
} {
  const shippingOptions = calculateShippingOptions(cepDigits, subtotalCents);
  const regionDigit = Number(cepDigits[0] || '0');
  const isSoutheast = regionDigit >= 0 && regionDigit <= 3;
  const quotes: ShippingQuoteOptionServer[] = [];

  if (shippingOptions.free.available) {
    quotes.push({
      id: 'free',
      provider: 'free',
      serviceId: 1,
      carrier: 'Correios',
      label: "Frete Grátis K'enzza",
      days: shippingOptions.free.days,
      deliveryDays: isSoutheast ? 5 : 8,
      priceCents: 0,
      available: true,
    });
  } else {
    quotes.push({
      id: 'pac',
      provider: 'fallback',
      serviceId: 1,
      carrier: 'Correios',
      label: 'Correios PAC',
      days: shippingOptions.pac.days,
      deliveryDays: isSoutheast ? 6 : 10,
      priceCents: shippingOptions.pac.priceCents,
      available: true,
    });
  }

  quotes.push({
    id: 'sedex',
    provider: 'fallback',
    serviceId: 2,
    carrier: 'Correios',
    label: 'SEDEX Expresso',
    days: shippingOptions.sedex.days,
    deliveryDays: isSoutheast ? 2 : 4,
    priceCents: shippingOptions.sedex.priceCents,
    available: true,
  });

  return { quotes, shippingOptions };
}

async function calculateRealShippingQuotes(
  cepDigits: string,
  resolvedItems: Array<{ product: Product; variant: ProductVariant; quantity: number; unitPriceCents: number }>,
  subtotalCents: number
): Promise<{
  provider: 'melhor_envio' | 'fallback';
  quotes: ShippingQuoteOptionServer[];
  shippingOptions: ReturnType<typeof calculateShippingOptions>;
}> {
  const fallback = buildFallbackShippingQuotes(cepDigits, subtotalCents);
  if (!isMelhorEnvioConfigured() || resolvedItems.length === 0) {
    return { provider: 'fallback', ...fallback };
  }

  const me = integrationsConfig.melhorEnvio;
  const payload: Record<string, unknown> = {
    from: { postal_code: me.fromCep },
    to: { postal_code: cepDigits },
    products: buildPackageProductsFromItems(resolvedItems),
    options: {
      receipt: false,
      own_hand: false,
    },
  };
  const servicesFilter = me.enabledServices
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s))
    .join(',');
  if (servicesFilter) {
    payload.services = servicesFilter;
  }

  const resp = await melhorEnvioRequest('/api/v2/me/shipment/calculate', 'POST', payload, 8000);
  if (!resp.ok || !Array.isArray(resp.data)) {
    return { provider: 'fallback', ...fallback };
  }

  const extraDays = Math.max(0, Math.min(30, me.extraDays || 0));
  const rawQuotes: ShippingQuoteOptionServer[] = [];

  for (const entry of resp.data as Array<Record<string, unknown>>) {
    if (!entry || entry.error) continue;
    const serviceId = Number(entry.id);
    const priceRaw = Number(entry.custom_price ?? entry.price);
    const deliveryTimeRaw = Number(entry.custom_delivery_time ?? entry.delivery_time);
    if (!Number.isInteger(serviceId) || !Number.isFinite(priceRaw) || priceRaw <= 0) continue;

    const priceCents = Math.round(priceRaw * 100);
    const company = (entry.company as Record<string, unknown> | undefined) || {};
    const carrier = String(company.name || 'Transportadora').trim().slice(0, 60);
    const serviceName = String(entry.name || `Serviço ${serviceId}`).trim().slice(0, 60);
    const deliveryDays = Math.max(1, (Number.isFinite(deliveryTimeRaw) ? Math.ceil(deliveryTimeRaw) : 5) + extraDays);
    const range = entry.custom_delivery_range as { min?: number; max?: number } | undefined;
    const minDays = range?.min ? Math.ceil(range.min) + extraDays : Math.max(1, deliveryDays - 1);
    const maxDays = range?.max ? Math.ceil(range.max) + extraDays : deliveryDays;
    const daysLabel =
      minDays === maxDays
        ? `${maxDays} dia${maxDays > 1 ? 's' : ''} útil`
        : `${minDays} a ${maxDays} dias úteis`;

    rawQuotes.push({
      id: `me_${serviceId}`,
      provider: 'melhor_envio',
      serviceId,
      carrier,
      label: carrier.toLowerCase() === serviceName.toLowerCase() ? serviceName : `${carrier} ${serviceName}`,
      days: daysLabel,
      deliveryDays: maxDays,
      priceCents,
      companyPicture: isSafeHttpsUrl(company.picture) ? company.picture : undefined,
      available: true,
    });
  }

  if (rawQuotes.length === 0) {
    return { provider: 'fallback', ...fallback };
  }

  rawQuotes.sort((a, b) => a.priceCents - b.priceCents);
  const qualifiesFree = subtotalCents >= storeSettings.freeShippingThresholdCents;
  const quotes: ShippingQuoteOptionServer[] = [];

  if (qualifiesFree) {
    const cheapest = rawQuotes[0];
    quotes.push({
      id: 'free',
      provider: 'free',
      serviceId: cheapest.serviceId,
      carrier: cheapest.carrier,
      label: `Frete Grátis K'enzza (${cheapest.label})`,
      days: cheapest.days,
      deliveryDays: cheapest.deliveryDays,
      priceCents: 0,
      originalPriceCents: cheapest.priceCents,
      available: true,
    });
  }
  quotes.push(...rawQuotes);

  const pacMatch = rawQuotes.find((q) => q.serviceId === 1) || rawQuotes[0];
  const sedexMatch = rawQuotes.find((q) => q.serviceId === 2) || rawQuotes[rawQuotes.length - 1];

  return {
    provider: 'melhor_envio',
    quotes,
    shippingOptions: {
      free: {
        id: 'free',
        label: "Frete Grátis K'enzza",
        days: pacMatch.days,
        priceCents: 0,
        available: qualifiesFree,
      },
      pac: {
        id: 'pac',
        label: pacMatch.label,
        days: pacMatch.days,
        priceCents: qualifiesFree ? 0 : pacMatch.priceCents,
        available: true,
      },
      sedex: {
        id: 'sedex',
        label: sedexMatch.label,
        days: sedexMatch.days,
        priceCents: sedexMatch.priceCents,
        available: true,
      },
    },
  };
}

function calculateShippingOptions(cepDigits: string, subtotalCents: number) {
  const regionDigit = Number(cepDigits[0] || '0');
  const isSoutheast = regionDigit >= 0 && regionDigit <= 3;
  const pacCents = isSoutheast
    ? storeSettings.pacPriceCents
    : Math.round(storeSettings.pacPriceCents * 1.45);
  const sedexCents = isSoutheast
    ? storeSettings.sedexPriceCents
    : Math.round(storeSettings.sedexPriceCents * 1.45);
  const qualifiesFree = subtotalCents >= storeSettings.freeShippingThresholdCents;

  return {
    free: {
      id: 'free' as const,
      label: 'Frete Grátis K\'enzza',
      days: isSoutheast ? '3 a 5 dias úteis' : '5 a 8 dias úteis',
      priceCents: 0,
      available: qualifiesFree,
    },
    pac: {
      id: 'pac' as const,
      label: 'Correios PAC',
      days: isSoutheast ? '4 a 6 dias úteis' : '6 a 10 dias úteis',
      priceCents: qualifiesFree ? 0 : pacCents,
      available: true,
    },
    sedex: {
      id: 'sedex' as const,
      label: 'SEDEX Expresso',
      days: isSoutheast ? '1 a 2 dias úteis' : '2 a 4 dias úteis',
      priceCents: sedexCents,
      available: true,
    },
  };
}

function getSafeBaseUrl(req: Request): string {
  const configured = integrationsConfig.appUrl.trim() || process.env.APP_URL?.trim();
  if (configured && configured.startsWith('https://')) {
    return configured.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0] || req.protocol;
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0] || req.get('host');
  return `${proto}://${host}`;
}

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Serve uploaded product images safely (strict UUID filename + nosniff)
  app.get('/uploads/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(filename)) {
      res.status(404).end();
      return;
    }
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).end();
      return;
    }
    const mime = filename.endsWith('.png')
      ? 'image/png'
      : filename.endsWith('.webp')
      ? 'image/webp'
      : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(targetPath);
  });

  // Dedicated route-level 5MB JSON limit ONLY for authenticated product image uploads
  app.post(
    '/api/admin/upload-image',
    requireAdmin,
    express.json({ limit: '5mb' }),
    (req, res) => {
      const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
      const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
      if (!match) {
        res.status(400).json({
          error: 'Envie uma imagem válida nos formatos PNG, JPG ou WEBP.',
        });
        return;
      }

      const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
      if (buffer.length === 0 || buffer.length > 3 * 1024 * 1024) {
        res.status(400).json({ error: 'A imagem deve ter no máximo 3 MB.' });
        return;
      }

      const detectedExt = detectImageExtensionFromMagicBytes(buffer);
      if (!detectedExt) {
        res.status(400).json({
          error: 'Arquivo inválido. Apenas imagens PNG, JPEG ou WEBP são aceitas.',
        });
        return;
      }

      try {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        const filename = `${crypto.randomUUID()}.${detectedExt}`;
        const destPath = path.resolve(UPLOADS_DIR, filename);
        if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Caminho de arquivo inválido.' });
          return;
        }
        fs.writeFileSync(destPath, buffer);
        res.json({ url: `/uploads/${filename}` });
      } catch {
        res.status(500).json({ error: 'Não foi possível salvar a imagem no servidor.' });
      }
    }
  );

  // Dedicated route-level 15MB JSON limit ONLY for authenticated technical datasheet PDF uploads
  app.post(
    '/api/admin/upload-pdf',
    requireAdmin,
    express.json({ limit: '15mb' }),
    (req, res) => {
      const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
      const match = /^data:application\/pdf;base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
      if (!match) {
        res.status(400).json({
          error: 'Envie um arquivo PDF válido (.pdf).',
        });
        return;
      }

      const buffer = Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
      if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'A ficha técnica em PDF deve ter no máximo 10 MB.' });
        return;
      }

      if (!isPdfMagicBytes(buffer)) {
        res.status(400).json({
          error: 'Arquivo inválido. O conteúdo não corresponde a um documento PDF.',
        });
        return;
      }

      try {
        fs.mkdirSync(SHEETS_DIR, { recursive: true });
        const filename = `${crypto.randomUUID()}.pdf`;
        const destPath = path.resolve(SHEETS_DIR, filename);
        if (!destPath.startsWith(SHEETS_DIR + path.sep)) {
          res.status(400).json({ error: 'Caminho de arquivo inválido.' });
          return;
        }
        fs.writeFileSync(destPath, buffer);
        const safeDisplayName = sanitizePdfFileName(req.body?.fileName, 'ficha-tecnica-kenzza.pdf');
        res.json({
          url: `/uploads/sheets/${filename}`,
          fileName: safeDisplayName,
          sizeBytes: buffer.length,
          updatedAt: new Date().toISOString(),
        });
      } catch {
        res.status(500).json({ error: 'Não foi possível salvar o PDF no servidor.' });
      }
    }
  );

  // Public safe download endpoint for a product's PDF technical datasheet
  app.get('/api/products/:productId/datasheet', (req, res) => {
    const productKey = String(req.params.productId || '').trim();
    const product = catalogProducts.find((p) => p.id === productKey || p.slug === productKey);
    if (!product || !product.technicalSheet?.url) {
      res.status(404).json({ error: 'Ficha técnica não disponível para este produto.' });
      return;
    }

    const sheetUrl = product.technicalSheet.url;
    recordAnalyticsEvent('datasheet_download', product.id);

    if (/^\/uploads\/sheets\/[0-9a-f-]{36}\.pdf$/.test(sheetUrl)) {
      const filename = sheetUrl.slice('/uploads/sheets/'.length);
      const targetPath = path.resolve(SHEETS_DIR, filename);
      if (!targetPath.startsWith(SHEETS_DIR + path.sep) || !fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Arquivo PDF da ficha técnica não encontrado no servidor.' });
        return;
      }
      const downloadName = sanitizeContentDispositionFilename(
        product.technicalSheet.fileName || `Ficha-Tecnica-${product.slug}.pdf`
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.sendFile(targetPath);
      return;
    }

    if (isSafeHttpsUrl(sheetUrl)) {
      try {
        const parsed = new URL(sheetUrl);
        if (!isPrivateOrLoopbackHost(parsed.hostname)) {
          res.redirect(302, sheetUrl);
          return;
        }
      } catch {
        // Fall through to 404
      }
    }
    res.status(404).json({ error: 'Link de ficha técnica inválido.' });
  });

  app.use(express.json({ limit: '100kb' }));

  // Lightweight public analytics event intake (visits, product views, add to cart)
  app.post('/api/analytics/event', (req, res) => {
    const clientKey = req.ip || 'unknown';
    const now = Date.now();
    const recent = (analyticsRateTimestamps.get(clientKey) || []).filter(
      (ts) => now - ts < 15 * 60 * 1000
    );
    if (recent.length >= 180) {
      res.status(204).end();
      return;
    }
    recent.push(now);
    analyticsRateTimestamps.set(clientKey, recent);

    const type = req.body?.type;
    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : undefined;
    if (
      type === 'page_view' ||
      type === 'product_view' ||
      type === 'add_to_cart' ||
      type === 'checkout_start'
    ) {
      recordAnalyticsEvent(type, productId);
    }
    res.status(204).end();
  });

  // Safe integration status (booleans only, never secrets)
  app.get('/api/config/integrations', (_req, res) => {
    res.json({
      infinitePayConfigured: Boolean(getActiveInfinitePayHandle()),
      infinitePayApiKeyInEnv: Boolean(process.env.INFINITEPAY_API_KEY?.trim()),
      infinitePayWebhookSecretInEnv: Boolean(process.env.INFINITEPAY_WEBHOOK_SECRET?.trim()),
      whatsappConfigured: Boolean(getEvolutionConfig()),
      evolutionApiKeyInEnv: Boolean(process.env.EVOLUTION_API_KEY?.trim()),
      whatsappProvider: 'evolution_api',
      smsConfigured: Boolean(
        process.env.TWILIO_ACCOUNT_SID?.trim() &&
          process.env.TWILIO_AUTH_TOKEN?.trim() &&
          process.env.TWILIO_FROM_NUMBER?.trim()
      ),
      melhorEnvioConfigured: isMelhorEnvioConfigured(),
      melhorEnvioTokenInEnv: Boolean(getMelhorEnvioToken()),
      melhorEnvioSandbox: integrationsConfig.melhorEnvio.sandbox,
      adminPasswordFromEnv: isEnvAdminPasswordSet(),
    });
  });

  // Live catalog + store settings + banners (server-side gate: salon prices ONLY for connected salon accounts; cost prices ONLY for admin)
  app.get('/api/catalog', (req, res) => {
    const authHeader = req.headers.authorization;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';

    const isAdminViewer = Boolean(token && verifyAdminSessionToken(token));
    let isConnectedSalon = false;
    if (!isAdminViewer && token) {
      const phone = verifySessionToken(token);
      if (phone) {
        const connectedUser = users.get(phone);
        if (isApprovedSalonUser(connectedUser)) {
          isConnectedSalon = true;
        }
      }
    }

    const filteredProducts = catalogProducts.map((product) => ({
      ...product,
      variants: product.variants.map((variant) => {
        if (isAdminViewer) {
          return variant;
        }
        const {
          costPriceCents: _hiddenCost,
          distributorPriceCents: _hiddenDist,
          salonPriceCents,
          ...publicVariant
        } = variant;
        if (isConnectedSalon) {
          return {
            ...publicVariant,
            salonPriceCents:
              salonPriceCents ??
              Math.round(variant.priceCents * (1 - storeSettings.professionalDiscountRate)),
          };
        }
        return publicVariant;
      }),
    }));

    const publicHeroBanners = [...storeBanners.heroBanners]
      .filter((b) => (isAdminViewer ? true : b.active))
      .sort((a, b) => a.order - b.order);

    res.json({
      products: filteredProducts,
      categories: getSortedCategories(!isAdminViewer),
      theme: storeTheme,
      settings: storeSettings,
      banners: {
        announcement: storeBanners.announcement,
        heroBanners: publicHeroBanners,
      },
      salonPricingUnlocked: isAdminViewer || isConnectedSalon,
    });
  });

  // Dedicated shareable price-table API for Representative (/tabela-representante) and Salon (/tabela-salao)
  app.get('/api/price-table/:profile', (req, res) => {
    const rawProfile = String(req.params.profile || '').trim().toLowerCase();
    if (rawProfile !== 'representante' && rawProfile !== 'salao') {
      res.status(400).json({ error: 'Perfil de tabela inválido. Use "representante" ou "salao".' });
      return;
    }

    const profile: 'representante' | 'salao' = rawProfile;
    const consumerFactor = 1 + storeSettings.consumerMarkupPercent / 100;
    const salonFactor = 1 + storeSettings.salonMarkupPercent / 100;

    function formatSizePill(variantLabel: string): { sizeLabel: string; extraLabel: string } {
      const cleaned = String(variantLabel || '').trim();
      if (!cleaned) return { sizeLabel: 'UNIDADE', extraLabel: '' };
      const parts = cleaned
        .split('·')
        .map((p) => p.trim())
        .filter(Boolean);
      const volumeRegex = /(\d+(?:[.,]\d+)?\s*(?:ml|l|litro|litros|g|gr|kg|un|und|unid|unidades|pç|pcs)\b)/i;
      const firstMatch = cleaned.match(volumeRegex);
      if (firstMatch) {
        const rawVol = firstMatch[1].trim();
        let normalized = rawVol.toUpperCase().replace(/\s+/g, ' ');
        if (/^1\s*(L|LITRO|LITROS)$/i.test(rawVol)) {
          normalized = '1000 ML';
        }
        const remainder = parts
          .filter((p) => !volumeRegex.test(p))
          .filter(
            (p) =>
              !/^(home\s*care|lavat[oó]rio\s*pro|profissional|uso\s*di[aá]rio|bisnaga|frasco)$/i.test(
                p
              )
          )
          .join(' · ');
        return { sizeLabel: normalized, extraLabel: remainder };
      }
      const primary = parts[0] || cleaned;
      const remainder = parts.slice(1).join(' · ');
      return {
        sizeLabel: primary.length <= 18 ? primary.toUpperCase() : primary.slice(0, 18).toUpperCase(),
        extraLabel: primary.length > 18 ? cleaned : remainder,
      };
    }

    const groupMap = new Map<
      string,
      {
        line: string;
        category: string;
        categoryLabel: string;
        items: Array<{
          productId: string;
          variantId: string;
          name: string;
          variantLabel: string;
          sizeLabel: string;
          sku: string;
          inStock: boolean;
          priceCents: number;
        }>;
      }
    >();

    for (const product of catalogProducts) {
      const lineTitle = (product.line || product.categoryLabel || "K'ENZZA PROFESSIONAL").trim();
      const groupKey = lineTitle.toUpperCase();
      if (!groupMap.has(groupKey)) {
        groupMap.set(groupKey, {
          line: lineTitle,
          category: product.category,
          categoryLabel: product.categoryLabel,
          items: [],
        });
      }
      const group = groupMap.get(groupKey)!;

      for (const variant of product.variants) {
        const baseCostCents =
          typeof variant.distributorPriceCents === 'number' && variant.distributorPriceCents >= 100
            ? variant.distributorPriceCents
            : typeof variant.costPriceCents === 'number' && variant.costPriceCents >= 100
              ? variant.costPriceCents
              : Math.max(100, Math.round(variant.priceCents / Math.max(1, consumerFactor)));

        let unitPriceCents: number;
        if (profile === 'representante') {
          unitPriceCents = baseCostCents;
        } else {
          unitPriceCents =
            typeof variant.salonPriceCents === 'number' && variant.salonPriceCents >= 100
              ? variant.salonPriceCents
              : Math.max(100, Math.round(baseCostCents * salonFactor));
        }

        const { sizeLabel, extraLabel } = formatSizePill(variant.label);
        const displayName =
          extraLabel && !product.name.toLowerCase().includes(extraLabel.toLowerCase())
            ? `${product.name} — ${extraLabel}`
            : product.name;

        group.items.push({
          productId: product.id,
          variantId: variant.id,
          name: displayName,
          variantLabel: variant.label,
          sizeLabel,
          sku: variant.sku,
          inStock: variant.inStock,
          priceCents: unitPriceCents,
        });
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      profile,
      title:
        profile === 'representante'
          ? 'TABELA REPRESENTANTE COMERCIAL'
          : 'TABELA SALÃO PROFISSIONAL',
      versionLabel: `V. ${new Date().getFullYear()}`,
      brandName: storeTheme.brandName || "K'ENZZA",
      logoUrl: storeTheme.logoUrl || '',
      logoHeightPx: storeTheme.logoHeightPx || 32,
      salonMinOrderQuantity: profile === 'salao' ? storeSettings.salonMinOrderQuantity : undefined,
      updatedAt: new Date().toISOString(),
      categories: getSortedCategories(true).map((c) => ({ id: c.id, label: c.label })),
      groups: Array.from(groupMap.values()),
    });
  });

  // --- ADMIN AUTH & MANAGEMENT ROUTES ---
  app.get('/api/admin/status', (_req, res) => {
    if (isEnvAdminPasswordSet()) {
      res.json({ configured: true, source: 'env' });
      return;
    }
    if (claimedAdminCredential) {
      res.json({ configured: true, source: 'claimed' });
      return;
    }
    res.json({ configured: false, source: 'unclaimed' });
  });

  app.post('/api/admin/setup', (req, res) => {
    if (isEnvAdminPasswordSet() || claimedAdminCredential) {
      res.status(409).json({
        error: 'A senha de administrador já está configurada.',
      });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({
        error: 'Defina uma senha com no mínimo 8 caracteres.',
      });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashOtp(password, salt);
    claimedAdminCredential = { salt, hash };

    const token = signAdminSessionToken();
    setSessionCookie(res, ADMIN_SESSION_COOKIE, token);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ token, source: 'claimed', expiresInDays: SESSION_TTL_DAYS });
  });

  app.post('/api/admin/login', (req, res) => {
    const clientKey = req.ip || 'unknown';
    const now = Date.now();
    const recent = (adminLoginAttempts.get(clientKey) || []).filter(
      (ts) => now - ts < ADMIN_RATE_WINDOW_MS
    );

    if (recent.length >= ADMIN_MAX_ATTEMPTS_PER_WINDOW) {
      res.status(429).json({
        error: 'Muitas tentativas incorretas. Aguarde alguns minutos.',
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (!password) {
      res.status(400).json({ error: 'Informe a senha de administrador.' });
      return;
    }

    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    let isValid = false;

    if (envPassword) {
      // Constant-time comparison via scrypt digest so password length is never leaked
      const expectedHash = hashOtp(envPassword, ENV_PASSWORD_COMPARE_SALT);
      const candidateHash = hashOtp(password, ENV_PASSWORD_COMPARE_SALT);
      isValid = timingSafeHexEqual(candidateHash, expectedHash);
    } else if (claimedAdminCredential) {
      const candidateHash = hashOtp(password, claimedAdminCredential.salt);
      isValid = timingSafeHexEqual(candidateHash, claimedAdminCredential.hash);
    } else {
      res.status(400).json({
        error: 'Nenhuma senha de administrador configurada ainda. Conclua a configuração inicial.',
      });
      return;
    }

    if (!isValid) {
      recent.push(now);
      adminLoginAttempts.set(clientKey, recent);
      res.status(401).json({ error: 'Senha de administrador incorreta.' });
      return;
    }

    adminLoginAttempts.delete(clientKey);
    const token = signAdminSessionToken();
    setSessionCookie(res, ADMIN_SESSION_COOKIE, token);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      token,
      source: envPassword ? 'env' : 'claimed',
      expiresInDays: SESSION_TTL_DAYS,
    });
  });

  app.get('/api/admin/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cookies = parseCookies(req);
    const cookieToken = cookies[ADMIN_SESSION_COOKIE];
    if (!cookieToken || !verifyAdminSessionToken(cookieToken)) {
      if (cookieToken) clearSessionCookie(res, ADMIN_SESSION_COOKIE);
      res.json({ authenticated: false });
      return;
    }
    const refreshedToken = signAdminSessionToken();
    setSessionCookie(res, ADMIN_SESSION_COOKIE, refreshedToken);
    res.json({
      authenticated: true,
      token: refreshedToken,
      expiresInDays: SESSION_TTL_DAYS,
    });
  });

  app.post('/api/admin/logout', (req, res) => {
    if (!verifySameOriginOrCustomHeader(req)) {
      res.status(403).json({ error: 'Origem não autorizada.' });
      return;
    }
    clearSessionCookie(res, ADMIN_SESSION_COOKIE);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const allOrders = Array.from(orders.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const paidOrders = allOrders.filter((o) => o.status === 'paid' || o.status === 'shipped');
    const pendingOrders = allOrders.filter((o) => o.status === 'pending_payment');
    const totalRevenueCents = paidOrders.reduce((sum, o) => sum + o.totalCents, 0);

    res.json({
      metrics: {
        totalRevenueCents,
        paidOrdersCount: paidOrders.length,
        pendingOrdersCount: pendingOrders.length,
        totalOrdersCount: allOrders.length,
        customersCount: users.size,
        productsCount: catalogProducts.length,
      },
      settings: storeSettings,
      banners: storeBanners,
      categories: getSortedCategories(false),
      theme: storeTheme,
      integrationsConfig: {
        ...integrationsConfig,
        infinitePayHandle: getActiveInfinitePayHandle(),
      },
      integrations: {
        infinitePayConfigured: Boolean(getActiveInfinitePayHandle()),
        infinitePayApiKeyInEnv: Boolean(process.env.INFINITEPAY_API_KEY?.trim()),
        infinitePayWebhookSecretInEnv: Boolean(process.env.INFINITEPAY_WEBHOOK_SECRET?.trim()),
        whatsappConfigured: Boolean(getEvolutionConfig()),
        evolutionApiKeyInEnv: Boolean(process.env.EVOLUTION_API_KEY?.trim()),
        whatsappProvider: 'evolution_api',
        smsConfigured: Boolean(
          process.env.TWILIO_ACCOUNT_SID?.trim() &&
            process.env.TWILIO_AUTH_TOKEN?.trim() &&
            process.env.TWILIO_FROM_NUMBER?.trim()
        ),
        melhorEnvioConfigured: isMelhorEnvioConfigured(),
        melhorEnvioTokenInEnv: Boolean(getMelhorEnvioToken()),
        melhorEnvioSandbox: integrationsConfig.melhorEnvio.sandbox,
        adminPasswordFromEnv: isEnvAdminPasswordSet(),
      },
    });
  });

  app.get('/api/admin/analytics', requireAdmin, (req, res) => {
    const rawDays = Number(req.query.days || 14);
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildAdminAnalyticsPayload(rawDays));
  });

  app.get('/api/admin/orders', requireAdmin, (_req, res) => {
    const allOrders = Array.from(orders.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    res.json({ orders: allOrders });
  });

  app.patch('/api/admin/orders/:orderNsu', requireAdmin, (req, res) => {
    const orderNsu = String(req.params.orderNsu || '').trim();
    const order = orders.get(orderNsu);
    if (!order) {
      res.status(404).json({ error: 'Pedido não encontrado.' });
      return;
    }

    const nextStatus = req.body?.status;
    if (
      nextStatus !== 'pending_payment' &&
      nextStatus !== 'paid' &&
      nextStatus !== 'shipped' &&
      nextStatus !== 'cancelled'
    ) {
      res.status(400).json({ error: 'Status de pedido inválido.' });
      return;
    }

    const prevStatus = order.status;
    order.status = nextStatus;

    if (typeof req.body?.trackingCode === 'string') {
      order.trackingCode = req.body.trackingCode.trim().slice(0, 60) || undefined;
    }
    if (nextStatus === 'paid' && !order.paidAt) {
      order.paidAt = new Date().toISOString();
    }
    if (nextStatus === 'paid' && prevStatus === 'pending_payment') {
      notifyOrderPaidViaWhatsApp(order);
    }
    if (nextStatus === 'shipped' && prevStatus !== 'shipped') {
      notifyOrderShippedViaWhatsApp(order);
    }

    savePersistedOrders();
    res.json({ order });
  });

  app.get('/api/admin/customers', requireAdmin, (_req, res) => {
    const allOrders = Array.from(orders.values());
    const customerList = Array.from(users.values())
      .map((u) => {
        const customerOrders = allOrders.filter((o) => o.phone === u.phone);
        const totalSpentCents = customerOrders
          .filter((o) => o.status === 'paid' || o.status === 'shipped')
          .reduce((sum, o) => sum + o.totalCents, 0);
        return {
          ...u,
          formattedPhone: formatBrPhoneDisplay(u.phone),
          ordersCount: customerOrders.length,
          totalSpentCents,
        };
      })
      .sort((a, b) => {
        if (a.salonStatus === 'pending' && b.salonStatus !== 'pending') return -1;
        if (b.salonStatus === 'pending' && a.salonStatus !== 'pending') return 1;
        return b.lastLoginAt.localeCompare(a.lastLoginAt);
      });

    const pendingSalonCount = customerList.filter((c) => c.salonStatus === 'pending').length;
    res.json({ customers: customerList, pendingSalonCount });
  });

  app.patch('/api/admin/customers/:phone', requireAdmin, (req, res) => {
    const phone = normalizeBrPhone(req.params.phone);
    if (!phone) {
      res.status(400).json({ error: 'Telefone inválido.' });
      return;
    }
    const user = users.get(phone);
    if (!user) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }

    let changed = false;

    if (typeof req.body?.salonName === 'string') {
      user.salonName = req.body.salonName.trim().slice(0, 100) || undefined;
      changed = true;
    }

    if (typeof req.body?.document === 'string') {
      const docDigits = req.body.document.replace(/\D/g, '').slice(0, 14);
      if (docDigits && !isValidCpfDigits(docDigits) && !isValidCnpjDigits(docDigits)) {
        res.status(400).json({ error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.' });
        return;
      }
      user.document = docDigits;
      changed = true;
    }

    if (typeof req.body?.salonReviewNote === 'string') {
      user.salonReviewNote = req.body.salonReviewNote.trim().slice(0, 240) || undefined;
      changed = true;
    }

    const rawSalonStatus = req.body?.salonStatus;
    if (
      rawSalonStatus === 'approved' ||
      rawSalonStatus === 'rejected' ||
      rawSalonStatus === 'pending' ||
      rawSalonStatus === 'none'
    ) {
      user.salonStatus = rawSalonStatus;
      if (rawSalonStatus === 'approved') {
        user.accountType = 'professional';
        user.salonApprovedAt = new Date().toISOString();
      } else {
        user.accountType = 'consumer';
        if (rawSalonStatus === 'none') {
          user.salonApprovedAt = undefined;
        }
      }
      changed = true;
    } else if (req.body?.accountType === 'consumer' || req.body?.accountType === 'professional') {
      user.accountType = req.body.accountType;
      user.salonStatus = req.body.accountType === 'professional' ? 'approved' : 'none';
      if (req.body.accountType === 'professional') {
        user.salonApprovedAt = new Date().toISOString();
      }
      changed = true;
    }

    if (changed) {
      savePersistedUsers();
    }
    res.json({
      customer: {
        ...user,
        formattedPhone: formatBrPhoneDisplay(user.phone),
      },
    });
  });

  app.patch(
    '/api/admin/catalog/:productId/variants/:variantId',
    requireAdmin,
    (req, res) => {
      const found = findLiveCatalogVariant(
        String(req.params.productId || ''),
        String(req.params.variantId || '')
      );
      if (!found) {
        res.status(404).json({ error: 'Produto ou variação não encontrada.' });
        return;
      }

      if (req.body?.priceCents !== undefined) {
        const price = Number(req.body.priceCents);
        if (!Number.isInteger(price) || price < 100 || price > 100_000_00) {
          res.status(400).json({ error: 'Preço inválido (em centavos).' });
          return;
        }
        found.variant.priceCents = price;
      }

      if (typeof req.body?.inStock === 'boolean') {
        found.variant.inStock = req.body.inStock;
      }

      savePersistedStoreConfig();
      res.json({ product: found.product, variant: found.variant });
    }
  );

  const DEFAULT_CATEGORY_IMAGES: Record<string, string> = {
    home_care: '/src/assets/images/product_ecotherapy_duo_1796348740110.jpg',
    tratamentos: '/src/assets/images/product_all_impact_1796348738492.jpg',
    coloracao: '/src/assets/images/product_kcolor_tube_1796348737843.jpg',
    ecotherapy: '/src/assets/images/product_ecotherapy_duo_1796348740110.jpg',
    finalizadores: '/src/assets/images/product_absolut_fluido_1796348738034.jpg',
  };

  function resolveProductCategory(rawCategory: unknown): { id: ProductCategory; label: string } {
    const candidateId = String(rawCategory || '').trim();
    const matched = findCategoryById(candidateId);
    if (matched) return { id: matched.id, label: matched.label };
    const fallback = storeCategories[0] || DEFAULT_STORE_CATEGORIES[0];
    return { id: fallback.id, label: fallback.label };
  }

  function parseOptionalDimension(raw: unknown, max: number): number | undefined {
    if (raw === undefined || raw === null || raw === '') return undefined;
    const num = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(num) || num < 0 || num > max) return undefined;
    return Math.round(num * 1000) / 1000;
  }

  app.post('/api/admin/catalog', requireAdmin, (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 120);
    const line = String(req.body?.line || 'Linha Profissional').trim().slice(0, 60);
    const cat = resolveProductCategory(req.body?.category);
    const variantLabel = String(req.body?.variantLabel || 'Unidade').trim().slice(0, 60);
    const sku = String(req.body?.sku || `KNZ-${Date.now().toString(36).toUpperCase()}`)
      .trim()
      .toUpperCase()
      .slice(0, 32);
    const ean = String(req.body?.ean || '')
      .replace(/[^0-9A-Za-z-]/g, '')
      .slice(0, 20);
    const costRaw =
      req.body?.costPriceCents !== undefined && req.body?.costPriceCents !== null
        ? Number(req.body.costPriceCents)
        : req.body?.distributorPriceCents !== undefined && req.body?.distributorPriceCents !== null
        ? Number(req.body.distributorPriceCents)
        : undefined;
    const salonRaw =
      req.body?.salonPriceCents !== undefined && req.body?.salonPriceCents !== null
        ? Number(req.body.salonPriceCents)
        : undefined;
    const consumerPriceRaw =
      req.body?.priceCents !== undefined && req.body?.priceCents !== null
        ? Number(req.body.priceCents)
        : undefined;

    let costPriceCents: number | undefined;
    if (
      costRaw !== undefined &&
      Number.isInteger(costRaw) &&
      costRaw >= 100 &&
      costRaw <= 100_000_00
    ) {
      costPriceCents = costRaw;
    }

    const consumerFactor = 1 + storeSettings.consumerMarkupPercent / 100;
    const salonFactor = 1 + storeSettings.salonMarkupPercent / 100;

    const priceCents =
      consumerPriceRaw !== undefined &&
      Number.isInteger(consumerPriceRaw) &&
      consumerPriceRaw >= 100 &&
      consumerPriceRaw <= 100_000_00
        ? consumerPriceRaw
        : costPriceCents
        ? Math.max(100, Math.round(costPriceCents * consumerFactor))
        : 0;

    const resolvedCostCents =
      costPriceCents ?? Math.max(100, Math.round(priceCents / Math.max(1, consumerFactor)));

    const salonPriceCents =
      salonRaw !== undefined &&
      Number.isInteger(salonRaw) &&
      salonRaw >= 100 &&
      salonRaw <= 100_000_00
        ? salonRaw
        : Math.max(100, Math.round(resolvedCostCents * salonFactor));

    if (name.length < 2) {
      res.status(400).json({ error: 'Informe o nome do produto.' });
      return;
    }
    if (!Number.isInteger(priceCents) || priceCents < 100 || priceCents > 100_000_00) {
      res.status(400).json({ error: 'Informe um preço válido (Compra ou Consumidor).' });
      return;
    }

    const rawStock = req.body?.stockQuantity;
    const stockQuantity =
      rawStock !== undefined && rawStock !== '' && Number.isInteger(Number(rawStock))
        ? Math.max(0, Math.min(100_000, Number(rawStock)))
        : 10;

    const detailedDescription = sanitizeRichTextHtml(req.body?.detailedDescription);
    const plainFromDetailed = stripHtmlTags(detailedDescription);
    const shortDescription =
      String(req.body?.shortDescription || '').trim().slice(0, 220) ||
      plainFromDetailed.slice(0, 180) ||
      "Fórmula profissional K'enzza Hair Professional de alta performance.";

    const weightKg = parseOptionalDimension(req.body?.weightKg, 100);
    const widthCm = parseOptionalDimension(req.body?.widthCm, 300);
    const heightCm = parseOptionalDimension(req.body?.heightCm, 300);
    const lengthCm = parseOptionalDimension(req.body?.lengthCm, 300);

    const image = isAllowedProductImageUrl(req.body?.image)
      ? req.body.image.trim()
      : DEFAULT_CATEGORY_IMAGES[cat.id] || DEFAULT_CATEGORY_IMAGES.home_care;

    const slugBase = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const id = `${slugBase || 'produto'}-${crypto.randomBytes(2).toString('hex')}`;

    const technicalSheet = sanitizeTechnicalSheetInput(req.body?.technicalSheet);

    const newProduct: Product = {
      id,
      slug: id,
      name,
      line,
      category: cat.id,
      categoryLabel: cat.label,
      shortDescription,
      description: plainFromDetailed || shortDescription,
      ...(detailedDescription ? { detailedDescription } : {}),
      highlights: [
        "Qualidade profissional K'enzza Hair Professional",
        'Disponível para consumidor final e tabela exclusiva Salão Pro',
      ],
      usage: "Aplicar conforme recomendação técnica profissional K'enzza.",
      image,
      tag: 'Lançamento',
      ...(weightKg !== undefined ? { weightKg } : {}),
      ...(widthCm !== undefined ? { widthCm } : {}),
      ...(heightCm !== undefined ? { heightCm } : {}),
      ...(lengthCm !== undefined ? { lengthCm } : {}),
      ...(technicalSheet ? { technicalSheet } : {}),
      variants: [
        {
          id: `${id}-default`,
          label: variantLabel,
          detail: "Apresentação oficial K'enzza",
          priceCents,
          costPriceCents: resolvedCostCents,
          distributorPriceCents: resolvedCostCents,
          salonPriceCents,
          sku,
          ...(ean ? { ean } : {}),
          stockQuantity,
          inStock: stockQuantity > 0,
        },
      ],
    };

    catalogProducts.unshift(newProduct);
    savePersistedStoreConfig();
    res.status(201).json({ product: newProduct });
  });

  // Bulk automatic repricing by percentage markup over purchase/cost price
  app.post('/api/admin/catalog/bulk-reprice', requireAdmin, (req, res) => {
    const consumerPct = Number(req.body?.consumerMarkupPercent);
    const salonPct = Number(req.body?.salonMarkupPercent);
    const rawCategory = String(req.body?.category || 'all');

    if (!Number.isFinite(consumerPct) || consumerPct < 0 || consumerPct > 1000) {
      res.status(400).json({ error: 'A margem Consumidor deve estar entre 0% e 1000%.' });
      return;
    }
    if (!Number.isFinite(salonPct) || salonPct < 0 || salonPct > 1000) {
      res.status(400).json({ error: 'A margem Salão deve estar entre 0% e 1000%.' });
      return;
    }

    storeSettings.consumerMarkupPercent = Math.round(consumerPct * 100) / 100;
    storeSettings.salonMarkupPercent = Math.round(salonPct * 100) / 100;

    const consumerFactor = 1 + storeSettings.consumerMarkupPercent / 100;
    const salonFactor = 1 + storeSettings.salonMarkupPercent / 100;
    let updatedCount = 0;

    for (const product of catalogProducts) {
      if (rawCategory !== 'all' && product.category !== rawCategory) continue;
      for (const variant of product.variants) {
        const baseCost =
          typeof variant.costPriceCents === 'number' && variant.costPriceCents >= 100
            ? variant.costPriceCents
            : typeof variant.distributorPriceCents === 'number' &&
              variant.distributorPriceCents >= 100
            ? variant.distributorPriceCents
            : Math.max(100, Math.round(variant.priceCents / 2));

        variant.costPriceCents = baseCost;
        variant.distributorPriceCents = baseCost;
        variant.priceCents = Math.max(100, Math.round(baseCost * consumerFactor));
        variant.salonPriceCents = Math.max(100, Math.round(baseCost * salonFactor));
        updatedCount += 1;
      }
    }

    savePersistedStoreConfig();
    res.json({
      updatedCount,
      settings: storeSettings,
      products: catalogProducts,
    });
  });

  app.put('/api/admin/catalog/:productId', requireAdmin, (req, res) => {
    const productId = String(req.params.productId || '').trim();
    const product = catalogProducts.find((p) => p.id === productId);
    if (!product) {
      res.status(404).json({ error: 'Produto não encontrado.' });
      return;
    }

    const name = String(req.body?.name || '').trim().slice(0, 120);
    if (name.length < 2) {
      res.status(400).json({ error: 'Informe um nome de produto válido.' });
      return;
    }

    const rawCategory = String(req.body?.category || product.category);
    const matchedCat = findCategoryById(rawCategory);
    const cat = matchedCat
      ? { id: matchedCat.id, label: matchedCat.label }
      : { id: product.category, label: product.categoryLabel };

    const variantId =
      typeof req.body?.variantId === 'string' && req.body.variantId
        ? req.body.variantId
        : product.variants[0]?.id;
    const targetVariant =
      product.variants.find((v) => v.id === variantId) || product.variants[0];

    const costRaw =
      req.body?.costPriceCents !== undefined && req.body?.costPriceCents !== null
        ? Number(req.body.costPriceCents)
        : req.body?.distributorPriceCents !== undefined && req.body?.distributorPriceCents !== null
        ? Number(req.body.distributorPriceCents)
        : undefined;
    const salonRaw =
      req.body?.salonPriceCents !== undefined && req.body?.salonPriceCents !== null
        ? Number(req.body.salonPriceCents)
        : undefined;
    const consumerPriceRaw =
      req.body?.priceCents !== undefined && req.body?.priceCents !== null
        ? Number(req.body.priceCents)
        : undefined;

    if (
      consumerPriceRaw !== undefined &&
      (!Number.isInteger(consumerPriceRaw) ||
        consumerPriceRaw < 100 ||
        consumerPriceRaw > 100_000_00)
    ) {
      res.status(400).json({ error: 'Preço consumidor inválido.' });
      return;
    }
    if (
      costRaw !== undefined &&
      costRaw !== 0 &&
      (!Number.isInteger(costRaw) || costRaw < 100 || costRaw > 100_000_00)
    ) {
      res.status(400).json({ error: 'Preço de compra / distribuidor inválido.' });
      return;
    }
    if (
      salonRaw !== undefined &&
      salonRaw !== 0 &&
      (!Number.isInteger(salonRaw) || salonRaw < 100 || salonRaw > 100_000_00)
    ) {
      res.status(400).json({ error: 'Preço salão inválido.' });
      return;
    }

    product.name = name;
    product.category = cat.id;
    product.categoryLabel = cat.label;
    if (typeof req.body?.line === 'string' && req.body.line.trim()) {
      product.line = req.body.line.trim().slice(0, 60);
    }

    if (isAllowedProductImageUrl(req.body?.image)) {
      product.image = req.body.image.trim();
    }

    if (req.body?.detailedDescription !== undefined) {
      const sanitized = sanitizeRichTextHtml(req.body.detailedDescription);
      product.detailedDescription = sanitized || undefined;
      const plain = stripHtmlTags(sanitized);
      if (plain) {
        product.description = plain;
        product.shortDescription = plain.slice(0, 180);
      }
    }

    product.weightKg = parseOptionalDimension(req.body?.weightKg, 100);
    product.widthCm = parseOptionalDimension(req.body?.widthCm, 300);
    product.heightCm = parseOptionalDimension(req.body?.heightCm, 300);
    product.lengthCm = parseOptionalDimension(req.body?.lengthCm, 300);

    if (targetVariant) {
      const consumerFactor = 1 + storeSettings.consumerMarkupPercent / 100;
      const salonFactor = 1 + storeSettings.salonMarkupPercent / 100;

      if (typeof req.body?.sku === 'string' && req.body.sku.trim()) {
        targetVariant.sku = req.body.sku.trim().toUpperCase().slice(0, 32);
      }
      if (typeof req.body?.ean === 'string') {
        const cleanedEan = req.body.ean.replace(/[^0-9A-Za-z-]/g, '').slice(0, 20);
        targetVariant.ean = cleanedEan || undefined;
      }
      if (typeof req.body?.variantLabel === 'string' && req.body.variantLabel.trim()) {
        targetVariant.label = req.body.variantLabel.trim().slice(0, 60);
      }
      if (costRaw !== undefined && costRaw >= 100) {
        targetVariant.costPriceCents = costRaw;
        targetVariant.distributorPriceCents = costRaw;
      }
      if (consumerPriceRaw !== undefined) {
        targetVariant.priceCents = consumerPriceRaw;
      } else if (targetVariant.costPriceCents) {
        targetVariant.priceCents = Math.max(
          100,
          Math.round(targetVariant.costPriceCents * consumerFactor)
        );
      }
      if (salonRaw !== undefined && salonRaw >= 100) {
        targetVariant.salonPriceCents = salonRaw;
      } else if (targetVariant.costPriceCents) {
        targetVariant.salonPriceCents = Math.max(
          100,
          Math.round(targetVariant.costPriceCents * salonFactor)
        );
      }
      if (req.body?.stockQuantity !== undefined && req.body?.stockQuantity !== '') {
        const sq = Number(req.body.stockQuantity);
        if (Number.isInteger(sq) && sq >= 0 && sq <= 100_000) {
          targetVariant.stockQuantity = sq;
          targetVariant.inStock = sq > 0;
        }
      }
    }

    if (req.body?.technicalSheet === null) {
      const oldUrl = product.technicalSheet?.url;
      delete product.technicalSheet;
      cleanupUnusedLocalSheet(oldUrl);
    } else if (req.body?.technicalSheet !== undefined) {
      const nextSheet = sanitizeTechnicalSheetInput(req.body.technicalSheet);
      if (nextSheet) {
        const oldUrl = product.technicalSheet?.url;
        product.technicalSheet = nextSheet;
        if (oldUrl && oldUrl !== nextSheet.url) {
          cleanupUnusedLocalSheet(oldUrl);
        }
      }
    }

    savePersistedStoreConfig();
    res.json({ product });
  });

  app.put('/api/admin/catalog/:productId/datasheet', requireAdmin, (req, res) => {
    const productId = String(req.params.productId || '').trim();
    const product = catalogProducts.find((p) => p.id === productId);
    if (!product) {
      res.status(404).json({ error: 'Produto não encontrado.' });
      return;
    }

    if (req.body?.remove === true || req.body?.url === null || req.body?.url === '') {
      const oldUrl = product.technicalSheet?.url;
      delete product.technicalSheet;
      cleanupUnusedLocalSheet(oldUrl);
      savePersistedStoreConfig();
      res.json({ product });
      return;
    }

    const nextSheet = sanitizeTechnicalSheetInput(req.body);
    if (!nextSheet) {
      res.status(400).json({
        error: 'Informe um PDF enviado pelo painel ou uma URL HTTPS pública válida.',
      });
      return;
    }

    const oldUrl = product.technicalSheet?.url;
    product.technicalSheet = nextSheet;
    if (oldUrl && oldUrl !== nextSheet.url) {
      cleanupUnusedLocalSheet(oldUrl);
    }
    savePersistedStoreConfig();
    res.json({ product });
  });

  app.delete('/api/admin/catalog/:productId', requireAdmin, (req, res) => {
    const productId = String(req.params.productId || '').trim();
    const index = catalogProducts.findIndex((p) => p.id === productId);
    if (index === -1) {
      res.status(404).json({ error: 'Produto não encontrado.' });
      return;
    }
    const oldSheetUrl = catalogProducts[index]?.technicalSheet?.url;
    catalogProducts.splice(index, 1);
    cleanupUnusedLocalSheet(oldSheetUrl);
    savePersistedStoreConfig();
    res.json({ ok: true });
  });

  app.patch('/api/admin/settings', requireAdmin, (req, res) => {
    if (req.body?.professionalDiscountRate !== undefined) {
      const rate = Number(req.body.professionalDiscountRate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 0.6) {
        res.status(400).json({ error: 'Desconto profissional deve estar entre 0% e 60%.' });
        return;
      }
      storeSettings.professionalDiscountRate = Math.round(rate * 100) / 100;
    }
    if (req.body?.pixDiscountRate !== undefined) {
      const rate = Number(req.body.pixDiscountRate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 0.25) {
        res.status(400).json({ error: 'Desconto Pix deve estar entre 0% e 25%.' });
        return;
      }
      storeSettings.pixDiscountRate = Math.round(rate * 100) / 100;
    }
    if (req.body?.freeShippingThresholdCents !== undefined) {
      const cents = Number(req.body.freeShippingThresholdCents);
      if (!Number.isInteger(cents) || cents < 0 || cents > 10_000_00) {
        res.status(400).json({ error: 'Valor mínimo para frete grátis inválido.' });
        return;
      }
      storeSettings.freeShippingThresholdCents = cents;
    }
    if (req.body?.pacPriceCents !== undefined) {
      const cents = Number(req.body.pacPriceCents);
      if (!Number.isInteger(cents) || cents < 0 || cents > 500_00) {
        res.status(400).json({ error: 'Valor de frete PAC inválido.' });
        return;
      }
      storeSettings.pacPriceCents = cents;
    }
    if (req.body?.sedexPriceCents !== undefined) {
      const cents = Number(req.body.sedexPriceCents);
      if (!Number.isInteger(cents) || cents < 0 || cents > 500_00) {
        res.status(400).json({ error: 'Valor de frete SEDEX inválido.' });
        return;
      }
      storeSettings.sedexPriceCents = cents;
    }
    if (req.body?.maxInstallments !== undefined) {
      const maxInst = Number(req.body.maxInstallments);
      if (!Number.isInteger(maxInst) || maxInst < 1 || maxInst > 12) {
        res.status(400).json({ error: 'Parcelamento máximo deve ser entre 1 e 12.' });
        return;
      }
      storeSettings.maxInstallments = maxInst;
    }
    if (req.body?.salonMinOrderQuantity !== undefined) {
      const minQty = Number(req.body.salonMinOrderQuantity);
      if (!Number.isInteger(minQty) || minQty < 1 || minQty > 500) {
        res.status(400).json({ error: 'Quantidade mínima para Salão deve ser entre 1 e 500 unidades.' });
        return;
      }
      storeSettings.salonMinOrderQuantity = minQty;
    }
    if (typeof req.body?.requireSalonCnpj === 'boolean') {
      storeSettings.requireSalonCnpj = req.body.requireSalonCnpj;
    }
    if (typeof req.body?.enablePix === 'boolean') {
      storeSettings.enablePix = req.body.enablePix;
    }
    if (typeof req.body?.enableCreditCard === 'boolean') {
      storeSettings.enableCreditCard = req.body.enableCreditCard;
    }
    if (!storeSettings.enablePix && !storeSettings.enableCreditCard) {
      storeSettings.enablePix = true;
    }
    if (typeof req.body?.enableWhatsapp === 'boolean') {
      storeSettings.enableWhatsapp = req.body.enableWhatsapp;
    }
    if (typeof req.body?.enableSms === 'boolean') {
      storeSettings.enableSms = req.body.enableSms;
    }
    if (!storeSettings.enableWhatsapp && !storeSettings.enableSms) {
      storeSettings.enableWhatsapp = true;
    }

    savePersistedStoreConfig();
    res.json({ settings: storeSettings });
  });

  // Update non-secret operational integration settings (InfinitePay Handle, Evolution URL/Instance, Templates)
  app.patch('/api/admin/integrations', requireAdmin, (req, res) => {
    if (typeof req.body?.storeName === 'string') {
      const cleaned = req.body.storeName.trim().slice(0, 80);
      if (cleaned.length >= 2) integrationsConfig.storeName = cleaned;
    }

    if (typeof req.body?.appUrl === 'string') {
      const raw = req.body.appUrl.trim();
      if (raw) {
        if (!isSafeHttpsUrl(raw)) {
          res.status(400).json({ error: 'A URL da loja deve começar com https://.' });
          return;
        }
        const parsed = new URL(raw);
        if (isPrivateOrLoopbackHost(parsed.hostname)) {
          res.status(400).json({ error: 'Informe um domínio público válido para a loja.' });
          return;
        }
        integrationsConfig.appUrl = raw.replace(/\/+$/, '');
      }
    }

    if (typeof req.body?.infinitePayHandle === 'string') {
      const handle = req.body.infinitePayHandle.trim().replace(/^\$/, '');
      if (handle && !/^[a-zA-Z0-9._-]{2,50}$/.test(handle)) {
        res.status(400).json({
          error: 'InfiniteTag inválida. Use apenas letras, números, ponto, hífen ou underline (sem $).',
        });
        return;
      }
      integrationsConfig.infinitePayHandle = handle;
    }

    if (typeof req.body?.evolutionApiUrl === 'string') {
      const rawEvo = req.body.evolutionApiUrl.trim();
      if (!rawEvo) {
        integrationsConfig.evolutionApiUrl = '';
      } else {
        try {
          const parsed = new URL(rawEvo);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            res.status(400).json({ error: 'URL da Evolution API deve usar https:// ou http://.' });
            return;
          }
          if (isPrivateOrLoopbackHost(parsed.hostname)) {
            res.status(400).json({ error: 'URL da Evolution API não pode apontar para endereço local/privado.' });
            return;
          }
          integrationsConfig.evolutionApiUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
        } catch {
          res.status(400).json({ error: 'URL da Evolution API inválida.' });
          return;
        }
      }
    }

    if (typeof req.body?.evolutionInstanceName === 'string') {
      const inst = req.body.evolutionInstanceName.trim();
      if (inst && !/^[a-zA-Z0-9._-]{1,80}$/.test(inst)) {
        res.status(400).json({
          error: 'Nome da instância Evolution inválido (use letras, números, hífen ou underline).',
        });
        return;
      }
      integrationsConfig.evolutionInstanceName = inst;
    }

    if (typeof req.body?.otpMessageTemplate === 'string') {
      integrationsConfig.otpMessageTemplate = req.body.otpMessageTemplate.trim().slice(0, 500);
    }
    if (typeof req.body?.paidMessageTemplate === 'string') {
      integrationsConfig.paidMessageTemplate = req.body.paidMessageTemplate.trim().slice(0, 500);
    }
    if (typeof req.body?.shippedMessageTemplate === 'string') {
      integrationsConfig.shippedMessageTemplate =
        req.body.shippedMessageTemplate.trim().slice(0, 500);
    }

    if (req.body?.melhorEnvio && typeof req.body.melhorEnvio === 'object') {
      const me = req.body.melhorEnvio as Partial<MelhorEnvioConfigState>;
      if (typeof me.enabled === 'boolean') integrationsConfig.melhorEnvio.enabled = me.enabled;
      if (typeof me.sandbox === 'boolean') integrationsConfig.melhorEnvio.sandbox = me.sandbox;
      if (typeof me.fromCep === 'string') {
        const cleanedCep = me.fromCep.replace(/\D/g, '').slice(0, 8);
        if (cleanedCep && cleanedCep.length !== 8) {
          res.status(400).json({ error: 'CEP de origem do Melhor Envio deve ter 8 dígitos.' });
          return;
        }
        integrationsConfig.melhorEnvio.fromCep = cleanedCep;
      }
      if (typeof me.senderName === 'string') {
        integrationsConfig.melhorEnvio.senderName = me.senderName.trim().slice(0, 100);
      }
      if (typeof me.senderPhone === 'string') {
        integrationsConfig.melhorEnvio.senderPhone = me.senderPhone.replace(/\D/g, '').slice(0, 13);
      }
      if (typeof me.senderEmail === 'string') {
        integrationsConfig.melhorEnvio.senderEmail = me.senderEmail.trim().slice(0, 120);
      }
      if (typeof me.senderDocument === 'string') {
        integrationsConfig.melhorEnvio.senderDocument = me.senderDocument.replace(/\D/g, '').slice(0, 14);
      }
      if (typeof me.senderStateRegister === 'string') {
        integrationsConfig.melhorEnvio.senderStateRegister = me.senderStateRegister.trim().slice(0, 30);
      }
      if (typeof me.senderAddress === 'string') {
        integrationsConfig.melhorEnvio.senderAddress = me.senderAddress.trim().slice(0, 120);
      }
      if (typeof me.senderNumber === 'string') {
        integrationsConfig.melhorEnvio.senderNumber = me.senderNumber.trim().slice(0, 20);
      }
      if (typeof me.senderComplement === 'string') {
        integrationsConfig.melhorEnvio.senderComplement = me.senderComplement.trim().slice(0, 80);
      }
      if (typeof me.senderNeighborhood === 'string') {
        integrationsConfig.melhorEnvio.senderNeighborhood = me.senderNeighborhood.trim().slice(0, 80);
      }
      if (typeof me.senderCity === 'string') {
        integrationsConfig.melhorEnvio.senderCity = me.senderCity.trim().slice(0, 80);
      }
      if (typeof me.senderState === 'string') {
        integrationsConfig.melhorEnvio.senderState = me.senderState.trim().toUpperCase().slice(0, 2);
      }
      if (typeof me.contactEmail === 'string') {
        integrationsConfig.melhorEnvio.contactEmail = me.contactEmail.trim().slice(0, 120);
      }
      if (typeof me.enabledServices === 'string') {
        const sanitized = me.enabledServices
          .split(',')
          .map((s) => s.trim())
          .filter((s) => /^\d+$/.test(s))
          .slice(0, 20)
          .join(',');
        integrationsConfig.melhorEnvio.enabledServices = sanitized;
      }
      if (me.extraDays !== undefined) {
        const extra = Number(me.extraDays);
        if (!Number.isFinite(extra) || extra < 0 || extra > 30) {
          res.status(400).json({ error: 'Prazo adicional deve estar entre 0 e 30 dias.' });
          return;
        }
        integrationsConfig.melhorEnvio.extraDays = Math.floor(extra);
      }
      if (typeof me.insuranceEnabled === 'boolean') {
        integrationsConfig.melhorEnvio.insuranceEnabled = me.insuranceEnabled;
      }
    }

    savePersistedStoreConfig();
    res.json({
      integrationsConfig: {
        ...integrationsConfig,
        infinitePayHandle: getActiveInfinitePayHandle(),
      },
      integrations: {
        infinitePayConfigured: Boolean(getActiveInfinitePayHandle()),
        infinitePayApiKeyInEnv: Boolean(process.env.INFINITEPAY_API_KEY?.trim()),
        infinitePayWebhookSecretInEnv: Boolean(process.env.INFINITEPAY_WEBHOOK_SECRET?.trim()),
        whatsappConfigured: Boolean(getEvolutionConfig()),
        evolutionApiKeyInEnv: Boolean(process.env.EVOLUTION_API_KEY?.trim()),
        whatsappProvider: 'evolution_api',
        smsConfigured: Boolean(
          process.env.TWILIO_ACCOUNT_SID?.trim() &&
            process.env.TWILIO_AUTH_TOKEN?.trim() &&
            process.env.TWILIO_FROM_NUMBER?.trim()
        ),
        melhorEnvioConfigured: isMelhorEnvioConfigured(),
        melhorEnvioTokenInEnv: Boolean(getMelhorEnvioToken()),
        melhorEnvioSandbox: integrationsConfig.melhorEnvio.sandbox,
        adminPasswordFromEnv: isEnvAdminPasswordSet(),
      },
    });
  });

  // --- ADMIN BANNERS MANAGEMENT ---
  app.put('/api/admin/banners', requireAdmin, (req, res) => {
    const rawAnnouncement = req.body?.announcement;
    const rawHeroBanners = req.body?.heroBanners;

    if (rawAnnouncement && typeof rawAnnouncement === 'object') {
      storeBanners.announcement.enabled = Boolean(rawAnnouncement.enabled);
      storeBanners.announcement.text =
        typeof rawAnnouncement.text === 'string'
          ? rawAnnouncement.text.trim().slice(0, 220)
          : '';
    }

    if (Array.isArray(rawHeroBanners)) {
      if (rawHeroBanners.length === 0 || rawHeroBanners.length > 10) {
        res.status(400).json({ error: 'Mantenha entre 1 e 10 banners configurados.' });
        return;
      }
      const allowedActions = new Set<BannerCtaAction>([
        'catalog',
        'tratamentos',
        'coloracao',
        'home_care',
        'salon_login',
        'custom_url',
      ]);
      const sanitizedBanners: HeroBannerItemState[] = [];
      for (let i = 0; i < rawHeroBanners.length; i++) {
        const b = rawHeroBanners[i] as Partial<HeroBannerItemState>;
        const imageUrl =
          typeof b?.imageUrl === 'string' && isAllowedProductImageUrl(b.imageUrl.trim())
            ? b.imageUrl.trim()
            : DEFAULT_HERO_IMAGE;
        const mobileImageUrl =
          typeof b?.mobileImageUrl === 'string' &&
          b.mobileImageUrl.trim() &&
          isAllowedProductImageUrl(b.mobileImageUrl.trim())
            ? b.mobileImageUrl.trim()
            : undefined;
        const ctaAction: BannerCtaAction =
          b?.ctaAction && allowedActions.has(b.ctaAction) ? b.ctaAction : 'catalog';
        let ctaUrl: string | undefined;
        if (ctaAction === 'custom_url') {
          if (!isSafeBannerCtaUrl(b?.ctaUrl)) {
            res.status(400).json({
              error: `Banner #${i + 1}: informe um link válido (https:// ou #secao).`,
            });
            return;
          }
          ctaUrl = b.ctaUrl!.trim();
        }
        sanitizedBanners.push({
          id:
            typeof b?.id === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(b.id)
              ? b.id
              : `banner-${crypto.randomBytes(4).toString('hex')}`,
          active: b?.active !== false,
          order: i,
          layout: b?.layout === 'full_image' ? 'full_image' : 'split',
          showTextOverlay: b?.showTextOverlay !== false,
          kicker: typeof b?.kicker === 'string' ? b.kicker.trim().slice(0, 90) : '',
          title: typeof b?.title === 'string' ? b.title.trim().slice(0, 140) : '',
          subtitle: typeof b?.subtitle === 'string' ? b.subtitle.trim().slice(0, 320) : '',
          ctaLabel: typeof b?.ctaLabel === 'string' ? b.ctaLabel.trim().slice(0, 50) : '',
          ctaAction,
          ...(ctaUrl ? { ctaUrl } : {}),
          imageUrl,
          ...(mobileImageUrl ? { mobileImageUrl } : {}),
        });
      }
      storeBanners.heroBanners.splice(0, storeBanners.heroBanners.length, ...sanitizedBanners);
    }

    savePersistedStoreConfig();
    res.json({ banners: storeBanners });
  });

  // --- ADMIN CATEGORIES MANAGEMENT ---
  app.get('/api/admin/categories', requireAdmin, (_req, res) => {
    res.json({ categories: getSortedCategories(false) });
  });

  app.post('/api/admin/categories', requireAdmin, (req, res) => {
    const label = String(req.body?.label || '').trim().slice(0, 50);
    if (label.length < 2) {
      res.status(400).json({ error: 'Informe um nome de categoria com pelo menos 2 caracteres.' });
      return;
    }
    const desiredSlug = String(req.body?.id || label);
    let id = normalizeCategorySlug(desiredSlug);
    if (!id) {
      res.status(400).json({ error: 'Identificador de categoria inválido. Use letras e números.' });
      return;
    }
    if (findCategoryById(id)) {
      res.status(409).json({ error: 'Já existe uma categoria com esse identificador.' });
      return;
    }
    if (storeCategories.length >= 30) {
      res.status(400).json({ error: 'Limite máximo de 30 categorias atingido.' });
      return;
    }
    const subtitle =
      typeof req.body?.subtitle === 'string' ? req.body.subtitle.trim().slice(0, 60) : '';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 180) : '';
    const rawImg = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
    if (rawImg && !isAllowedProductImageUrl(rawImg)) {
      res.status(400).json({ error: 'Imagem de categoria inválida.' });
      return;
    }
    const newCat: StoreCategoryRecord = {
      id,
      label,
      subtitle,
      description,
      imageUrl: rawImg,
      active: req.body?.active !== false,
      showInHeader: Boolean(req.body?.showInHeader),
      order: storeCategories.length,
    };
    storeCategories.push(newCat);
    savePersistedStoreConfig();
    res.status(201).json({ category: newCat, categories: getSortedCategories(false) });
  });

  app.put('/api/admin/categories/reorder', requireAdmin, (req, res) => {
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.map((v: unknown) => String(v))
      : [];
    if (orderedIds.length === 0) {
      res.status(400).json({ error: 'Informe a ordem das categorias.' });
      return;
    }
    const orderMap = new Map<string, number>();
    orderedIds.forEach((id: string, idx: number) => {
      if (!orderMap.has(id)) orderMap.set(id, idx);
    });
    storeCategories.sort((a, b) => {
      const ia = orderMap.has(a.id) ? orderMap.get(a.id)! : 9999 + a.order;
      const ib = orderMap.has(b.id) ? orderMap.get(b.id)! : 9999 + b.order;
      return ia - ib;
    });
    storeCategories.forEach((c, idx) => {
      c.order = idx;
    });
    savePersistedStoreConfig();
    res.json({ categories: getSortedCategories(false) });
  });

  app.put('/api/admin/categories/:categoryId', requireAdmin, (req, res) => {
    const categoryId = String(req.params.categoryId || '').trim();
    const cat = findCategoryById(categoryId);
    if (!cat) {
      res.status(404).json({ error: 'Categoria não encontrada.' });
      return;
    }
    if (typeof req.body?.label === 'string') {
      const nextLabel = req.body.label.trim().slice(0, 50);
      if (nextLabel.length < 2) {
        res.status(400).json({ error: 'O nome da categoria deve ter pelo menos 2 caracteres.' });
        return;
      }
      cat.label = nextLabel;
      // Keep categoryLabel synchronized across all products in this category
      for (const product of catalogProducts) {
        if (product.category === cat.id) {
          product.categoryLabel = nextLabel;
        }
      }
    }
    if (typeof req.body?.subtitle === 'string') {
      cat.subtitle = req.body.subtitle.trim().slice(0, 60);
    }
    if (typeof req.body?.description === 'string') {
      cat.description = req.body.description.trim().slice(0, 180);
    }
    if (typeof req.body?.imageUrl === 'string') {
      const trimmedImg = req.body.imageUrl.trim();
      if (trimmedImg === '') {
        cat.imageUrl = '';
      } else if (!isAllowedProductImageUrl(trimmedImg)) {
        res.status(400).json({ error: 'Imagem de categoria inválida.' });
        return;
      } else {
        cat.imageUrl = trimmedImg;
      }
    }
    if (typeof req.body?.active === 'boolean') {
      const activeCount = storeCategories.filter((c) => c.active).length;
      if (!req.body.active && cat.active && activeCount <= 1) {
        res.status(400).json({ error: 'Mantenha pelo menos uma categoria ativa na loja.' });
        return;
      }
      cat.active = req.body.active;
    }
    if (typeof req.body?.showInHeader === 'boolean') {
      cat.showInHeader = req.body.showInHeader;
    }
    savePersistedStoreConfig();
    res.json({ category: cat, categories: getSortedCategories(false) });
  });

  app.delete('/api/admin/categories/:categoryId', requireAdmin, (req, res) => {
    const categoryId = String(req.params.categoryId || '').trim();
    const idx = storeCategories.findIndex((c) => c.id === categoryId);
    if (idx < 0) {
      res.status(404).json({ error: 'Categoria não encontrada.' });
      return;
    }
    if (storeCategories.length <= 1) {
      res.status(400).json({ error: 'Não é possível excluir a última categoria da loja.' });
      return;
    }
    const reassignId = String(req.query.reassignTo || req.body?.reassignTo || '').trim();
    const targetCat =
      (reassignId && reassignId !== categoryId ? findCategoryById(reassignId) : undefined) ||
      storeCategories.find((c) => c.id !== categoryId)!;

    let movedCount = 0;
    for (const product of catalogProducts) {
      if (product.category === categoryId) {
        product.category = targetCat.id;
        product.categoryLabel = targetCat.label;
        movedCount += 1;
      }
    }
    storeCategories.splice(idx, 1);
    storeCategories.forEach((c, i) => {
      c.order = i;
    });
    if (!storeCategories.some((c) => c.active) && storeCategories[0]) {
      storeCategories[0].active = true;
    }
    savePersistedStoreConfig();
    res.json({
      deletedId: categoryId,
      reassignedTo: targetCat.id,
      movedCount,
      categories: getSortedCategories(false),
    });
  });

  // --- ADMIN APPEARANCE / THEME / LOGO MANAGEMENT ---
  app.get('/api/admin/theme', requireAdmin, (_req, res) => {
    res.json({ theme: storeTheme });
  });

  app.put('/api/admin/theme', requireAdmin, (req, res) => {
    const body = req.body || {};
    const hexFields = [
      'primaryColor',
      'accentColor',
      'backgroundColor',
      'surfaceColor',
      'textColor',
      'headerBgColor',
      'announcementBgColor',
    ] as const;
    for (const field of hexFields) {
      if (body[field] !== undefined && !isValidHexColor(body[field])) {
        res.status(400).json({
          error: `Cor inválida em "${field}". Use formato hexadecimal (#RRGGBB).`,
        });
        return;
      }
    }
    if (
      body.logoUrl !== undefined &&
      typeof body.logoUrl === 'string' &&
      body.logoUrl.trim() !== '' &&
      !isAllowedProductImageUrl(body.logoUrl.trim())
    ) {
      res.status(400).json({
        error: 'URL da logo inválida. Envie uma imagem ou informe uma URL HTTPS válida.',
      });
      return;
    }
    applySanitizedTheme(body);
    savePersistedStoreConfig();
    res.json({ theme: storeTheme });
  });

  app.post('/api/admin/theme/reset', requireAdmin, (_req, res) => {
    Object.assign(storeTheme, structuredClone(DEFAULT_STORE_THEME));
    savePersistedStoreConfig();
    res.json({ theme: storeTheme });
  });

  // --- ADMIN MELHOR ENVIO STATUS & DIRECT LABEL GENERATION ---
  app.get('/api/admin/melhor-envio/status', requireAdmin, async (_req, res) => {
    const tokenInEnv = Boolean(getMelhorEnvioToken());
    const sandbox = integrationsConfig.melhorEnvio.sandbox;
    if (!tokenInEnv) {
      res.json({
        connected: false,
        tokenInEnv: false,
        sandbox,
        enabled: integrationsConfig.melhorEnvio.enabled,
        error: 'Defina MELHOR_ENVIO_TOKEN no arquivo .env do servidor.',
      });
      return;
    }

    const [meResp, balanceResp] = await Promise.all([
      melhorEnvioRequest('/api/v2/me', 'GET', undefined, 7000),
      melhorEnvioRequest('/api/v2/me/balance', 'GET', undefined, 7000),
    ]);

    if (!meResp.ok || !meResp.data || Array.isArray(meResp.data)) {
      res.json({
        connected: false,
        tokenInEnv: true,
        sandbox,
        enabled: integrationsConfig.melhorEnvio.enabled,
        error:
          'Token recusado ou ambiente incorreto. Confira se o token em MELHOR_ENVIO_TOKEN corresponde ao ambiente selecionado (Sandbox ou Produção).',
      });
      return;
    }

    const meData = meResp.data;
    const balanceData =
      balanceResp.ok && balanceResp.data && !Array.isArray(balanceResp.data)
        ? balanceResp.data
        : null;
    const balanceNum = Number(balanceData?.balance ?? 0);

    res.json({
      connected: true,
      tokenInEnv: true,
      sandbox,
      enabled: integrationsConfig.melhorEnvio.enabled,
      accountName: [meData.firstname, meData.lastname].filter(Boolean).join(' ').trim() || String(meData.email || ''),
      accountEmail: String(meData.email || ''),
      balanceCents: Number.isFinite(balanceNum) ? Math.round(balanceNum * 100) : 0,
    });
  });

  app.post('/api/admin/orders/:orderNsu/melhor-envio/label', requireAdmin, async (req, res) => {
    const orderNsu = String(req.params.orderNsu || '').trim();
    const order = orders.get(orderNsu);
    if (!order) {
      res.status(404).json({ error: 'Pedido não encontrado.' });
      return;
    }

    if (!getMelhorEnvioToken()) {
      res.status(400).json({
        error: 'MELHOR_ENVIO_TOKEN não está definido no arquivo .env do servidor.',
      });
      return;
    }

    const me = integrationsConfig.melhorEnvio;
    if (
      !/^\d{8}$/.test(me.fromCep) ||
      !me.senderName.trim() ||
      !me.senderDocument.trim() ||
      !me.senderAddress.trim() ||
      !me.senderCity.trim() ||
      !me.senderState.trim()
    ) {
      res.status(400).json({
        error:
          'Complete os dados do Remetente (Nome, CPF/CNPJ, CEP, Endereço, Cidade e UF) em Integrações → Melhor Envio antes de gerar etiquetas.',
      });
      return;
    }

    const requestedServiceId = Number(req.body?.serviceId || order.shippingServiceId || 1);
    if (!Number.isInteger(requestedServiceId) || requestedServiceId < 1 || requestedServiceId > 999) {
      res.status(400).json({ error: 'ID de serviço Melhor Envio inválido.' });
      return;
    }

    const rawInvoiceKey = typeof req.body?.invoiceKey === 'string'
      ? req.body.invoiceKey.replace(/\D/g, '').slice(0, 44)
      : '';
    if (rawInvoiceKey && rawInvoiceKey.length !== 44) {
      res.status(400).json({
        error: 'A chave da Nota Fiscal (NF-e) deve ter 44 dígitos ou ficar em branco para Declaração de Conteúdo.',
      });
      return;
    }

    // Aggregate volumes from live catalog product dimensions
    let totalWeightKg = 0;
    let maxWidthCm = 11;
    let maxLengthCm = 16;
    let totalHeightCm = 0;

    const meProducts = order.items.map((item) => {
      const prod = catalogProducts.find((p) => p.id === item.productId);
      const w = Math.max(0.1, Number(prod?.weightKg) || 0.35);
      const width = Math.max(11, Math.round(Number(prod?.widthCm) || 12));
      const height = Math.max(2, Math.round(Number(prod?.heightCm) || 16));
      const length = Math.max(16, Math.round(Number(prod?.lengthCm) || 16));
      totalWeightKg += w * item.quantity;
      maxWidthCm = Math.max(maxWidthCm, width);
      maxLengthCm = Math.max(maxLengthCm, length);
      totalHeightCm += Math.max(2, Math.round(height * Math.min(item.quantity, 4)));
      return {
        name: `${item.name} (${item.variantLabel})`.slice(0, 100),
        quantity: item.quantity,
        unitary_value: Number((item.unitPriceCents / 100).toFixed(2)),
      };
    });

    const senderDoc = me.senderDocument.replace(/\D/g, '');
    const destDoc = order.customerDocument.replace(/\D/g, '');
    const senderPhone = (me.senderPhone || order.phone).replace(/\D/g, '');
    const destPhone = order.phone.replace(/\D/g, '');
    const customerRecord = users.get(order.phone);

    const cartPayload: Record<string, unknown> = {
      service: requestedServiceId,
      from: {
        name: me.senderName.trim(),
        phone: senderPhone.startsWith('55') ? senderPhone : `55${senderPhone}`,
        email: me.senderEmail.trim() || me.contactEmail.trim() || 'contato@kenzza.hair',
        ...(senderDoc.length === 14
          ? { company_document: senderDoc }
          : { document: senderDoc }),
        ...(me.senderStateRegister.trim() ? { state_register: me.senderStateRegister.trim() } : {}),
        address: me.senderAddress.trim(),
        complement: me.senderComplement.trim() || undefined,
        number: me.senderNumber.trim() || 'S/N',
        district: me.senderNeighborhood.trim() || 'Centro',
        city: me.senderCity.trim(),
        state_abbr: me.senderState.trim().toUpperCase(),
        country_id: 'BR',
        postal_code: me.fromCep,
      },
      to: {
        name: order.customerName.trim(),
        phone: destPhone.startsWith('55') ? destPhone : `55${destPhone}`,
        email: customerRecord?.email?.trim() || me.contactEmail.trim() || 'cliente@kenzza.hair',
        ...(destDoc.length === 14
          ? { company_document: destDoc }
          : { document: destDoc }),
        address: order.address.street.trim(),
        complement: order.address.complement?.trim() || undefined,
        number: order.address.number.trim() || 'S/N',
        district: order.address.neighborhood.trim() || 'Centro',
        city: order.address.city.trim(),
        state_abbr: order.address.state.trim().toUpperCase(),
        country_id: 'BR',
        postal_code: order.address.cep.replace(/\D/g, ''),
      },
      products: meProducts,
      volumes: [
        {
          height: Math.min(100, Math.max(2, totalHeightCm)),
          width: Math.min(100, Math.max(11, maxWidthCm)),
          length: Math.min(100, Math.max(16, maxLengthCm)),
          weight: Number(Math.max(0.1, Math.min(30, totalWeightKg)).toFixed(3)),
        },
      ],
      options: {
        insurance_value: me.insuranceEnabled
          ? Number((order.subtotalCents / 100).toFixed(2))
          : 0,
        receipt: false,
        own_hand: false,
        reverse: false,
        non_commercial: !rawInvoiceKey,
        ...(rawInvoiceKey ? { invoice: { key: rawInvoiceKey } } : {}),
        platform: "K'enzza Hair",
        tags: [{ tag: order.orderNsu }],
      },
    };

    // 1. Add shipment to Melhor Envio cart
    const cartResp = await melhorEnvioRequest('/api/v2/me/cart', 'POST', cartPayload, 15000);
    if (!cartResp.ok || !cartResp.data || Array.isArray(cartResp.data) || !cartResp.data.id) {
      const apiErr =
        (cartResp.data && !Array.isArray(cartResp.data) && (cartResp.data.message || cartResp.data.error)) ||
        'Melhor Envio recusou os dados do envio.';
      res.status(502).json({
        error: `Falha ao inserir etiqueta no Melhor Envio: ${String(apiErr).slice(0, 220)}`,
      });
      return;
    }

    const meOrderId = String(cartResp.data.id);
    const protocol = cartResp.data.protocol ? String(cartResp.data.protocol) : undefined;
    const priceNum = Number(cartResp.data.price ?? 0);
    const serviceName = order.shippingServiceName || `Serviço #${requestedServiceId}`;
    const carrier = order.shippingCarrier || 'Melhor Envio';

    const shipmentRecord: MelhorEnvioShipmentRecord = {
      orderId: meOrderId,
      protocol,
      serviceId: requestedServiceId,
      serviceName,
      carrier,
      status: 'cart',
      priceCents: Number.isFinite(priceNum) && priceNum > 0 ? Math.round(priceNum * 100) : order.shippingCents,
      ...(rawInvoiceKey ? { invoiceKey: rawInvoiceKey } : {}),
      createdAt: new Date().toISOString(),
    };
    order.melhorEnvio = shipmentRecord;
    savePersistedOrders();

    // 2. Pay / checkout shipment from Melhor Envio wallet
    const checkoutResp = await melhorEnvioRequest(
      '/api/v2/me/shipment/checkout',
      'POST',
      { orders: [meOrderId] },
      15000
    );
    if (!checkoutResp.ok) {
      const errMsg =
        (checkoutResp.data &&
          !Array.isArray(checkoutResp.data) &&
          (checkoutResp.data.message || checkoutResp.data.error)) ||
        'Saldo insuficiente na carteira Melhor Envio ou pagamento não autorizado.';
      shipmentRecord.errorMessage = String(errMsg).slice(0, 220);
      shipmentRecord.updatedAt = new Date().toISOString();
      savePersistedOrders();
      res.status(402).json({
        error: `Etiqueta adicionada ao carrinho do Melhor Envio (${protocol || meOrderId}), mas não foi possível pagar automaticamente: ${shipmentRecord.errorMessage}`,
        order,
      });
      return;
    }

    shipmentRecord.status = 'pending';

    // 3. Generate label PDF
    const genResp = await melhorEnvioRequest(
      '/api/v2/me/shipment/generate',
      'POST',
      { orders: [meOrderId] },
      15000
    );
    if (genResp.ok) {
      shipmentRecord.status = 'released';
    }

    // 4. Request public print link & tracking code
    const [printResp, trackResp] = await Promise.all([
      melhorEnvioRequest(
        '/api/v2/me/shipment/print',
        'POST',
        { mode: 'public', orders: [meOrderId] },
        12000
      ),
      melhorEnvioRequest(
        '/api/v2/me/shipment/tracking',
        'POST',
        { orders: [meOrderId] },
        10000
      ),
    ]);

    if (printResp.ok && printResp.data && !Array.isArray(printResp.data)) {
      const candidateUrl = printResp.data.url;
      if (isSafeMelhorEnvioUrl(candidateUrl)) {
        shipmentRecord.labelUrl = candidateUrl;
      }
    }

    if (trackResp.ok && trackResp.data && !Array.isArray(trackResp.data)) {
      const info = trackResp.data[meOrderId] as Record<string, unknown> | undefined;
      if (info && typeof info.tracking === 'string' && info.tracking.trim()) {
        shipmentRecord.trackingCode = info.tracking.trim().slice(0, 60);
        order.trackingCode = shipmentRecord.trackingCode;
      }
      if (info && typeof info.protocol === 'string' && info.protocol.trim()) {
        shipmentRecord.protocol = info.protocol.trim();
      }
    }

    shipmentRecord.errorMessage = undefined;
    shipmentRecord.updatedAt = new Date().toISOString();
    savePersistedOrders();

    res.json({ order, shipment: shipmentRecord });
  });

  app.post('/api/admin/orders/:orderNsu/melhor-envio/sync', requireAdmin, async (req, res) => {
    const orderNsu = String(req.params.orderNsu || '').trim();
    const order = orders.get(orderNsu);
    if (!order || !order.melhorEnvio?.orderId) {
      res.status(404).json({ error: 'Etiqueta Melhor Envio não encontrada para este pedido.' });
      return;
    }

    const meOrderId = order.melhorEnvio.orderId;
    const [trackResp, printResp] = await Promise.all([
      melhorEnvioRequest('/api/v2/me/shipment/tracking', 'POST', { orders: [meOrderId] }, 10000),
      melhorEnvioRequest(
        '/api/v2/me/shipment/print',
        'POST',
        { mode: 'public', orders: [meOrderId] },
        10000
      ),
    ]);

    if (trackResp.ok && trackResp.data && !Array.isArray(trackResp.data)) {
      const info = trackResp.data[meOrderId] as Record<string, unknown> | undefined;
      if (info) {
        if (typeof info.tracking === 'string' && info.tracking.trim()) {
          order.melhorEnvio.trackingCode = info.tracking.trim().slice(0, 60);
          order.trackingCode = order.melhorEnvio.trackingCode;
        }
        if (typeof info.status === 'string') {
          const st = info.status.toLowerCase();
          if (st === 'released' || st === 'posted' || st === 'delivered' || st === 'cancelled' || st === 'pending') {
            order.melhorEnvio.status = st;
          }
        }
      }
    }

    if (printResp.ok && printResp.data && !Array.isArray(printResp.data)) {
      if (isSafeMelhorEnvioUrl(printResp.data.url)) {
        order.melhorEnvio.labelUrl = printResp.data.url;
      }
    }

    order.melhorEnvio.updatedAt = new Date().toISOString();
    savePersistedOrders();
    res.json({ order });
  });

  app.post('/api/admin/orders/:orderNsu/melhor-envio/cancel', requireAdmin, async (req, res) => {
    const orderNsu = String(req.params.orderNsu || '').trim();
    const order = orders.get(orderNsu);
    if (!order || !order.melhorEnvio?.orderId) {
      res.status(404).json({ error: 'Etiqueta Melhor Envio não encontrada para este pedido.' });
      return;
    }

    const meOrderId = order.melhorEnvio.orderId;
    const cancelResp = await melhorEnvioRequest(
      '/api/v2/me/shipment/cancel',
      'POST',
      {
        order: {
          id: meOrderId,
          reason_id: '2',
          description: 'Cancelado pelo administrador na loja',
        },
      },
      12000
    );

    if (!cancelResp.ok) {
      res.status(502).json({
        error: 'Não foi possível cancelar esta etiqueta no Melhor Envio (ela pode já ter sido postada).',
      });
      return;
    }

    order.melhorEnvio.status = 'cancelled';
    order.melhorEnvio.updatedAt = new Date().toISOString();
    savePersistedOrders();
    res.json({ order });
  });

  app.post('/api/admin/integrations/test-evolution', requireAdmin, async (req, res) => {
    const phone = normalizeBrPhone(req.body?.phone);
    if (!phone) {
      res.status(400).json({ error: 'Informe um número brasileiro com DDD para o teste.' });
      return;
    }
    if (!getEvolutionConfig()) {
      res.status(400).json({
        error:
          'Configure URL e instância da Evolution API acima e adicione EVOLUTION_API_KEY no .env do servidor.',
      });
      return;
    }
    const ok = await sendEvolutionWhatsAppText(
      phone,
      `*${integrationsConfig.storeName}*\n\nConexão com a Evolution API verificada com sucesso pelo Painel Admin.`
    );
    if (!ok) {
      res.status(502).json({
        error: 'A Evolution API recusou ou não respondeu ao envio. Confira URL, instância e EVOLUTION_API_KEY.',
      });
      return;
    }
    res.json({ ok: true });
  });

  function sanitizeQrDataUri(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    // Allow strictly raster base64 data URIs (never SVG or external URLs)
    if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
      return trimmed.replace(/\s+/g, '');
    }
    // Some Evolution versions return raw PNG base64 without the data: prefix
    if (/^[A-Za-z0-9+/=\s]{100,}$/.test(trimmed)) {
      return `data:image/png;base64,${trimmed.replace(/\s+/g, '')}`;
    }
    return null;
  }

  function extractEvolutionState(payload: Record<string, unknown> | null): 'open' | 'connecting' | 'close' {
    if (!payload) return 'close';
    const inst = (payload.instance as Record<string, unknown> | undefined) || payload;
    const rawState = String(inst.state || inst.status || '').toLowerCase();
    if (rawState === 'open' || rawState === 'connected') return 'open';
    if (rawState === 'connecting' || rawState === 'qrcode') return 'connecting';
    return 'close';
  }

  async function evolutionRequest(
    pathname: string,
    method: 'GET' | 'POST' | 'DELETE' = 'GET',
    body?: Record<string, unknown>
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
    const config = getEvolutionConfig();
    if (!config) {
      return { ok: false, status: 400, data: null };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`${config.baseUrl}${pathname}`, {
        method,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          apikey: config.apiKey,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      let data: Record<string, unknown> | null = null;
      try {
        data = (await response.json()) as Record<string, unknown>;
      } catch {
        data = null;
      }
      return { ok: response.ok, status: response.status, data };
    } catch {
      return { ok: false, status: 502, data: null };
    } finally {
      clearTimeout(timeout);
    }
  }

  // Evolution API: live connection status
  app.get('/api/admin/evolution/status', requireAdmin, async (_req, res) => {
    const config = getEvolutionConfig();
    if (!config) {
      res.json({
        configured: false,
        state: 'unconfigured',
        instanceName: integrationsConfig.evolutionInstanceName || '',
      });
      return;
    }

    const result = await evolutionRequest(
      `/instance/connectionState/${encodeURIComponent(config.instanceName)}`,
      'GET'
    );

    if (result.status === 404) {
      res.json({
        configured: true,
        state: 'not_found',
        instanceName: config.instanceName,
      });
      return;
    }

    if (!result.ok) {
      res.status(502).json({
        error: 'Não foi possível consultar o status na Evolution API. Verifique URL e EVOLUTION_API_KEY.',
      });
      return;
    }

    res.json({
      configured: true,
      state: extractEvolutionState(result.data),
      instanceName: config.instanceName,
    });
  });

  // Evolution API: connect instance and return QR Code (auto-creates instance if 404)
  app.post('/api/admin/evolution/connect', requireAdmin, async (_req, res) => {
    const config = getEvolutionConfig();
    if (!config) {
      res.status(400).json({
        error:
          'Configure a URL e o nome da instância da Evolution API acima e defina EVOLUTION_API_KEY no .env do servidor.',
      });
      return;
    }

    // 1. Check current state first so we don't regenerate QR if already open
    const stateCheck = await evolutionRequest(
      `/instance/connectionState/${encodeURIComponent(config.instanceName)}`,
      'GET'
    );

    if (stateCheck.ok && extractEvolutionState(stateCheck.data) === 'open') {
      res.json({
        state: 'open',
        instanceName: config.instanceName,
        qrCode: null,
        pairingCode: null,
      });
      return;
    }

    let payload: Record<string, unknown> | null = null;

    // 2. If instance does not exist yet on Evolution API, create it with qrcode: true
    if (stateCheck.status === 404) {
      const created = await evolutionRequest('/instance/create', 'POST', {
        instanceName: config.instanceName,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS',
      });
      if (!created.ok) {
        res.status(502).json({
          error:
            'Não foi possível criar a instância na Evolution API. Confira a URL e EVOLUTION_API_KEY.',
        });
        return;
      }
      payload = created.data;
    }

    // 3. Request QR code from /instance/connect/{instance} if create didn't already include one
    const initialQrContainer = (payload?.qrcode as Record<string, unknown> | undefined) || payload;
    let qrCode = sanitizeQrDataUri(initialQrContainer?.base64);
    let pairingCode =
      typeof initialQrContainer?.pairingCode === 'string' && initialQrContainer.pairingCode.trim()
        ? initialQrContainer.pairingCode.trim().slice(0, 32)
        : null;

    if (!qrCode) {
      const connected = await evolutionRequest(
        `/instance/connect/${encodeURIComponent(config.instanceName)}`,
        'GET'
      );
      if (!connected.ok) {
        res.status(502).json({
          error:
            'A Evolution API não retornou o QR Code. Verifique se a instância está acessível e a EVOLUTION_API_KEY é válida.',
        });
        return;
      }
      payload = connected.data;
      if (extractEvolutionState(payload) === 'open') {
        res.json({
          state: 'open',
          instanceName: config.instanceName,
          qrCode: null,
          pairingCode: null,
        });
        return;
      }
      const qrContainer = (payload?.qrcode as Record<string, unknown> | undefined) || payload;
      qrCode = sanitizeQrDataUri(qrContainer?.base64);
      pairingCode =
        typeof qrContainer?.pairingCode === 'string' && qrContainer.pairingCode.trim()
          ? qrContainer.pairingCode.trim().slice(0, 32)
          : pairingCode;
    }

    if (!qrCode) {
      res.status(502).json({
        error:
          'QR Code ainda não disponível na Evolution API. Aguarde alguns segundos e clique em Gerar QR Code novamente.',
      });
      return;
    }

    res.json({
      state: 'connecting',
      instanceName: config.instanceName,
      qrCode,
      pairingCode,
    });
  });

  // Evolution API: logout / disconnect WhatsApp session
  app.post('/api/admin/evolution/logout', requireAdmin, async (_req, res) => {
    const config = getEvolutionConfig();
    if (!config) {
      res.status(400).json({ error: 'Evolution API não configurada.' });
      return;
    }

    const result = await evolutionRequest(
      `/instance/logout/${encodeURIComponent(config.instanceName)}`,
      'DELETE'
    );
    if (!result.ok && result.status !== 404) {
      res.status(502).json({
        error: 'Não foi possível desconectar a instância na Evolution API.',
      });
      return;
    }

    res.json({ ok: true, state: 'close' });
  });

  // 1. Request Passwordless OTP via WhatsApp or SMS
  app.post('/api/auth/request-otp', async (req, res) => {
    const phone = normalizeBrPhone(req.body?.phone);
    const channel = req.body?.channel === 'sms' ? 'sms' : 'whatsapp';

    if (!phone) {
      res.status(400).json({ error: 'Informe um número de celular brasileiro válido com DDD.' });
      return;
    }

    if (channel === 'whatsapp' && !storeSettings.enableWhatsapp) {
      res.status(400).json({ error: 'O login por WhatsApp está desativado nas configurações da loja.' });
      return;
    }
    if (channel === 'sms' && !storeSettings.enableSms) {
      res.status(400).json({ error: 'O login por SMS está desativado nas configurações da loja.' });
      return;
    }

    const now = Date.now();
    const history = (phoneOtpTimestamps.get(phone) || []).filter(
      (ts) => now - ts < OTP_RATE_WINDOW_MS
    );

    const lastSent = history[history.length - 1];
    if (lastSent && now - lastSent < OTP_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((OTP_COOLDOWN_MS - (now - lastSent)) / 1000);
      res.status(429).json({
        error: `Aguarde ${waitSeconds}s antes de solicitar um novo código.`,
      });
      return;
    }

    if (history.length >= OTP_MAX_REQUESTS_PER_WINDOW) {
      res.status(429).json({
        error: 'Muitas tentativas recentes. Tente novamente em alguns minutos.',
      });
      return;
    }

    history.push(now);
    phoneOtpTimestamps.set(phone, history);

    const code = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const challengeId = crypto.randomUUID();

    otpChallenges.set(challengeId, {
      challengeId,
      phone,
      channel,
      salt,
      codeHash: hashOtp(code, salt),
      expiresAt: now + OTP_TTL_MS,
      attempts: 0,
      consumed: false,
    });

    const delivery = await dispatchExternalOtp(phone, channel, code);

    if (delivery.status === 'provider_error') {
      otpChallenges.delete(challengeId);
      res.status(502).json({
        error:
          channel === 'whatsapp'
            ? 'Não foi possível enviar pelo WhatsApp agora. Tente via SMS.'
            : 'Não foi possível enviar o SMS agora. Tente via WhatsApp.',
      });
      return;
    }

    res.json({
      challengeId,
      channel,
      maskedPhone: formatBrPhoneDisplay(phone),
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      deliveryMode: delivery.status === 'delivered' ? 'live' : 'preview',
      provider: delivery.provider,
      ...(delivery.status === 'preview' ? { previewCode: code } : {}),
    });
  });

  // 2. Verify OTP and Issue Bearer Session Token
  app.post('/api/auth/verify-otp', (req, res) => {
    const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.replace(/\D/g, '') : '';
    const requestedProfile: AccountProfileType =
      req.body?.accountType === 'professional' ? 'professional' : 'consumer';
    const rawSalonName =
      typeof req.body?.salonName === 'string' ? req.body.salonName.trim().slice(0, 100) : '';
    const rawDocument =
      typeof req.body?.document === 'string'
        ? req.body.document.replace(/\D/g, '').slice(0, 14)
        : '';

    if (!challengeId || code.length !== 6) {
      res.status(400).json({ error: 'Informe o código de 6 dígitos enviado.' });
      return;
    }

    if (
      rawDocument &&
      !isValidCpfDigits(rawDocument) &&
      !isValidCnpjDigits(rawDocument)
    ) {
      res.status(400).json({ error: 'Informe um CNPJ (14 dígitos) ou CPF (11 dígitos) válido.' });
      return;
    }

    const challenge = otpChallenges.get(challengeId);
    if (!challenge || challenge.consumed) {
      res.status(400).json({ error: 'Código inválido ou já utilizado. Solicite um novo.' });
      return;
    }

    if (Date.now() > challenge.expiresAt) {
      otpChallenges.delete(challengeId);
      res.status(400).json({ error: 'Código expirado. Solicite um novo código.' });
      return;
    }

    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      otpChallenges.delete(challengeId);
      res.status(429).json({ error: 'Limite de tentativas excedido. Solicite um novo código.' });
      return;
    }

    challenge.attempts += 1;
    const candidateHash = hashOtp(code, challenge.salt);
    if (!timingSafeHexEqual(candidateHash, challenge.codeHash)) {
      res.status(401).json({
        error: `Código incorreto. Restam ${Math.max(
          0,
          OTP_MAX_ATTEMPTS - challenge.attempts
        )} tentativa(s).`,
      });
      return;
    }

    challenge.consumed = true;
    otpChallenges.delete(challengeId);

    const nowIso = new Date().toISOString();
    let user = users.get(challenge.phone);
    if (!user) {
      // Never auto-approve Salon Pro: professional requests enter pending admin approval
      const initialSalonStatus: SalonApprovalStatus =
        requestedProfile === 'professional' ? 'pending' : 'none';
      user = {
        phone: challenge.phone,
        name: '',
        salonName: rawSalonName || undefined,
        email: '',
        document: rawDocument,
        accountType: 'consumer',
        salonStatus: initialSalonStatus,
        salonRequestedAt: initialSalonStatus === 'pending' ? nowIso : undefined,
        createdAt: nowIso,
        lastLoginAt: nowIso,
      };
      users.set(challenge.phone, user);
    } else {
      user.lastLoginAt = nowIso;
      if (rawSalonName) user.salonName = rawSalonName;
      if (rawDocument) user.document = rawDocument;
      if (requestedProfile === 'professional' && !isApprovedSalonUser(user)) {
        user.accountType = 'consumer';
        user.salonStatus = 'pending';
        user.salonRequestedAt = nowIso;
        user.salonReviewNote = undefined;
      }
    }

    savePersistedUsers();
    const token = signSessionToken(user.phone);
    setSessionCookie(res, USER_SESSION_COOKIE, token);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      token,
      expiresInDays: SESSION_TTL_DAYS,
      user: {
        ...user,
        formattedPhone: formatBrPhoneDisplay(user.phone),
      },
    });
  });

  app.get('/api/auth/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cookies = parseCookies(req);
    const cookieToken = cookies[USER_SESSION_COOKIE];
    const phone = cookieToken ? verifySessionToken(cookieToken) : null;
    const user = phone ? users.get(phone) : undefined;
    if (!user) {
      if (cookieToken) clearSessionCookie(res, USER_SESSION_COOKIE);
      res.json({ authenticated: false });
      return;
    }
    const refreshedToken = signSessionToken(user.phone);
    setSessionCookie(res, USER_SESSION_COOKIE, refreshedToken);
    res.json({
      authenticated: true,
      token: refreshedToken,
      expiresInDays: SESSION_TTL_DAYS,
      user: {
        ...user,
        formattedPhone: formatBrPhoneDisplay(user.phone),
      },
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (!verifySameOriginOrCustomHeader(req)) {
      res.status(403).json({ error: 'Origem não autorizada.' });
      return;
    }
    clearSessionCookie(res, USER_SESSION_COOKIE);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  // 3. Authenticated User Profile
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = users.get(req.userPhone!);
    if (!user) {
      res.status(404).json({ error: 'Conta não encontrada.' });
      return;
    }
    res.json({
      user: {
        ...user,
        formattedPhone: formatBrPhoneDisplay(user.phone),
      },
    });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = users.get(req.userPhone!);
    if (!user) {
      res.status(404).json({ error: 'Conta não encontrada.' });
      return;
    }

    if (typeof req.body?.name === 'string') {
      user.name = req.body.name.trim().slice(0, 100);
    }
    if (typeof req.body?.salonName === 'string') {
      const cleanedSalon = req.body.salonName.trim().slice(0, 100);
      user.salonName = cleanedSalon || undefined;
    }
    if (typeof req.body?.email === 'string') {
      const emailTrimmed = req.body.email.trim().slice(0, 120);
      if (emailTrimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
        res.status(400).json({ error: 'Informe um e-mail válido.' });
        return;
      }
      user.email = emailTrimmed;
    }
    if (typeof req.body?.document === 'string') {
      const docDigits = req.body.document.replace(/\D/g, '').slice(0, 14);
      if (docDigits && !isValidCpfDigits(docDigits) && !isValidCnpjDigits(docDigits)) {
        res.status(400).json({ error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.' });
        return;
      }
      user.document = docDigits;
    }

    // Salon Pro approval is strictly admin-controlled; customers may only submit/cancel a request
    const wantsSalonRequest =
      req.body?.requestSalonApproval === true || req.body?.accountType === 'professional';
    if (wantsSalonRequest && !isApprovedSalonUser(user)) {
      const effectiveSalonName = (user.salonName || user.name || '').trim();
      if (effectiveSalonName.length < 2) {
        res.status(400).json({
          error: 'Informe o nome do salão ou razão social para solicitar o cadastro Salão Pro.',
        });
        return;
      }
      if (storeSettings.requireSalonCnpj && !isValidCnpjDigits(user.document)) {
        res.status(400).json({
          error: 'O CNPJ (14 dígitos) é obrigatório para solicitar o cadastro Salão Pro.',
        });
        return;
      }
      user.accountType = 'consumer';
      user.salonStatus = 'pending';
      user.salonRequestedAt = new Date().toISOString();
      user.salonReviewNote = undefined;
    } else if (req.body?.cancelSalonRequest === true && user.salonStatus === 'pending') {
      user.salonStatus = 'none';
      user.accountType = 'consumer';
    }

    if (req.body?.savedAddress && typeof req.body.savedAddress === 'object') {
      const addr = req.body.savedAddress;
      const cepDigits = typeof addr.cep === 'string' ? addr.cep.replace(/\D/g, '').slice(0, 8) : '';
      const street = String(addr.street || '').trim().slice(0, 120);
      const number = String(addr.number || '').trim().slice(0, 20);
      if (cepDigits.length !== 8 || !street || !number) {
        res.status(400).json({ error: 'Preencha CEP (8 dígitos), rua e número do endereço.' });
        return;
      }
      user.savedAddress = {
        cep: cepDigits,
        street,
        number,
        complement: String(addr.complement || '').trim().slice(0, 80),
        neighborhood: String(addr.neighborhood || '').trim().slice(0, 80),
        city: String(addr.city || '').trim().slice(0, 80),
        state: String(addr.state || '').trim().toUpperCase().slice(0, 2),
      };
    }

    savePersistedUsers();
    res.json({
      user: {
        ...user,
        formattedPhone: formatBrPhoneDisplay(user.phone),
      },
    });
  });

  // 4. Brazilian CEP Lookup Proxy (SSRF-safe strict 8-digit allowlisted host)
  app.get('/api/cep/:cep', async (req, res) => {
    const cepDigits = String(req.params.cep || '').replace(/\D/g, '');
    if (!/^\d{8}$/.test(cepDigits)) {
      res.status(400).json({ error: 'CEP inválido. Digite os 8 números.' });
      return;
    }

    const subtotalParam = Number(req.query.subtotalCents || 0);
    const subtotalCents =
      Number.isFinite(subtotalParam) && subtotalParam >= 0 ? Math.floor(subtotalParam) : 0;
    const shippingOptions = calculateShippingOptions(cepDigits, subtotalCents);

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const response = await fetch(`https://viacep.com.br/ws/${cepDigits}/json/`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);

      if (response.ok) {
        const data = (await response.json()) as {
          erro?: boolean;
          logradouro?: string;
          bairro?: string;
          localidade?: string;
          uf?: string;
        };
        if (data.erro) {
          res.status(404).json({ error: 'CEP não encontrado.' });
          return;
        }
        res.json({
          cep: cepDigits,
          street: data.logradouro || '',
          neighborhood: data.bairro || '',
          city: data.localidade || '',
          state: data.uf || '',
          shippingOptions,
        });
        return;
      }
    } catch {
      // Graceful offline/sandbox fallback if external network is unavailable
    }

    res.json({
      cep: cepDigits,
      street: '',
      neighborhood: '',
      city: '',
      state: '',
      shippingOptions,
      manualEntry: true,
    });
  });

  // 4b. Real-Time Freight Calculation (Melhor Envio API v2 with product dimensions + fallback)
  app.post('/api/shipping/calculate', async (req, res) => {
    const cepDigits = String(req.body?.cep || '').replace(/\D/g, '');
    if (!/^\d{8}$/.test(cepDigits)) {
      res.status(400).json({ error: 'CEP inválido. Digite os 8 números.' });
      return;
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0 || rawItems.length > 40) {
      res.status(400).json({ error: 'Informe os itens da sacola para calcular o frete.' });
      return;
    }

    // Determine authoritative profile from Bearer token (salon price only if connected salon)
    const authHeader = req.headers.authorization;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
    let accountType: AccountProfileType = 'consumer';
    if (token) {
      const phone = verifySessionToken(token);
      if (phone) {
        const connectedUser = users.get(phone);
        if (isApprovedSalonUser(connectedUser)) {
          accountType = 'professional';
        }
      }
    }

    const resolvedItems: Array<{
      product: Product;
      variant: ProductVariant;
      quantity: number;
      unitPriceCents: number;
    }> = [];
    let subtotalCents = 0;

    for (const item of rawItems) {
      const productId = typeof item?.productId === 'string' ? item.productId : '';
      const variantId = typeof item?.variantId === 'string' ? item.variantId : '';
      const quantity = Number(item?.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) continue;
      const found = findLiveCatalogVariant(productId, variantId);
      if (!found) continue;
      const unitPriceCents = getLiveUnitPriceCents(found.variant, accountType);
      subtotalCents += unitPriceCents * quantity;
      resolvedItems.push({
        product: found.product,
        variant: found.variant,
        quantity,
        unitPriceCents,
      });
    }

    if (resolvedItems.length === 0) {
      res.status(400).json({ error: 'Nenhum produto válido encontrado para cotação.' });
      return;
    }

    const result = await calculateRealShippingQuotes(cepDigits, resolvedItems, subtotalCents);
    res.json({
      cep: cepDigits,
      provider: result.provider,
      quotes: result.quotes,
      shippingOptions: result.shippingOptions,
    });
  });

  // 5. Create InfinitePay Checkout Link (Authoritative Server Pricing)
  app.post('/api/checkout/infinitepay', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = users.get(req.userPhone!);
    if (!user) {
      res.status(401).json({ error: 'Conta não encontrada.' });
      return;
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0 || rawItems.length > 40) {
      res.status(400).json({ error: 'Sacola vazia ou quantidade de itens inválida.' });
      return;
    }

    const customerName = String(req.body?.customerName || user.name || '').trim().slice(0, 100);
    const customerDocument = String(req.body?.customerDocument || user.document || '')
      .replace(/\D/g, '')
      .slice(0, 14);
    const requestedProfessional = req.body?.accountType === 'professional';
    if (requestedProfessional && !isApprovedSalonUser(user)) {
      res.status(403).json({
        error:
          'Seu cadastro de Salão ainda aguarda aprovação do administrador para comprar com a tabela Salão Pro.',
      });
      return;
    }
    const accountType: AccountProfileType =
      requestedProfessional && isApprovedSalonUser(user) ? 'professional' : 'consumer';
    const paymentMethod: 'pix' | 'credit_card' =
      req.body?.paymentMethod === 'credit_card' ? 'credit_card' : 'pix';
    if (paymentMethod === 'pix' && !storeSettings.enablePix) {
      res.status(400).json({ error: 'O pagamento via Pix está desativado no momento.' });
      return;
    }
    if (paymentMethod === 'credit_card' && !storeSettings.enableCreditCard) {
      res.status(400).json({ error: 'O pagamento via cartão de crédito está desativado no momento.' });
      return;
    }
    const rawInstallments = Number(req.body?.installments || 1);
    const installments =
      paymentMethod === 'pix'
        ? 1
        : Math.min(
            storeSettings.maxInstallments,
            Math.max(1, Number.isFinite(rawInstallments) ? Math.floor(rawInstallments) : 1)
          );

    if (customerName.length < 2) {
      res.status(400).json({ error: 'Informe seu nome completo ou razão social.' });
      return;
    }
    if (!isValidCpfDigits(customerDocument) && !isValidCnpjDigits(customerDocument)) {
      res.status(400).json({ error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.' });
      return;
    }
    if (
      accountType === 'professional' &&
      storeSettings.requireSalonCnpj &&
      !isValidCnpjDigits(customerDocument)
    ) {
      res.status(400).json({
        error: 'Para compras na tabela Salão Pro, informe um CNPJ válido (14 dígitos).',
      });
      return;
    }

    const addr = req.body?.address;
    const cepDigits = typeof addr?.cep === 'string' ? addr.cep.replace(/\D/g, '') : '';
    if (!/^\d{8}$/.test(cepDigits) || !String(addr?.street || '').trim() || !String(addr?.number || '').trim()) {
      res.status(400).json({ error: 'Preencha o endereço de entrega completo (CEP, rua e número).' });
      return;
    }

    const address: SavedAddress = {
      cep: cepDigits,
      street: String(addr.street).trim().slice(0, 120),
      number: String(addr.number).trim().slice(0, 20),
      complement: String(addr.complement || '').trim().slice(0, 80),
      neighborhood: String(addr.neighborhood || '').trim().slice(0, 80),
      city: String(addr.city || '').trim().slice(0, 80),
      state: String(addr.state || '').trim().toUpperCase().slice(0, 2),
    };

    // Persist customer contact/address data (never mutate admin-controlled accountType/salonStatus)
    user.name = customerName;
    user.document = customerDocument;
    user.savedAddress = address;
    savePersistedUsers();

    // Authoritative server-side price computation
    const resolvedItems: OrderItemRecord[] = [];
    const shippingCalcItems: Array<{
      product: Product;
      variant: ProductVariant;
      quantity: number;
      unitPriceCents: number;
    }> = [];
    let subtotalCents = 0;
    let totalUnits = 0;
    const maxPerItem = accountType === 'professional' ? 500 : 50;

    for (const item of rawItems) {
      const productId = typeof item?.productId === 'string' ? item.productId : '';
      const variantId = typeof item?.variantId === 'string' ? item.variantId : '';
      const quantity = Number(item?.quantity);

      if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxPerItem) {
        res.status(400).json({ error: 'Quantidade de item inválida.' });
        return;
      }

      const found = findLiveCatalogVariant(productId, variantId);
      if (!found || !found.variant.inStock) {
        res.status(400).json({ error: 'Produto indisponível no catálogo.' });
        return;
      }

      const unitPriceCents = getLiveUnitPriceCents(found.variant, accountType);
      const totalPriceCents = unitPriceCents * quantity;
      subtotalCents += totalPriceCents;
      totalUnits += quantity;

      shippingCalcItems.push({
        product: found.product,
        variant: found.variant,
        quantity,
        unitPriceCents,
      });

      resolvedItems.push({
        productId: found.product.id,
        variantId: found.variant.id,
        sku: found.variant.sku,
        name: found.product.name,
        variantLabel: found.variant.label,
        quantity,
        unitPriceCents,
        totalPriceCents,
      });
    }

    if (
      accountType === 'professional' &&
      storeSettings.salonMinOrderQuantity > 1 &&
      totalUnits < storeSettings.salonMinOrderQuantity
    ) {
      res.status(400).json({
        error: `Pedido mínimo para compra Salão Pro é de ${storeSettings.salonMinOrderQuantity} unidade(s). Sua sacola possui ${totalUnits} unidade(s).`,
      });
      return;
    }

    // Authoritative server-side shipping resolution (Melhor Envio or fallback)
    const shippingCalc = await calculateRealShippingQuotes(
      cepDigits,
      shippingCalcItems,
      subtotalCents
    );
    const requestedShippingMethod =
      typeof req.body?.shippingMethod === 'string' ? req.body.shippingMethod.trim() : '';
    const requestedServiceId =
      req.body?.shippingServiceId !== undefined ? Number(req.body.shippingServiceId) : undefined;

    let selectedQuote = shippingCalc.quotes.find((q) => q.id === requestedShippingMethod);
    if (!selectedQuote && Number.isInteger(requestedServiceId)) {
      selectedQuote = shippingCalc.quotes.find(
        (q) => q.serviceId === requestedServiceId && q.provider !== 'free'
      );
    }
    if (!selectedQuote) {
      selectedQuote =
        shippingCalc.quotes.find((q) => q.id === 'free') || shippingCalc.quotes[0];
    }

    const shippingMethod = selectedQuote.id;
    const shippingCents = selectedQuote.priceCents;
    const pixDiscountCents =
      paymentMethod === 'pix'
        ? Math.round(subtotalCents * storeSettings.pixDiscountRate)
        : 0;
    const totalCents = Math.max(100, subtotalCents - pixDiscountCents + shippingCents);

    const orderNsu = `KNZ-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const baseUrl = getSafeBaseUrl(req);
    const infinitePayHandle = getActiveInfinitePayHandle();
    const infinitePayApiKey = process.env.INFINITEPAY_API_KEY?.trim();

    // Build InfinitePay Checkout Integrated payload (values in centavos)
    const infinitePayItems = resolvedItems.map((it) => {
      const discountedUnit =
        paymentMethod === 'pix'
          ? Math.round(it.unitPriceCents * (1 - storeSettings.pixDiscountRate))
          : it.unitPriceCents;
      return {
        description: `${it.name} (${it.variantLabel})`,
        price: discountedUnit,
        quantity: it.quantity,
      };
    });

    if (shippingCents > 0) {
      infinitePayItems.push({
        description: `Frete ${selectedQuote.label}`,
        price: shippingCents,
        quantity: 1,
      });
    }

    const infinitePayPayload = {
      handle: infinitePayHandle || 'kenzza',
      items: infinitePayItems,
      order_nsu: orderNsu,
      redirect_url: `${baseUrl}/?checkout_return=1&order_nsu=${encodeURIComponent(orderNsu)}`,
      webhook_url: `${baseUrl}/api/webhook/infinitepay`,
      customer: {
        name: customerName,
        phone_number: `+55${user.phone}`,
      },
    };

    let checkoutUrl: string | undefined;
    let mode: 'live' | 'sandbox' = 'sandbox';

    if (infinitePayHandle) {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (infinitePayApiKey) {
          headers['X-Api-Key'] = infinitePayApiKey;
        }

        const ipResponse = await fetch(`${INFINITEPAY_API_BASE}/links`, {
          method: 'POST',
          headers,
          body: JSON.stringify(infinitePayPayload),
        });

        if (ipResponse.ok) {
          const ipData = (await ipResponse.json()) as {
            url?: string;
            checkout_url?: string;
            slug?: string;
          };
          const candidateUrl = ipData.url || ipData.checkout_url;
          if (isSafeHttpsUrl(candidateUrl)) {
            checkoutUrl = candidateUrl;
            mode = 'live';
          }
        }
      } catch {
        // Fall back to sandbox checkout preview if InfinitePay endpoint is unreachable
      }
    }

    const order: OrderRecord = {
      orderNsu,
      phone: user.phone,
      customerName,
      customerDocument,
      accountType,
      paymentMethod,
      installments,
      shippingMethod,
      shippingProvider: selectedQuote.provider,
      shippingServiceId: selectedQuote.serviceId,
      shippingServiceName: selectedQuote.label,
      shippingCarrier: selectedQuote.carrier,
      shippingDays: selectedQuote.days,
      shippingCents,
      subtotalCents,
      pixDiscountCents,
      totalCents,
      items: resolvedItems,
      address,
      status: 'pending_payment',
      mode,
      checkoutUrl,
      createdAt: new Date().toISOString(),
    };

    orders.set(orderNsu, order);
    savePersistedOrders();
    recordAnalyticsEvent('checkout_start');

    res.json({
      mode,
      checkoutUrl: checkoutUrl || null,
      order,
      ...(mode === 'sandbox'
        ? {
            sandboxPixCode: `00020126580014BR.GOV.BCB.PIX0136kenzza.infinitepay.${orderNsu}5204000053039865406${(
              totalCents / 100
            ).toFixed(2)}5802BR5924KENZZA HAIR PROFESSIONAL6009SAO PAULO62070503***6304`,
          }
        : {}),
    });
  });

  // 6. Verify InfinitePay Payment Status (Server-Side /payment_check)
  app.post('/api/checkout/verify', requireAuth, async (req: AuthenticatedRequest, res) => {
    const orderNsu = typeof req.body?.orderNsu === 'string' ? req.body.orderNsu.trim() : '';
    const order = orders.get(orderNsu);

    if (!order || order.phone !== req.userPhone) {
      res.status(404).json({ error: 'Pedido não encontrado.' });
      return;
    }

    if (order.status === 'paid') {
      res.json({ paid: true, order });
      return;
    }

    const transactionNsu =
      typeof req.body?.transactionNsu === 'string' ? req.body.transactionNsu.trim() : '';
    const slug = typeof req.body?.slug === 'string' ? req.body.slug.trim() : '';
    const infinitePayHandle = getActiveInfinitePayHandle();

    if (order.mode === 'live' && infinitePayHandle && transactionNsu && slug) {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (process.env.INFINITEPAY_API_KEY?.trim()) {
          headers['X-Api-Key'] = process.env.INFINITEPAY_API_KEY.trim();
        }
        const checkResp = await fetch(`${INFINITEPAY_API_BASE}/payment_check`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            handle: infinitePayHandle,
            order_nsu: order.orderNsu,
            transaction_nsu: transactionNsu,
            slug,
          }),
        });

        if (checkResp.ok) {
          const checkData = (await checkResp.json()) as { paid?: boolean };
          if (checkData.paid === true) {
            order.status = 'paid';
            order.transactionNsu = transactionNsu;
            order.slug = slug;
            order.paidAt = new Date().toISOString();
            savePersistedOrders();
            notifyOrderPaidViaWhatsApp(order);
            res.json({ paid: true, order });
            return;
          }
        }
      } catch {
        res.status(502).json({ error: 'Não foi possível validar o pagamento na InfinitePay.' });
        return;
      }

      res.json({ paid: false, order });
      return;
    }

    // Sandbox preview confirmation flow (only allowed for sandbox-created orders)
    if (order.mode === 'sandbox' && req.body?.confirmSandbox === true) {
      order.status = 'paid';
      order.transactionNsu = `IP-SANDBOX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      order.paidAt = new Date().toISOString();
      savePersistedOrders();
      notifyOrderPaidViaWhatsApp(order);
      res.json({ paid: true, order });
      return;
    }

    res.json({ paid: false, order });
  });

  // 7. InfinitePay Webhook Endpoint
  app.post('/api/webhook/infinitepay', async (req, res) => {
    const webhookSecret = process.env.INFINITEPAY_WEBHOOK_SECRET?.trim();
    if (webhookSecret) {
      const receivedSecret = String(req.headers['x-webhook-secret'] || '');
      const a = Buffer.from(receivedSecret);
      const b = Buffer.from(webhookSecret);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'Assinatura de webhook inválida.' });
        return;
      }
    }

    const orderNsu = typeof req.body?.order_nsu === 'string' ? req.body.order_nsu : '';
    const transactionNsu =
      typeof req.body?.transaction_nsu === 'string' ? req.body.transaction_nsu : '';
    const slug = typeof req.body?.slug === 'string' ? req.body.slug : '';

    const order = orders.get(orderNsu);
    if (!order) {
      res.status(200).json({ received: true });
      return;
    }

    const infinitePayHandle = getActiveInfinitePayHandle();
    if (infinitePayHandle && transactionNsu && slug) {
      try {
        const checkResp = await fetch(`${INFINITEPAY_API_BASE}/payment_check`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            handle: infinitePayHandle,
            order_nsu: order.orderNsu,
            transaction_nsu: transactionNsu,
            slug,
          }),
        });
        if (checkResp.ok) {
          const checkData = (await checkResp.json()) as { paid?: boolean };
          if (checkData.paid === true) {
            const wasPending = order.status !== 'paid';
            order.status = 'paid';
            order.transactionNsu = transactionNsu;
            order.slug = slug;
            order.paidAt = new Date().toISOString();
            savePersistedOrders();
            if (wasPending) {
              notifyOrderPaidViaWhatsApp(order);
            }
          }
        }
      } catch {
        // Will be retried by webhook sender
      }
    }

    res.status(200).json({ received: true });
  });

  // 8. Authenticated User Orders
  app.get('/api/orders', requireAuth, (req: AuthenticatedRequest, res) => {
    const userOrders = Array.from(orders.values())
      .filter((o) => o.phone === req.userPhone)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ orders: userOrders });
  });

  // 9. Customer Support Tickets (strictly scoped to authenticated userPhone)
  app.get('/api/tickets', requireAuth, (req: AuthenticatedRequest, res) => {
    const userTickets = Array.from(tickets.values())
      .filter((t) => t.phone === req.userPhone)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ tickets: userTickets });
  });

  app.post('/api/tickets', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = users.get(req.userPhone!);
    if (!user) {
      res.status(404).json({ error: 'Conta não encontrada.' });
      return;
    }

    const rawCategory = String(req.body?.category || 'outro') as SupportTicketCategory;
    const category: SupportTicketCategory = VALID_TICKET_CATEGORIES.has(rawCategory)
      ? rawCategory
      : 'outro';
    const subject = String(req.body?.subject || '').trim().slice(0, 120);
    const messageBody = String(req.body?.message || '').trim().slice(0, 2000);
    const rawOrderNsu = typeof req.body?.orderNsu === 'string' ? req.body.orderNsu.trim().slice(0, 60) : '';

    if (subject.length < 3) {
      res.status(400).json({ error: 'Informe um assunto com pelo menos 3 caracteres.' });
      return;
    }
    if (messageBody.length < 5) {
      res.status(400).json({ error: 'Descreva sua solicitação com mais detalhes.' });
      return;
    }

    let linkedOrderNsu: string | undefined;
    if (rawOrderNsu) {
      const existingOrder = orders.get(rawOrderNsu);
      if (!existingOrder || existingOrder.phone !== user.phone) {
        res.status(400).json({ error: 'Pedido selecionado não encontrado na sua conta.' });
        return;
      }
      linkedOrderNsu = existingOrder.orderNsu;
    }

    const nowIso = new Date().toISOString();
    const id = crypto.randomUUID();
    const protocolNum = crypto.randomInt(1000, 9999);
    const protocol = `CH-${new Date().getFullYear()}-${protocolNum}`;
    const displayName = user.name || `Cliente ${formatBrPhoneDisplay(user.phone)}`;

    const ticket: SupportTicketRecord = {
      id,
      protocol,
      phone: user.phone,
      formattedPhone: formatBrPhoneDisplay(user.phone),
      customerName: displayName,
      customerEmail: user.email || undefined,
      category,
      subject,
      ...(linkedOrderNsu ? { orderNsu: linkedOrderNsu } : {}),
      status: 'open',
      messages: [
        {
          id: crypto.randomUUID(),
          sender: 'customer',
          senderName: displayName,
          body: messageBody,
          createdAt: nowIso,
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    tickets.set(id, ticket);
    savePersistedTickets();
    res.status(201).json({ ticket });
  });

  app.post('/api/tickets/:ticketId/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const ticket = tickets.get(ticketId);
    if (!ticket || ticket.phone !== req.userPhone) {
      res.status(404).json({ error: 'Chamado não encontrado.' });
      return;
    }

    const body = String(req.body?.body || '').trim().slice(0, 2000);
    if (body.length < 2) {
      res.status(400).json({ error: 'Escreva uma mensagem antes de enviar.' });
      return;
    }

    const user = users.get(req.userPhone!);
    const nowIso = new Date().toISOString();
    ticket.messages.push({
      id: crypto.randomUUID(),
      sender: 'customer',
      senderName: user?.name || ticket.customerName || `Cliente ${ticket.formattedPhone}`,
      body,
      createdAt: nowIso,
    });
    if (ticket.status === 'answered' || ticket.status === 'resolved') {
      ticket.status = 'open';
    }
    ticket.updatedAt = nowIso;
    savePersistedTickets();
    res.json({ ticket });
  });

  // 10. Admin Support Tickets Management
  app.get('/api/admin/tickets', requireAdmin, (_req, res) => {
    const statusPriority: Record<SupportTicketStatus, number> = {
      open: 0,
      in_progress: 1,
      answered: 2,
      resolved: 3,
    };
    const all = Array.from(tickets.values()).sort((a, b) => {
      const pDiff = statusPriority[a.status] - statusPriority[b.status];
      if (pDiff !== 0) return pDiff;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    const openCount = all.filter((t) => t.status === 'open' || t.status === 'in_progress').length;
    res.json({ tickets: all, openCount });
  });

  app.post('/api/admin/tickets/:ticketId/reply', requireAdmin, (req, res) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const ticket = tickets.get(ticketId);
    if (!ticket) {
      res.status(404).json({ error: 'Chamado não encontrado.' });
      return;
    }
    const body = String(req.body?.body || '').trim().slice(0, 2000);
    if (body.length < 2) {
      res.status(400).json({ error: 'Escreva uma resposta antes de enviar.' });
      return;
    }
    const nextStatus = req.body?.status as SupportTicketStatus | undefined;
    const nowIso = new Date().toISOString();
    ticket.messages.push({
      id: crypto.randomUUID(),
      sender: 'admin',
      senderName: "Atendimento K'enzza",
      body,
      createdAt: nowIso,
    });
    ticket.status =
      nextStatus && VALID_TICKET_STATUSES.has(nextStatus) ? nextStatus : 'answered';
    ticket.updatedAt = nowIso;
    savePersistedTickets();
    res.json({ ticket });
  });

  app.patch('/api/admin/tickets/:ticketId', requireAdmin, (req, res) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const ticket = tickets.get(ticketId);
    if (!ticket) {
      res.status(404).json({ error: 'Chamado não encontrado.' });
      return;
    }
    const nextStatus = req.body?.status as SupportTicketStatus;
    if (!VALID_TICKET_STATUSES.has(nextStatus)) {
      res.status(400).json({ error: 'Status de chamado inválido.' });
      return;
    }
    ticket.status = nextStatus;
    ticket.updatedAt = new Date().toISOString();
    savePersistedTickets();
    res.json({ ticket });
  });

  // Vite middleware in development, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const editorialImagesPath = path.resolve(__dirname, 'src', 'assets', 'images');
    app.use(
      '/src/assets/images',
      express.static(editorialImagesPath, { maxAge: '7d', dotfiles: 'deny' })
    );
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`K'enzza server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
