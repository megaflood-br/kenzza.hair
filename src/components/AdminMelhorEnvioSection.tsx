import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  RefreshCw,
  Truck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { formatBRL } from '../data/catalog';
import {
  maskBrPhone,
  maskCep,
  maskCpfCnpj,
  type MelhorEnvioConfig,
} from '../types/store';

interface AdminMelhorEnvioSectionProps {
  adminToken: string;
  config: MelhorEnvioConfig;
  tokenInEnv: boolean;
  onChange: (next: MelhorEnvioConfig) => void;
}

interface MelhorEnvioLiveStatus {
  loading: boolean;
  connected: boolean;
  sandbox: boolean;
  accountName?: string;
  accountEmail?: string;
  balanceCents?: number;
  error?: string;
}

const SERVICE_PRESETS = [
  { id: '1', label: 'Correios PAC' },
  { id: '2', label: 'Correios SEDEX' },
  { id: '17', label: 'Correios Mini Envios' },
  { id: '3', label: 'Jadlog .Package' },
  { id: '4', label: 'Jadlog .Com' },
  { id: '27', label: 'Jadlog .Package Centralizado' },
  { id: '31', label: 'Loggi Express' },
];

export function AdminMelhorEnvioSection({
  adminToken,
  config,
  tokenInEnv,
  onChange,
}: AdminMelhorEnvioSectionProps) {
  const [liveStatus, setLiveStatus] = useState<MelhorEnvioLiveStatus>({
    loading: false,
    connected: false,
    sandbox: config.sandbox,
  });

  async function checkStatus() {
    setLiveStatus((prev) => ({ ...prev, loading: true }));
    try {
      const resp = await fetch('/api/admin/melhor-envio/status', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await resp.json();
      setLiveStatus({
        loading: false,
        connected: Boolean(data.connected),
        sandbox: Boolean(data.sandbox),
        accountName: data.accountName,
        accountEmail: data.accountEmail,
        balanceCents: typeof data.balanceCents === 'number' ? data.balanceCents : undefined,
        error: data.error,
      });
    } catch {
      setLiveStatus({
        loading: false,
        connected: false,
        sandbox: config.sandbox,
        error: 'Não foi possível consultar o status do Melhor Envio.',
      });
    }
  }

  useEffect(() => {
    void checkStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminToken]);

  const activeServiceIds = new Set(
    config.enabledServices
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  function toggleService(serviceId: string) {
    const nextSet = new Set(activeServiceIds);
    if (nextSet.has(serviceId)) {
      nextSet.delete(serviceId);
    } else {
      nextSet.add(serviceId);
    }
    onChange({
      ...config,
      enabledServices: Array.from(nextSet).join(','),
    });
  }

  function updateField<K extends keyof MelhorEnvioConfig>(
    key: K,
    value: MelhorEnvioConfig[K]
  ) {
    onChange({ ...config, [key]: value });
  }

  return (
    <div className="space-y-5 border-t border-[#F2F0EC] pt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111113]">
            <Truck className="h-4 w-4 text-[#8C6D32]" />
            <span>Melhor Envio (Cálculo Real de Fretes & Emissão de Etiquetas)</span>
          </div>
          <p className="mt-0.5 text-xs text-[#71717A]">
            Cotação automática com base no peso e medidas de cada produto e geração direta de etiquetas PDF na aba Pedidos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => updateField('enabled', !config.enabled)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              config.enabled
                ? 'border-[#111113] bg-[#111113] text-white'
                : 'border-[#D9D5CD] bg-white text-[#52525B]'
            }`}
          >
            {config.enabled ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-[#C9A96E]" /> Cotação ativa
              </>
            ) : (
              <>
                <XCircle className="h-3.5 w-3.5" /> Desativado
              </>
            )}
          </button>

          <button
            type="button"
            disabled={liveStatus.loading}
            onClick={() => void checkStatus()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs font-semibold text-[#111113] hover:border-[#111113] disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${liveStatus.loading ? 'animate-spin' : ''}`} />
            Testar conexão
          </button>
        </div>
      </div>

      {/* Live Melhor Envio Account & Balance Status Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
          liveStatus.connected
            ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
            : 'border-[#E6E3DD] bg-[#FAF9F7] text-[#52525B]'
        }`}
      >
        <div className="space-y-0.5">
          {liveStatus.connected ? (
            <>
              <p className="font-semibold text-[#15803D]">
                Conectado ao Melhor Envio ({liveStatus.sandbox ? 'Sandbox' : 'Produção'}) ·{' '}
                {liveStatus.accountName || liveStatus.accountEmail}
              </p>
              <p className="text-[11px] text-[#166534]">
                Token carregado com segurança do arquivo .env (MELHOR_ENVIO_TOKEN).
              </p>
            </>
          ) : (
            <>
              <p className="font-semibold text-[#111113]">
                {tokenInEnv
                  ? 'Aguardando validação do Melhor Envio'
                  : 'MELHOR_ENVIO_TOKEN ainda não definido no .env'}
              </p>
              <p className="text-[11px] text-[#71717A]">
                {liveStatus.error ||
                  'Adicione MELHOR_ENVIO_TOKEN="seu_token" no .env do servidor e reinicie o PM2.'}
              </p>
            </>
          )}
        </div>

        {liveStatus.connected && typeof liveStatus.balanceCents === 'number' && (
          <div className="flex items-center gap-2 rounded-md bg-white px-3 py-1.5 border border-[#BBF7D0]">
            <Wallet className="h-3.5 w-3.5 text-[#15803D]" />
            <span className="text-[11px] text-[#52525B]">Saldo Carteira:</span>
            <span className="font-mono text-xs font-bold text-[#111113] tabular-nums">
              {formatBRL(liveStatus.balanceCents)}
            </span>
          </div>
        )}
      </div>

      {/* Environment & Quote Preferences */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div>
          <label className="block text-xs font-medium text-[#3F3F46]">
            Ambiente Melhor Envio
          </label>
          <select
            value={config.sandbox ? 'sandbox' : 'production'}
            onChange={(e) => updateField('sandbox', e.target.value === 'sandbox')}
            className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 py-2 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
          >
            <option value="sandbox">Sandbox (Testes)</option>
            <option value="production">Produção (Etiquetas reais)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#3F3F46]">
            CEP de Origem (Expedição)
          </label>
          <input
            type="text"
            inputMode="numeric"
            placeholder="01310-100"
            value={maskCep(config.fromCep)}
            onChange={(e) =>
              updateField('fromCep', e.target.value.replace(/\D/g, '').slice(0, 8))
            }
            className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs tabular-nums focus:border-[#111113] focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#3F3F46]">
            Prazo extra (dias úteis)
          </label>
          <input
            type="number"
            min={0}
            max={30}
            value={config.extraDays}
            onChange={(e) => updateField('extraDays', Number(e.target.value) || 0)}
            className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs tabular-nums focus:border-[#111113] focus:outline-none"
          />
        </div>

        <div className="flex items-end">
          <label className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] px-3 text-xs font-medium text-[#111113]">
            <input
              type="checkbox"
              checked={config.insuranceEnabled}
              onChange={(e) => updateField('insuranceEnabled', e.target.checked)}
              className="h-4 w-4 accent-[#111113]"
            />
            Seguro / Valor declarado
          </label>
        </div>
      </div>

      {/* Transportadoras / Serviços habilitados */}
      <div>
        <span className="block text-xs font-medium text-[#3F3F46]">
          Transportadoras e modalidades exibidas no checkout (deixe todas desmarcadas para listar todas disponíveis)
        </span>
        <div className="mt-2 flex flex-wrap gap-2">
          {SERVICE_PRESETS.map((svc) => {
            const active = activeServiceIds.has(svc.id);
            return (
              <button
                key={svc.id}
                type="button"
                onClick={() => toggleService(svc.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#111113] bg-[#111113] text-white'
                    : 'border-[#D9D5CD] bg-white text-[#52525B] hover:border-[#111113]'
                }`}
              >
                {svc.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sender Data (Required for Label Generation) */}
      <div className="space-y-3 border-t border-[#F2F0EC] pt-4">
        <div>
          <h4 className="text-xs font-semibold text-[#111113]">
            Dados do Remetente (para geração de etiquetas e Declaração de Conteúdo)
          </h4>
          <p className="text-[11px] text-[#71717A]">
            Preencha o endereço de postagem e CNPJ/CPF da sua loja ou distribuidora.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">
              Razão Social / Nome Remetente
            </label>
            <input
              type="text"
              value={config.senderName}
              onChange={(e) => updateField('senderName', e.target.value)}
              placeholder="K'enzza Hair Professional Ltda"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs focus:border-[#111113] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">
              CNPJ ou CPF do Remetente
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={maskCpfCnpj(config.senderDocument)}
              onChange={(e) =>
                updateField('senderDocument', e.target.value.replace(/\D/g, '').slice(0, 14))
              }
              placeholder="00.000.000/0001-00"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs tabular-nums focus:border-[#111113] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">
              Inscrição Estadual (opcional)
            </label>
            <input
              type="text"
              value={config.senderStateRegister}
              onChange={(e) => updateField('senderStateRegister', e.target.value)}
              placeholder="Isento ou número IE"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs focus:border-[#111113] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">
              Telefone / WhatsApp Remetente
            </label>
            <input
              type="tel"
              inputMode="numeric"
              value={maskBrPhone(config.senderPhone)}
              onChange={(e) =>
                updateField('senderPhone', e.target.value.replace(/\D/g, '').slice(0, 11))
              }
              placeholder="(11) 99999-9999"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 font-mono text-xs tabular-nums focus:border-[#111113] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">
              E-mail Remetente
            </label>
            <input
              type="email"
              value={config.senderEmail}
              onChange={(e) => updateField('senderEmail', e.target.value)}
              placeholder="logistica@kenzza.hair"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs focus:border-[#111113] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">
              E-mail Técnico (User-Agent API)
            </label>
            <input
              type="email"
              value={config.contactEmail}
              onChange={(e) => updateField('contactEmail', e.target.value)}
              placeholder="contato@kenzza.hair"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs focus:border-[#111113] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-[#3F3F46]">
              Rua / Avenida (Origem)
            </label>
            <input
              type="text"
              value={config.senderAddress}
              onChange={(e) => updateField('senderAddress', e.target.value)}
              placeholder="Av. Paulista"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs focus:border-[#111113] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">Número</label>
            <input
              type="text"
              value={config.senderNumber}
              onChange={(e) => updateField('senderNumber', e.target.value)}
              placeholder="1000"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs focus:border-[#111113] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">Bairro</label>
            <input
              type="text"
              value={config.senderNeighborhood}
              onChange={(e) => updateField('senderNeighborhood', e.target.value)}
              placeholder="Bela Vista"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs focus:border-[#111113] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">Cidade</label>
            <input
              type="text"
              value={config.senderCity}
              onChange={(e) => updateField('senderCity', e.target.value)}
              placeholder="São Paulo"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-xs focus:border-[#111113] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#3F3F46]">UF</label>
            <input
              type="text"
              maxLength={2}
              value={config.senderState}
              onChange={(e) => updateField('senderState', e.target.value.toUpperCase())}
              placeholder="SP"
              className="mt-1 w-full rounded-lg border border-[#D9D5CD] px-3 py-2 text-center font-mono text-xs uppercase focus:border-[#111113] focus:outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
