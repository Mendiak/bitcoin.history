import { state } from './state.js';
import { trackEvent } from './utils.js';

/**
 * Modo de moneda / formato:
 *   - 'usd': dólares con formato americano (1,234.56 $)
 *   - 'eur': euros con formato europeo (1.234,56 €) usando el tipo de cambio
 *            histórico EUR/USD (base BCE vía Frankfurter) de la fecha de cada dato.
 */
export const CURRENCY_STORAGE_KEY = 'bitcoinHistoryCurrency';
const RATES_URL = '/eur-usd-history.json';

const EUR_LANGS = new Set([
    'es',
    'fr',
    'de',
    'it',
    'pt',
    'nl',
    'ca',
    'gl',
    'eu',
    'fi',
    'el',
    'sv',
    'da',
    'no',
    'nb',
    'is',
    'pl',
    'cs',
    'sk',
    'hu',
    'ro',
    'bg',
    'hr',
    'sl',
    'et',
    'lv',
    'lt',
    'mt',
    'ga',
]);
const EUR_REGIONS = new Set([
    'es',
    'fr',
    'de',
    'it',
    'pt',
    'nl',
    'be',
    'at',
    'ie',
    'fi',
    'gr',
    'ee',
    'lv',
    'lt',
    'lu',
    'mt',
    'cy',
    'sk',
    'si',
    'hr',
]);
const NON_EUR_REGIONS = new Set([
    'us',
    'ca',
    'au',
    'nz',
    'gb',
    'mx',
    'ar',
    'cl',
    'co',
    'pe',
    've',
    'uy',
    'py',
    'bo',
    'ec',
    'cr',
    'pa',
    'do',
    'gt',
    'hn',
    'ni',
    'sv',
    'pr',
    'br',
    'cu',
    'jp',
    'cn',
    'kr',
    'in',
    'id',
    'ph',
    'th',
    'vn',
    'tr',
    'ru',
    'ua',
    'jp',
    'cn',
    'kr',
    'in',
    'id',
    'ph',
    'th',
    'vn',
    'tr',
]);

let rates = {};
let rateDates = [];
let ratesLoaded = false;
let loadPromise = null;

/** Devuelve la moneda preferida: guardada, o deducida del navegador. */
export function guessCurrency() {
    try {
        const stored = localStorage.getItem(CURRENCY_STORAGE_KEY);
        if (stored === 'usd' || stored === 'eur') return stored;
    } catch {
        // Sin almacenamiento: seguimos con la preferencia del navegador
    }
    const locale = (navigator.language || 'en-US').toLowerCase();
    const [lang, region = ''] = locale.split('-');
    if (EUR_REGIONS.has(region)) return 'eur';
    if (EUR_LANGS.has(lang) && !NON_EUR_REGIONS.has(region)) return 'eur';
    return 'usd';
}

export async function loadEurRates() {
    if (ratesLoaded) return;
    if (!loadPromise) {
        loadPromise = fetch(RATES_URL)
            .then((res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.json();
            })
            .then((json) => {
                rates = json && json.rates ? json.rates : json || {};
                rateDates = Object.keys(rates).sort();
            })
            .catch((error) => {
                console.warn('No se pudieron cargar los tipos de cambio EUR/USD:', error);
                rates = {};
                rateDates = [];
            })
            .finally(() => {
                ratesLoaded = true;
            });
    }
    await loadPromise;
}

/** Tipo de cambio EUR por 1 USD para la fecha dada (o el último disponible anterior). */
export function eurRateAt(dateLike) {
    if (!rateDates.length) return 1;
    let key;
    if (dateLike instanceof Date) key = dateLike.toISOString().slice(0, 10);
    else if (typeof dateLike === 'number') key = new Date(dateLike).toISOString().slice(0, 10);
    else if (typeof dateLike === 'string') key = dateLike.slice(0, 10);
    else key = new Date().toISOString().slice(0, 10);

    let lo = 0;
    let hi = rateDates.length - 1;
    let pos = 0;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (rateDates[mid] <= key) {
            pos = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return rates[rateDates[pos]] || 1;
}

/** Convierte un importe en USD a la moneda activa usando el tipo de cambio de la fecha. */
export function toDisplayCurrency(valueUsd, dateLike) {
    if (!Number.isFinite(valueUsd)) return valueUsd;
    if (state.currency !== 'eur') return valueUsd;
    return valueUsd * eurRateAt(dateLike);
}

export const numberLocale = () => (state.currency === 'eur' ? 'es-ES' : 'en-US');

export function formatInteger(value) {
    if (value == null || !Number.isFinite(value)) return '—';
    return new Intl.NumberFormat(numberLocale(), { useGrouping: 'always', maximumFractionDigits: 0 }).format(value);
}

export function formatNumber(value, min = 0, max = 2) {
    if (value == null || !Number.isFinite(value)) return '—';
    return new Intl.NumberFormat(numberLocale(), {
        useGrouping: 'always',
        minimumFractionDigits: min,
        maximumFractionDigits: max,
    }).format(value);
}

export function formatPercent(value, { digits = 1, sign = false } = {}) {
    if (value == null || !Number.isFinite(value)) return '—';
    const formatted = new Intl.NumberFormat(numberLocale(), {
        useGrouping: 'always',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    }).format(Math.abs(value));
    const signChar = value < 0 ? '-' : sign ? '+' : '';
    return `${signChar}${formatted}%`;
}

/** Formatea un valor que ya está en la moneda activa. */
export function formatCurrencyDisplay(value, { min = 2, max = min } = {}) {
    if (value == null || !Number.isFinite(value)) return '—';
    if (state.currency === 'eur') {
        const number = new Intl.NumberFormat('es-ES', {
            useGrouping: 'always',
            minimumFractionDigits: min,
            maximumFractionDigits: max,
        }).format(value);
        return `${number} €`;
    }
    const number = new Intl.NumberFormat('en-US', {
        useGrouping: 'always',
        minimumFractionDigits: min,
        maximumFractionDigits: max,
    }).format(value);
    return `$${number}`;
}

/** Convierte un importe USD a la moneda activa y lo formatea. */
export function formatPrice(valueUsd, dateLike, options) {
    return formatCurrencyDisplay(toDisplayCurrency(valueUsd, dateLike), options);
}

/** Precio con decimales adaptados al tamaño (0 decimales desde 1.000). */
export function formatAdaptivePriceDisplay(value) {
    if (value == null || !Number.isFinite(value)) return '—';
    if (Math.abs(value) >= 1000) return formatCurrencyDisplay(value, { min: 0, max: 0 });
    return formatCurrencyDisplay(value, { min: 2, max: 2 });
}

/** Formato compacto para ejes: $10K / 10 mil € */
export function formatCompactCurrency(value) {
    if (value == null || !Number.isFinite(value)) return '';
    const abs = Math.abs(value);
    if (abs >= 1000) {
        const compact = new Intl.NumberFormat(numberLocale(), {
            notation: 'compact',
            maximumFractionDigits: 1,
        }).format(value);
        return state.currency === 'eur' ? `${compact} €` : `$${compact}`;
    }
    if (abs >= 100) return formatCurrencyDisplay(value, { min: 0, max: 0 });
    if (abs >= 1) return formatCurrencyDisplay(value, { min: 0, max: 2 });
    return formatCurrencyDisplay(value, { min: 0, max: 3 });
}

/** Formato para ticks de eje (logarítmico o lineal) sobre valores ya convertidos. */
export function formatAxisCurrency(value) {
    if (value == null || !Number.isFinite(value)) return '';
    return formatCompactCurrency(value);
}

export function updateCurrencyButtons() {
    const isEur = state.currency === 'eur';
    const es = state.lang === 'es';
    const usdBtn = document.getElementById('currency-usd');
    const eurBtn = document.getElementById('currency-eur');

    if (usdBtn) {
        usdBtn.classList.toggle('active', !isEur);
        usdBtn.setAttribute('aria-pressed', String(!isEur));
        usdBtn.setAttribute('title', es ? 'Dólares, formato americano' : 'US dollars, American format');
        usdBtn.setAttribute(
            'aria-label',
            es ? 'Ver precios en dólares en formato americano' : 'View prices in US dollars, American format'
        );
    }
    if (eurBtn) {
        eurBtn.classList.toggle('active', isEur);
        eurBtn.setAttribute('aria-pressed', String(isEur));
        eurBtn.setAttribute('title', es ? 'Euros, formato europeo' : 'Euros, European format');
        eurBtn.setAttribute(
            'aria-label',
            es ? 'Ver precios en euros en formato europeo' : 'View prices in euros, European format'
        );
    }

    document.documentElement.setAttribute('data-currency', state.currency);
    const footerBadge = document.getElementById('footer-currency-badge');
    if (footerBadge) footerBadge.textContent = isEur ? 'BTC / EUR' : 'BTC / USD';
}

/** Carga los tipos de cambio y aplica la moneda preferida (sin disparar render). */
export async function applyPreferredCurrency() {
    await loadEurRates();
    state.currency = guessCurrency();
    updateCurrencyButtons();
}

/** Enlaza los botones USD/EUR de la cabecera. */
export function setupCurrencyToggle({ onCurrencyChange } = {}) {
    const set = async (currency) => {
        if (currency !== 'usd' && currency !== 'eur') return;
        if (state.currency === currency) return;
        await loadEurRates();
        state.currency = currency;
        try {
            localStorage.setItem(CURRENCY_STORAGE_KEY, currency);
        } catch {
            // Sin almacenamiento: la preferencia dura solo la sesión
        }
        updateCurrencyButtons();
        trackEvent('switch_currency', { currency });
        if (onCurrencyChange) onCurrencyChange(currency);
    };
    document.getElementById('currency-usd')?.addEventListener('click', () => set('usd'));
    document.getElementById('currency-eur')?.addEventListener('click', () => set('eur'));
}
