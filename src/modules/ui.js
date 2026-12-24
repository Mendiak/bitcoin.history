import * as d3 from 'd3';
import { state } from './state.js';
import { formatPercent, toDisplayCurrency } from './currency.js';
import { filterMarkers, highlightMarker, focusOnDate } from './chart.js';
import { injectGlossary, trackEvent } from './utils.js';
import { getTranslation, translations } from './i18n.js';
import { renderIcons } from './icons.js';
import { renderFooter } from './footer.js';

let eventModal, glossaryModal;
let eventModalTitle, eventModalBody, eventModalLinks, glossaryModalBody;

export function initUI() {
    renderIcons();

    // Footer compartido por todas las páginas (debe existir antes de enlazar el glosario)
    renderFooter();

    eventModal = document.getElementById('eventModal');
    eventModalTitle = document.getElementById('eventModalLabel');
    eventModalBody = document.getElementById('eventModalBody');
    eventModalLinks = document.getElementById('eventModalLinks');

    glossaryModal = document.getElementById('glossaryModal');
    glossaryModalBody = document.getElementById('glossaryModalBody');

    // Close buttons logic
    document.querySelectorAll('[data-modal-close]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            const modal = e.currentTarget.closest('dialog, [id$="Modal"]');
            if (modal) hideModal(modal);
        });
    });

    // Light dismiss en navegadores sin `closedby` (Safari): clic fuera de la caja del diálogo
    if (!('closedBy' in HTMLDialogElement.prototype)) {
        [eventModal, glossaryModal].forEach((dialog) => {
            if (!dialog) return;
            let pressedOutside = false;
            const outside = (e) => {
                const rect = dialog.getBoundingClientRect();
                return (
                    e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom
                );
            };
            dialog.addEventListener('pointerdown', (e) => {
                pressedOutside = outside(e);
            });
            dialog.addEventListener('pointerup', (e) => {
                if (pressedOutside && outside(e)) dialog.close();
                pressedOutside = false;
            });
        });
    }

    // Auto-rotate "Did You Know" (solo visible, sin hover/foco y con movimiento reducido)
    const didYouKnow = document.getElementById('did-you-know');
    if (didYouKnow) {
        let isVisible = false;
        let isPaused = false;

        const observer = new IntersectionObserver(
            (entries) => {
                isVisible = entries[0].isIntersecting;
            },
            { threshold: 0.4 }
        );
        observer.observe(didYouKnow);

        didYouKnow.addEventListener('mouseenter', () => {
            isPaused = true;
        });
        didYouKnow.addEventListener('mouseleave', () => {
            isPaused = false;
        });
        didYouKnow.addEventListener('focusin', () => {
            isPaused = true;
        });
        didYouKnow.addEventListener('focusout', () => {
            isPaused = false;
        });

        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!reduceMotion) {
            setInterval(() => {
                if (isVisible && !isPaused && !document.hidden) {
                    nextDidYouKnow(translations);
                }
            }, 10000);
        }
    }

    document.getElementById('view-glossary-link').addEventListener('click', (e) => {
        e.preventDefault();
        showGlossaryModal();
    });

    // Tooltip del glosario: accesible con ratón, foco, teclado y táctil
    const tooltip = document.createElement('div');
    tooltip.id = 'glossary-tooltip';
    tooltip.className = 'tooltip glossary-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.setAttribute('aria-hidden', 'true');
    tooltip.hidden = true;
    document.body.appendChild(tooltip);

    let activeTerm = null;
    let hideTimer = null;
    let lastPointerType = 'mouse';

    const positionTooltip = (term) => {
        const rect = term.getBoundingClientRect();
        const tipRect = tooltip.getBoundingClientRect();
        const margin = 8;
        const viewportWidth = document.documentElement.clientWidth;
        let left = rect.left + window.scrollX + rect.width / 2 - tipRect.width / 2;
        left = Math.max(margin, Math.min(left, viewportWidth - tipRect.width - margin));
        let top = rect.top + window.scrollY - tipRect.height - margin;
        if (top < window.scrollY + margin) {
            top = rect.bottom + window.scrollY + margin;
        }
        tooltip.style.left = `${Math.round(left)}px`;
        tooltip.style.top = `${Math.round(top)}px`;
    };

    const hideTooltip = () => {
        clearTimeout(hideTimer);
        tooltip.style.opacity = '0';
        tooltip.setAttribute('aria-hidden', 'true');
        if (activeTerm) activeTerm.removeAttribute('aria-describedby');
        activeTerm = null;
        hideTimer = setTimeout(() => {
            tooltip.hidden = true;
        }, 150);
    };

    const showTooltip = (term) => {
        const termKey = term.getAttribute('data-term');
        const glossary = getTranslation('glossary');
        const definition = glossary && glossary[termKey];
        if (!definition) return;

        clearTimeout(hideTimer);
        if (activeTerm && activeTerm !== term) activeTerm.removeAttribute('aria-describedby');

        activeTerm = term;
        const strong = document.createElement('strong');
        strong.textContent = termKey;
        tooltip.replaceChildren(strong, document.createElement('br'), document.createTextNode(definition));
        tooltip.hidden = false;
        tooltip.setAttribute('aria-hidden', 'false');
        positionTooltip(term);
        tooltip.style.opacity = '1';
        term.setAttribute('aria-describedby', tooltip.id);
    };

    const termFromEvent = (e) => {
        const target = e.target instanceof Element ? e.target : null;
        return target ? target.closest('.glossary-term') : null;
    };

    document.addEventListener('pointerdown', (e) => {
        lastPointerType = e.pointerType || 'mouse';
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && activeTerm) {
            hideTooltip();
            return;
        }
        lastPointerType = 'keyboard';
    });

    document.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        const term = termFromEvent(e);
        if (term && term !== activeTerm) showTooltip(term);
    });

    document.addEventListener('pointerout', (e) => {
        if (e.pointerType === 'touch') return;
        const term = termFromEvent(e);
        if (!term || term !== activeTerm) return;
        const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
        if (to && (term.contains(to) || tooltip.contains(to))) return;
        hideTooltip();
    });

    tooltip.addEventListener('pointerenter', () => clearTimeout(hideTimer));
    tooltip.addEventListener('pointerleave', hideTooltip);

    document.addEventListener('focusin', (e) => {
        if (lastPointerType === 'touch') return;
        const term = termFromEvent(e);
        if (term) showTooltip(term);
    });

    document.addEventListener('focusout', (e) => {
        const term = termFromEvent(e);
        if (!term || term !== activeTerm) return;
        const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
        if (to && (term.contains(to) || tooltip.contains(to))) return;
        hideTooltip();
    });

    document.addEventListener('click', (e) => {
        const term = termFromEvent(e);
        if (term) {
            if (lastPointerType === 'touch' && activeTerm === term) {
                hideTooltip();
            } else {
                showTooltip(term);
            }
        } else if (activeTerm && !(e.target instanceof Node && tooltip.contains(e.target))) {
            hideTooltip();
        }
    });

    window.addEventListener(
        'scroll',
        () => {
            if (activeTerm) hideTooltip();
        },
        { passive: true }
    );
}

function showModal(modal) {
    if (!modal) return;
    if (typeof modal.showModal === 'function') {
        if (!modal.open) modal.showModal();
    } else {
        modal.setAttribute('open', '');
    }
}

function hideModal(modal) {
    if (!modal) return;
    if (typeof modal.close === 'function') {
        if (modal.open) modal.close();
    } else {
        modal.removeAttribute('open');
    }
}

function stripEmojis(text) {
    return text.replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '').trim();
}

let priceSeries = [];

/**
 * Serie de precios para calcular el impacto real de cada evento.
 * Se llama una vez tras cargar los datos.
 */
export function setPriceSeries(priceData) {
    if (!priceData || !Array.isArray(priceData.prices)) return;

    priceSeries = priceData.prices
        .map(([timestamp, value]) => {
            const date = new Date(timestamp);
            return { date, price: toDisplayCurrency(value, date) };
        })
        .filter((d) => Number.isFinite(d.price) && d.price > 0)
        .sort((a, b) => a.date - b.date);
}

function priceAt(date) {
    if (!priceSeries.length) return null;

    const index = d3.bisector((d) => d.date).center(priceSeries, date);
    const point = priceSeries[index];
    return point ? point.price : null;
}

function computeImpact(eventDate) {
    const basePrice = priceAt(eventDate);
    const lastDate = priceSeries.length ? priceSeries[priceSeries.length - 1].date : null;
    if (!basePrice || !lastDate) return null;

    const windows = [30, 90, 365].map((days) => {
        const target = new Date(eventDate.getTime() + days * 86400000);
        if (target > lastDate) return { days, pct: null, price: null };

        const price = priceAt(target);
        return { days, price, pct: price ? (price / basePrice - 1) * 100 : null };
    });

    const from = new Date(eventDate.getTime() - 30 * 86400000);
    const to = new Date(Math.min(eventDate.getTime() + 365 * 86400000, lastDate.getTime()));

    return { windows, sparkline: buildSparkline(from, to, eventDate) };
}

function buildSparkline(from, to, eventDate) {
    const points = priceSeries.filter((d) => d.date >= from && d.date <= to);
    if (points.length < 2) return '';

    const width = 240;
    const height = 44;
    const padding = 3;
    const x = d3.scaleTime().domain([from, to]).range([0, width]);
    const y = d3
        .scaleLog()
        .domain(d3.extent(points, (d) => d.price))
        .range([height - padding, padding]);
    const path = d3
        .line()
        .x((d) => x(d.date))
        .y((d) => y(d.price))(points);
    const markerX = Math.max(0, Math.min(width, x(eventDate)));

    return `
        <svg viewBox="0 0 ${width} ${height}" class="mt-5 h-9 w-full" preserveAspectRatio="none" aria-hidden="true">
            <line x1="${markerX}" y1="0" x2="${markerX}" y2="${height}" stroke="currentColor" stroke-width="1"
                stroke-dasharray="2 3" class="text-border"></line>
            <path d="${path}" fill="none" stroke="#f7931a" stroke-width="1.5" vector-effect="non-scaling-stroke"></path>
        </svg>
    `;
}

function renderImpact(event) {
    const eventDate = event._date || asDate(event.date);
    const impact = computeImpact(eventDate);
    if (!impact) return '';

    const cells = impact.windows
        .map(({ days, pct }) => {
            const hasValue = pct !== null;
            const color = hasValue ? (pct >= 0 ? 'delta-up' : 'delta-down') : 'text-muted-foreground';
            const value = hasValue ? formatPercent(pct, { digits: 1, sign: true }) : '—';
            const unit = state.lang === 'es' ? 'días' : 'days';

            return `
            <div>
                <span class="block text-xs text-muted-foreground">+${days} ${unit}</span>
                <span class="font-mono text-lg sm:text-2xl font-semibold ${color}">${value}</span>
            </div>
        `;
        })
        .join('');

    return `
        <div class="mt-2 border-t border-border pt-6">
            <p class="editorial-label text-bitcoin-orange mb-4">${getTranslation('eventImpactTitle')}</p>
            <div class="grid grid-cols-3 gap-2 sm:gap-4">${cells}</div>
            ${impact.sparkline}
            <p class="mt-4 text-[13px] leading-relaxed text-muted-foreground">${getTranslation('impactDisclaimer')}</p>
        </div>
    `;
}

export function showEventModal(d) {
    if (!eventModal) initUI();

    eventModalTitle.textContent = stripEmojis(d['title_' + state.lang]);

    const glossary = getTranslation('glossary');
    const fullDescription = d['description_full_' + state.lang];
    const processedDescription = injectGlossary(fullDescription, glossary);

    const descriptionHTML = processedDescription
        .split('\n\n')
        .map((p) => `<p class="mb-5 text-base leading-relaxed text-foreground/90">${p.replace(/\n/g, '<br>')}</p>`)
        .join('');
    eventModalBody.innerHTML = descriptionHTML + renderImpact(d);

    eventModalLinks.replaceChildren();
    if (d.links && d.links.length > 0) {
        d.links.forEach((link) => {
            const linkEl = document.createElement('a');
            linkEl.href = link.url;
            linkEl.textContent = link['text_' + state.lang];
            linkEl.className =
                'inline-flex h-10 items-center gap-2 border border-border px-3.5 text-sm font-medium text-foreground hover:border-foreground/40 hover:bg-muted transition-colors';
            linkEl.target = '_blank';
            linkEl.rel = 'noopener noreferrer';
            linkEl.innerHTML += '<i data-lucide="external-link" class="w-3 h-3"></i>';
            eventModalLinks.appendChild(linkEl);
        });
        renderIcons();
    }
    showModal(eventModal);
}

export function showGlossaryModal() {
    if (!glossaryModal) initUI();

    const glossary = getTranslation('glossary');
    const terms = Object.keys(glossary).sort();

    let html = '<div class="space-y-6">';
    terms.forEach((term) => {
        html += `
            <div class="glossary-item pb-5 border-b border-border last:border-0">
                <h3 class="text-[15px] font-semibold text-bitcoin-orange mb-1.5">${term}</h3>
                <p class="text-base leading-relaxed text-muted-foreground">${glossary[term]}</p>
            </div>
        `;
    });
    html += '</div>';

    glossaryModalBody.innerHTML = html;
    showModal(glossaryModal);
}

// Clave i18n por categoría (el color lo aporta la clase category-* de index.css)
const CATEGORY_META = {
    Technology: { labelKey: 'filterTech' },
    Adoption: { labelKey: 'filterAdoption' },
    Market: { labelKey: 'filterMarket' },
    Regulation: { labelKey: 'filterRegulation' },
    Security: { labelKey: 'filterSecurity' },
    Halving: { labelKey: 'filterHalving' },
};

const asDate = (value) => (value instanceof Date ? value : new Date(value));

const formatTimelineDate = (date) => d3.utcFormat(state.lang === 'es' ? '%d %b' : '%b %d')(date);

const eventTitle = (event) => stripEmojis(event['title_' + state.lang] || '');

const categoryLabel = (event) => {
    const meta = CATEGORY_META[event.category];
    return (meta && getTranslation(meta.labelKey)) || event.category || '';
};

export function renderTimeline(eventsData, onEventClick) {
    const timelineContainer = document.getElementById('events-timeline');
    if (!timelineContainer) return;

    timelineContainer.replaceChildren();

    const events = eventsData
        .map((event) => ({ ...event, _date: asDate(event.date) }))
        .sort((a, b) => a._date - b._date);

    // Un capítulo por año: la lista se lee como un archivo, no como una pared de filas.
    const byYear = d3.group(events, (event) => event._date.getFullYear());

    byYear.forEach((yearEvents, year) => {
        const section = document.createElement('section');
        section.className = 'timeline-year';
        section.dataset.year = year;

        const header = document.createElement('div');
        header.className = 'timeline-year-label';
        header.innerHTML = `<span class="timeline-year-number">${year}</span>`;
        section.appendChild(header);

        const list = document.createElement('div');
        list.className = 'timeline-year-items';

        yearEvents.forEach((event) => {
            const categoryClass = (event.category || '').toLowerCase();

            const item = document.createElement('a');
            item.href = '#chart-container';
            item.className = 'timeline-item group';
            item.dataset.category = event.category || '';
            item.__event = event;
            item.innerHTML = `
                <span class="timeline-dot category-${categoryClass}" aria-hidden="true"></span>
                <span class="timeline-text">
                    <span class="timeline-title">${eventTitle(event)}</span>
                    <span class="timeline-category">${categoryLabel(event)}</span>
                </span>
                <time class="timeline-date" datetime="${event._date.toISOString().slice(0, 10)}">${formatTimelineDate(event._date)}</time>
            `;

            item.addEventListener('mouseenter', () => highlightMarker(event._date, true));
            item.addEventListener('mouseleave', () => highlightMarker(event._date, false));
            item.addEventListener('click', (e) => {
                e.preventDefault();
                if (onEventClick) onEventClick(event);
            });

            list.appendChild(item);
        });

        section.appendChild(list);
        timelineContainer.appendChild(section);
    });
}

/**
 * Muestra u oculta eventos y elimina del DOM los años que se quedan vacíos.
 */
export function filterTimeline(category) {
    document.querySelectorAll('#events-timeline .timeline-year').forEach((section) => {
        let visible = 0;

        section.querySelectorAll('.timeline-item').forEach((item) => {
            const show = category === 'all' || item.dataset.category === category;
            item.hidden = !show;
            if (show) visible++;
        });

        section.hidden = visible === 0;
    });
}

export function updateTimelineLanguage() {
    document.querySelectorAll('#events-timeline .timeline-item').forEach((item) => {
        const event = item.__event;
        if (!event) return;

        item.querySelector('.timeline-title').textContent = eventTitle(event);
        item.querySelector('.timeline-category').textContent = categoryLabel(event);

        const dateEl = item.querySelector('.timeline-date');
        dateEl.textContent = formatTimelineDate(event._date);
        dateEl.setAttribute('datetime', event._date.toISOString().slice(0, 10));
    });
}

export function setupFilters(categories, translations, onFilterChange) {
    const filterContainer = d3.select('#event-filters');
    filterContainer.html(''); // Clear

    const baseClass =
        'inline-flex h-9 flex-shrink-0 items-center gap-2 border border-border px-3.5 text-[13px] font-medium text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors';
    const activeClass =
        'inline-flex h-9 flex-shrink-0 items-center gap-2 border border-bitcoin-orange bg-bitcoin-orange/[0.08] px-3.5 text-[13px] font-semibold text-foreground transition-colors';

    // Mapeo de colores por categoría (coherente con index.css)
    const categoryColors = {
        Technology: '#5b9bb0',
        Adoption: '#7fa36b',
        Market: '#9b7fd4',
        Regulation: '#c9707a',
        Security: '#6b86b5',
        Halving: '#f7931a',
        all: '#71717a',
    };

    filterContainer
        .selectAll('button')
        .data(categories)
        .enter()
        .append('button')
        .attr('type', 'button')
        .attr('class', baseClass)
        .attr('id', (d) => `filter-${d.id}`)
        .attr('aria-pressed', (d) => String(d.id === state.activeFilter))
        .html((d) => {
            const color = categoryColors[d.id] || categoryColors['all'];
            const label = d.i18nKey ? `<span data-i18n-key="${d.i18nKey}"></span>` : d.id;
            return `
                <span class="h-2 w-2 flex-shrink-0 rounded-full" style="background-color: ${color}" aria-hidden="true"></span>
                ${label}
            `;
        })
        .on('click', (event, d) => {
            state.activeFilter = d.id;
            trackEvent('filter_events', { category: d.id });
            filterContainer.selectAll('button').attr('class', baseClass).attr('aria-pressed', 'false');

            d3.select(`#filter-${d.id}`).attr('class', activeClass).attr('aria-pressed', 'true');

            // Filter Chart
            filterMarkers(d.id);

            // Filter Timeline
            filterTimeline(d.id);

            if (onFilterChange) onFilterChange(d.id);
        });

    // Set active
    d3.select(`#filter-${state.activeFilter}`).attr('class', activeClass).attr('aria-pressed', 'true');
}

// ... existing imports ...

export function renderEducationalContent(translations) {
    const t = translations[state.lang];
    if (!t) return;

    // 1. Did You Know
    if (t.didYouKnow && t.didYouKnow.length > 0) {
        const fact = t.didYouKnow[state.currentFactIndex % t.didYouKnow.length];
        const container = document.getElementById('did-you-know');
        const titleEl = document.getElementById('did-you-know-title');
        const textEl = document.getElementById('did-you-know-text');
        const contentEl = document.getElementById('did-you-know-content');

        if (container && titleEl && textEl) {
            titleEl.textContent = t.didYouKnowTitle;
            textEl.textContent = fact.text;
            container.style.display = 'block';

            // Click interaction
            contentEl.onclick = () => {
                if (fact.date) {
                    focusOnDate(fact.date);
                }
            };

            // Tooltip or cursor style if date exists
            contentEl.disabled = !fact.date;
            contentEl.style.cursor = fact.date ? 'pointer' : 'default';
            if (fact.date) {
                contentEl.title = state.lang === 'es' ? 'Haz clic para ver en el gráfico' : 'Click to see on chart';
            } else {
                contentEl.title = '';
            }
        }
    }

    // 2. Quote
    if (t.quotes && t.quotes.length > 0) {
        const randomQuote = t.quotes[Math.floor(Math.random() * t.quotes.length)];
        const quoteEl = document.getElementById('footer-quote');

        if (quoteEl) {
            quoteEl.innerHTML = `&ldquo;${randomQuote.text}&rdquo; <br> <small>&mdash; ${randomQuote.author}</small>`;
        }
    }
}

export function nextDidYouKnow(translations) {
    state.currentFactIndex++;
    renderEducationalContent(translations);
}

export function renderMarketCycleLegend(translations) {
    const legendEl = document.getElementById('chart-legend');
    if (!legendEl) return;

    // Recordamos si el gráfico dibujó la línea de datos ficticios
    if (legendEl.dataset.hasFictitious === undefined) {
        legendEl.dataset.hasFictitious = legendEl.style.display === 'none' ? 'false' : 'true';
    }
    if (legendEl.firstElementChild) {
        legendEl.firstElementChild.hidden = legendEl.dataset.hasFictitious === 'false';
    }

    const childrenToRemove = Array.from(legendEl.children).slice(1);
    childrenToRemove.forEach((child) => legendEl.removeChild(child));

    const bullLegendItem = document.createElement('div');
    bullLegendItem.className = 'flex items-center gap-2';
    bullLegendItem.innerHTML = `
        <span class="inline-block h-2.5 w-2.5 border border-[#16a34a]/70 bg-[#16a34a]/25" aria-hidden="true"></span>
        <span class="text-[13px] text-muted-foreground" data-i18n-key="legendBullMarket">${translations[state.lang].legendBullMarket}</span>
    `;
    legendEl.appendChild(bullLegendItem);

    const bearLegendItem = document.createElement('div');
    bearLegendItem.className = 'flex items-center gap-2';
    bearLegendItem.innerHTML = `
        <span class="inline-block h-2.5 w-2.5 border border-[#dc2626]/70 bg-[#dc2626]/25" aria-hidden="true"></span>
        <span class="text-[13px] text-muted-foreground" data-i18n-key="legendBearMarket">${translations[state.lang].legendBearMarket}</span>
    `;
    legendEl.appendChild(bearLegendItem);

    legendEl.style.display = 'flex';
}

/**
 * Sincroniza el botón de escala (icono + etiqueta) con el estado actual.
 */
export function renderScaleButton() {
    const button = document.getElementById('scale-toggle');
    if (!button) return;

    const isLog = state.scale === 'log';
    const label = getTranslation(isLog ? 'scaleLog' : 'scaleLinear');

    button.innerHTML = `<i data-lucide="${isLog ? 'maximize-2' : 'trending-up'}" class="w-3.5 h-3.5" aria-hidden="true"></i><span>${label}</span>`;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(isLog));

    renderIcons();
}
