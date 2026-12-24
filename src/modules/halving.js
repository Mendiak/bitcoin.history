import * as d3 from 'd3';
import { getTranslation } from './i18n.js';
import { trackEvent } from './utils.js';
import { formatNumber, formatInteger } from './currency.js';

const halvingData = [
    { year: 2009, reward: 50, inflation: 100, supply: 1300000, era: 'Genesis' },
    { year: 2012, reward: 25, inflation: 12, supply: 10500000, era: '1st Halving' },
    { year: 2016, reward: 12.5, inflation: 4, supply: 15750000, era: '2nd Halving' },
    { year: 2020, reward: 6.25, inflation: 1.8, supply: 18375000, era: '3rd Halving' },
    { year: 2024, reward: 3.125, inflation: 0.8, supply: 19687500, era: '4th Halving' },
    { year: 2028, reward: 1.5625, inflation: 0.4, supply: 20343750, era: '5th Halving' },
];

const formatBtc = (value) => formatNumber(value, 0, 4);

let currentEraIndex = 4; // Empezamos en 2024

let emissionResizeObserver;
let emissionResizeTimer;
let emissionLastWidth = 0;

export function initHalvingInfographic() {
    renderSelectors();
    updateEraInfo();
    renderEmissionChart();
    setupEmissionResize();
}

const ERA_BTN_BASE =
    'era-btn inline-flex h-10 min-w-[4.25rem] items-center justify-center border px-4 font-mono text-sm transition-colors';
const ERA_BTN_ACTIVE = `${ERA_BTN_BASE} border-bitcoin-orange bg-bitcoin-orange font-semibold text-[#160d02]`;
const ERA_BTN_INACTIVE = `${ERA_BTN_BASE} border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground`;

function renderSelectors() {
    const container = document.getElementById('halving-selector');
    if (!container) return;

    container.replaceChildren();
    container.className = 'mb-8 flex flex-wrap gap-2';

    halvingData.forEach((d, index) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = index === currentEraIndex ? ERA_BTN_ACTIVE : ERA_BTN_INACTIVE;
        btn.setAttribute('aria-pressed', String(index === currentEraIndex));
        btn.textContent = d.year;
        btn.onclick = () => {
            currentEraIndex = index;
            trackEvent('select_halving_era', { year: d.year });
            updateUI();
        };
        container.appendChild(btn);
    });
}

function updateUI() {
    // Actualizar botones
    const buttons = document.querySelectorAll('.era-btn');
    buttons.forEach((btn, i) => {
        const active = i === currentEraIndex;
        btn.className = active ? ERA_BTN_ACTIVE : ERA_BTN_INACTIVE;
        btn.setAttribute('aria-pressed', String(active));
    });

    updateEraInfo();
}

function updateEraInfo() {
    const data = halvingData[currentEraIndex];
    const rewardText = formatBtc(data.reward);
    document.getElementById('current-reward').textContent = `${rewardText} BTC`;
    document.getElementById('current-inflation').textContent = `${formatNumber(data.inflation, 0, 1)}%`;
    document.getElementById('total-supply').textContent = `${formatInteger(data.supply)} BTC`;

    // Actualizar indicador visual estático
    const emissionRateEl = document.getElementById('current-emission-rate');
    if (emissionRateEl) {
        emissionRateEl.textContent = rewardText;
    }

    // Inyectar la historia de la era
    const storyText = document.getElementById('era-story-text');
    if (storyText) {
        const stories = getTranslation('halvingStories');
        storyText.textContent = stories[data.year] || '';
    }

    const desc = document.getElementById('halving-description');
    if (desc) {
        const isPast = data.year <= new Date().getFullYear();
        const key = isPast ? 'halvingDescPast' : 'halvingDescFuture';
        let translation = getTranslation(key);
        translation = translation.replace('{year}', data.year).replace('{reward}', rewardText);
        desc.textContent = translation;
    }
}

function renderEmissionChart() {
    const container = d3.select('#emission-chart');
    const node = container.node();
    if (!node) return;
    const measured = Math.floor(node.clientWidth || node.getBoundingClientRect().width || 480);
    const width = Math.max(240, measured);
    emissionLastWidth = measured;
    const isSmall = width < 420;
    const height = 250;
    const margin = { top: 10, right: isSmall ? 12 : 20, bottom: 40, left: isSmall ? 44 : 60 }; // Reduced top margin

    container.html(''); // Limpiar

    const svg = container
        .append('svg')
        .attr('viewBox', `0 0 ${width} ${height}`)
        .attr('width', '100%')
        .attr('aria-hidden', 'true')
        .style('display', 'block')
        .style('height', 'auto');

    const x = d3
        .scaleLinear()
        .domain([2009, 2040])
        .range([margin.left, width - margin.right]);

    const y = d3
        .scaleLinear()
        .domain([0, 22000000]) // Tightened domain to fit data better
        .range([height - margin.bottom, margin.top]);

    // Línea de Suministro Total (Teórica)
    const supplyPoints = [];
    let currentSupply = 0;
    const blocksPerYear = 52560; // 6 blocks/hour * 24 hours * 365 days

    for (let year = 2009; year <= 2040; year++) {
        supplyPoints.push({ year, supply: currentSupply });

        // Calcular reward actual basado en el año
        const halvingCount = Math.floor((year - 2009) / 4);
        const currentYearReward = 50 / Math.pow(2, halvingCount);
        currentSupply += currentYearReward * blocksPerYear;
    }

    const line = d3
        .line()
        .x((d) => x(d.year))
        .y((d) => y(d.supply))
        .curve(d3.curveMonotoneX);

    svg.append('path')
        .datum(supplyPoints)
        .attr('fill', 'none')
        .attr('stroke', 'var(--bitcoin-orange)')
        .attr('stroke-width', 2)
        .attr('d', line);

    // Ejes
    svg.append('g')
        .attr('transform', `translate(0,${height - margin.bottom})`)
        .call(
            d3
                .axisBottom(x)
                .ticks(isSmall ? 4 : 5)
                .tickFormat(d3.format('d'))
        )
        .attr('class', 'emission-chart-axis');

    svg.append('g')
        .attr('transform', `translate(${margin.left},0)`)
        .call(
            d3
                .axisLeft(y)
                .ticks(isSmall ? 4 : 5)
                .tickFormat((d) => `${formatNumber(d / 1000000, 0, 1)}M`)
        )
        .attr('class', 'emission-chart-axis');

    // Interactive Tooltip Elements
    const focus = svg.append('g').style('display', 'none');

    focus
        .append('line')
        .attr('class', 'focus-line')
        .attr('y1', margin.top)
        .attr('y2', height - margin.bottom)
        .style('stroke', 'var(--ui-border-strong)')
        .style('stroke-width', 1)
        .style('stroke-dasharray', '3,3');

    focus
        .append('circle')
        .attr('r', 5)
        .attr('fill', 'var(--bitcoin-orange)')
        .attr('stroke', '#fff')
        .attr('stroke-width', 2);

    let tooltip = d3.select('body').select('.halving-tooltip');
    if (tooltip.empty()) {
        tooltip = d3.select('body').append('div').attr('class', 'halving-tooltip').style('opacity', 0);
    }

    const bisectYear = d3.bisector((d) => d.year).left;

    svg.append('rect')
        .attr('width', width)
        .attr('height', height)
        .style('fill', 'none')
        .style('pointer-events', 'all')
        .on('mouseover', () => {
            focus.style('display', null);
            tooltip.style('opacity', 1);
        })
        .on('mouseout', () => {
            focus.style('display', 'none');
            tooltip.style('opacity', 0);
        })
        .on('mousemove', (event) => {
            const x0 = x.invert(d3.pointer(event)[0]);
            const i = bisectYear(supplyPoints, x0, 1);
            const d0 = supplyPoints[i - 1];
            const d1 = supplyPoints[i];
            const d = x0 - d0.year > d1.year - x0 ? d1 : d0;

            focus.attr('transform', `translate(${x(d.year)},0)`);
            focus.select('circle').attr('cy', y(d.supply));

            tooltip.html(
                `
                <div class="flex items-baseline gap-2">
                    <strong class="font-mono text-sm text-bitcoin-orange">${d.year}</strong>
                    <span class="font-mono text-sm font-medium text-foreground">${formatInteger(Math.floor(d.supply))} BTC</span>
                </div>
                <div class="mt-0.5 text-xs text-muted-foreground">${getTranslation('chartTooltipSupply').replace(/[:：]\s*$/, '')}</div>
            `
            );
            const tipW = tooltip.node().offsetWidth;
            const margin = 8;
            const minLeft = window.scrollX + margin;
            const maxLeft = window.scrollX + document.documentElement.clientWidth - tipW - margin;
            let left = event.pageX + 15;
            if (left > maxLeft) left = event.pageX - tipW - 15;
            left = Math.max(minLeft, Math.min(left, maxLeft));
            tooltip.style('left', `${Math.round(left)}px`).style('top', `${Math.round(event.pageY - 28)}px`);
        });
}

function setupEmissionResize() {
    if (emissionResizeObserver || typeof ResizeObserver === 'undefined') return;
    const container = document.getElementById('emission-chart');
    if (!container) return;
    emissionResizeObserver = new ResizeObserver(() => {
        clearTimeout(emissionResizeTimer);
        emissionResizeTimer = setTimeout(() => {
            const target = document.getElementById('emission-chart');
            if (!target) return;
            const width = Math.floor(target.clientWidth);
            if (Math.abs(width - emissionLastWidth) < 8) return;
            renderEmissionChart();
        }, 120);
    });
    emissionResizeObserver.observe(container);
}
