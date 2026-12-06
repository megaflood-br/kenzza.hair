import { useMemo, useState } from 'react';
import { LifeBuoy, Search, Send } from 'lucide-react';
import type {
  SupportTicketCategory,
  SupportTicketRecord,
  SupportTicketStatus,
} from '../types/store';

interface AdminTicketsTabProps {
  adminToken: string;
  tickets: SupportTicketRecord[];
  onFlash: (msg: string) => void;
  onError: (msg: string) => void;
  onTicketsChanged: () => Promise<void>;
}

const CATEGORY_LABELS: Record<SupportTicketCategory, string> = {
  pedido_entrega: 'Pedido / Entrega',
  troca_devolucao: 'Troca / Devolução',
  produto_tecnico: 'Dúvida Técnica',
  cadastro_salao: 'Cadastro Salão Pro',
  pagamento: 'Pagamento',
  outro: 'Outro',
};

const STATUS_OPTIONS: Array<{ id: SupportTicketStatus; label: string; colorClass: string }> = [
  { id: 'open', label: 'Aberto', colorClass: 'text-[#B91C1C]' },
  { id: 'in_progress', label: 'Em atendimento', colorClass: 'text-[#8C6D32]' },
  { id: 'answered', label: 'Respondido', colorClass: 'text-[#15803D]' },
  { id: 'resolved', label: 'Resolvido', colorClass: 'text-[#71717A]' },
];

function formatDateTimeBr(iso?: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function AdminTicketsTab({
  adminToken,
  tickets,
  onFlash,
  onError,
  onTicketsChanged,
}: AdminTicketsTabProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicketStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(tickets[0]?.id || null);
  const [replyBody, setReplyBody] = useState('');
  const [replyStatus, setReplyStatus] = useState<SupportTicketStatus>('answered');
  const [saving, setSaving] = useState(false);

  const counts = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let answered = 0;
    let resolved = 0;
    for (const tk of tickets) {
      if (tk.status === 'open') open += 1;
      else if (tk.status === 'in_progress') inProgress += 1;
      else if (tk.status === 'answered') answered += 1;
      else resolved += 1;
    }
    return { total: tickets.length, open, inProgress, answered, resolved };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((tk) => {
      if (statusFilter !== 'all' && tk.status !== statusFilter) return false;
      if (!q) return true;
      return (
        tk.protocol.toLowerCase().includes(q) ||
        tk.subject.toLowerCase().includes(q) ||
        tk.customerName.toLowerCase().includes(q) ||
        tk.formattedPhone.toLowerCase().includes(q) ||
        (tk.orderNsu || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, search, statusFilter]);

  const activeTicket =
    filteredTickets.find((t) => t.id === selectedId) || filteredTickets[0] || null;

  async function handleStatusChange(ticketId: string, nextStatus: SupportTicketStatus) {
    setSaving(true);
    try {
      const resp = await fetch(`/api/admin/tickets/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        onError(data.error || 'Não foi possível atualizar o status.');
        return;
      }
      await onTicketsChanged();
      onFlash('Status do chamado atualizado.');
    } catch {
      onError('Falha de conexão ao atualizar status.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendReply(ticket: SupportTicketRecord) {
    if (!replyBody.trim()) return;
    setSaving(true);
    try {
      const resp = await fetch(`/api/admin/tickets/${encodeURIComponent(ticket.id)}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          body: replyBody.trim(),
          status: replyStatus,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        onError(data.error || 'Não foi possível enviar a resposta.');
        return;
      }
      setReplyBody('');
      await onTicketsChanged();
      onFlash(`Resposta enviada no chamado ${ticket.protocol}.`);
    } catch {
      onError('Falha de conexão ao enviar resposta.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-[#111113]">
          Central de chamados dos clientes
        </h1>
        <p className="mt-0.5 text-xs text-[#71717A]">
          Responda solicitações sobre pedidos, entregas, trocas, cadastro de salão e dúvidas técnicas diretamente para a conta do cliente.
        </p>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Total de chamados</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#111113] tabular-nums">
            {counts.total}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Aguardando resposta</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#B91C1C] tabular-nums">
            {counts.open}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Em atendimento</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#8C6D32] tabular-nums">
            {counts.inProgress}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Respondidos / Resolvidos</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
            {counts.answered + counts.resolved}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A1A1AA]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar protocolo, cliente, telefone ou pedido..."
            className="h-9 w-full rounded-lg border border-[#D9D5CD] bg-white pl-9 pr-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
          />
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[#E6E3DD] bg-white p-1">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
              statusFilter === 'all'
                ? 'bg-[#111113] text-white'
                : 'text-[#52525B] hover:bg-[#F2F0EC]'
            }`}
          >
            Todos
          </button>
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                statusFilter === opt.id
                  ? 'bg-[#111113] text-white'
                  : 'text-[#52525B] hover:bg-[#F2F0EC]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Master-Detail Split */}
      {filteredTickets.length === 0 ? (
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-12 text-center">
          <LifeBuoy className="mx-auto h-9 w-9 text-[#C9C4BA]" strokeWidth={1.5} />
          <p className="mt-3 text-sm font-semibold text-[#111113]">
            Nenhum chamado encontrado
          </p>
          <p className="mt-1 text-xs text-[#71717A]">
            Quando clientes abrirem solicitações na área "Minha Conta", elas aparecerão aqui para atendimento.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left Ticket List */}
          <div className="divide-y divide-[#F2F0EC] overflow-hidden rounded-xl border border-[#E6E3DD] bg-white xl:col-span-5">
            {filteredTickets.map((tk) => {
              const isSelected = activeTicket?.id === tk.id;
              const statusMeta =
                STATUS_OPTIONS.find((s) => s.id === tk.status) || STATUS_OPTIONS[0];
              return (
                <button
                  key={tk.id}
                  type="button"
                  onClick={() => setSelectedId(tk.id)}
                  className={`block w-full p-4 text-left transition-colors ${
                    isSelected ? 'bg-[#FAF9F7]' : 'bg-white hover:bg-[#FAF9F7]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono font-bold text-[#111113] tabular-nums">
                      {tk.protocol}
                    </span>
                    <span className={`font-semibold ${statusMeta.colorClass}`}>
                      {statusMeta.label}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-sm font-semibold text-[#111113]">
                    {tk.subject}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#71717A]">
                    {tk.customerName} · +55 {tk.formattedPhone}
                  </p>
                  <p className="mt-1 text-[11px] text-[#A1A1AA] tabular-nums">
                    {CATEGORY_LABELS[tk.category]}
                    {tk.orderNsu ? ` · ${tk.orderNsu}` : ''} · {formatDateTimeBr(tk.updatedAt)}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Right Conversation Thread */}
          {activeTicket && (
            <div className="flex flex-col rounded-xl border border-[#E6E3DD] bg-white xl:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E3DD] p-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#71717A]">
                    <span className="font-mono font-bold text-[#111113] tabular-nums">
                      {activeTicket.protocol}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{CATEGORY_LABELS[activeTicket.category]}</span>
                    {activeTicket.orderNsu && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#8C6D32]">
                          Pedido {activeTicket.orderNsu}
                        </span>
                      </>
                    )}
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-[#111113]">
                    {activeTicket.subject}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#71717A] tabular-nums">
                    {activeTicket.customerName} · +55 {activeTicket.formattedPhone}
                    {activeTicket.customerEmail ? ` · ${activeTicket.customerEmail}` : ''}
                  </p>
                </div>

                <div>
                  <label htmlFor="adm-tk-status" className="sr-only">
                    Status do chamado
                  </label>
                  <select
                    id="adm-tk-status"
                    disabled={saving}
                    value={activeTicket.status}
                    onChange={(e) =>
                      void handleStatusChange(
                        activeTicket.id,
                        e.target.value as SupportTicketStatus
                      )
                    }
                    className="h-9 rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs font-semibold text-[#111113] focus:border-[#111113] focus:outline-none"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="max-h-[360px] flex-1 space-y-3 overflow-y-auto p-5">
                {activeTicket.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl border p-4 text-xs ${
                      msg.sender === 'admin'
                        ? 'border-[#E6E3DD] bg-[#FAF9F7]'
                        : 'border-[#E6E3DD] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`font-semibold ${
                          msg.sender === 'admin' ? 'text-[#8C6D32]' : 'text-[#111113]'
                        }`}
                      >
                        {msg.senderName}
                      </span>
                      <span className="text-[#A1A1AA] tabular-nums">
                        {formatDateTimeBr(msg.createdAt)}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap leading-relaxed text-[#3F3F46]">
                      {msg.body}
                    </p>
                  </div>
                ))}
              </div>

              <div className="border-t border-[#E6E3DD] p-5">
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Escreva a resposta da equipe K'enzza para o cliente..."
                  className="w-full rounded-lg border border-[#D9D5CD] p-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-[#52525B]">
                    <span>Após responder, marcar como:</span>
                    <select
                      value={replyStatus}
                      onChange={(e) =>
                        setReplyStatus(e.target.value as SupportTicketStatus)
                      }
                      className="h-8 rounded-md border border-[#D9D5CD] bg-white px-2.5 text-xs font-medium text-[#111113]"
                    >
                      <option value="answered">Respondido</option>
                      <option value="in_progress">Em atendimento</option>
                      <option value="resolved">Resolvido</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={saving || !replyBody.trim()}
                    onClick={() => void handleSendReply(activeTicket)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111113] px-4 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="h-3.5 w-3.5 text-[#C9A96E]" />
                    {saving ? 'Enviando...' : 'Enviar resposta'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
