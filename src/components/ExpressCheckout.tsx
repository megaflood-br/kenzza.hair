import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Lock,
  MapPin,
  QrCode,
  ShieldCheck,
  Truck,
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
} from '../data/catalog';
import {
  maskCep,
  maskCpfCnpj,
  type CartItem,
  type OrderRecord,
  type ShippingQuoteOption,
  type StoreSettings,
  type UserProfile,
} from '../types/store';
import { OtpAuthPanel } from './OtpAuthPanel';

interface ExpressCheckoutProps {
  items: CartItem[];
  products?: Product[];
  settings?: StoreSettings;
  authToken: string | null;
  user: UserProfile | null;
  accountProfile: AccountProfileType;
  onAuthenticated: (token: string, user: UserProfile) => void;
  onChangeProfile: (profile: AccountProfileType) => void;
  onBackToStore: () => void;
  onOrderPaid: (order: OrderRecord) => void;
}

export function ExpressCheckout({
  items,
  products = PRODUCTS,
  settings,
  authToken,
  user,
  accountProfile,
  onAuthenticated,
  onChangeProfile,
  onBackToStore,
  onOrderPaid,
}: ExpressCheckoutProps) {
  const proDiscountRate = settings?.professionalDiscountRate ?? PROFESSIONAL_DISCOUNT_RATE;
  const pixDiscountRate = settings?.pixDiscountRate ?? PIX_DISCOUNT_RATE;
  const freeThresholdCents =
    settings?.freeShippingThresholdCents ?? FREE_SHIPPING_THRESHOLD_CENTS;
  const maxInstallments = settings?.maxInstallments ?? MAX_INSTALLMENTS;
  const enablePix = settings?.enablePix ?? true;
  const enableCreditCard = settings?.enableCreditCard ?? true;
  const enableWhatsapp = settings?.enableWhatsapp ?? true;
  const enableSms = settings?.enableSms ?? true;
  const basePacCents = settings?.pacPriceCents ?? 1890;
  const baseSedexCents = settings?.sedexPriceCents ?? 3190;
  const salonMinQty = settings?.salonMinOrderQuantity ?? 6;
  const requireSalonCnpj = settings?.requireSalonCnpj ?? false;
  const isSalonApproved = Boolean(
    user && user.accountType === 'professional' && user.salonStatus === 'approved'
  );

  const [customerName, setCustomerName] = useState(user?.name || '');
  const [customerDocument, setCustomerDocument] = useState(
    user?.document ? maskCpfCnpj(user.document) : ''
  );

  // Address state
  const [cep, setCep] = useState(user?.savedAddress?.cep ? maskCep(user.savedAddress.cep) : '');
  const [street, setStreet] = useState(user?.savedAddress?.street || '');
  const [number, setNumber] = useState(user?.savedAddress?.number || '');
  const [complement, setComplement] = useState(user?.savedAddress?.complement || '');
  const [neighborhood, setNeighborhood] = useState(user?.savedAddress?.neighborhood || '');
  const [city, setCity] = useState(user?.savedAddress?.city || '');
  const [stateUf, setStateUf] = useState(user?.savedAddress?.state || '');
  const [cepLoading, setCepLoading] = useState(false);
  const [cepError, setCepError] = useState<string | null>(null);
  const [shippingQuotes, setShippingQuotes] = useState<ShippingQuoteOption[]>([]);
  const [shippingProvider, setShippingProvider] = useState<'melhor_envio' | 'fallback'>('fallback');
  const [shippingMethod, setShippingMethod] = useState<string>('pac');

  // Payment state
  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'credit_card'>(
    enablePix ? 'pix' : 'credit_card'
  );
  const [installments, setInstallments] = useState(() => Math.min(3, maxInstallments));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enablePix && enableCreditCard && paymentMethod === 'pix') {
      setPaymentMethod('credit_card');
    } else if (!enableCreditCard && enablePix && paymentMethod === 'credit_card') {
      setPaymentMethod('pix');
    }
  }, [enablePix, enableCreditCard, paymentMethod]);

  useEffect(() => {
    setInstallments((prev) => Math.min(prev, maxInstallments));
  }, [maxInstallments]);

  // Created order & InfinitePay handoff
  const [pendingOrder, setPendingOrder] = useState<OrderRecord | null>(null);
  const [sandboxPixCode, setSandboxPixCode] = useState<string | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(null);

  const resolvedItems = items
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      const variant = product?.variants.find((v) => v.id === item.variantId);
      if (!product || !variant) return null;
      const unitPriceCents = resolveVariantPriceCents(
        variant,
        accountProfile,
        proDiscountRate
      );
      return {
        ...item,
        product,
        variant,
        unitPriceCents,
        lineTotalCents: unitPriceCents * item.quantity,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const subtotalCents = resolvedItems.reduce((sum, i) => sum + i.lineTotalCents, 0);
  const qualifiesFree = subtotalCents >= freeThresholdCents;

  const fallbackQuotes: ShippingQuoteOption[] = [
    qualifiesFree
      ? {
          id: 'free',
          provider: 'free',
          serviceId: 1,
          carrier: 'Correios',
          label: "Frete Grátis K'enzza",
          days: '3 a 5 dias úteis',
          deliveryDays: 5,
          priceCents: 0,
          available: true,
        }
      : {
          id: 'pac',
          provider: 'fallback',
          serviceId: 1,
          carrier: 'Correios',
          label: 'Correios PAC',
          days: '4 a 6 dias úteis',
          deliveryDays: 6,
          priceCents: basePacCents,
          available: true,
        },
    {
      id: 'sedex',
      provider: 'fallback',
      serviceId: 2,
      carrier: 'Correios',
      label: 'SEDEX Expresso',
      days: '1 a 2 dias úteis',
      deliveryDays: 2,
      priceCents: baseSedexCents,
      available: true,
    },
  ];

  const displayedShippingQuotes = shippingQuotes.length > 0 ? shippingQuotes : fallbackQuotes;
  const selectedShippingOption =
    displayedShippingQuotes.find((q) => q.id === shippingMethod) || displayedShippingQuotes[0];
  const activeShippingCents = selectedShippingOption?.priceCents ?? (qualifiesFree ? 0 : basePacCents);

  const pixDiscountCents =
    paymentMethod === 'pix' ? Math.round(subtotalCents * pixDiscountRate) : 0;
  const finalTotalCents = Math.max(
    100,
    subtotalCents - pixDiscountCents + activeShippingCents
  );

  // Sync user saved fields when authentication completes
  useEffect(() => {
    if (!user) return;
    if (user.name && !customerName) setCustomerName(user.name);
    if (user.document && !customerDocument) setCustomerDocument(maskCpfCnpj(user.document));
    if (user.savedAddress && !cep) {
      setCep(maskCep(user.savedAddress.cep));
      setStreet(user.savedAddress.street);
      setNumber(user.savedAddress.number);
      setComplement(user.savedAddress.complement || '');
      setNeighborhood(user.savedAddress.neighborhood);
      setCity(user.savedAddress.city);
      setStateUf(user.savedAddress.state);
      void lookupCep(user.savedAddress.cep);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function lookupCep(rawValue: string) {
    const digits = rawValue.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setCepLoading(true);
    setCepError(null);
    try {
      const [cepResp, quoteResp] = await Promise.all([
        fetch(`/api/cep/${digits}?subtotalCents=${encodeURIComponent(String(subtotalCents))}`),
        fetch('/api/shipping/calculate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            cep: digits,
            items,
          }),
        }),
      ]);

      const cepData = await cepResp.json();
      if (!cepResp.ok) {
        setCepError(cepData.error || 'CEP não encontrado.');
      } else {
        if (cepData.street) setStreet(cepData.street);
        if (cepData.neighborhood) setNeighborhood(cepData.neighborhood);
        if (cepData.city) setCity(cepData.city);
        if (cepData.state) setStateUf(cepData.state);
      }

      if (quoteResp.ok) {
        const quoteData = await quoteResp.json();
        if (Array.isArray(quoteData.quotes) && quoteData.quotes.length > 0) {
          setShippingQuotes(quoteData.quotes);
          setShippingProvider(
            quoteData.provider === 'melhor_envio' ? 'melhor_envio' : 'fallback'
          );
          setShippingMethod(quoteData.quotes[0].id);
        }
      }
    } catch {
      setCepError('Não foi possível consultar o CEP automaticamente. Preencha manualmente.');
    } finally {
      setCepLoading(false);
    }
  }

  async function handleCreateInfinitePayCheckout() {
    if (!authToken) {
      setError('Conclua a verificação via WhatsApp ou SMS no passo 01.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const resp = await fetch('/api/checkout/infinitepay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          items,
          customerName,
          customerDocument,
          accountType: accountProfile,
          paymentMethod,
          installments: Math.min(installments, maxInstallments),
          shippingMethod: selectedShippingOption?.id || shippingMethod,
          shippingServiceId: selectedShippingOption?.serviceId,
          address: {
            cep,
            street,
            number,
            complement,
            neighborhood,
            city,
            state: stateUf,
          },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Verifique os dados informados para prosseguir.');
        return;
      }
      setPendingOrder(data.order);
      if (data.sandboxPixCode) {
        setSandboxPixCode(data.sandboxPixCode);
      }
    } catch {
      setError('Falha ao conectar com o checkout InfinitePay. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyPayment(confirmSandbox = false) {
    if (!pendingOrder || !authToken) return;
    setVerifying(true);
    setError(null);
    try {
      const resp = await fetch('/api/checkout/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          orderNsu: pendingOrder.orderNsu,
          confirmSandbox,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Erro ao confirmar pagamento.');
        return;
      }
      if (data.paid) {
        setConfirmedOrder(data.order);
        onOrderPaid(data.order);
      } else {
        setError(
          'Pagamento ainda não compensado na InfinitePay. Conclua na página InfinitePay e tente verificar novamente.'
        );
      }
    } catch {
      setError('Não foi possível verificar o status do pagamento agora.');
    } finally {
      setVerifying(false);
    }
  }

  function handleCopyPix() {
    if (!sandboxPixCode) return;
    void navigator.clipboard?.writeText(sandboxPixCode);
    setCopiedPix(true);
    window.setTimeout(() => setCopiedPix(false), 2500);
  }

  // Confirmed Receipt Screen
  if (confirmedOrder) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:py-16">
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-6 sm:p-10">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#DCFCE7] text-[#15803D]">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#15803D]">
                Pagamento confirmado via InfinitePay
              </p>
              <h1 className="mt-1 font-display text-3xl font-semibold text-[#111113] sm:text-4xl">
                Pedido {confirmedOrder.orderNsu} confirmado
              </h1>
              <p className="mt-1.5 text-sm text-[#52525B]">
                Preparando envio para{' '}
                <strong className="font-semibold text-[#111113]">
                  {confirmedOrder.address.street}, {confirmedOrder.address.number} —{' '}
                  {confirmedOrder.address.city}/{confirmedOrder.address.state}
                </strong>
                . Enviaremos o rastreio diretamente para o seu WhatsApp.
              </p>
            </div>
          </div>

          <div className="mt-8 divide-y divide-[#E6E3DD] border-y border-[#E6E3DD] py-4 text-sm">
            {confirmedOrder.items.map((item) => (
              <div
                key={`${item.productId}-${item.variantId}`}
                className="flex items-center justify-between py-2.5"
              >
                <div>
                  <p className="font-medium text-[#111113]">
                    {item.quantity}x {item.name}
                  </p>
                  <p className="text-xs text-[#71717A]">{item.variantLabel}</p>
                </div>
                <span className="font-semibold text-[#111113] tabular-nums">
                  {formatBRL(item.totalPriceCents)}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 text-xs text-[#52525B] sm:grid-cols-2">
            <div>
              <p className="font-semibold text-[#111113]">Comprovante InfinitePay</p>
              <p className="mt-1 font-mono tabular-nums">
                NSU: {confirmedOrder.transactionNsu || confirmedOrder.orderNsu}
              </p>
              <p className="mt-0.5">
                Forma:{' '}
                {confirmedOrder.paymentMethod === 'pix'
                  ? 'Pix Instantâneo (5% OFF)'
                  : `Cartão de Crédito (${confirmedOrder.installments}x)`}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="font-semibold text-[#111113]">Total pago</p>
              <p className="mt-1 text-xl font-bold text-[#111113] tabular-nums">
                {formatBRL(confirmedOrder.totalCents)}
              </p>
              <p className="mt-0.5 text-[#15803D]">
                Status: Pagamento Confirmado — Preparando Envio
              </p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onBackToStore}
              className="rounded-lg bg-[#111113] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#27272A]"
            >
              Voltar para a loja K'enzza
            </button>
          </div>
        </div>
      </section>
    );
  }

  // InfinitePay Payment Handoff / Sandbox Preview Step
  if (pendingOrder) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:py-16">
        <button
          type="button"
          onClick={() => setPendingOrder(null)}
          className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-[#52525B] hover:text-[#111113]"
        >
          <ArrowLeft className="h-4 w-4" />
          Editar dados do pedido
        </button>

        <div className="rounded-xl border border-[#E6E3DD] bg-white p-6 sm:p-10">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E6E3DD] pb-5">
            <div>
              <p className="text-xs font-semibold text-[#8C6D32]">
                Checkout Integrado InfinitePay
              </p>
              <h1 className="mt-1 font-display text-3xl font-semibold text-[#111113]">
                Finalize seu pagamento
              </h1>
              <p className="mt-1 text-xs text-[#71717A] tabular-nums">
                Pedido {pendingOrder.orderNsu} · Total {formatBRL(pendingOrder.totalCents)}
              </p>
            </div>
            <div className="text-right">
              <span className="text-2xl font-bold text-[#111113] tabular-nums">
                {formatBRL(pendingOrder.totalCents)}
              </span>
              <p className="text-xs text-[#71717A]">
                {pendingOrder.paymentMethod === 'pix'
                  ? 'Pix com 5% OFF aplicado'
                  : `${pendingOrder.installments}x de ${formatBRL(
                      Math.round(pendingOrder.totalCents / pendingOrder.installments)
                    )}`}
              </p>
            </div>
          </div>

          {pendingOrder.mode === 'live' && pendingOrder.checkoutUrl ? (
            <div className="mt-6 space-y-5">
              <p className="text-sm leading-relaxed text-[#52525B]">
                Seu link oficial de pagamento InfinitePay foi gerado com segurança.
                Conclua o pagamento no ambiente protegido da InfinitePay e clique em
                verificar confirmação.
              </p>

              <div className="flex flex-wrap gap-3">
                <a
                  href={pendingOrder.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#111113] px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#27272A]"
                >
                  Abrir pagamento InfinitePay
                  <ExternalLink className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void handleVerifyPayment(false)}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#111113] px-6 py-3.5 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#F2F0EC]"
                >
                  {verifying ? 'Verificando...' : 'Já paguei · Verificar confirmação'}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-6 space-y-6">
              <div className="rounded-lg border border-[#D8C7A4] bg-[#FBF8F1] p-4 text-xs leading-relaxed text-[#52525B]">
                <strong className="font-semibold text-[#7A5C24]">
                  Ambiente de demonstração InfinitePay:
                </strong>{' '}
                Configure sua InfiniteTag no{' '}
                <strong className="font-semibold text-[#111113]">
                  Painel Admin (/admin → InfinitePay & WhatsApp)
                </strong>{' '}
                para gerar links reais em{' '}
                <code className="font-mono text-[#111113]">api.checkout.infinitepay.io/links</code>.
                Abaixo você pode testar o fluxo completo de confirmação.
              </div>

              {pendingOrder.paymentMethod === 'pix' && sandboxPixCode ? (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-12">
                  <div className="flex flex-col items-center justify-center rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-6 sm:col-span-5">
                    <QrCode className="h-28 w-28 text-[#111113]" strokeWidth={1.25} />
                    <span className="mt-2 text-xs font-medium text-[#71717A]">
                      QR Code Pix InfinitePay
                    </span>
                  </div>
                  <div className="flex flex-col justify-between space-y-4 sm:col-span-7">
                    <div>
                      <p className="text-xs font-semibold text-[#111113]">
                        Pix Copia e Cola
                      </p>
                      <div className="mt-2 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-3 font-mono text-[11px] break-all text-[#3F3F46]">
                        {sandboxPixCode}
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyPix}
                        className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#8C6D32] hover:underline"
                      >
                        {copiedPix ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Código Pix copiado
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copiar código Pix
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] p-5 text-sm text-[#3F3F46]">
                  <div className="flex items-center gap-2 font-semibold text-[#111113]">
                    <CreditCard className="h-4 w-4 text-[#8C6D32]" />
                    Cartão de Crédito via InfinitePay
                  </div>
                  <p className="mt-1.5 text-xs text-[#52525B] tabular-nums">
                    Parcelamento selecionado: {pendingOrder.installments}x de{' '}
                    {formatBRL(
                      Math.round(pendingOrder.totalCents / pendingOrder.installments)
                    )}{' '}
                    sem juros · Antifraude 3DS InfinitePay ativo.
                  </p>
                </div>
              )}

              {error && (
                <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                  {error}
                </p>
              )}

              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleVerifyPayment(true)}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#111113] px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4 text-[#C9A96E]" />
                {verifying
                  ? 'Validando transação...'
                  : 'Confirmar pagamento (Simulação InfinitePay)'}
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-[#E6E3DD] pb-5">
        <div>
          <button
            type="button"
            onClick={onBackToStore}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#52525B] hover:text-[#111113]"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar ao catálogo
          </button>
          <h1 className="mt-2 font-display text-3xl font-semibold text-[#111113] sm:text-4xl">
            Checkout Expresso K'enzza
          </h1>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#52525B]">
          <Lock className="h-4 w-4 text-[#8C6D32]" />
          <span>Pagamento seguro via InfinitePay</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* Left: 3 Frictionless Checkout Steps */}
        <div className="space-y-10 lg:col-span-7">
          {/* Step 01: Passwordless Identification */}
          <div className="border-b border-[#E6E3DD] pb-8">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold text-[#111113]">
                01. Identificação rápida
              </h2>
              {user && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                  <Check className="h-4 w-4" />
                  Celular verificado
                </span>
              )}
            </div>

            {!user ? (
              <div className="rounded-xl border border-[#E6E3DD] bg-white p-6">
                <OtpAuthPanel
                  defaultProfile={accountProfile}
                  onAuthenticated={onAuthenticated}
                  compact
                  enableWhatsapp={enableWhatsapp}
                  enableSms={enableSms}
                  requireSalonCnpj={requireSalonCnpj}
                  salonMinOrderQuantity={salonMinQty}
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#F2F0EC] px-4 py-3 text-xs">
                  <span className="text-[#3F3F46]">
                    Conectado via código em{' '}
                    <strong className="font-semibold text-[#111113] tabular-nums">
                      +55 {user.formattedPhone}
                    </strong>
                  </span>
                  {isSalonApproved ? (
                    <div className="flex items-center gap-1 rounded-md bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => onChangeProfile('consumer')}
                        className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          accountProfile === 'consumer'
                            ? 'bg-[#111113] text-white'
                            : 'text-[#52525B] hover:text-[#111113]'
                        }`}
                      >
                        Consumidor
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeProfile('professional')}
                        className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          accountProfile === 'professional'
                            ? 'bg-[#8C6D32] text-white'
                            : 'text-[#52525B] hover:text-[#111113]'
                        }`}
                      >
                        Salão Pro (Aprovado)
                      </button>
                    </div>
                  ) : (
                    <span className="rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-[#7A5C24]">
                      {user.salonStatus === 'pending'
                        ? 'Salão Pro em análise · Compra no varejo'
                        : 'Tabela Consumidor Final'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="ck-name"
                      className="block text-xs font-medium text-[#3F3F46]"
                    >
                      {accountProfile === 'professional'
                        ? 'Nome ou Razão Social do Salão'
                        : 'Nome completo'}
                    </label>
                    <input
                      id="ck-name"
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Ex: Maria Clara Oliveira"
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ck-doc"
                      className="block text-xs font-medium text-[#3F3F46]"
                    >
                      {accountProfile === 'professional'
                        ? requireSalonCnpj
                          ? 'CNPJ do Salão (obrigatório)'
                          : 'CNPJ (opcional) ou CPF Profissional'
                        : 'CPF ou CNPJ para nota fiscal'}
                    </label>
                    <input
                      id="ck-doc"
                      type="text"
                      inputMode="numeric"
                      value={customerDocument}
                      onChange={(e) => setCustomerDocument(maskCpfCnpj(e.target.value))}
                      placeholder={
                        accountProfile === 'professional'
                          ? '00.000.000/0001-00'
                          : '000.000.000-00'
                      }
                      className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Step 02: Express Shipping with ViaCEP */}
          <div className="border-b border-[#E6E3DD] pb-8">
            <h2 className="font-display text-2xl font-semibold text-[#111113]">
              02. Entrega expressa
            </h2>
            <p className="mt-1 text-xs text-[#71717A]">
              Digite seu CEP para preenchimento automático do endereço e cálculo do frete.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label htmlFor="ck-cep" className="block text-xs font-medium text-[#3F3F46]">
                  CEP
                </label>
                <div className="relative mt-1.5">
                  <MapPin className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#8C6D32]" />
                  <input
                    id="ck-cep"
                    type="text"
                    inputMode="numeric"
                    placeholder="01310-100"
                    value={cep}
                    onChange={(e) => {
                      const formatted = maskCep(e.target.value);
                      setCep(formatted);
                      if (formatted.replace(/\D/g, '').length === 8) {
                        void lookupCep(formatted);
                      }
                    }}
                    className="w-full rounded-lg border border-[#D9D5CD] bg-white py-2.5 pl-9 pr-3 text-sm font-medium text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                  />
                </div>
                {cepLoading && (
                  <p className="mt-1 text-[11px] text-[#8C6D32]">Buscando endereço...</p>
                )}
                {cepError && (
                  <p className="mt-1 text-[11px] text-[#B91C1C]">{cepError}</p>
                )}
              </div>

              <div className="sm:col-span-7">
                <label htmlFor="ck-street" className="block text-xs font-medium text-[#3F3F46]">
                  Endereço (Rua / Avenida)
                </label>
                <input
                  id="ck-street"
                  type="text"
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  placeholder="Av. Paulista"
                  className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label htmlFor="ck-number" className="block text-xs font-medium text-[#3F3F46]">
                  Número
                </label>
                <input
                  id="ck-number"
                  type="text"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  placeholder="1000"
                  className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-8">
                <label htmlFor="ck-comp" className="block text-xs font-medium text-[#3F3F46]">
                  Complemento (opcional)
                </label>
                <input
                  id="ck-comp"
                  type="text"
                  value={complement}
                  onChange={(e) => setComplement(e.target.value)}
                  placeholder="Apto, sala ou nome do salão"
                  className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-5">
                <label htmlFor="ck-hood" className="block text-xs font-medium text-[#3F3F46]">
                  Bairro
                </label>
                <input
                  id="ck-hood"
                  type="text"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  placeholder="Bela Vista"
                  className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-5">
                <label htmlFor="ck-city" className="block text-xs font-medium text-[#3F3F46]">
                  Cidade
                </label>
                <input
                  id="ck-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="São Paulo"
                  className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="ck-uf" className="block text-xs font-medium text-[#3F3F46]">
                  UF
                </label>
                <input
                  id="ck-uf"
                  type="text"
                  maxLength={2}
                  value={stateUf}
                  onChange={(e) => setStateUf(e.target.value.toUpperCase())}
                  placeholder="SP"
                  className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 py-2.5 text-center text-sm uppercase text-[#111113] focus:border-[#111113] focus:outline-none"
                />
              </div>
            </div>

            {/* Dynamic Shipping Options (Melhor Envio real-time quotes + fallback) */}
            <div className="mt-5 space-y-2.5">
              {shippingProvider === 'melhor_envio' && (
                <p className="text-[11px] font-medium text-[#8C6D32]">
                  Fretes calculados em tempo real via Melhor Envio com peso e dimensões dos produtos
                </p>
              )}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {displayedShippingQuotes.map((quote) => {
                  const isSelected = selectedShippingOption?.id === quote.id;
                  return (
                    <button
                      key={quote.id}
                      type="button"
                      onClick={() => setShippingMethod(quote.id)}
                      className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
                        isSelected
                          ? 'border-[#111113] bg-white'
                          : 'border-[#E6E3DD] bg-transparent hover:border-[#C7C2B8]'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-[#111113] truncate">
                          <Truck className="h-3.5 w-3.5 shrink-0 text-[#8C6D32]" />
                          <span className="truncate">{quote.label}</span>
                        </span>
                        <span className="mt-0.5 block text-[11px] text-[#71717A]">
                          {quote.days}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-bold tabular-nums ${
                          quote.priceCents === 0 ? 'text-[#15803D]' : 'text-[#111113]'
                        }`}
                      >
                        {quote.priceCents === 0 ? 'Grátis' : formatBRL(quote.priceCents)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Step 03: InfinitePay Payment Method */}
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#111113]">
              03. Pagamento via InfinitePay
            </h2>
            <p className="mt-1 text-xs text-[#71717A]">
              Escolha como pagar no checkout seguro da InfinitePay com aprovação imediata.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {enablePix && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('pix')}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    paymentMethod === 'pix'
                      ? 'border-[#111113] bg-white'
                      : 'border-[#E6E3DD] bg-transparent hover:border-[#C7C2B8]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#111113]">
                      <QrCode className="h-4 w-4 text-[#15803D]" />
                      Pix InfinitePay
                    </span>
                    <span className="text-xs font-semibold text-[#15803D]">
                      {Math.round(pixDiscountRate * 100)}% OFF
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#52525B] tabular-nums">
                    Aprovação em segundos ·{' '}
                    <strong className="text-[#111113]">
                      {formatBRL(
                        Math.max(
                          100,
                          subtotalCents -
                            Math.round(subtotalCents * pixDiscountRate) +
                            activeShippingCents
                        )
                      )}
                    </strong>
                  </p>
                </button>
              )}

              {enableCreditCard && (
                <button
                  type="button"
                  onClick={() => setPaymentMethod('credit_card')}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    paymentMethod === 'credit_card'
                      ? 'border-[#111113] bg-white'
                      : 'border-[#E6E3DD] bg-transparent hover:border-[#C7C2B8]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#111113]">
                      <CreditCard className="h-4 w-4 text-[#8C6D32]" />
                      Cartão de Crédito
                    </span>
                    <span className="text-xs font-medium text-[#71717A]">
                      Até {maxInstallments}x
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#52525B] tabular-nums">
                    Sem juros via InfinitePay ·{' '}
                    <strong className="text-[#111113]">
                      {formatBRL(subtotalCents + activeShippingCents)}
                    </strong>
                  </p>
                </button>
              )}
            </div>

            {paymentMethod === 'credit_card' && enableCreditCard && (
              <div className="mt-4">
                <label
                  htmlFor="ck-installments"
                  className="block text-xs font-medium text-[#3F3F46]"
                >
                  Parcelamento desejado
                </label>
                <select
                  id="ck-installments"
                  value={Math.min(installments, maxInstallments)}
                  onChange={(e) => setInstallments(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3.5 py-2.5 text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                >
                  {Array.from({ length: maxInstallments }, (_, idx) => idx + 1).map(
                    (num) => (
                      <option key={num} value={num}>
                        {num}x de{' '}
                        {formatBRL(Math.round((subtotalCents + activeShippingCents) / num))}{' '}
                        sem juros
                      </option>
                    )
                  )}
                </select>
              </div>
            )}

            {(() => {
              const totalUnits = resolvedItems.reduce((sum, i) => sum + i.quantity, 0);
              const belowSalonMin =
                accountProfile === 'professional' && salonMinQty > 1 && totalUnits < salonMinQty;
              return (
                <>
                  {belowSalonMin && (
                    <div
                      role="alert"
                      className="mt-5 rounded-xl border border-[#E5C98B] bg-[#FFFBEB] p-4 text-xs text-[#7A5C24]"
                    >
                      <p className="font-semibold">
                        Pedido mínimo Salão Pro: {salonMinQty} unidades (você possui {totalUnits})
                      </p>
                      <p className="mt-1 leading-relaxed">
                        Adicione mais {salonMinQty - totalUnits} unidade(s) à sacola para finalizar
                        com a tabela Salão Pro, ou altere para Consumidor Final.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={onBackToStore}
                          className="rounded-lg bg-[#8C6D32] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#735826]"
                        >
                          Adicionar mais itens
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeProfile('consumer')}
                          className="rounded-lg border border-[#D8C7A4] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#111113] hover:bg-[#FAF9F7]"
                        >
                          Comprar como Consumidor Final
                        </button>
                      </div>
                    </div>
                  )}

                  {error && (
                    <p role="alert" className="mt-4 text-xs font-medium text-[#B91C1C]">
                      {error}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={submitting || !user || resolvedItems.length === 0 || belowSalonMin}
                    onClick={() => void handleCreateInfinitePayCheckout()}
                    className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-[#111113] px-6 py-4 text-sm font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-50"
                  >
                    <Lock className="h-4 w-4 text-[#C9A96E]" />
                    {submitting
                      ? 'Gerando link seguro InfinitePay...'
                      : `Pagar ${formatBRL(finalTotalCents)} com InfinitePay`}
                  </button>
                </>
              );
            })()}
          </div>
        </div>

        {/* Right: Sticky Order Summary */}
        <aside className="lg:col-span-5">
          <div className="sticky top-24 rounded-xl border border-[#E6E3DD] bg-white p-6">
            <h2 className="font-display text-2xl font-semibold text-[#111113]">
              Resumo do Pedido
            </h2>

            <ul className="mt-4 divide-y divide-[#E6E3DD]">
              {resolvedItems.map((item) => (
                <li
                  key={`${item.productId}-${item.variantId}`}
                  className="flex items-center gap-3.5 py-3"
                >
                  <img
                    src={item.product.image}
                    alt={item.product.name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 shrink-0 rounded-md bg-[#EFECE6] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#111113]">
                      {item.product.name}
                    </p>
                    <p className="text-[11px] text-[#71717A]">
                      {item.variant.label} · Qtd {item.quantity}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#111113] tabular-nums">
                    {formatBRL(item.lineTotalCents)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="mt-4 space-y-2 border-t border-[#E6E3DD] pt-4 text-xs text-[#52525B]">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-medium text-[#111113] tabular-nums">
                  {formatBRL(subtotalCents)}
                </span>
              </div>
              {accountProfile === 'professional' && (
                <div className="flex justify-between text-[#8C6D32]">
                  <span>Tabela Salão Profissional</span>
                  <span className="font-semibold">
                    Aplicada (-{Math.round(proDiscountRate * 100)}%)
                  </span>
                </div>
              )}
              {pixDiscountCents > 0 && (
                <div className="flex justify-between text-[#15803D]">
                  <span>Desconto Pix ({Math.round(pixDiscountRate * 100)}% OFF)</span>
                  <span className="font-semibold tabular-nums">
                    - {formatBRL(pixDiscountCents)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Entrega</span>
                <span className="font-medium text-[#111113] tabular-nums">
                  {activeShippingCents === 0 ? 'Grátis' : formatBRL(activeShippingCents)}
                </span>
              </div>
            </div>

            <div className="mt-4 flex items-baseline justify-between border-t border-[#E6E3DD] pt-4">
              <span className="text-sm font-semibold text-[#111113]">Total</span>
              <span className="text-xl font-bold text-[#111113] tabular-nums">
                {formatBRL(finalTotalCents)}
              </span>
            </div>

            <div className="mt-5 flex items-start gap-2.5 border-t border-[#E6E3DD] pt-4 text-[11px] leading-relaxed text-[#71717A]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6D32]" />
              <span>
                Transação protegida por criptografia ponta a ponta via InfinitePay.
                Seus dados de cartão nunca trafegam pelos servidores da loja.
              </span>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
