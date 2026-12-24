import './index.css';
import { initContentPage } from './modules/page.js';
import { renderCyclesPage } from './modules/cycles.js';

async function loadJson(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json();
}

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const [priceData, cyclesData] = await Promise.all([
            loadJson('bitcoin-price-history.json'),
            loadJson('market-cycles.json'),
        ]);

        await initContentPage({
            onLanguageChange: () => renderCyclesPage({ priceData, cyclesData }),
        });
    } catch (error) {
        console.error('Error initializing cycles page:', error);
        const chart = document.getElementById('cycles-chart');
        if (chart) {
            chart.innerHTML =
                '<p class="py-16 text-center text-sm text-muted-foreground">No se pudieron cargar los datos de ciclos.</p>';
        }
    }
});
