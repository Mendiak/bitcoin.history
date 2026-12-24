import { state } from './state.js';
import * as d3 from 'd3';
import { applyDateLocale } from './dateLocale.js';
import { updateCurrencyButtons } from './currency.js';

export let translations = {};

export const setTranslations = (data) => {
    translations = data;
    // Inject stats translations if missing
    ['es', 'en'].forEach((lang) => {
        if (translations[lang]) {
            if (!translations[lang].statATH)
                translations[lang].statATH = lang === 'es' ? 'Máximo Histórico (ATH)' : 'All Time High (ATH)';
            if (!translations[lang].statCurrentPrice)
                translations[lang].statCurrentPrice = lang === 'es' ? 'Precio Reciente' : 'Latest Price';
            if (!translations[lang].statDaysGenesis)
                translations[lang].statDaysGenesis = lang === 'es' ? 'Días desde Genesis' : 'Days since Genesis';
        }
    });
};

export const getTranslation = (key) => {
    return translations[state.lang] ? translations[state.lang][key] : key;
};

const SITE_URL = 'https://bitcoin-history.vercel.app/';
const AUTHOR = {
    '@type': 'Person',
    name: 'Mikel Aramendia',
    url: 'https://mendiak.github.io/portfolio/',
};

/** Rango real de la serie, para declarar temporalCoverage con datos veraces. */
export let datasetMeta = { start: '2010-07-17', end: null };

export const setDatasetMeta = ({ start, end }) => {
    datasetMeta = { start: start || datasetMeta.start, end: end || datasetMeta.end };
};

const PAGE_META_KEYS = {
    halving: { title: 'halvingSeoTitle', description: 'halvingMetaDescription' },
    cycles: { title: 'cyclesSeoTitle', description: 'cyclesMetaDescription' },
    data: { title: 'dataSeoTitle', description: 'dataMetaDescription' },
};

function getPageMeta(lang) {
    const t = translations[lang] || {};
    const page = document.body?.dataset?.page || 'home';
    const keys = PAGE_META_KEYS[page];
    return {
        title: (keys && t[keys.title]) || t.seoTitle || t.pageTitle || '',
        description: (keys && t[keys.description]) || t.metaDescription || '',
    };
}

const stripHtml = (value = '') =>
    value
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, ' ')
        .trim();

function buildFaqEntity(lang) {
    const t = translations[lang] || {};
    const questions = [];
    for (let i = 1; i <= 10; i += 1) {
        const q = t[`faqQ${i}`];
        const a = t[`faqA${i}`];
        if (!q || !a) continue;
        questions.push({
            '@type': 'Question',
            name: stripHtml(q),
            acceptedAnswer: { '@type': 'Answer', text: stripHtml(a) },
        });
    }
    if (!questions.length) return null;
    return {
        '@type': 'FAQPage',
        '@id': `${SITE_URL}#faq`,
        mainEntity: questions,
    };
}

function buildStructuredData(lang, seoTitle, metaDescription) {
    const base = SITE_URL;
    const end = datasetMeta.end || new Date().toISOString().slice(0, 10);
    const datasetName =
        lang === 'es'
            ? `Precio histórico de Bitcoin (${datasetMeta.start.slice(0, 4)}–${end.slice(0, 4)})`
            : `Bitcoin Price History (${datasetMeta.start.slice(0, 4)}–${end.slice(0, 4)})`;
    const datasetDescription =
        lang === 'es'
            ? 'Serie diaria del precio de Bitcoin en dólares estadounidenses, acompañada de más de 60 eventos históricos documentados y con fuentes.'
            : 'Daily Bitcoin price series in US dollars, paired with more than 60 documented and sourced historical events.';

    const graph = [
        {
            '@type': 'WebSite',
            '@id': `${base}#website`,
            url: base,
            name: 'Bitcoin History',
            description: metaDescription,
            inLanguage: ['es', 'en'],
            publisher: AUTHOR,
        },
        {
            '@type': 'WebPage',
            '@id': `${base}#webpage`,
            url: base,
            name: seoTitle,
            description: metaDescription,
            isPartOf: { '@id': `${base}#website` },
            inLanguage: lang,
            dateModified: end,
            author: AUTHOR,
            primaryImageOfPage: {
                '@type': 'ImageObject',
                url: `${base}assets/images/screenshot.png`,
            },
            mainEntity: { '@id': `${base}#dataset` },
        },
        {
            '@type': 'Dataset',
            '@id': `${base}#dataset`,
            name: datasetName,
            description: datasetDescription,
            url: `${base}bitcoin-price-history.json`,
            creator: AUTHOR,
            license: 'https://github.com/Mendiak/bitcoin.history/blob/main/LICENSE',
            isAccessibleForFree: true,
            dateModified: end,
            temporalCoverage: `${datasetMeta.start}/${end}`,
            spatialCoverage: 'Global',
            variableMeasured: 'BTC/USD daily close price',
            keywords: ['Bitcoin', 'BTC', 'price history', 'halving', 'market cycles'],
            distribution: [
                {
                    '@type': 'DataDownload',
                    encodingFormat: 'application/json',
                    contentUrl: `${base}bitcoin-price-history.json`,
                },
            ],
        },
        {
            '@type': 'BreadcrumbList',
            itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Bitcoin History', item: base }],
        },
    ];

    const faq = buildFaqEntity(lang);
    if (faq) graph.push(faq);

    return {
        '@context': 'https://schema.org',
        '@graph': graph,
    };
}

function setMeta(selector, attribute, value) {
    if (!value) return;
    document.querySelectorAll(selector).forEach((el) => el.setAttribute(attribute, value));
}

function updateAlternateLocales(lang) {
    const primary = lang === 'es' ? 'es_ES' : 'en_US';
    const alternate = lang === 'es' ? 'en_US' : 'es_ES';
    const primaryEl = document.getElementById('og-locale') || document.querySelector('meta[property="og:locale"]');
    const altEl = document.getElementById('og-locale-alt');
    if (primaryEl) primaryEl.setAttribute('content', primary);
    if (altEl) altEl.setAttribute('content', alternate);
}

export const setLanguage = (lang, callbacks = {}) => {
    state.lang = lang;
    try {
        localStorage.setItem('bitcoinHistoryLang', lang);
    } catch {
        // Sin almacenamiento: el idioma funciona solo durante la sesión
    }
    applyDateLocale(lang);

    // Actualizar botones de idioma (estado visual + accesible)
    d3.select('#lang-es')
        .classed('active', lang === 'es')
        .attr('aria-pressed', String(lang === 'es'));
    d3.select('#lang-en')
        .classed('active', lang === 'en')
        .attr('aria-pressed', String(lang === 'en'));

    // Etiquetas y estado de los botones de moneda (USD/EUR)
    updateCurrencyButtons();

    // --- MEJORAS SEO ---
    if (translations[lang]) {
        const t = translations[lang];
        const { title: seoTitle, description: metaDescription } = getPageMeta(lang);

        // 1. Actualizar el título del documento y el idioma
        if (seoTitle) document.title = seoTitle;
        document.documentElement.lang = lang;

        // 2. Actualizar meta tags para SEO y redes sociales
        setMeta('meta[name="description"]', 'content', metaDescription);
        setMeta('meta[property="og:title"]', 'content', seoTitle);
        setMeta('meta[property="og:description"]', 'content', metaDescription);
        setMeta('meta[name="twitter:title"]', 'content', seoTitle);
        setMeta('meta[name="twitter:description"]', 'content', metaDescription);
        updateAlternateLocales(lang);

        // 3. Actualizar datos estructurados (JSON-LD) para Google en la página del gráfico
        const structuredData = buildStructuredData(lang, seoTitle, metaDescription);
        const sdElement = document.getElementById('structured-data');
        if (sdElement) sdElement.textContent = JSON.stringify(structuredData, null, 2);

        // Traducir todos los elementos de la UI
        document.querySelectorAll('[data-i18n-key]').forEach((el) => {
            const key = el.getAttribute('data-i18n-key');
            if (t[key] !== undefined) {
                el.innerHTML = t[key];
            }
        });

        // Traducir títulos de botones y ARIA labels
        document.querySelectorAll('[data-i18n-title]').forEach((el) => {
            const key = el.getAttribute('data-i18n-title');
            if (t[key]) {
                el.setAttribute('title', t[key]);
                el.setAttribute('aria-label', t[key]);
            }
        });

        document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
            const key = el.getAttribute('data-i18n-aria-label');
            if (t[key]) el.setAttribute('aria-label', t[key]);
        });

        // Los enlaces del archivo anual apuntan a la versión estática del idioma activo
        document.querySelectorAll('a.js-year-link[data-year]').forEach((link) => {
            const year = link.getAttribute('data-year');
            link.setAttribute(
                'href',
                lang === 'en' ? `/en/bitcoin-price-${year}.html` : `/precio-bitcoin-${year}.html`
            );
        });

        // Actualizar ARIA labels específicos si existen traducciones
        const langEsBtn = document.getElementById('lang-es');
        const langEnBtn = document.getElementById('lang-en');
        if (langEsBtn)
            langEsBtn.setAttribute('aria-label', lang === 'es' ? 'Idioma actual: Español' : 'Cambiar idioma a Español');
        if (langEnBtn)
            langEnBtn.setAttribute(
                'aria-label',
                lang === 'en' ? 'Current language: English' : 'Change language to English'
            );

        // Ejecutar callbacks adicionales (para actualizar gráfico, etc)
        if (callbacks.onLanguageChange) {
            callbacks.onLanguageChange(lang);
        }
    }
};
