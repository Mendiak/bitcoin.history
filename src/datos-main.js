import './index.css';
import { initContentPage } from './modules/page.js';
import { state } from './modules/state.js';

async function loadJson(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json();
}

function updateDataStats(priceData, eventsData) {
    const lang = state.lang;
    const locale = lang === 'es' ? 'es-ES' : 'en-US';
    const prices = priceData?.prices || [];

    const startEl = document.getElementById('data-stat-start');
    const closesEl = document.getElementById('data-stat-closes');
    const eventsEl = document.getElementById('data-stat-events');

    if (startEl && prices.length) {
        startEl.textContent = new Intl.DateTimeFormat(locale, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
        }).format(new Date(prices[0][0]));
    }
    if (closesEl && prices.length)
        closesEl.textContent = new Intl.NumberFormat(locale, { useGrouping: 'always' }).format(prices.length);
    if (eventsEl && Array.isArray(eventsData))
        eventsEl.textContent = new Intl.NumberFormat(locale, { useGrouping: 'always' }).format(eventsData.length);

    // Mantener el JSON-LD del Dataset alineado con la serie real
    const ldEl = document.getElementById('data-structured-data');
    if (ldEl && prices.length) {
        try {
            const json = JSON.parse(ldEl.textContent);
            const start = new Date(prices[0][0]).toISOString().slice(0, 10);
            const end = new Date(prices[prices.length - 1][0]).toISOString().slice(0, 10);
            const dataset = json['@graph']?.find((node) => node['@type'] === 'Dataset');
            const article = json['@graph']?.find((node) => node['@type'] === 'Article');
            if (dataset) {
                dataset.name = `Precio histórico de Bitcoin (${start.slice(0, 4)}–${end.slice(0, 4)})`;
                dataset.temporalCoverage = `${start}/${end}`;
                dataset.dateModified = end;
            }
            if (article) article.dateModified = end;
            ldEl.textContent = JSON.stringify(json);
        } catch (error) {
            console.warn('No se pudo actualizar el JSON-LD de datos:', error);
        }
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const [priceData, eventsData] = await Promise.all([
            loadJson('bitcoin-price-history.json'),
            loadJson('events.json'),
        ]);

        await initContentPage({
            onLanguageChange: () => updateDataStats(priceData, eventsData),
        });
    } catch (error) {
        console.error('Error initializing data page:', error);
        await initContentPage();
    }
});
