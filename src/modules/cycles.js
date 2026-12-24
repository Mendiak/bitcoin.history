import * as d3 from 'd3';
import { state } from './state.js';
import { translations } from './i18n.js';

const DAY_MS = 86400000;

let tooltip;
let resizeObserver;
let lastWidth = 0;
let resizeTimer;
let pageData = { series: [], cycles: [] };

function buildSeries(priceData) {
    return (priceData?.prices || [])
        .map(([ts, price]) => ({ date: new Date(ts), price }))
        .filter((d) => Number.isFinite(d.price) && d.price > 0)
        .sort((a, b) => a.date - b.date);
}

function enrichCycles(cyclesData, series) {
    const dates = series.map((d) => d.date);
    const left = d3.bisector((d) => d).left;
    const right = d3.bisector((d) => d).right;

    return (cyclesData || [])
        .map((cycle) => {
            const start = d3.utcParse('%Y-%m-%d')(cycle.startDate);
            const end = d3.utcParse('%Y-%m-%d')(cycle.endDate);
            if (!start || !end || !series.length) return null;

            const lastDate = dates[dates.length - 1];
            const hasData = start <= lastDate;
            const startPoint = hasData ? series[Math.min(series.length - 1, left(dates, start))] : null;
            const endPoint = hasData ? series[Math.max(0, right(dates, Math.min(end, lastDate)) - 1)] : null;
            const startPrice = startPoint?.price ?? null;
            const endPrice = endPoint?.price ?? null;
            const days = Math.max(1, Math.round((end - start) / DAY_MS));
            const changePct = startPrice && endPrice ? (endPrice / startPrice - 1) * 100 : null;

            return { ...cycle, start, end, startPrice, endPrice, days, changePct };
        })
        .filter(Boolean);
}

function makeFormatters(lang) {
    const formatLocale =
        lang === 'es' ? d3.formatLocale({ decimal: ',', thousands: '.', grouping: [3], currency: ['', '$'] }) : null;
    const fmt = (specifier) => (formatLocale ? formatLocale.format(specifier) : d3.format(specifier));
    const fmtDate = d3.utcFormat(lang === 'es' ? '%d %b %Y' : '%b %d, %Y');
    const price = (value) => {
        if (value == null) return '—';
        const formatted = value >= 1000 ? fmt(',.0f')(value) : fmt(',.2f')(value);
        return `$${formatted}`;
    };
    const pct = (value) => {
        if (value == null) return '—';
        const spec = Math.abs(value) >= 100 ? '+,.0f' : '+,.1f';
        return `${fmt(spec)(value)}%`;
    };
    const axisPrice = (value) => {
        if (value >= 1000) return `$${fmt('~s')(value)}`;
        if (value >= 1) return `$${fmt('~g')(value)}`;
        return `$${fmt('.2~f')(value)}`;
    };
    return { fmtDate, price, pct, axisPrice };
}

const cycleName = (cycle) => cycle['label_' + state.lang] || cycle.label;
const cycleDescription = (cycle) => cycle['description_' + state.lang] || cycle.description_es || '';

function renderSummary(cycles, f, t, lang) {
    const el = document.getElementById('cycles-summary');
    if (!el || !cycles.length) return;

    const number = new Intl.NumberFormat(lang === 'es' ? 'es-ES' : 'en-US', { useGrouping: 'always' });
    const bull = cycles.filter((c) => c.type === 'bull' && c.changePct != null);
    const bear = cycles.filter((c) => c.type === 'bear' && c.changePct != null);
    const biggestBull = bull.length ? bull.reduce((a, b) => (b.changePct > a.changePct ? b : a)) : null;
    const deepestBear = bear.length ? bear.reduce((a, b) => (b.changePct < a.changePct ? b : a)) : null;
    const longest = cycles.reduce((a, b) => (b.days > a.days ? b : a));
    const last = cycles[cycles.length - 1];

    const card = (label, value, sub, tone = '') =>
        `<div class="flex min-w-0 flex-col gap-1">
            <span class="editorial-label">${label}</span>
            <span class="font-mono text-xl font-bold tracking-tight break-words sm:text-3xl ${tone === 'bull' ? 'cycle-bull' : tone === 'bear' ? 'cycle-bear' : ''}">${value}</span>
            <span class="text-xs leading-snug text-muted-foreground">${sub}</span>
        </div>`;
    const lastSub =
        last.changePct == null
            ? `${last.type === 'bull' ? t.cyclesTypeBull : t.cyclesTypeBear} · ${cycleName(last)} — ${t.cyclesNoData}`
            : `${last.type === 'bull' ? t.cyclesTypeBull : t.cyclesTypeBear} · ${cycleName(last)}`;

    el.innerHTML = [
        biggestBull && card(t.cyclesSummaryBull, f.pct(biggestBull.changePct), cycleName(biggestBull), 'bull'),
        deepestBear && card(t.cyclesSummaryBear, f.pct(deepestBear.changePct), cycleName(deepestBear), 'bear'),
        card(t.cyclesSummaryLongest, `${number.format(longest.days)} ${t.cyclesDays}`, cycleName(longest)),
        card(
            t.cyclesSummaryLast,
            f.pct(last.changePct),
            lastSub,
            last.changePct == null ? '' : last.changePct >= 0 ? 'bull' : 'bear'
        ),
    ]
        .filter(Boolean)
        .join('');
}

function renderList(cycles, f, t, lang) {
    const el = document.getElementById('cycles-list');
    if (!el) return;

    const number = new Intl.NumberFormat(lang === 'es' ? 'es-ES' : 'en-US', { useGrouping: 'always' });

    el.innerHTML = cycles
        .map((cycle) => {
            const isBull = cycle.type === 'bull';
            const tone = cycle.changePct >= 0 ? 'bull' : 'bear';
            const typeLabel = isBull ? t.cyclesTypeBull : t.cyclesTypeBear;
            return `<li class="border-b border-border py-6">
                <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div class="flex max-w-xl items-start gap-3">
                        <span class="mt-2 inline-block h-2 w-2 flex-shrink-0 rounded-full" style="background-color:${isBull ? '#16a34a' : '#dc2626'}"></span>
                        <div>
                            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                                <h3 class="font-heading text-lg font-semibold tracking-tight">${cycleName(cycle)}</h3>
                                <span class="editorial-label ${isBull ? 'cycle-bull' : 'cycle-bear'}">${typeLabel}</span>
                            </div>
                            <p class="mt-1 font-mono text-xs text-muted-foreground">${f.fmtDate(cycle.start)} → ${f.fmtDate(cycle.end)} · ${number.format(cycle.days)} ${t.cyclesDays}${cycle.changePct == null ? ` · ${t.cyclesNoData}` : ''}</p>
                        </div>
                    </div>
                    <dl class="flex flex-wrap gap-x-8 gap-y-2 text-sm lg:justify-end">
                        <div>
                            <dt class="editorial-label">${t.cyclesColStart}</dt>
                            <dd class="font-mono">${f.price(cycle.startPrice)}</dd>
                        </div>
                        <div>
                            <dt class="editorial-label">${t.cyclesColEnd}</dt>
                            <dd class="font-mono">${f.price(cycle.endPrice)}</dd>
                        </div>
                        <div>
                            <dt class="editorial-label">${t.cyclesColChange}</dt>
                            <dd class="font-mono font-semibold ${tone === 'bull' ? 'cycle-bull' : 'cycle-bear'}">${f.pct(cycle.changePct)}</dd>
                        </div>
                    </dl>
                </div>
                <p class="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">${cycleDescription(cycle)}</p>
            </li>`;
        })
        .join('');
}

function ensureTooltip() {
    tooltip = d3.select('body').select('.cycles-tooltip');
    if (tooltip.empty()) {
        tooltip = d3
            .select('body')
            .append('div')
            .attr('class', 'tooltip cycles-tooltip')
            .attr('role', 'presentation')
            .style('opacity', 0)
            .style('pointer-events', 'none');
    }
}

function renderChart(series, cycles, f, t) {
    const container = document.getElementById('cycles-chart');
    if (!container) return;
    if (!series.length) {
        container.innerHTML = '<p class="py-16 text-center text-sm text-muted-foreground">—</p>';
        return;
    }

    container.replaceChildren();
    const width = Math.max(300, Math.floor(container.clientWidth || 900));
    lastWidth = width;
    const isSmall = width < 640;
    const height = isSmall ? 310 : 420;
    const margin = { top: 14, right: 10, bottom: 30, left: isSmall ? 46 : 58 };
    const innerW = Math.max(100, width - margin.left - margin.right);
    const innerH = height - margin.top - margin.bottom;

    const [minDate, maxDate] = d3.extent(series, (d) => d.date);
    const pad = (maxDate - minDate) * 0.01;
    const x = d3
        .scaleUtc()
        .domain([new Date(minDate.getTime() - pad), new Date(maxDate.getTime() + pad)])
        .range([0, innerW]);
    const [minPrice, maxPrice] = d3.extent(series, (d) => d.price);
    const y = d3
        .scaleLog()
        .domain([minPrice * 0.85, maxPrice * 1.25])
        .range([innerH, 0])
        .clamp(true);

    const svg = d3
        .select(container)
        .append('svg')
        .attr('viewBox', `0 0 ${width} ${height}`)
        .attr('width', '100%')
        .attr('role', 'img')
        .attr('aria-label', t.cyclesChartTitle);

    svg.append('defs')
        .append('clipPath')
        .attr('id', 'cycles-clip')
        .append('rect')
        .attr('width', innerW)
        .attr('height', innerH);
    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
    const plot = g.append('g').attr('clip-path', 'url(#cycles-clip)');

    plot.selectAll('rect.cycle-band')
        .data(cycles)
        .join('rect')
        .attr('class', (d) => `market-area ${d.type}`)
        .attr('x', (d) => x(d.start))
        .attr('width', (d) => Math.max(0, x(d.end) - x(d.start)))
        .attr('y', 0)
        .attr('height', innerH)
        .append('title')
        .text((d) => cycleName(d));

    g.append('g')
        .attr('class', 'axis axis--y grid')
        .call(
            d3
                .axisLeft(y)
                .ticks(isSmall ? 4 : 6)
                .tickFormat(f.axisPrice)
                .tickSize(-innerW)
        )
        .call((axis) => axis.select('.domain').remove());

    g.append('g')
        .attr('class', 'axis axis--x')
        .attr('transform', `translate(0,${innerH})`)
        .call(
            d3
                .axisBottom(x)
                .ticks(d3.utcYear.every(isSmall ? 4 : 2))
                .tickFormat(d3.utcFormat('%Y'))
                .tickSizeOuter(0)
        );

    plot.append('path')
        .datum(series)
        .attr('class', 'line')
        .attr('vector-effect', 'non-scaling-stroke')
        .attr(
            'd',
            d3
                .line()
                .x((d) => x(d.date))
                .y((d) => y(d.price))
        );

    const focusLine = g.append('line').attr('class', 'hover-line').attr('y1', 0).attr('y2', innerH).style('opacity', 0);
    const focusDot = g.append('circle').attr('class', 'hover-dot').attr('r', 3.5).style('opacity', 0);

    const bisect = d3.bisector((d) => d.date).center;
    const overlay = g
        .append('rect')
        .attr('width', innerW)
        .attr('height', innerH)
        .attr('fill', 'transparent')
        .style('cursor', 'crosshair');

    ensureTooltip();

    overlay
        .on('pointermove', (event) => {
            const [mx] = d3.pointer(event, g.node());
            const date = x.invert(Math.max(0, Math.min(innerW, mx)));
            const point = series[bisect(series, date)];
            if (!point) return;

            focusLine.attr('x1', x(point.date)).attr('x2', x(point.date)).style('opacity', 1);
            focusDot.attr('cx', x(point.date)).attr('cy', y(point.price)).style('opacity', 1);

            const phase = cycles.find((c) => point.date >= c.start && point.date <= c.end);
            const phaseHtml = phase
                ? `<span class="mt-1 flex items-center gap-1.5 text-xs">
                       <span class="inline-block h-1.5 w-1.5 rounded-full" style="background-color:${phase.type === 'bull' ? '#16a34a' : '#dc2626'}"></span>
                       <span class="${phase.type === 'bull' ? 'cycle-bull' : 'cycle-bear'}">${cycleName(phase)}</span>
                   </span>`
                : '';

            tooltip
                .html(
                    `<span class="font-mono text-xs text-muted-foreground">${f.fmtDate(point.date)}</span>
                     <strong class="block font-mono text-base">${f.price(point.price)}</strong>
                     ${phaseHtml}`
                );
            const tipNode = tooltip.node();
            const tipW = tipNode.offsetWidth;
            const margin = 8;
            const minLeft = window.scrollX + margin;
            const maxLeft = window.scrollX + document.documentElement.clientWidth - tipW - margin;
            const minTop = window.scrollY + margin;
            let left = event.pageX + 14;
            if (left > maxLeft) left = event.pageX - tipW - 14;
            left = Math.max(minLeft, Math.min(left, maxLeft));
            let top = event.pageY - 28;
            if (top < minTop) top = event.pageY + 18;
            tooltip.style('left', `${Math.round(left)}px`).style('top', `${Math.round(top)}px`).style('opacity', 1);
        })
        .on('pointerleave', () => {
            focusLine.style('opacity', 0);
            focusDot.style('opacity', 0);
            tooltip.style('opacity', 0);
        });
}

function renderAll() {
    const { series, cycles } = pageData;
    if (!series.length || !cycles.length) return;
    const t = translations[state.lang] || {};
    const f = makeFormatters(state.lang);
    renderSummary(cycles, f, t, state.lang);
    renderList(cycles, f, t, state.lang);
    renderChart(series, cycles, f, t);
}

function setupResize() {
    if (resizeObserver || typeof ResizeObserver === 'undefined') return;
    const container = document.getElementById('cycles-chart');
    if (!container) return;
    lastWidth = Math.floor(container.clientWidth);
    resizeObserver = new ResizeObserver(() => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            const target = document.getElementById('cycles-chart');
            if (!target) return;
            const width = Math.floor(target.clientWidth);
            if (Math.abs(width - lastWidth) < 8) return;
            const t = translations[state.lang] || {};
            renderChart(pageData.series, pageData.cycles, makeFormatters(state.lang), t);
        }, 120);
    });
    resizeObserver.observe(container);
}

export function renderCyclesPage({ priceData, cyclesData }) {
    const series = buildSeries(priceData);
    pageData = { series, cycles: enrichCycles(cyclesData, series) };
    renderAll();
    setupResize();
}
