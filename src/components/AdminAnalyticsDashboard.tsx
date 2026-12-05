import { useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, FileText } from 'lucide-react';
import { formatBRL } from '../data/catalog';
import type { AdminAnalyticsPayload } from '../types/store';

interface AdminAnalyticsDashboardProps {
  analytics: AdminAnalyticsPayload | null;
  loading: boolean;
  days: 7 | 14 | 30;
  onChangeDays: (days: 7 | 14 | 30) => void;
  onOpenDatasheets: () => void;
  totalRevenueAllTimeCents: number;
  totalCustomersCount: number;
}

type ChartMode = 'traffic_orders' | 'revenue_sheets';

function formatCompactPercent(numerator: number, denominator: number): string {
  if (denominator <= 0) return '0%';
  const pct = (numerator / denominator) * 100;
  return `${pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

export function AdminAnalyticsDashboard({
  analytics,
  loading,
  days,
  onChangeDays,
  onOpenDatasheets,
  totalRevenueAllTimeCents,
  totalCustomersCount,
}: AdminAnalyticsDashboardProps) {
  const [chartMode, setChartMode] = useState<ChartMode>('traffic_orders');

  const summary = analytics?.summary;
  const series = (analytics?.dailySeries || []).map((pt) => ({
    ...pt,
    revenueReais: Math.round((pt.revenueCents / 100) * 100) / 100,
  }));

  const funnelSteps = [
    {
      label: 'Visitas na loja',
      value: summary?.totalVisits || 0,
      helper: 'Acessos registrados no período',
    },
    {
      label: 'Visualizações de produto',
      value: summary?.totalProductViews || 0,
      helper: 'Aberturas da página do produto',
    },
    {
      label: 'Adições à sacola',
      value: summary?.totalCartAdds || 0,
      helper: 'Itens incluídos no carrinho',
    },
    {
      label: 'Checkouts iniciados',
      value: summary?.totalCheckoutsStarted || 0,
      helper: 'Pedidos enviados ao pagamento',
    },
    {
      label: 'Pedidos pagos / enviados',
      value: summary?.paidOrders || 0,
      helper: 'Conversão confirmada InfinitePay',
    },
  ];

  const funnelBase = Math.max(1, funnelSteps[0].value, ...funnelSteps.map((s) => s.value));
  const totalOrdersInPayment =
    (analytics?.paymentBreakdown || []).reduce((sum, item) => sum + item.count, 0) || 0;
  const totalOrdersInProfile =
    (analytics?.profileBreakdown || []).reduce((sum, item) => sum + item.count, 0) || 0;

  return (
    <div className="space-y-6">
      {/* Header & Period Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#111113]">
            Indicadores de desempenho e vendas
          </h1>
          <p className="mt-0.5 text-xs text-[#71717A]">
            Visitas em tempo real, funil de compra, receita confirmada e downloads de fichas técnicas em PDF.
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 rounded-lg border border-[#E6E3DD] bg-white p-1"
          role="group"
          aria-label="Período do relatório"
        >
          {([7, 14, 30] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => onChangeDays(d)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                days === d
                  ? 'bg-[#111113] text-white'
                  : 'text-[#52525B] hover:bg-[#F2F0EC] hover:text-[#111113]'
              }`}
            >
              Últimos {d} dias
            </button>
          ))}
        </div>
      </div>

      {/* 4-Column Executive KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Receita ({days}d)</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#111113] tabular-nums">
            {formatBRL(summary?.revenueCents || 0)}
          </p>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#71717A] tabular-nums">
            <span className="font-medium text-[#15803D]">
              Ticket médio {formatBRL(summary?.averageOrderValueCents || 0)}
            </span>
            <span aria-hidden="true">·</span>
            <span>Total {formatBRL(totalRevenueAllTimeCents)}</span>
          </div>
        </div>

        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Visitas na loja ({days}d)</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#111113] tabular-nums">
            {(summary?.totalVisits || 0).toLocaleString('pt-BR')}
          </p>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#71717A] tabular-nums">
            <span>{(summary?.totalProductViews || 0).toLocaleString('pt-BR')} views de produto</span>
            <span aria-hidden="true">·</span>
            <span>{totalCustomersCount} clientes</span>
          </div>
        </div>

        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <p className="text-xs font-medium text-[#71717A]">Vendas & Conversão ({days}d)</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#111113] tabular-nums">
            {summary?.paidOrders || 0}
            <span className="ml-1.5 text-sm font-normal text-[#71717A]">
              / {summary?.totalOrders || 0} pedidos
            </span>
          </p>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#71717A] tabular-nums">
            <span className="font-medium text-[#111113]">
              Conversão {(summary?.conversionRatePercent || 0).toFixed(2).replace('.', ',')}%
            </span>
            <span aria-hidden="true">·</span>
            <span>{summary?.totalCartAdds || 0} na sacola</span>
          </div>
        </div>

        <div className="rounded-xl border border-[#E6E3DD] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#71717A]">Fichas técnicas PDF</p>
            <button
              type="button"
              onClick={onOpenDatasheets}
              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#8C6D32] hover:text-[#111113] whitespace-nowrap"
            >
              Gerenciar
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#111113] tabular-nums">
            {(summary?.totalDatasheetDownloads || 0).toLocaleString('pt-BR')}
            <span className="ml-1.5 text-xs font-normal text-[#71717A]">downloads</span>
          </p>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#71717A] tabular-nums">
            <span className="font-medium text-[#8C6D32]">
              {summary?.productsWithSheetCount || 0} de {summary?.totalProductsCount || 0} produtos com PDF
            </span>
          </div>
        </div>
      </div>

      {/* Primary Time-Series Chart */}
      <section className="rounded-xl border border-[#E6E3DD] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#F2F0EC] pb-4">
          <div>
            <h2 className="text-base font-semibold text-[#111113]">
              {chartMode === 'traffic_orders'
                ? 'Evolução diária de visitas, visualizações e vendas'
                : 'Receita diária confirmada e downloads de fichas técnicas'}
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A]">
              {chartMode === 'traffic_orders'
                ? 'Compare o tráfego da loja com a abertura de produtos e pedidos confirmados dia a dia.'
                : 'Faturamento diário confirmado via InfinitePay (R$) e interesse técnico nos PDFs.'}
            </p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg bg-[#F2F0EC] p-1">
            <button
              type="button"
              onClick={() => setChartMode('traffic_orders')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                chartMode === 'traffic_orders'
                  ? 'bg-white text-[#111113] shadow-xs'
                  : 'text-[#52525B] hover:text-[#111113]'
              }`}
            >
              Visitas & Vendas
            </button>
            <button
              type="button"
              onClick={() => setChartMode('revenue_sheets')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                chartMode === 'revenue_sheets'
                  ? 'bg-white text-[#111113] shadow-xs'
                  : 'text-[#52525B] hover:text-[#111113]'
              }`}
            >
              Receita & Fichas PDF
            </button>
          </div>
        </div>

        {/* Clean Legend */}
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#52525B]">
          {chartMode === 'traffic_orders' ? (
            <>
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#111113]" aria-hidden="true" />
                Visitas na loja
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#8C6D32]" aria-hidden="true" />
                Visualizações de produto
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#15803D]" aria-hidden="true" />
                Pedidos pagos
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#15803D]" aria-hidden="true" />
                Receita confirmada (R$)
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#8C6D32]" aria-hidden="true" />
                Downloads de fichas PDF
              </span>
            </>
          )}
        </div>

        <div className="mt-4 h-[290px] w-full">
          {loading && !analytics ? (
            <div className="flex h-full items-center justify-center rounded-lg bg-[#FAF9F7] text-xs text-[#71717A]">
              Carregando séries históricas...
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="kenzzaVisitsFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#111113" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#111113" stopOpacity={0.01} />
                  </linearGradient>
                  <linearGradient id="kenzzaRevenueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#15803D" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#15803D" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#EFECE6" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#71717A', fontSize: 11 }}
                  axisLine={{ stroke: '#E6E3DD' }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  allowDecimals={false}
                  tick={{ fill: '#71717A', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={chartMode === 'revenue_sheets' ? 68 : 40}
                  tickFormatter={(v: number) =>
                    chartMode === 'revenue_sheets' ? `R$ ${Math.round(v)}` : String(v)
                  }
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  allowDecimals={false}
                  tick={{ fill: '#8C6D32', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={34}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E6E3DD',
                    borderRadius: '10px',
                    fontSize: '12px',
                    boxShadow: '0 8px 24px rgba(17,17,19,0.08)',
                  }}
                  formatter={(value: unknown, name: unknown) => {
                    const num = Number(value || 0);
                    const label = String(name || '');
                    if (label === 'Receita (R$)') {
                      return [formatBRL(Math.round(num * 100)), label];
                    }
                    return [num.toLocaleString('pt-BR'), label];
                  }}
                />
                {chartMode === 'traffic_orders' ? (
                  <>
                    <Area
                      yAxisId="left"
                      type="monotone"
                      dataKey="visits"
                      name="Visitas"
                      stroke="#111113"
                      strokeWidth={2}
                      fill="url(#kenzzaVisitsFill)"
                    />
                    <Area
                      yAxisId="left"
                      type="monotone"
                      dataKey="productViews"
                      name="Visualizações"
                      stroke="#8C6D32"
                      strokeWidth={1.75}
                      fill="none"
                    />
                    <Bar
                      yAxisId="right"
                      dataKey="paidOrdersCount"
                      name="Pedidos pagos"
                      fill="#15803D"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                  </>
                ) : (
                  <>
                    <Area
                      yAxisId="left"
                      type="monotone"
                      dataKey="revenueReais"
                      name="Receita (R$)"
                      stroke="#15803D"
                      strokeWidth={2}
                      fill="url(#kenzzaRevenueFill)"
                    />
                    <Bar
                      yAxisId="right"
                      dataKey="datasheetDownloads"
                      name="Downloads PDF"
                      fill="#8C6D32"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                  </>
                )}
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Middle 2-Column Analytical Breakdown */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Funnel */}
        <section className="rounded-xl border border-[#E6E3DD] bg-white p-6 xl:col-span-7">
          <div className="border-b border-[#F2F0EC] pb-3.5">
            <h2 className="text-base font-semibold text-[#111113]">
              Funil de conversão da loja
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Acompanhe onde os visitantes avançam da vitrine até o pagamento confirmado ({days} dias).
            </p>
          </div>

          <div className="mt-5 space-y-4">
            {funnelSteps.map((step, idx) => {
              const widthPct = Math.max(
                step.value > 0 ? 4 : 0,
                Math.min(100, Math.round((step.value / funnelBase) * 100))
              );
              const prevValue = idx > 0 ? funnelSteps[idx - 1].value : step.value;
              return (
                <div key={step.label} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-[#111113]">{step.label}</span>
                      <span className="ml-2 text-[11px] text-[#71717A]">{step.helper}</span>
                    </div>
                    <div className="flex items-baseline gap-2 shrink-0 font-mono text-xs tabular-nums">
                      <span className="font-bold text-[#111113]">
                        {step.value.toLocaleString('pt-BR')}
                      </span>
                      {idx > 0 && (
                        <span className="text-[11px] text-[#8C6D32]">
                          {formatCompactPercent(step.value, prevValue)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#F2F0EC]">
                    <div
                      className={`h-full rounded-full transition-all ${
                        idx === funnelSteps.length - 1
                          ? 'bg-[#15803D]'
                          : idx === 0
                          ? 'bg-[#111113]'
                          : 'bg-[#8C6D32]'
                      }`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Payment & Buyer Profile Mix */}
        <section className="rounded-xl border border-[#E6E3DD] bg-white p-6 xl:col-span-5">
          <div className="border-b border-[#F2F0EC] pb-3.5">
            <h2 className="text-base font-semibold text-[#111113]">
              Mix de pagamento e perfil
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Distribuição dos pedidos registrados nos últimos {days} dias.
            </p>
          </div>

          <div className="mt-5 space-y-6">
            <div>
              <p className="text-xs font-semibold text-[#3F3F46]">Forma de pagamento</p>
              <div className="mt-3 space-y-3">
                {(analytics?.paymentBreakdown || []).map((item, i) => {
                  const pct =
                    totalOrdersInPayment > 0
                      ? Math.round((item.count / totalOrdersInPayment) * 100)
                      : 0;
                  return (
                    <div key={item.name} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#111113]">{item.name}</span>
                        <span className="font-mono text-[#52525B] tabular-nums">
                          {item.count} ped. · {formatBRL(item.revenueCents)} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#F2F0EC]">
                        <div
                          className={`h-full rounded-full ${
                            i === 0 ? 'bg-[#15803D]' : 'bg-[#111113]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[#F2F0EC] pt-5">
              <p className="text-xs font-semibold text-[#3F3F46]">Perfil de compradores</p>
              <div className="mt-3 space-y-3">
                {(analytics?.profileBreakdown || []).map((item, i) => {
                  const pct =
                    totalOrdersInProfile > 0
                      ? Math.round((item.count / totalOrdersInProfile) * 100)
                      : 0;
                  return (
                    <div key={item.name} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#111113]">{item.name}</span>
                        <span className="font-mono text-[#52525B] tabular-nums">
                          {item.count} ped. · {formatBRL(item.revenueCents)} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#F2F0EC]">
                        <div
                          className={`h-full rounded-full ${
                            i === 1 ? 'bg-[#8C6D32]' : 'bg-[#3F3F46]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {analytics && analytics.categoryBreakdown.length > 0 && (
              <div className="border-t border-[#F2F0EC] pt-5">
                <p className="text-xs font-semibold text-[#3F3F46]">Vendas por linha / categoria</p>
                <div className="mt-2.5 space-y-2">
                  {analytics.categoryBreakdown.slice(0, 5).map((cat) => (
                    <div
                      key={cat.category}
                      className="flex items-center justify-between text-xs text-[#52525B]"
                    >
                      <span>{cat.category}</span>
                      <span className="font-mono font-medium text-[#111113] tabular-nums">
                        {cat.units} un. · {formatBRL(cat.revenueCents)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Top Products & Datasheet Engagement Table */}
      <section className="rounded-xl border border-[#E6E3DD] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F2F0EC] pb-4">
          <div>
            <h2 className="text-base font-semibold text-[#111113]">
              Produtos em destaque — visualizações, vendas e fichas PDF
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Ranking ordenado por receita no período, interesse na vitrine e downloads de ficha técnica.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenDatasheets}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DD] bg-white px-3 py-1.5 text-xs font-semibold text-[#111113] hover:bg-[#F2F0EC] whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-[#8C6D32]" />
            Gerenciar fichas técnicas
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DD] text-[11px] font-semibold text-[#71717A]">
                <th className="py-2.5 pr-4">Produto</th>
                <th className="py-2.5 px-3">Categoria</th>
                <th className="py-2.5 px-3 text-right">Visualizações</th>
                <th className="py-2.5 px-3 text-right">Unid. vendidas</th>
                <th className="py-2.5 px-3 text-right">Receita</th>
                <th className="py-2.5 px-3 text-right">Downloads PDF</th>
                <th className="py-2.5 pl-3 text-right">Ficha técnica</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F0EC]">
              {(analytics?.topProducts || []).map((row) => (
                <tr key={row.productId} className="hover:bg-[#FAF9F7]">
                  <td className="py-3 pr-4 font-medium text-[#111113]">{row.name}</td>
                  <td className="py-3 px-3 text-[#71717A]">{row.categoryLabel}</td>
                  <td className="py-3 px-3 text-right font-mono text-[#52525B] tabular-nums">
                    {row.views.toLocaleString('pt-BR')}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-[#52525B] tabular-nums">
                    {row.unitsSold.toLocaleString('pt-BR')}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold text-[#111113] tabular-nums">
                    {formatBRL(row.revenueCents)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-[#52525B] tabular-nums">
                    {row.datasheetDownloads.toLocaleString('pt-BR')}
                  </td>
                  <td className="py-3 pl-3 text-right">
                    {row.hasTechnicalSheet ? (
                      <span className="font-medium text-[#15803D]">PDF ativo</span>
                    ) : (
                      <button
                        type="button"
                        onClick={onOpenDatasheets}
                        className="font-medium text-[#8C6D32] underline-offset-2 hover:underline"
                      >
                        Anexar PDF
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {(!analytics || analytics.topProducts.length === 0) && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-[#71717A]">
                    Nenhum produto cadastrado ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
