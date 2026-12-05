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
  type ProductVariant,
} from './src/data/catalog.ts';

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
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SavedAddress {
  cep: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
}

interface UserRecord {
  phone: string;
  name: string;
  email: string;
  document: string;
  accountType: AccountProfileType;
  savedAddress?: SavedAddress;
  createdAt: string;
  lastLoginAt: string;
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

interface OrderRecord {
  orderNsu: string;
  phone: string;
  customerName: string;
  customerDocument: string;
  accountType: AccountProfileType;
  paymentMethod: 'pix' | 'credit_card';
  installments: number;
  shippingMethod: 'pac' | 'sedex' | 'free';
  shippingCents: number;
  subtotalCents: number;
  pixDiscountCents: number;
  totalCents: number;
  items: OrderItemRecord[];
  address: SavedAddress;
  status: 'pending_payment' | 'paid' | 'shipped' | 'cancelled';
  trackingCode?: string;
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

// Fixed server-side persistence path for NON-SECRET operational config only
// (never stores API keys, tokens, or passwords on disk)
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_CONFIG_PATH = path.resolve(DATA_DIR, 'store-config.json');

interface StoreSettingsState {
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

interface IntegrationsConfigState {
  storeName: string;
  appUrl: string;
  infinitePayHandle: string;
  evolutionApiUrl: string;
  evolutionInstanceName: string;
  otpMessageTemplate: string;
  paidMessageTemplate: string;
  shippedMessageTemplate: string;
}

// Mutable live catalog & store settings (managed via /admin)
const catalogProducts: Product[] = structuredClone(PRODUCTS);
const storeSettings: StoreSettingsState = {
  professionalDiscountRate: PROFESSIONAL_DISCOUNT_RATE,
  consumerMarkupPercent: 100,
  salonMarkupPercent: 50,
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
};

function loadPersistedStoreConfig(): void {
  try {
    if (!STORE_CONFIG_PATH.startsWith(DATA_DIR + path.sep)) return;
    if (!fs.existsSync(STORE_CONFIG_PATH)) return;
    const raw = fs.readFileSync(STORE_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as {
      settings?: Partial<StoreSettingsState>;
      integrations?: Partial<IntegrationsConfigState>;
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
    }
    if (Array.isArray(parsed.products) && parsed.products.length > 0) {
      catalogProducts.splice(0, catalogProducts.length, ...parsed.products);
    }
  } catch {
    // Fall back gracefully to default config if file is unreadable
  }
}

function savePersistedStoreConfig(): void {
  try {
    if (!STORE_CONFIG_PATH.startsWith(DATA_DIR + path.sep)) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // Explicitly whitelist ONLY non-secret operational fields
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
      },
      products: catalogProducts,
    };
    fs.writeFileSync(STORE_CONFIG_PATH, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

loadPersistedStoreConfig();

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
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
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

  app.use(express.json({ limit: '100kb' }));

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
      adminPasswordFromEnv: isEnvAdminPasswordSet(),
    });
  });

  // Live catalog + store settings (server-side gate: salon prices ONLY for connected salon accounts; cost prices ONLY for admin)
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
        if (connectedUser && connectedUser.accountType === 'professional') {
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

    res.json({
      products: filteredProducts,
      settings: storeSettings,
      salonPricingUnlocked: isAdminViewer || isConnectedSalon,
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
    res.json({ token, source: 'claimed' });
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
    res.json({
      token,
      source: envPassword ? 'env' : 'claimed',
    });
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
        adminPasswordFromEnv: isEnvAdminPasswordSet(),
      },
    });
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
      .sort((a, b) => b.lastLoginAt.localeCompare(a.lastLoginAt));

    res.json({ customers: customerList });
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
    if (req.body?.accountType === 'consumer' || req.body?.accountType === 'professional') {
      user.accountType = req.body.accountType;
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

  const VALID_PRODUCT_CATEGORIES: Record<string, { id: ProductCategory; label: string }> = {
    home_care: { id: 'home_care', label: 'Home Care' },
    tratamentos: { id: 'tratamentos', label: 'Tratamentos' },
    coloracao: { id: 'coloracao', label: 'Coloração KColor' },
    ecotherapy: { id: 'ecotherapy', label: 'Ecotherapy' },
    finalizadores: { id: 'finalizadores', label: 'Finalizadores' },
  };

  const DEFAULT_CATEGORY_IMAGES: Record<ProductCategory, string> = {
    home_care: '/src/assets/images/product_ecotherapy_duo_1796348740110.jpg',
    tratamentos: '/src/assets/images/product_all_impact_1796348738492.jpg',
    coloracao: '/src/assets/images/product_kcolor_tube_1796348737843.jpg',
    ecotherapy: '/src/assets/images/product_ecotherapy_duo_1796348740110.jpg',
    finalizadores: '/src/assets/images/product_absolut_fluido_1796348738034.jpg',
  };

  function parseOptionalDimension(raw: unknown, max: number): number | undefined {
    if (raw === undefined || raw === null || raw === '') return undefined;
    const num = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(num) || num < 0 || num > max) return undefined;
    return Math.round(num * 1000) / 1000;
  }

  app.post('/api/admin/catalog', requireAdmin, (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 120);
    const line = String(req.body?.line || 'Linha Profissional').trim().slice(0, 60);
    const rawCategory = String(req.body?.category || 'home_care');
    const cat = VALID_PRODUCT_CATEGORIES[rawCategory] || VALID_PRODUCT_CATEGORIES.home_care;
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
      : DEFAULT_CATEGORY_IMAGES[cat.id];

    const slugBase = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const id = `${slugBase || 'produto'}-${crypto.randomBytes(2).toString('hex')}`;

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
    const cat = VALID_PRODUCT_CATEGORIES[rawCategory] || {
      id: product.category,
      label: product.categoryLabel,
    };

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
    catalogProducts.splice(index, 1);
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
        adminPasswordFromEnv: isEnvAdminPasswordSet(),
      },
    });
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

    if (!challengeId || code.length !== 6) {
      res.status(400).json({ error: 'Informe o código de 6 dígitos enviado.' });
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
      user = {
        phone: challenge.phone,
        name: '',
        email: '',
        document: '',
        accountType: requestedProfile,
        createdAt: nowIso,
        lastLoginAt: nowIso,
      };
      users.set(challenge.phone, user);
    } else {
      user.lastLoginAt = nowIso;
      if (requestedProfile === 'professional') {
        user.accountType = 'professional';
      }
    }

    const token = signSessionToken(user.phone);
    res.json({
      token,
      user: {
        ...user,
        formattedPhone: formatBrPhoneDisplay(user.phone),
      },
    });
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
    if (typeof req.body?.email === 'string') {
      user.email = req.body.email.trim().slice(0, 120);
    }
    if (typeof req.body?.document === 'string') {
      user.document = req.body.document.replace(/\D/g, '').slice(0, 14);
    }
    if (req.body?.accountType === 'consumer' || req.body?.accountType === 'professional') {
      user.accountType = req.body.accountType;
    }
    if (req.body?.savedAddress && typeof req.body.savedAddress === 'object') {
      const addr = req.body.savedAddress;
      const cepDigits = typeof addr.cep === 'string' ? addr.cep.replace(/\D/g, '').slice(0, 8) : '';
      if (cepDigits.length === 8) {
        user.savedAddress = {
          cep: cepDigits,
          street: String(addr.street || '').trim().slice(0, 120),
          number: String(addr.number || '').trim().slice(0, 20),
          complement: String(addr.complement || '').trim().slice(0, 80),
          neighborhood: String(addr.neighborhood || '').trim().slice(0, 80),
          city: String(addr.city || '').trim().slice(0, 80),
          state: String(addr.state || '').trim().toUpperCase().slice(0, 2),
        };
      }
    }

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
    const accountType: AccountProfileType =
      user.accountType === 'professional' && req.body?.accountType === 'professional'
        ? 'professional'
        : 'consumer';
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
    if (customerDocument.length !== 11 && customerDocument.length !== 14) {
      res.status(400).json({ error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.' });
      return;
    }
    if (accountType === 'professional' && customerDocument.length !== 14 && customerDocument.length !== 11) {
      res.status(400).json({ error: 'Informe um CNPJ ou CPF profissional válido.' });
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

    // Persist customer data for 1-click next purchase
    user.name = customerName;
    user.document = customerDocument;
    user.accountType = accountType;
    user.savedAddress = address;

    // Authoritative server-side price computation
    const resolvedItems: OrderItemRecord[] = [];
    let subtotalCents = 0;

    for (const item of rawItems) {
      const productId = typeof item?.productId === 'string' ? item.productId : '';
      const variantId = typeof item?.variantId === 'string' ? item.variantId : '';
      const quantity = Number(item?.quantity);

      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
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

    const shippingOptions = calculateShippingOptions(cepDigits, subtotalCents);
    let shippingMethod: 'pac' | 'sedex' | 'free' =
      req.body?.shippingMethod === 'sedex'
        ? 'sedex'
        : req.body?.shippingMethod === 'free' && shippingOptions.free.available
        ? 'free'
        : 'pac';

    if (shippingMethod === 'pac' && shippingOptions.free.available) {
      shippingMethod = 'free';
    }

    const shippingCents = shippingOptions[shippingMethod].priceCents;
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
        description: `Frete ${shippingOptions[shippingMethod].label}`,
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
