import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowRight, Check, MessageCircle, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import type { AccountProfileType } from '../data/catalog';
import { maskBrPhone, maskCpfCnpj, type UserProfile } from '../types/store';

interface OtpAuthPanelProps {
  defaultProfile: AccountProfileType;
  onAuthenticated: (token: string, user: UserProfile) => void;
  compact?: boolean;
  enableWhatsapp?: boolean;
  enableSms?: boolean;
  requireSalonCnpj?: boolean;
  salonMinOrderQuantity?: number;
}

interface ChallengeState {
  challengeId: string;
  channel: 'whatsapp' | 'sms';
  maskedPhone: string;
  deliveryMode: 'live' | 'preview';
  previewCode?: string;
}

export function OtpAuthPanel({
  defaultProfile,
  onAuthenticated,
  compact = false,
  enableWhatsapp = true,
  enableSms = true,
  requireSalonCnpj = false,
  salonMinOrderQuantity = 6,
}: OtpAuthPanelProps) {
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState<'whatsapp' | 'sms'>(
    enableWhatsapp ? 'whatsapp' : 'sms'
  );
  const [accountType, setAccountType] = useState<AccountProfileType>(defaultProfile);
  const [salonName, setSalonName] = useState('');
  const [salonDocument, setSalonDocument] = useState('');
  const [challenge, setChallenge] = useState<ChallengeState | null>(null);
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    setAccountType(defaultProfile);
  }, [defaultProfile]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  async function requestOtp(
    e?: FormEvent,
    overrideChannel?: 'whatsapp' | 'sms'
  ) {
    if (e) e.preventDefault();
    const targetChannel = overrideChannel || channel;
    const rawDigits = phone.replace(/\D/g, '');
    if (rawDigits.length < 10) {
      setError('Digite seu celular com DDD, ex: (11) 99999-9999.');
      return;
    }

    if (accountType === 'professional') {
      const docDigits = salonDocument.replace(/\D/g, '');
      if (requireSalonCnpj && docDigits.length !== 14) {
        setError('Informe um CNPJ válido com 14 dígitos para solicitar cadastro Salão Pro.');
        return;
      }
      if (docDigits.length > 0 && docDigits.length !== 11 && docDigits.length !== 14) {
        setError('Informe um CNPJ (14 dígitos) ou CPF (11 dígitos) válido, ou deixe em branco.');
        return;
      }
    }

    setError(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: rawDigits,
          channel: targetChannel,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Não foi possível enviar o código.');
        return;
      }
      setChannel(targetChannel);
      setChallenge({
        challengeId: data.challengeId,
        channel: data.channel,
        maskedPhone: data.maskedPhone,
        deliveryMode: data.deliveryMode,
        previewCode: data.previewCode,
      });
      setDigits(['', '', '', '', '', '']);
      setCooldown(20);
      window.setTimeout(() => inputRefs.current[0]?.focus(), 50);
    } catch {
      setError('Falha de conexão. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }

  async function submitVerification(codeString: string) {
    if (!challenge || codeString.length !== 6 || loading) return;
    setError(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          code: codeString,
          accountType,
          salonName: accountType === 'professional' ? salonName.trim() : undefined,
          document:
            accountType === 'professional'
              ? salonDocument.replace(/\D/g, '')
              : undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Código inválido.');
        setDigits(['', '', '', '', '', '']);
        window.setTimeout(() => inputRefs.current[0]?.focus(), 30);
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError('Erro ao validar o código. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }

  function handleDigitChange(index: number, value: string) {
    const clean = value.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    const next = [...digits];
    const chars = clean.slice(0, 6 - index).split('');
    chars.forEach((ch, offset) => {
      next[index + offset] = ch;
    });
    setDigits(next);

    const nextFocus = Math.min(5, index + chars.length);
    inputRefs.current[nextFocus]?.focus();

    const fullCode = next.join('');
    if (fullCode.length === 6) {
      void submitVerification(fullCode);
    }
  }

  function handleKeyDown(index: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    pasted.split('').forEach((ch, i) => {
      next[i] = ch;
    });
    setDigits(next);
    if (pasted.length === 6) {
      void submitVerification(pasted);
    } else {
      inputRefs.current[pasted.length]?.focus();
    }
  }

  function fillPreviewCode() {
    if (!challenge?.previewCode) return;
    const chars = challenge.previewCode.split('').slice(0, 6);
    setDigits(chars);
    void submitVerification(challenge.previewCode);
  }

  if (!challenge) {
    return (
      <form onSubmit={requestOtp} className="space-y-5">
        {!compact && (
          <div>
            <p className="text-xs font-medium text-[#8C6D32]">
              Acesso rápido sem senha
            </p>
            <h2 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#111113]">
              Entre com seu celular
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#52525B]">
              Enviamos um código único de 6 dígitos pelo WhatsApp ou SMS para
              identificar seus dados e acelerar sua compra.
            </p>
          </div>
        )}

        {/* Canal de envio */}
        {enableWhatsapp && enableSms && (
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#3F3F46]">
              Como prefere receber o código?
            </label>
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F2F0EC] p-1">
              <button
                type="button"
                onClick={() => setChannel('whatsapp')}
                className={`flex items-center justify-center gap-2 rounded-md px-3 py-2.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  channel === 'whatsapp'
                    ? 'bg-white text-[#111113] shadow-sm'
                    : 'text-[#52525B] hover:text-[#111113]'
                }`}
              >
                <MessageCircle className="h-4 w-4 text-[#15803D]" />
                WhatsApp
              </button>
              <button
                type="button"
                onClick={() => setChannel('sms')}
                className={`flex items-center justify-center gap-2 rounded-md px-3 py-2.5 text-xs font-semibold transition-all whitespace-nowrap ${
                  channel === 'sms'
                    ? 'bg-white text-[#111113] shadow-sm'
                    : 'text-[#52525B] hover:text-[#111113]'
                }`}
              >
                <Smartphone className="h-4 w-4 text-[#111113]" />
                SMS
              </button>
            </div>
          </div>
        )}

        {/* Telefone */}
        <div className="space-y-1.5">
          <label
            htmlFor="otp-phone"
            className="block text-xs font-medium text-[#3F3F46]"
          >
            Celular com DDD
          </label>
          <div className="relative flex items-center">
            <span className="pointer-events-none absolute left-3.5 text-sm font-medium text-[#71717A] tabular-nums">
              +55
            </span>
            <input
              id="otp-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="(11) 99999-9999"
              value={phone}
              onChange={(e) => {
                setPhone(maskBrPhone(e.target.value));
                if (error) setError(null);
              }}
              className="w-full rounded-lg border border-[#D9D5CD] bg-white py-3 pl-12 pr-4 text-sm font-medium text-[#111113] tabular-nums placeholder:text-[#A1A1AA] focus:border-[#111113] focus:outline-none"
            />
          </div>
        </div>

        {/* Tipo de conta */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-[#3F3F46]">
            Perfil de compra
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAccountType('consumer')}
              className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                accountType === 'consumer'
                  ? 'border-[#111113] bg-[#111113]/[0.03] text-[#111113]'
                  : 'border-[#E6E3DD] bg-white text-[#52525B] hover:border-[#C9C4BA]'
              }`}
            >
              <span className="block text-xs font-semibold">Consumidor Final</span>
              <span className="mt-0.5 block text-[11px] text-[#71717A]">
                Home Care · CPF
              </span>
            </button>
            <button
              type="button"
              onClick={() => setAccountType('professional')}
              className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                accountType === 'professional'
                  ? 'border-[#8C6D32] bg-[#B8965A]/10 text-[#111113]'
                  : 'border-[#E6E3DD] bg-white text-[#52525B] hover:border-[#C9C4BA]'
              }`}
            >
              <span className="block text-xs font-semibold">Salão Profissional</span>
              <span className="mt-0.5 block text-[11px] text-[#8C6D32]">
                Sujeito à aprovação · CNPJ
              </span>
            </button>
          </div>

          {accountType === 'professional' && (
            <div className="mt-3 space-y-3 rounded-lg border border-[#E5D7BC] bg-[#FBF8F1] p-3.5">
              <p className="text-[11px] leading-relaxed text-[#7A5C24]">
                <strong>Aprovação necessária:</strong> novos cadastros de salão passam pela
                validação do administrador antes de liberar a tabela Salão Pro.
                {salonMinOrderQuantity > 1
                  ? ` Pedido mínimo para salão: ${salonMinOrderQuantity} unidades.`
                  : ''}
              </p>
              <div>
                <label
                  htmlFor="otp-salon-name"
                  className="block text-[11px] font-medium text-[#3F3F46]"
                >
                  Nome do salão ou razão social
                </label>
                <input
                  id="otp-salon-name"
                  type="text"
                  value={salonName}
                  onChange={(e) => setSalonName(e.target.value)}
                  placeholder="Ex: Studio Hair & Beleza"
                  className="mt-1 h-9 w-full rounded-md border border-[#D9D5CD] bg-white px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="otp-salon-cnpj"
                  className="block text-[11px] font-medium text-[#3F3F46]"
                >
                  {requireSalonCnpj
                    ? 'CNPJ do salão (obrigatório)'
                    : 'CNPJ do salão (opcional)'}
                </label>
                <input
                  id="otp-salon-cnpj"
                  type="text"
                  inputMode="numeric"
                  value={salonDocument}
                  onChange={(e) => {
                    setSalonDocument(maskCpfCnpj(e.target.value));
                    if (error) setError(null);
                  }}
                  placeholder="00.000.000/0001-00"
                  className="mt-1 h-9 w-full rounded-md border border-[#D9D5CD] bg-white px-3 font-mono text-xs text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-[#B91C1C]">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#111113] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-60"
        >
          {loading
            ? 'Enviando código...'
            : channel === 'whatsapp'
            ? 'Receber código no WhatsApp'
            : 'Receber código por SMS'}
          <ArrowRight className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2 text-xs text-[#71717A]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#8C6D32]" />
          <span>Sem senhas para lembrar · Verificação criptografada válida por 5 min.</span>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-[#8C6D32]">
            {challenge.channel === 'whatsapp' ? 'Enviado via WhatsApp' : 'Enviado via SMS'}
          </p>
          <button
            type="button"
            onClick={() => {
              setChallenge(null);
              setError(null);
            }}
            className="text-xs font-medium text-[#52525B] underline underline-offset-4 hover:text-[#111113]"
          >
            Alterar número
          </button>
        </div>
        <h3 className="mt-1 font-display text-2xl font-semibold text-[#111113]">
          Digite o código de 6 dígitos
        </h3>
        <p className="mt-1 text-sm text-[#52525B]">
          Enviamos para <span className="font-semibold text-[#111113] tabular-nums">+55 {challenge.maskedPhone}</span>.
        </p>
      </div>

      {/* Preview Delivery Helper when Meta/Twilio keys are not yet configured */}
      {challenge.deliveryMode === 'preview' && challenge.previewCode && (
        <div className="rounded-lg border border-[#D8C7A4] bg-[#FBF8F1] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#7A5C24]">
                Prévia de envio ({challenge.channel === 'whatsapp' ? 'WhatsApp' : 'SMS'})
              </p>
              <p className="mt-0.5 text-xs text-[#52525B]">
                Código gerado pelo servidor:{' '}
                <span className="font-mono text-sm font-bold tracking-widest text-[#111113] tabular-nums">
                  {challenge.previewCode}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={fillPreviewCode}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#111113] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#27272A] whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              Preencher e entrar
            </button>
          </div>
        </div>
      )}

      {/* 6-digit segmented OTP inputs */}
      <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(el) => {
              inputRefs.current[index] = el;
            }}
            type="text"
            inputMode="numeric"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={6}
            value={digit}
            aria-label={`Dígito ${index + 1} do código`}
            onChange={(e) => handleDigitChange(index, e.target.value)}
            onKeyDown={(e) => handleKeyDown(index, e)}
            onPaste={handlePaste}
            className="h-12 w-full rounded-lg border border-[#D9D5CD] bg-white text-center font-mono text-lg font-bold text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
          />
        ))}
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-[#B91C1C]">
          {error}
        </p>
      )}

      <button
        type="button"
        disabled={loading || digits.join('').length !== 6}
        onClick={() => void submitVerification(digits.join(''))}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#111113] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-50"
      >
        {loading ? 'Validando código...' : 'Confirmar acesso'}
      </button>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[#52525B]">
        <button
          type="button"
          disabled={cooldown > 0 || loading}
          onClick={() => void requestOtp(undefined, challenge.channel)}
          className="inline-flex items-center gap-1.5 font-medium text-[#111113] hover:underline disabled:text-[#A1A1AA] disabled:no-underline"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {cooldown > 0 ? `Reenviar em ${cooldown}s` : 'Reenviar código'}
        </button>

        <button
          type="button"
          disabled={cooldown > 0 || loading}
          onClick={() =>
            void requestOtp(
              undefined,
              challenge.channel === 'whatsapp' ? 'sms' : 'whatsapp'
            )
          }
          className="font-medium text-[#8C6D32] hover:underline disabled:opacity-50"
        >
          {challenge.channel === 'whatsapp'
            ? 'Enviar por SMS em vez disso'
            : 'Enviar por WhatsApp em vez disso'}
        </button>
      </div>
    </div>
  );
}
