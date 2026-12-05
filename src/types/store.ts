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

export interface OrderRecord {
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

export interface AdminIntegrationsConfig {
  storeName: string;
  appUrl: string;
  infinitePayHandle: string;
  evolutionApiUrl: string;
  evolutionInstanceName: string;
  otpMessageTemplate: string;
  paidMessageTemplate: string;
  shippedMessageTemplate: string;
}

export interface IntegrationStatus {
  infinitePayConfigured: boolean;
  infinitePayApiKeyInEnv: boolean;
  infinitePayWebhookSecretInEnv: boolean;
  whatsappConfigured: boolean;
  evolutionApiKeyInEnv: boolean;
  whatsappProvider?: string;
  smsConfigured: boolean;
  adminPasswordFromEnv?: boolean;
}

export interface AdminCustomerRecord extends UserProfile {
  createdAt: string;
  lastLoginAt: string;
  ordersCount: number;
  totalSpentCents: number;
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
