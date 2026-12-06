import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  LifeBuoy,
  LogOut,
  MapPin,
  Package,
  Plus,
  Search,
  Send,
  Truck,
  User,
  X,
} from 'lucide-react';
import { formatBRL } from '../data/catalog';
import {
  maskCep,
  maskCpfCnpj,
  type OrderRecord,
  type StoreSettings,
  type SupportTicketCategory,
  type SupportTicketRecord,
  type SupportTicketStatus,
  type UserProfile,
} from '../types/store';

export type CustomerAccountTab = 'profile' | 'address' | 'orders' | 'support';

interface CustomerAccountModalProps {
  open: boolean;
  initialTab: CustomerAccountTab;
  authToken: string | null;
  user: UserProfile | null;
  settings?: StoreSettings;
  orders: OrderRecord[];
  ordersLoading: boolean;
  onClose: () => void;
  onRequestLogin: () => void;
  onUserUpdated: (nextUser: UserProfile) => void;
  onRefreshOrders: () => void;
  onSignOut: () => void;
}

const BR_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const TICKET_CATEGORIES: Array<{ id: SupportTicketCategory; label: string }> = [
  { id: 'pedido_entrega', label: 'Pedido ou Entrega' },
  { id: 'troca_devolucao', label: 'Troca ou Devolução' },
  { id: 'produto_tecnico', label: 'Dúvida Técnica de Produto' },
  { id: 'cadastro_salao', label: 'Cadastro Salão Profissional' },
  { id: 'pagamento', label: 'Pagamento InfinitePay' },
  { id: 'outro', label: 'Outro Assunto' },
];

function getTicketStatusLabel(status: SupportTicketStatus): { label: string; colorClass: string } {
  switch (status) {
    case 'in_progress':
      return { label: 'Em atendimento', colorClass: 'text-[#8C6D32]' };
    case 'answered':
      return { label: 'Respondido pela K\'enzza', colorClass: 'text-[#15803D]' };
    case 'resolved':
      return { label: 'Resolvido', colorClass: 'text-[#71717A]' };
    default:
      return { label: 'Aberto', colorClass: 'text-[#111113]' };
  }
}

function getCategoryLabel(cat: SupportTicketCategory): string {
  return TICKET_CATEGORIES.find((c) => c.id === cat)?.label || 'Atendimento';
}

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

export function CustomerAccountModal({
  open,
  initialTab,
  authToken,
  user,
  settings,
  orders,
  ordersLoading,
  onClose,
  onRequestLogin,
  onUserUpdated,
  onRefreshOrders,
  onSignOut,
}: CustomerAccountModalProps) {
  const [activeTab, setActiveTab] = useState<CustomerAccountTab>(initialTab);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Profile form state
  const [name, setName] = useState('');
  const [salonName, setSalonName] = useState('');
  const [email, setEmail] = useState('');
  const [documentInput, setDocumentInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [requestingSalon, setRequestingSalon] = useState(false);

  // Address form state
  const [cep, setCep] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [stateUf, setStateUf] = useState('SP');
  const [lookingUpCep, setLookingUpCep] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);

  // Support tickets state
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [showNewTicketForm, setShowNewTicketForm] = useState(false);
  const [ticketCategory, setTicketCategory] = useState<SupportTicketCategory>('pedido_entrega');
  const [ticketOrderNsu, setTicketOrderNsu] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setNotice(null);
      setError(null);
    }
  }, [open, initialTab]);

  // Sync user data into profile & address forms
  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setSalonName(user.salonName || '');
    setEmail(user.email || '');
    setDocumentInput(user.document ? maskCpfCnpj(user.document) : '');

    const addr = user.savedAddress;
    setCep(addr?.cep ? maskCep(addr.cep) : '');
    setStreet(addr?.street || '');
    setNumber(addr?.number || '');
    setComplement(addr?.complement || '');
    setNeighborhood(addr?.neighborhood || '');
    setCity(addr?.city || '');
    setStateUf(addr?.state || 'SP');
  }, [user]);

  const loadTickets = useCallback(async () => {
    if (!authToken) return;
    setTicketsLoading(true);
    try {
      const resp = await fetch('/api/tickets', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (resp.ok) {
        const data = await resp.json();
        const list: SupportTicketRecord[] = Array.isArray(data.tickets) ? data.tickets : [];
        setTickets(list);
      }
    } finally {
      setTicketsLoading(false);
    }
  }, [authToken]);

  const onRefreshOrdersRef = useRef(onRefreshOrders);
  onRefreshOrdersRef.current = onRefreshOrders;

  useEffect(() => {
    if (open && authToken) {
      void loadTickets();
    }
  }, [open, authToken, loadTickets]);

  useEffect(() => {
    if (open && authToken && activeTab === 'orders') {
      onRefreshOrdersRef.current();
    }
  }, [open, authToken, activeTab]);

  function flashNotice(msg: string) {
    setError(null);
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setError(null);
    setSavingProfile(true);
    try {
      const resp = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          salonName: salonName.trim(),
          email: email.trim(),
          document: documentInput.replace(/\D/g, ''),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Não foi possível atualizar seu cadastro.');
        return;
      }
      if (data.user) {
        onUserUpdated(data.user);
      }
      flashNotice('Dados cadastrais atualizados com sucesso.');
    } catch {
      setError('Falha de conexão ao salvar seus dados.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleRequestSalonApproval() {
    if (!authToken) return;
    const cleanedSalon = salonName.trim();
    const cleanedName = name.trim();
    const docDigits = documentInput.replace(/\D/g, '');
    const requireCnpj = Boolean(settings?.requireSalonCnpj);

    if ((cleanedSalon || cleanedName).length < 2) {
      setError('Informe o nome do seu salão ou razão social antes de enviar para aprovação.');
      return;
    }
    if (requireCnpj && docDigits.length !== 14) {
      setError('O CNPJ com 14 dígitos é obrigatório para solicitar o cadastro Salão Pro.');
      return;
    }
    if (docDigits.length > 0 && docDigits.length !== 11 && docDigits.length !== 14) {
      setError('Informe um CNPJ (14 dígitos) ou CPF (11 dígitos) válido.');
      return;
    }

    setError(null);
    setRequestingSalon(true);
    try {
      const resp = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name: cleanedName,
          salonName: cleanedSalon,
          email: email.trim(),
          document: docDigits,
          requestSalonApproval: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Não foi possível enviar sua solicitação de salão.');
        return;
      }
      if (data.user) {
        onUserUpdated(data.user);
      }
      flashNotice(
        'Solicitação Salão Pro enviada! Assim que o administrador aprovar, os preços exclusivos serão liberados.'
      );
    } catch {
      setError('Falha de conexão ao enviar sua solicitação.');
    } finally {
      setRequestingSalon(false);
    }
  }

  async function handleLookupCep(rawValue?: string) {
    const digits = (rawValue ?? cep).replace(/\D/g, '');
    if (digits.length !== 8) {
      setError('Digite um CEP válido com 8 números.');
      return;
    }
    setError(null);
    setLookingUpCep(true);
    try {
      const resp = await fetch(`/api/cep/${digits}`);
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'CEP não encontrado.');
        return;
      }
      if (data.street) setStreet(data.street);
      if (data.neighborhood) setNeighborhood(data.neighborhood);
      if (data.city) setCity(data.city);
      if (data.state) setStateUf(data.state);
    } catch {
      setError('Não foi possível consultar o CEP no momento.');
    } finally {
      setLookingUpCep(false);
    }
  }

  async function handleSaveAddress(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    const cepDigits = cep.replace(/\D/g, '');
    if (cepDigits.length !== 8 || !street.trim() || !number.trim()) {
      setError('Preencha CEP (8 dígitos), rua e número para salvar o endereço.');
      return;
    }
    setError(null);
    setSavingAddress(true);
    try {
      const resp = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          savedAddress: {
            cep: cepDigits,
            street: street.trim(),
            number: number.trim(),
            complement: complement.trim(),
            neighborhood: neighborhood.trim(),
            city: city.trim(),
            state: stateUf.trim().toUpperCase(),
          },
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Não foi possível salvar o endereço.');
        return;
      }
      if (data.user) {
        onUserUpdated(data.user);
      }
      flashNotice('Endereço salvo. Ele será preenchido automaticamente no próximo checkout.');
    } catch {
      setError('Falha de conexão ao salvar o endereço.');
    } finally {
      setSavingAddress(false);
    }
  }

  function handleOpenTicketForOrder(orderNsu: string) {
    setTicketCategory('pedido_entrega');
    setTicketOrderNsu(orderNsu);
    setTicketSubject(`Suporte sobre o pedido ${orderNsu}`);
    setTicketMessage('');
    setShowNewTicketForm(true);
    setSelectedTicketId(null);
    setActiveTab('support');
  }

  async function handleCreateTicket(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setError(null);
    setCreatingTicket(true);
    try {
      const resp = await fetch('/api/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          category: ticketCategory,
          orderNsu: ticketOrderNsu || undefined,
          subject: ticketSubject.trim(),
          message: ticketMessage.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Não foi possível abrir o chamado.');
        return;
      }
      const created: SupportTicketRecord = data.ticket;
      setTickets((prev) => [created, ...prev]);
      setTicketSubject('');
      setTicketMessage('');
      setTicketOrderNsu('');
      setShowNewTicketForm(false);
      setSelectedTicketId(created.id);
      flashNotice(`Chamado ${created.protocol} aberto com sucesso.`);
    } catch {
      setError('Falha de conexão ao abrir chamado.');
    } finally {
      setCreatingTicket(false);
    }
  }

  async function handleSendCustomerReply(ticketId: string) {
    if (!authToken || !replyDraft.trim()) return;
    setError(null);
    setSendingReply(true);
    try {
      const resp = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ body: replyDraft.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Não foi possível enviar a mensagem.');
        return;
      }
      const updated: SupportTicketRecord = data.ticket;
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setReplyDraft('');
      flashNotice('Mensagem enviada para a equipe K\'enzza.');
    } catch {
      setError('Falha de conexão ao enviar mensagem.');
    } finally {
      setSendingReply(false);
    }
  }

  if (!open) return null;

  const tabs: Array<{ id: CustomerAccountTab; label: string; icon: typeof User; count?: number }> = [
    { id: 'profile', label: 'Dados Cadastrais', icon: User },
    { id: 'address', label: 'Endereço', icon: MapPin },
    { id: 'orders', label: 'Meus Pedidos', icon: Package, count: orders.length },
    { id: 'support', label: 'Chamados', icon: LifeBuoy, count: tickets.length },
  ];

  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) || null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Minha Conta K'enzza"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-[#FAF9F7] shadow-2xl md:h-[min(86vh,720px)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-[#E6E3DD] bg-white px-5 py-4 sm:px-7">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#111113]">
              Minha Conta
            </h2>
            {user && (
              <p className="mt-0.5 text-xs text-[#71717A] tabular-nums">
                {user.name ? `${user.name} · ` : ''}+55 {user.formattedPhone} ·{' '}
                <span className="font-medium text-[#8C6D32]">
                  {user.accountType === 'professional' && user.salonStatus === 'approved'
                    ? 'Salão Pro Aprovado'
                    : user.salonStatus === 'pending'
                    ? 'Salão Pro em Análise'
                    : 'Consumidor Final'}
                </span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Minha Conta"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#52525B] transition-colors hover:bg-[#F2F0EC] hover:text-[#111113]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!user ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
            <User className="h-11 w-11 text-[#C9C4BA]" strokeWidth={1.5} />
            <h3 className="mt-4 font-display text-2xl font-semibold text-[#111113]">
              Acesse sua conta sem senha
            </h3>
            <p className="mt-2 max-w-sm text-sm text-[#71717A]">
              Entre com seu celular via WhatsApp ou SMS para atualizar cadastro e endereço, consultar pedidos com rastreio e abrir chamados com a K'enzza.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestLogin();
              }}
              className="mt-6 rounded-lg bg-[#111113] px-6 py-3 text-xs font-semibold text-white transition-colors hover:bg-[#27272A]"
            >
              Entrar via WhatsApp / SMS
            </button>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            {/* Desktop Left Sidebar */}
            <aside className="hidden w-56 shrink-0 flex-col justify-between border-r border-[#E6E3DD] bg-white p-3 md:flex">
              <nav className="space-y-1" aria-label="Menu da conta">
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(tab.id);
                        setError(null);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-[#111113] text-white'
                          : 'text-[#52525B] hover:bg-[#F2F0EC] hover:text-[#111113]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        {tab.label}
                      </span>
                      {typeof tab.count === 'number' && tab.count > 0 && (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            isActive ? 'text-[#C9A96E]' : 'text-[#71717A]'
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSignOut();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2]"
              >
                <LogOut className="h-4 w-4" />
                Sair da conta
              </button>
            </aside>

            {/* Mobile Horizontal Tabs */}
            <div className="flex gap-1 overflow-x-auto border-b border-[#E6E3DD] bg-white px-4 py-2 md:hidden">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setError(null);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'bg-[#111113] text-white'
                      : 'text-[#52525B] hover:bg-[#F2F0EC]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Main Content Panel */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-7">
              {notice && (
                <div
                  role="status"
                  className="mb-5 flex items-center gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-xs font-medium text-[#15803D]"
                >
                  <Check className="h-4 w-4 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mb-5 flex items-center justify-between gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-medium text-[#B91C1C]"
                >
                  <span>{error}</span>
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    className="text-xs underline"
                  >
                    Fechar
                  </button>
                </div>
              )}

              {/* TAB 1: PROFILE */}
              {activeTab === 'profile' && (
                <form
                  onSubmit={(e) => void handleSaveProfile(e)}
                  className="space-y-6 rounded-xl border border-[#E6E3DD] bg-white p-6"
                >
                  <div className="border-b border-[#F2F0EC] pb-4">
                    <h3 className="text-base font-semibold text-[#111113]">
                      Dados cadastrais e perfil comercial
                    </h3>
                    <p className="mt-0.5 text-xs text-[#71717A]">
                      Mantenha seus dados atualizados para agilizar emissão fiscal e entregas.
                    </p>
                  </div>

                  {/* Salon Pro Approval Status Card */}
                  {(() => {
                    const isSalonApproved =
                      user.accountType === 'professional' && user.salonStatus === 'approved';
                    const isSalonPending = user.salonStatus === 'pending' && !isSalonApproved;
                    const isSalonRejected = user.salonStatus === 'rejected' && !isSalonApproved;
                    const salonMinQty = settings?.salonMinOrderQuantity ?? 6;
                    const requireCnpj = Boolean(settings?.requireSalonCnpj);

                    return (
                      <div
                        className={`rounded-xl border p-4 text-xs ${
                          isSalonApproved
                            ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
                            : isSalonPending
                            ? 'border-[#E5C98B] bg-[#FFFBEB] text-[#7A5C24]'
                            : isSalonRejected
                            ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                            : 'border-[#E6E3DD] bg-[#FAF9F7] text-[#3F3F46]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold">
                            {isSalonApproved
                              ? 'Cadastro Salão Pro Aprovado'
                              : isSalonPending
                              ? 'Solicitação Salão Pro em Análise'
                              : isSalonRejected
                              ? 'Solicitação Salão Pro Recusada'
                              : 'Perfil Consumidor Final · Quer comprar como Salão Pro?'}
                          </p>
                          <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider">
                            {isSalonApproved
                              ? 'Tabela Exclusiva Ativa'
                              : isSalonPending
                              ? 'Aguardando Admin'
                              : isSalonRejected
                              ? 'Revisar Dados'
                              : 'Varejo'}
                          </span>
                        </div>
                        <p className="mt-1.5 leading-relaxed opacity-90">
                          {isSalonApproved
                            ? `Sua conta está aprovada para comprar na Tabela Salão Pro.${
                                salonMinQty > 1
                                  ? ` Pedido mínimo para salão: ${salonMinQty} unidades por compra.`
                                  : ''
                              }`
                            : isSalonPending
                            ? 'Seu cadastro foi enviado e aguarda aprovação do administrador para liberar os preços exclusivos de salão. Você já pode comprar normalmente na tabela consumidor enquanto aguarda.'
                            : isSalonRejected
                            ? 'Sua solicitação anterior não foi aprovada. Revise o nome do salão e o CNPJ abaixo para reenviar para análise.'
                            : `Preencha o nome do salão e ${
                                requireCnpj
                                  ? 'seu CNPJ (obrigatório)'
                                  : 'seu CNPJ (opcional) ou CPF'
                              } abaixo e clique em "Solicitar cadastro Salão Pro" para análise do administrador.${
                                salonMinQty > 1
                                  ? ` Pedido mínimo para salão: ${salonMinQty} unidades.`
                                  : ''
                              }`}
                        </p>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="acc-name" className="block text-xs font-medium text-[#3F3F46]">
                        Nome completo
                      </label>
                      <input
                        id="acc-name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Seu nome completo"
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="acc-salon" className="block text-xs font-medium text-[#3F3F46]">
                        Nome do salão / razão social
                      </label>
                      <input
                        id="acc-salon"
                        type="text"
                        value={salonName}
                        onChange={(e) => setSalonName(e.target.value)}
                        placeholder="Ex: Studio Hair & Beleza"
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="acc-email" className="block text-xs font-medium text-[#3F3F46]">
                        E-mail
                      </label>
                      <input
                        id="acc-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="contato@seusite.com.br"
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="acc-doc" className="block text-xs font-medium text-[#3F3F46]">
                        {settings?.requireSalonCnpj
                          ? 'CNPJ (obrigatório p/ Salão) ou CPF'
                          : 'CNPJ (opcional p/ Salão) ou CPF'}
                      </label>
                      <input
                        id="acc-doc"
                        type="text"
                        inputMode="numeric"
                        value={documentInput}
                        onChange={(e) => setDocumentInput(maskCpfCnpj(e.target.value))}
                        placeholder="00.000.000/0001-00 ou 000.000.000-00"
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 font-mono text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F2F0EC] pt-4">
                    <p className="text-xs text-[#71717A] tabular-nums">
                      Celular verificado: <strong className="text-[#111113]">+55 {user.formattedPhone}</strong>
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {!(user.accountType === 'professional' && user.salonStatus === 'approved') && (
                        <button
                          type="button"
                          disabled={requestingSalon || savingProfile}
                          onClick={() => void handleRequestSalonApproval()}
                          className="inline-flex h-10 items-center justify-center rounded-lg border border-[#8C6D32] bg-[#B8965A]/15 px-4 text-xs font-semibold text-[#7A5C24] transition-colors hover:bg-[#B8965A]/25 disabled:opacity-60 whitespace-nowrap"
                        >
                          {requestingSalon
                            ? 'Enviando...'
                            : user.salonStatus === 'pending'
                            ? 'Atualizar solicitação Salão'
                            : 'Solicitar cadastro Salão Pro'}
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={savingProfile || requestingSalon}
                        className="inline-flex h-10 items-center justify-center rounded-lg bg-[#111113] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-60 whitespace-nowrap"
                      >
                        {savingProfile ? 'Salvando...' : 'Salvar dados cadastrais'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* TAB 2: ADDRESS */}
              {activeTab === 'address' && (
                <form
                  onSubmit={(e) => void handleSaveAddress(e)}
                  className="space-y-5 rounded-xl border border-[#E6E3DD] bg-white p-6"
                >
                  <div className="border-b border-[#F2F0EC] pb-4">
                    <h3 className="text-base font-semibold text-[#111113]">
                      Endereço de entrega principal
                    </h3>
                    <p className="mt-0.5 text-xs text-[#71717A]">
                      Salvo com segurança na sua conta para cálculo automático de frete e checkout em 1 clique.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <label htmlFor="addr-cep" className="block text-xs font-medium text-[#3F3F46]">
                        CEP
                      </label>
                      <div className="mt-1.5 flex gap-2">
                        <input
                          id="addr-cep"
                          type="text"
                          inputMode="numeric"
                          value={cep}
                          onChange={(e) => {
                            const masked = maskCep(e.target.value);
                            setCep(masked);
                            if (masked.replace(/\D/g, '').length === 8) {
                              void handleLookupCep(masked);
                            }
                          }}
                          placeholder="00000-000"
                          className="h-10 flex-1 rounded-lg border border-[#D9D5CD] px-3 font-mono text-sm text-[#111113] tabular-nums focus:border-[#111113] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={lookingUpCep}
                          onClick={() => void handleLookupCep()}
                          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#D9D5CD] bg-[#FAF9F7] px-3 text-xs font-semibold text-[#111113] hover:bg-[#EFECE6] disabled:opacity-50 whitespace-nowrap"
                        >
                          <Search className="h-3.5 w-3.5" />
                          {lookingUpCep ? 'Buscando...' : 'Buscar'}
                        </button>
                      </div>
                    </div>

                    <div className="sm:col-span-7">
                      <label htmlFor="addr-street" className="block text-xs font-medium text-[#3F3F46]">
                        Rua / Avenida
                      </label>
                      <input
                        id="addr-street"
                        type="text"
                        required
                        value={street}
                        onChange={(e) => setStreet(e.target.value)}
                        placeholder="Nome da rua ou avenida"
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label htmlFor="addr-num" className="block text-xs font-medium text-[#3F3F46]">
                        Número
                      </label>
                      <input
                        id="addr-num"
                        type="text"
                        required
                        value={number}
                        onChange={(e) => setNumber(e.target.value)}
                        placeholder="123"
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-5">
                      <label htmlFor="addr-comp" className="block text-xs font-medium text-[#3F3F46]">
                        Complemento (opcional)
                      </label>
                      <input
                        id="addr-comp"
                        type="text"
                        value={complement}
                        onChange={(e) => setComplement(e.target.value)}
                        placeholder="Sala, bloco, loja..."
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label htmlFor="addr-neigh" className="block text-xs font-medium text-[#3F3F46]">
                        Bairro
                      </label>
                      <input
                        id="addr-neigh"
                        type="text"
                        value={neighborhood}
                        onChange={(e) => setNeighborhood(e.target.value)}
                        placeholder="Bairro"
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-8">
                      <label htmlFor="addr-city" className="block text-xs font-medium text-[#3F3F46]">
                        Cidade
                      </label>
                      <input
                        id="addr-city"
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Cidade"
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label htmlFor="addr-state" className="block text-xs font-medium text-[#3F3F46]">
                        Estado (UF)
                      </label>
                      <select
                        id="addr-state"
                        value={stateUf}
                        onChange={(e) => setStateUf(e.target.value)}
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                      >
                        {BR_STATES.map((uf) => (
                          <option key={uf} value={uf}>
                            {uf}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-[#F2F0EC] pt-4">
                    <button
                      type="submit"
                      disabled={savingAddress}
                      className="inline-flex h-10 items-center justify-center rounded-lg bg-[#111113] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-60 whitespace-nowrap"
                    >
                      {savingAddress ? 'Salvando endereço...' : 'Salvar endereço'}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 3: ORDERS */}
              {activeTab === 'orders' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-[#111113]">
                        Histórico de pedidos
                      </h3>
                      <p className="text-xs text-[#71717A]">
                        Acompanhe pagamentos, rastreio de envio ou abra um chamado vinculado ao pedido.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={ordersLoading}
                      onClick={onRefreshOrders}
                      className="rounded-lg border border-[#D9D5CD] bg-white px-3 py-1.5 text-xs font-medium text-[#111113] hover:bg-[#F2F0EC] disabled:opacity-60"
                    >
                      {ordersLoading ? 'Atualizando...' : 'Atualizar lista'}
                    </button>
                  </div>

                  {ordersLoading && orders.length === 0 ? (
                    <div className="rounded-xl border border-[#E6E3DD] bg-white p-8 text-center text-xs text-[#71717A]">
                      Carregando seus pedidos...
                    </div>
                  ) : orders.length === 0 ? (
                    <div className="rounded-xl border border-[#E6E3DD] bg-white p-10 text-center">
                      <Package className="mx-auto h-9 w-9 text-[#C9C4BA]" strokeWidth={1.5} />
                      <p className="mt-3 text-sm font-semibold text-[#111113]">
                        Você ainda não possui pedidos
                      </p>
                      <p className="mt-1 text-xs text-[#71717A]">
                        Assim que finalizar uma compra via InfinitePay, o comprovante e o código de rastreio aparecerão aqui.
                      </p>
                    </div>
                  ) : (
                    orders.map((order) => {
                      const tracking = order.trackingCode || order.melhorEnvio?.trackingCode;
                      return (
                        <article
                          key={order.orderNsu}
                          className="rounded-xl border border-[#E6E3DD] bg-white p-5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F2F0EC] pb-3">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono font-bold text-[#111113] tabular-nums">
                                {order.orderNsu}
                              </span>
                              <span aria-hidden="true" className="text-[#D4D4D8]">·</span>
                              <span className="text-[#71717A] tabular-nums">
                                {formatDateTimeBr(order.createdAt)}
                              </span>
                            </div>

                            {order.status === 'shipped' ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                                <Truck className="h-3.5 w-3.5" />
                                Enviado{tracking ? ` · ${tracking}` : ''}
                              </span>
                            ) : order.status === 'paid' ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Pago · Preparando envio
                              </span>
                            ) : order.status === 'cancelled' ? (
                              <span className="text-xs font-semibold text-[#B91C1C]">
                                Cancelado
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8C6D32]">
                                <Clock className="h-3.5 w-3.5" />
                                Aguardando pagamento
                              </span>
                            )}
                          </div>

                          <div className="mt-3 space-y-1.5 text-xs text-[#52525B]">
                            {order.items.map((it) => (
                              <div
                                key={`${it.productId}-${it.variantId}`}
                                className="flex items-center justify-between gap-3"
                              >
                                <span className="truncate">
                                  {it.quantity}x {it.name}{' '}
                                  <span className="text-[#A1A1AA]">({it.variantLabel})</span>
                                </span>
                                <span className="shrink-0 font-mono font-medium text-[#111113] tabular-nums">
                                  {formatBRL(it.totalPriceCents)}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#F2F0EC] pt-3 text-xs">
                            <div className="text-[#71717A]">
                              <span>
                                {order.paymentMethod === 'pix'
                                  ? 'Pix InfinitePay'
                                  : `Cartão ${order.installments}x`}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span>
                                {order.shippingServiceName || order.shippingMethod}
                              </span>
                              {order.address?.city && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span>
                                    {order.address.city}/{order.address.state}
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                              <span className="font-mono text-sm font-bold text-[#111113] tabular-nums">
                                {formatBRL(order.totalCents)}
                              </span>
                              {order.status === 'pending_payment' && order.checkoutUrl && (
                                <a
                                  href={order.checkoutUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#111113] px-3 text-xs font-semibold text-white hover:bg-[#27272A]"
                                >
                                  Pagar agora
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => handleOpenTicketForOrder(order.orderNsu)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D9D5CD] bg-white px-3 text-xs font-medium text-[#111113] hover:bg-[#F2F0EC]"
                              >
                                <LifeBuoy className="h-3.5 w-3.5 text-[#8C6D32]" />
                                Abrir chamado
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 4: SUPPORT TICKETS */}
              {activeTab === 'support' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-[#111113]">
                        Atendimento e chamados
                      </h3>
                      <p className="text-xs text-[#71717A]">
                        Tire dúvidas técnicas, solicite suporte sobre entregas, trocas ou cadastro de salão.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewTicketForm((v) => !v);
                        setSelectedTicketId(null);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111113] px-3.5 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#C9A96E]" />
                      {showNewTicketForm ? 'Ver meus chamados' : 'Abrir novo chamado'}
                    </button>
                  </div>

                  {showNewTicketForm ? (
                    <form
                      onSubmit={(e) => void handleCreateTicket(e)}
                      className="space-y-4 rounded-xl border border-[#E6E3DD] bg-white p-6"
                    >
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="tk-cat"
                            className="block text-xs font-medium text-[#3F3F46]"
                          >
                            Motivo do atendimento
                          </label>
                          <select
                            id="tk-cat"
                            value={ticketCategory}
                            onChange={(e) =>
                              setTicketCategory(e.target.value as SupportTicketCategory)
                            }
                            className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                          >
                            {TICKET_CATEGORIES.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="tk-order"
                            className="block text-xs font-medium text-[#3F3F46]"
                          >
                            Pedido relacionado (opcional)
                          </label>
                          <select
                            id="tk-order"
                            value={ticketOrderNsu}
                            onChange={(e) => setTicketOrderNsu(e.target.value)}
                            className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] bg-white px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                          >
                            <option value="">Nenhum pedido específico</option>
                            {orders.map((o) => (
                              <option key={o.orderNsu} value={o.orderNsu}>
                                {o.orderNsu} · {formatBRL(o.totalCents)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="tk-subject"
                          className="block text-xs font-medium text-[#3F3F46]"
                        >
                          Assunto
                        </label>
                        <input
                          id="tk-subject"
                          type="text"
                          required
                          maxLength={120}
                          value={ticketSubject}
                          onChange={(e) => setTicketSubject(e.target.value)}
                          placeholder="Resumo breve da sua solicitação"
                          className="mt-1.5 h-10 w-full rounded-lg border border-[#D9D5CD] px-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="tk-msg"
                          className="block text-xs font-medium text-[#3F3F46]"
                        >
                          Mensagem detalhada
                        </label>
                        <textarea
                          id="tk-msg"
                          required
                          rows={4}
                          maxLength={2000}
                          value={ticketMessage}
                          onChange={(e) => setTicketMessage(e.target.value)}
                          placeholder="Conte como nossa equipe pode ajudar você..."
                          className="mt-1.5 w-full rounded-lg border border-[#D9D5CD] p-3 text-sm text-[#111113] focus:border-[#111113] focus:outline-none"
                        />
                      </div>

                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowNewTicketForm(false)}
                          className="h-10 rounded-lg border border-[#D9D5CD] bg-white px-4 text-xs font-medium text-[#52525B] hover:bg-[#F2F0EC]"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={creatingTicket}
                          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#111113] px-5 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-60"
                        >
                          <Send className="h-3.5 w-3.5 text-[#C9A96E]" />
                          {creatingTicket ? 'Enviando...' : 'Abrir chamado'}
                        </button>
                      </div>
                    </form>
                  ) : selectedTicket ? (
                    <div className="rounded-xl border border-[#E6E3DD] bg-white">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E3DD] px-5 py-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#71717A]">
                            <span className="font-mono font-bold text-[#111113] tabular-nums">
                              {selectedTicket.protocol}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{getCategoryLabel(selectedTicket.category)}</span>
                            {selectedTicket.orderNsu && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{selectedTicket.orderNsu}</span>
                              </>
                            )}
                          </div>
                          <h4 className="mt-1 text-sm font-semibold text-[#111113]">
                            {selectedTicket.subject}
                          </h4>
                        </div>
                        <div className="flex items-center gap-3">
                          <span
                            className={`text-xs font-semibold ${
                              getTicketStatusLabel(selectedTicket.status).colorClass
                            }`}
                          >
                            {getTicketStatusLabel(selectedTicket.status).label}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedTicketId(null)}
                            className="rounded-lg border border-[#D9D5CD] px-3 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#F2F0EC]"
                          >
                            Voltar
                          </button>
                        </div>
                      </div>

                      <div className="max-h-[300px] space-y-3 overflow-y-auto p-5">
                        {selectedTicket.messages.map((msg) => (
                          <div
                            key={msg.id}
                            className={`rounded-xl border p-3.5 text-xs ${
                              msg.sender === 'admin'
                                ? 'border-[#E6E3DD] bg-[#FAF9F7]'
                                : 'border-[#E6E3DD] bg-white'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`font-semibold ${
                                  msg.sender === 'admin'
                                    ? 'text-[#8C6D32]'
                                    : 'text-[#111113]'
                                }`}
                              >
                                {msg.senderName}
                              </span>
                              <span className="text-[#A1A1AA] tabular-nums">
                                {formatDateTimeBr(msg.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[#3F3F46]">
                              {msg.body}
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="border-t border-[#E6E3DD] p-4">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={replyDraft}
                            onChange={(e) => setReplyDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void handleSendCustomerReply(selectedTicket.id);
                              }
                            }}
                            placeholder="Escreva uma nova mensagem neste chamado..."
                            className="h-10 flex-1 rounded-lg border border-[#D9D5CD] px-3 text-xs text-[#111113] focus:border-[#111113] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={sendingReply || !replyDraft.trim()}
                            onClick={() => void handleSendCustomerReply(selectedTicket.id)}
                            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#111113] px-4 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
                          >
                            <Send className="h-3.5 w-3.5 text-[#C9A96E]" />
                            {sendingReply ? 'Enviando...' : 'Enviar'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : ticketsLoading ? (
                    <div className="rounded-xl border border-[#E6E3DD] bg-white p-8 text-center text-xs text-[#71717A]">
                      Carregando seus chamados...
                    </div>
                  ) : tickets.length === 0 ? (
                    <div className="rounded-xl border border-[#E6E3DD] bg-white p-10 text-center">
                      <LifeBuoy className="mx-auto h-9 w-9 text-[#C9C4BA]" strokeWidth={1.5} />
                      <p className="mt-3 text-sm font-semibold text-[#111113]">
                        Nenhum chamado aberto ainda
                      </p>
                      <p className="mt-1 text-xs text-[#71717A]">
                        Precisa de ajuda com um pedido, produto ou conta de salão? Clique em "Abrir novo chamado".
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {tickets.map((tk) => {
                        const statusInfo = getTicketStatusLabel(tk.status);
                        return (
                          <button
                            key={tk.id}
                            type="button"
                            onClick={() => setSelectedTicketId(tk.id)}
                            className="block w-full rounded-xl border border-[#E6E3DD] bg-white p-4 text-left transition-colors hover:border-[#111113]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs text-[#71717A]">
                                <span className="font-mono font-bold text-[#111113] tabular-nums">
                                  {tk.protocol}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{getCategoryLabel(tk.category)}</span>
                                {tk.orderNsu && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">{tk.orderNsu}</span>
                                  </>
                                )}
                              </div>
                              <span className={`text-xs font-semibold ${statusInfo.colorClass}`}>
                                {statusInfo.label}
                              </span>
                            </div>
                            <p className="mt-1.5 text-sm font-semibold text-[#111113]">
                              {tk.subject}
                            </p>
                            <p className="mt-1 text-[11px] text-[#71717A] tabular-nums">
                              {tk.messages.length}{' '}
                              {tk.messages.length === 1 ? 'mensagem' : 'mensagens'} · atualizado em{' '}
                              {formatDateTimeBr(tk.updatedAt)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Mobile Sign Out */}
              <div className="mt-6 border-t border-[#E6E3DD] pt-4 md:hidden">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSignOut();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#FECACA] bg-white px-4 py-2.5 text-xs font-semibold text-[#B91C1C]"
                >
                  <LogOut className="h-4 w-4" />
                  Sair da conta
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
