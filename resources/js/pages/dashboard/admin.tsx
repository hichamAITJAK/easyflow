/* ============================================================
   EASY FLOW — admin dashboard (Inertia + React + shadcn/ui)
   Mirrors the approved reference (easyflow-dashboard-preview.html),
   fed by DashboardController::adminDashboard(). Every figure comes
   from the props; nothing here is hard-coded data.
============================================================ */
import { Head, router, usePage } from '@inertiajs/react';
import { Box, Clock, Store, TrendingDown, PackageMinus } from 'lucide-react';
import type { MouseEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DashboardFilters } from '@/components/dashboard/dashboard-filters';
import type {
    CarrierOption,
    DashboardFilterValues,
    SimpleOption,
    SourceOption,
} from '@/components/dashboard/dashboard-filters';
import { EmptyState, FinanceRow } from '@/components/dashboard/finance-row';
import type { FinanceData } from '@/components/dashboard/finance-row';
import {
    C,
    n,
    PerformanceTrack,
    Ring,
    useChartTip,
} from '@/components/dashboard/performance-track';
import type {
    Bucket,
    Pair,
    PerformanceTrackData,
} from '@/components/dashboard/performance-track';
import { Card, CardContent } from '@/components/ui/card';
import { useTableFilters } from '@/hooks/use-table-filters';
import { useTranslation } from '@/hooks/use-translation';
import type { Translator } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { dashboard } from '@/routes';
import { index as settlementsIndex } from '@/routes/settlements';
import type { PageProps } from '@/types';

/* ════════════════════════ API CONTRACT ════════════════════════ */

export interface AlertItem {
    severity: 'warning' | 'critical';
    kind: 'stale_in_progress' | 'low_stock' | 'low_delivery_product';
    strong: string;
    text: string;
    action: { label: string; href: string };
}

export interface KpiBlock {
    received: { value: number; deltaPct: number | null; buckets: Bucket[] };
    inProgress: {
        value: number;
        sharePct: number;
        deltaPct: number | null;
        agentInitials: string[];
        agentCount: number;
    };
    confirmed: {
        value: number;
        ratePct: number;
        deltaPct: number | null;
        of: number;
    };
    delivered: {
        value: number;
        ratePct: number;
        deltaPct: number | null;
        trend: Bucket[];
    };
    returned: {
        value: number;
        ratePct: number;
        deltaPct: number | null;
        buckets: Bucket[];
    };
}

export interface BreakdownRow {
    name: string;
    img?: string | null;
    orders: number;
    conf: Pair | null;
    deliv: Pair;
    ret: Pair;
}

export interface DashboardProps {
    filters: DashboardFilterValues;
    stores: SimpleOption[];
    sources: SourceOption[];
    carriers: CarrierOption[];
    agents: SimpleOption[];
    alerts: AlertItem[];
    kpis: KpiBlock;
    income: FinanceData['income'];
    expected: FinanceData['expected'];
    parcels: FinanceData['parcels'];
    performance: PerformanceTrackData;
    breakdown: {
        stores: BreakdownRow[];
        sources: BreakdownRow[];
        products: BreakdownRow[];
        couriers: BreakdownRow[];
    };
}

const FILTER_KEYS: (keyof DashboardFilterValues)[] = [
    'store_ids',
    'source',
    'period',
    'date_from',
    'date_to',
    'agent_id',
    'carrier',
];

/* ════════════════════════ DESIGN TOKENS ════════════════════════ */
// Semantic colours per the handoff — never repainted.

/* ════════════════════════ SMALL PIECES ════════════════════════ */
function DeltaBadge({
    pct,
    goodWhenDown = false,
}: {
    pct: number | null;
    goodWhenDown?: boolean;
}) {
    // No previous window to compare against: no claim.
    if (pct === null) {
        return null;
    }

    const down = pct < 0;
    const good = goodWhenDown ? down : !down;

    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
                good
                    ? 'bg-[#16A08E]/10 text-[#0C7D6F]'
                    : 'bg-[#D92D20]/10 text-[#B3281D]',
            )}
        >
            {down ? '▼' : '▲'} {Math.abs(pct)}%
        </span>
    );
}

function PillBars({
    buckets,
    color,
    unit,
    onTip,
    hideTip,
}: {
    buckets: Bucket[];
    color: string;
    unit: string;
    onTip: (e: MouseEvent, v: string, d: string) => void;
    hideTip: () => void;
}) {
    const max = Math.max(...buckets.map((b) => b.value), 1);

    return (
        <div className="mt-auto flex h-12 items-end gap-1.5 pt-4">
            {buckets.map((b, i) => (
                <span
                    key={i}
                    className="relative h-full w-2 cursor-default overflow-hidden rounded-full bg-muted transition-opacity hover:opacity-80"
                    onMouseMove={(e) =>
                        onTip(e, `${n(b.value)} ${unit}`, b.label)
                    }
                    onMouseLeave={hideTip}
                >
                    <i
                        className="absolute bottom-0 w-full rounded-full"
                        style={{
                            height: `${(b.value / max) * 100}%`,
                            background: color,
                        }}
                    />
                </span>
            ))}
        </div>
    );
}

/* ════════════════════════ SECTIONS ════════════════════════ */

function greeting(t: Translator): string {
    const hour = new Date().getHours();

    if (hour < 12) {
        return t('Good morning');
    }

    if (hour < 18) {
        return t('Good afternoon');
    }

    return t('Good evening');
}

function AlertsStrip({ alerts }: { alerts: AlertItem[] }) {
    if (!alerts.length) {
        return null;
    }

    const icon = (a: AlertItem) =>
        a.kind === 'stale_in_progress' ? (
            <Clock className="size-4 shrink-0" style={{ color: C.amberText }} />
        ) : a.kind === 'low_stock' ? (
            <PackageMinus
                className="size-4 shrink-0"
                style={{
                    color: a.severity === 'warning' ? C.amberText : C.redText,
                }}
            />
        ) : (
            <TrendingDown
                className="size-4 shrink-0"
                style={{ color: C.redText }}
            />
        );

    const onAction = (a: AlertItem) => {
        if (a.kind === 'low_delivery_product') {
            // In-page jump: Products tab, worst delivery first.
            window.dispatchEvent(new CustomEvent('ef:inspect-products'));
        } else {
            router.visit(a.action.href);
        }
    };

    return (
        <section className="grid gap-3 lg:grid-cols-3" data-slot="alerts">
            {alerts.map((a, i) => (
                <div
                    key={i}
                    className={cn(
                        'flex items-center gap-3 rounded-lg border px-4 py-3',
                        a.severity === 'warning'
                            ? 'border-[#EFA22C]/30 bg-[#EFA22C]/8'
                            : 'border-[#D92D20]/30 bg-[#D92D20]/8',
                    )}
                >
                    {icon(a)}
                    <p className="min-w-0 flex-1 truncate text-sm">
                        <b className="font-semibold">{a.strong}</b>{' '}
                        <span className="text-muted-foreground">{a.text}</span>
                    </p>
                    <button
                        type="button"
                        onClick={() => onAction(a)}
                        className={cn(
                            'shrink-0 text-sm font-semibold hover:underline',
                            a.severity === 'warning'
                                ? 'text-[#A87110]'
                                : 'text-[#B3281D]',
                        )}
                    >
                        {a.action.label}
                    </button>
                </div>
            ))}
        </section>
    );
}

function KpiRow({ kpis }: { kpis: KpiBlock }) {
    const { t } = useTranslation();
    const { move, hide, node } = useChartTip();

    const trend = kpis.delivered.trend;
    const maxTrend = Math.max(...trend.map((b) => b.value), 1);
    const px = (i: number) =>
        trend.length > 1 ? 2 + (i * 112) / (trend.length - 1) : 58;
    const py = (v: number) => 30 - (v / maxTrend) * 24;
    const linePts = trend.map((b, i) => `${px(i)},${py(b.value)}`).join(' ');
    const last = trend.at(-1);

    return (
        <section
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"
            data-slot="stats.kpis"
        >
            {node}
            {/* 1 · Orders received */}
            <Card className="p-5">
                <CardContent className="flex h-full flex-col p-0">
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span
                                className="size-2 rounded-full"
                                style={{ background: C.blue }}
                            />
                            <span className="text-sm font-medium text-muted-foreground">
                                {t('Orders received')}
                            </span>
                        </div>
                        <DeltaBadge pct={kpis.received.deltaPct} />
                    </div>
                    <div className="mt-3 text-[26px] leading-none font-semibold tabular-nums">
                        {n(kpis.received.value)}
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                        {t('leads in selected period')}
                    </p>
                    <PillBars
                        buckets={kpis.received.buckets}
                        color={C.blue}
                        unit={t('orders')}
                        onTip={move}
                        hideTip={hide}
                    />
                </CardContent>
            </Card>

            {/* 2 · In progress */}
            <Card className="p-5">
                <CardContent className="flex h-full flex-col p-0">
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span
                                className="size-2 rounded-full"
                                style={{ background: C.amber }}
                            />
                            <span className="text-sm font-medium text-muted-foreground">
                                {t('In progress')}
                            </span>
                        </div>
                        <DeltaBadge
                            pct={kpis.inProgress.deltaPct}
                            goodWhenDown
                        />
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                        <div className="text-[26px] leading-none font-semibold tabular-nums">
                            {n(kpis.inProgress.value)}
                        </div>
                        <span
                            className="text-sm font-semibold tabular-nums"
                            style={{ color: C.amberText }}
                        >
                            {kpis.inProgress.sharePct}%
                        </span>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                        {t('assigned to agents · no status yet')}
                    </p>
                    <div className="mt-auto flex items-center gap-2.5 pt-4">
                        <div className="flex -space-x-2">
                            {kpis.inProgress.agentInitials
                                .slice(0, 4)
                                .map((ini, i) => (
                                    <span
                                        key={`${ini}-${i}`}
                                        className="flex size-7 items-center justify-center rounded-full bg-[#EFA22C]/15 text-[10px] font-semibold text-[#A87110] ring-2 ring-card"
                                    >
                                        {ini}
                                    </span>
                                ))}
                            {kpis.inProgress.agentCount > 4 && (
                                <span className="flex size-7 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground ring-2 ring-card">
                                    +{kpis.inProgress.agentCount - 4}
                                </span>
                            )}
                        </div>
                        <span className="text-xs text-muted-foreground">
                            {t(':count agents on it', {
                                count: kpis.inProgress.agentCount,
                            })}
                        </span>
                    </div>
                </CardContent>
            </Card>

            {/* 3 · Confirmed */}
            <Card className="p-5">
                <CardContent className="flex h-full flex-col p-0">
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span
                                className="size-2 rounded-full"
                                style={{ background: C.purple }}
                            />
                            <span className="text-sm font-medium text-muted-foreground">
                                {t('Confirmed')}
                            </span>
                        </div>
                        <DeltaBadge pct={kpis.confirmed.deltaPct} />
                    </div>
                    <div className="mt-auto flex items-end justify-between gap-3 pt-3">
                        <div>
                            <div className="text-[26px] leading-none font-semibold tabular-nums">
                                {n(kpis.confirmed.value)}
                            </div>
                            <p className="mt-1.5 text-xs text-muted-foreground">
                                {t('of :count orders', {
                                    count: n(kpis.confirmed.of),
                                })}
                            </p>
                        </div>
                        <div className="relative size-16 shrink-0">
                            <Ring
                                pct={kpis.confirmed.ratePct}
                                color={C.purple}
                                size={64}
                                stroke={7}
                            />
                            <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums">
                                {kpis.confirmed.ratePct}%
                            </span>
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* 4 · Delivered */}
            <Card className="p-5">
                <CardContent className="flex h-full flex-col p-0">
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span
                                className="size-2 rounded-full"
                                style={{ background: C.green }}
                            />
                            <span className="text-sm font-medium text-muted-foreground">
                                {t('Delivered')}
                            </span>
                        </div>
                        <DeltaBadge pct={kpis.delivered.deltaPct} />
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                        <div className="text-[26px] leading-none font-semibold tabular-nums">
                            {n(kpis.delivered.value)}
                        </div>
                        <span
                            className="text-sm font-semibold tabular-nums"
                            style={{ color: C.greenText }}
                        >
                            {kpis.delivered.ratePct}%
                        </span>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                        {t('of confirmed')}
                    </p>
                    <div className="mt-auto h-12 pt-4">
                        <svg
                            viewBox="0 0 120 32"
                            className="h-8 w-full overflow-visible"
                        >
                            <polyline
                                points={linePts}
                                fill="none"
                                stroke={C.green}
                                strokeWidth={2}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                            {last && (
                                <circle
                                    cx={px(trend.length - 1)}
                                    cy={py(last.value)}
                                    r={3}
                                    fill={C.green}
                                    stroke="var(--card)"
                                    strokeWidth={2}
                                />
                            )}
                            {trend.map((b, i) => (
                                <circle
                                    key={i}
                                    cx={px(i)}
                                    cy={py(b.value)}
                                    r={9}
                                    fill="transparent"
                                    className="cursor-default"
                                    onMouseMove={(e) =>
                                        move(
                                            e,
                                            `${n(b.value)} ${t('delivered')}`,
                                            b.label,
                                        )
                                    }
                                    onMouseLeave={hide}
                                />
                            ))}
                        </svg>
                    </div>
                </CardContent>
            </Card>

            {/* 5 · Returned */}
            <Card className="p-5">
                <CardContent className="flex h-full flex-col p-0">
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span
                                className="size-2 rounded-full"
                                style={{ background: C.red }}
                            />
                            <span className="text-sm font-medium text-muted-foreground">
                                {t('Returned')}
                            </span>
                        </div>
                        <DeltaBadge pct={kpis.returned.deltaPct} goodWhenDown />
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                        <div className="text-[26px] leading-none font-semibold tabular-nums">
                            {n(kpis.returned.value)}
                        </div>
                        <span
                            className="text-sm font-semibold tabular-nums"
                            style={{ color: C.redText }}
                        >
                            {kpis.returned.ratePct}%
                        </span>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                        {t('of confirmed')}
                    </p>
                    <PillBars
                        buckets={kpis.returned.buckets}
                        color={C.red}
                        unit={t('returns')}
                        onTip={move}
                        hideTip={hide}
                    />
                </CardContent>
            </Card>
        </section>
    );
}

/* ---------- breakdown ---------- */
type BdTab = 'stores' | 'sources' | 'products';
type SortKey = 'name' | 'orders' | 'conf' | 'deliv' | 'ret';

function Metric({ cell, color }: { cell: Pair | null; color: string }) {
    if (!cell) {
        return <span className="text-muted-foreground">—</span>;
    }

    const [count, rate] = cell;

    return (
        <div className="max-w-36">
            <p className="tabular-nums">
                <span className="font-semibold">{n(count)}</span>{' '}
                <span className="text-xs text-muted-foreground">· {rate}%</span>
            </p>
            <div className="mt-1.5 h-1.5 w-full rounded-full bg-muted">
                <div
                    className="h-full rounded-full"
                    style={{
                        width: `${Math.min(rate, 100)}%`,
                        background: color,
                    }}
                />
            </div>
        </div>
    );
}

const sortVal = (r: BreakdownRow, k: SortKey): string | number =>
    k === 'name'
        ? r.name.toLowerCase()
        : k === 'orders'
          ? r.orders
          : k === 'conf'
            ? r.conf
                ? r.conf[0]
                : -1
            : k === 'deliv'
              ? r.deliv[0]
              : r.ret[0];

export function BreakdownSection({
    breakdown,
}: Pick<DashboardProps, 'breakdown'>) {
    const { t } = useTranslation();
    const [tab, setTab] = useState<BdTab>('stores');
    const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({
        key: 'orders',
        dir: -1,
    });
    const secRef = useRef<HTMLElement>(null);
    const [flash, setFlash] = useState(false);

    /* alert "Inspect" jump */
    useEffect(() => {
        const handler = () => {
            setTab('products');
            setSort({ key: 'deliv', dir: 1 });
            secRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'start',
            });
            setFlash(true);
            const timer = window.setTimeout(() => setFlash(false), 1800);

            return () => window.clearTimeout(timer);
        };

        window.addEventListener('ef:inspect-products', handler);

        return () => window.removeEventListener('ef:inspect-products', handler);
    }, []);

    const rows = useMemo(
        () =>
            [...breakdown[tab]].sort((a, b) => {
                const va = sortVal(a, sort.key);
                const vb = sortVal(b, sort.key);

                return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
            }),
        [breakdown, tab, sort],
    );
    const cols: { key: SortKey; label: string; cls: string }[] = [
        { key: 'name', label: t('Name'), cls: 'px-6 text-left' },
        { key: 'orders', label: t('Orders'), cls: 'w-28 px-4 text-left' },
        { key: 'conf', label: t('Confirmed'), cls: 'w-44 px-4 text-left' },
        { key: 'deliv', label: t('Delivered'), cls: 'w-44 px-4 text-left' },
        { key: 'ret', label: t('Returned'), cls: 'w-44 px-4 text-left' },
    ];
    const clickSort = (k: SortKey) =>
        setSort((s) =>
            s.key === k
                ? { key: k, dir: (s.dir * -1) as 1 | -1 }
                : { key: k, dir: k === 'name' ? 1 : -1 },
        );

    const tabLabels: Record<BdTab, string> = {
        stores: t('Stores'),
        sources: t('Sources'),
        products: t('Products'),
    };

    return (
        <section ref={secRef} id="breakdown" data-slot="breakdown">
            <Card
                className={cn(
                    'p-0 transition-shadow',
                    flash && 'ring-2 ring-[#D92D20]/40',
                )}
            >
                <div className="flex flex-wrap items-end justify-between gap-4 p-6 pb-4">
                    <div>
                        <h2 className="text-lg font-semibold tracking-tight">
                            {t('Breakdown')}
                        </h2>
                        <p className="mt-0.5 text-sm text-muted-foreground">
                            {t('How each store, source and product is doing')}
                        </p>
                    </div>
                    <div
                        className="flex rounded-full bg-muted p-1"
                        role="tablist"
                    >
                        {(['stores', 'sources', 'products'] as BdTab[]).map(
                            (tb) => (
                                <button
                                    key={tb}
                                    type="button"
                                    role="tab"
                                    aria-selected={tab === tb}
                                    onClick={() => setTab(tb)}
                                    className={cn(
                                        'rounded-full px-4 py-1.5 text-sm font-medium',
                                        tab === tb
                                            ? 'bg-card text-foreground shadow-xs'
                                            : 'text-muted-foreground',
                                    )}
                                >
                                    {tabLabels[tb]}
                                </button>
                            ),
                        )}
                    </div>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-border text-muted-foreground">
                                {cols.map((c) => (
                                    <th
                                        key={c.key}
                                        className={cn(
                                            'h-11 font-medium',
                                            c.cls,
                                        )}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => clickSort(c.key)}
                                            className={cn(
                                                'inline-flex items-center gap-1 hover:text-foreground',
                                                sort.key === c.key &&
                                                    'text-foreground',
                                            )}
                                        >
                                            {c.label}
                                            <span
                                                className={cn(
                                                    'text-[11px]',
                                                    sort.key !== c.key &&
                                                        'opacity-40',
                                                )}
                                            >
                                                {sort.key === c.key
                                                    ? sort.dir < 0
                                                        ? '↓'
                                                        : '↑'
                                                    : '↕'}
                                            </span>
                                        </button>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((r) => (
                                <tr
                                    key={r.name}
                                    className="border-b border-border last:border-0 hover:bg-muted/40"
                                >
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-3">
                                            {r.img ? (
                                                <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-white">
                                                    <img
                                                        src={r.img}
                                                        className="size-6 object-contain"
                                                        alt=""
                                                    />
                                                </span>
                                            ) : (
                                                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                                                    {tab === 'stores' ? (
                                                        <Store className="size-4" />
                                                    ) : (
                                                        <Box className="size-4" />
                                                    )}
                                                </span>
                                            )}
                                            <span className="font-semibold">
                                                {r.name}
                                            </span>
                                        </div>
                                    </td>
                                    <td className="px-4 py-4 font-semibold tabular-nums">
                                        {n(r.orders)}
                                    </td>
                                    <td className="px-4 py-4">
                                        <Metric
                                            cell={r.conf}
                                            color={C.purple}
                                        />
                                    </td>
                                    <td className="px-4 py-4">
                                        <Metric
                                            cell={r.deliv}
                                            color={C.green}
                                        />
                                    </td>
                                    <td className="px-4 py-4">
                                        <Metric cell={r.ret} color={C.red} />
                                    </td>
                                </tr>
                            ))}
                            {rows.length === 0 && (
                                <tr>
                                    <td colSpan={cols.length}>
                                        <EmptyState
                                            title={t('Nothing to break down')}
                                        />
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>
        </section>
    );
}

/* ════════════════════════ PAGE ════════════════════════ */
export default function AdminDashboard(props: DashboardProps) {
    const { t } = useTranslation();
    const { auth } = usePage<PageProps>().props;
    const { draft, updateFilters, resetFilters, hasActiveFilters } =
        useTableFilters(dashboard().url, props.filters, FILTER_KEYS);

    const firstName = auth.user.name.split(' ')[0];

    return (
        <>
            <Head title={t('Dashboard')} />

            <div className="space-y-6 p-4 sm:p-6">
                <div className="flex flex-wrap items-end justify-between gap-6">
                    <div>
                        <h1 className="text-2xl font-semibold tracking-tight">
                            {greeting(t)}, {firstName}
                        </h1>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {t("Here's how the business is doing.")}
                        </p>
                    </div>

                    <DashboardFilters
                        stores={props.stores}
                        sources={props.sources}
                        draft={draft}
                        onChange={updateFilters}
                        onReset={resetFilters}
                        hasActiveFilters={hasActiveFilters}
                    />
                </div>

                <AlertsStrip alerts={props.alerts} />
                <KpiRow kpis={props.kpis} />
                <FinanceRow
                    income={props.income}
                    expected={props.expected}
                    parcels={props.parcels}
                    carriers={props.carriers}
                    carrier={draft.carrier}
                    onCarrierChange={(carrier) => updateFilters({ carrier })}
                    link={{
                        href: settlementsIndex().url,
                        label: t('View settlements'),
                    }}
                />
                <PerformanceTrack
                    performance={props.performance}
                    agents={props.agents}
                    agentId={draft.agent_id}
                    onAgentChange={(agentId) =>
                        updateFilters({ agent_id: agentId })
                    }
                />
                <BreakdownSection breakdown={props.breakdown} />
            </div>
        </>
    );
}

AdminDashboard.layout = {
    breadcrumbs: [
        {
            title: 'Dashboard',
            href: dashboard(),
        },
    ],
};
