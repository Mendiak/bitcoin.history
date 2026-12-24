import * as d3 from 'd3';
import { state } from './state.js';
import { getTranslation } from './i18n.js';
import { formatPrice, formatInteger } from './currency.js';

export function calculateStats(priceData, livePrice = null) {
    if (!priceData || !priceData.prices) return { ath: 0, athDate: null, currentPrice: 0, daysSinceGenesis: 0 };

    // priceData.prices is an array of arrays: [[timestamp, price], ...]
    const prices = priceData.prices.map((d) => d[1]);

    const ath = d3.max(prices);
    const athIndex = d3.maxIndex(priceData.prices, (d) => d[1]);
    const athDate = athIndex >= 0 ? new Date(priceData.prices[athIndex][0]) : null;

    // Use livePrice if available, otherwise fallback to last data point
    const currentPrice = livePrice ? livePrice : prices[prices.length - 1];
    const lastPoint = priceData.prices[priceData.prices.length - 1];
    const currentDate = livePrice ? new Date() : lastPoint ? new Date(lastPoint[0]) : new Date();
    const isLive = !!livePrice;

    // Genesis Date: 2009-01-03
    const genesisDate = new Date('2009-01-03');
    const now = new Date();
    const daysSinceGenesis = Math.floor((now - genesisDate) / (1000 * 60 * 60 * 24));

    return {
        ath,
        athDate,
        currentPrice,
        currentDate,
        daysSinceGenesis,
        isLive,
    };
}

const formatDayCount = (value) => formatInteger(value);

export function renderStats(stats, containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const formatDate = d3.utcFormat(state.lang === 'es' ? '%d %b %Y' : '%b %d, %Y');
    const athDate = stats.athDate ? formatDate(stats.athDate) : '';
    const currentDate = stats.currentDate || new Date();

    container.innerHTML = `
        <div class="grid grid-cols-1 gap-8 border-b border-border py-10 sm:grid-cols-3 sm:gap-10">
            <div>
                <p class="editorial-label mb-3">${getTranslation('statATHSub')}</p>
                <p class="font-mono text-3xl font-semibold tracking-tight text-bitcoin-orange sm:text-4xl">${formatPrice(stats.ath, stats.athDate, { min: 0, max: 0 })}</p>
                ${athDate ? `<p class="mt-2 text-sm text-muted-foreground">${athDate}</p>` : ''}
            </div>
            <div>
                <p class="editorial-label mb-3">${getTranslation('statDaysGenesisSub')}</p>
                <p class="font-mono text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                    ${formatDayCount(stats.daysSinceGenesis)}
                    <span class="ml-1 font-sans text-base font-normal text-muted-foreground">${getTranslation('statDaysUnit')}</span>
                </p>
            </div>
            <div>
                <p class="editorial-label mb-3 flex items-center gap-2">
                    ${getTranslation('statCurrentPriceSub')}
                    ${
                        stats.isLive
                            ? `<span class="inline-flex items-center gap-1.5 text-xs font-normal text-muted-foreground"><span class="h-1.5 w-1.5 rounded-full bg-green-500" aria-hidden="true"></span><span class="sr-only">${state.lang === 'es' ? 'En vivo' : 'Live'}</span></span>`
                            : ''
                    }
                </p>
                <p class="font-mono text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">${formatPrice(stats.currentPrice, currentDate, { min: 2, max: 2 })}</p>
            </div>
        </div>
    `;
}
