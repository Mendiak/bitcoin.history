#!/usr/bin/env node
/**
 * Genera las páginas estáticas del archivo:
 *   - /precio-bitcoin-{año}.html + /en/bitcoin-price-{año}.html
 *   - /datos.html + /en/data.html
 *   - /ciclos.html + /en/cycles.html
 *   - sitemap.xml y llms.txt
 *
 * Todo el HTML es autocontenido (CSS y gráfico SVG inline, sin JS salvo gtag)
 * para que sea rápido, indexable y no dependa del bundle de Vite.
 *
 * Uso: node scripts/generate-pages.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const SITE = 'https://bitcoin-history.vercel.app';
const GA_ID = 'G-TT8LDGJ0T6';
const DAY_MS = 86400000;

// ---------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------
const rawPrices = JSON.parse(readFileSync(path.join(PUBLIC, 'bitcoin-price-history.json'), 'utf8'));
const events = JSON.parse(readFileSync(path.join(PUBLIC, 'events.json'), 'utf8'));
const cycles = JSON.parse(readFileSync(path.join(PUBLIC, 'market-cycles.json'), 'utf8'));

// Tipos de cambio históricos EUR/USD del BCE (para la vista en euros)
const eurHistory = JSON.parse(readFileSync(path.join(PUBLIC, 'eur-usd-history.json'), 'utf8'));
const eurRates = eurHistory.rates || eurHistory;
const eurRateDates = Object.keys(eurRates).sort();

function eurRateFor(date) {
    if (!eurRateDates.length) return 1;
    let lo = 0;
    let hi = eurRateDates.length - 1;
    let pos = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (eurRateDates[mid] <= date) {
            pos = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    if (pos < 0) pos = 0;
    return eurRates[eurRateDates[pos]] || 1;
}

// Deduplicar por día (algunas series antiguas traen marcas a medianoche y a 23:59)
const byDate = new Map();
for (const [ts, value] of rawPrices.prices) {
    const date = new Date(ts).toISOString().slice(0, 10);
    byDate.set(date, value);
}
const basePrices = [...byDate.entries()]
    .map(([date, value]) => ({ date, value }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));

// Variables del dataset activo (se recalculan para USD y para EUR)
let CURRENCY = 'usd';
let prices = [];
let first;
let last;
let latestYear;
let years = [];
let globalHigh;
let globalLow;
let yearData = new Map();

function setDataset(currency) {
    CURRENCY = currency === 'eur' ? 'eur' : 'usd';
    prices = basePrices.map((p) => ({
        date: p.date,
        value: CURRENCY === 'eur' ? p.value * eurRateFor(p.date) : p.value
    }));
    first = prices[0];
    last = prices[prices.length - 1];
    latestYear = Number(last.date.slice(0, 4));
    years = [];
    for (let y = Number(first.date.slice(0, 4)); y <= latestYear; y += 1) years.push(y);
    globalHigh = prices.reduce((a, b) => (b.value > a.value ? b : a));
    globalLow = prices.reduce((a, b) => (b.value < a.value ? b : a));
    yearData = new Map();
}
setDataset('usd');

function computeYear(year) {
    if (yearData.has(year)) return yearData.get(year);
    const points = prices.filter((p) => p.date.startsWith(`${year}-`));
    if (!points.length) return null;

    const open = points[0];
    const close = points[points.length - 1];
    const high = points.reduce((a, b) => (b.value > a.value ? b : a));
    const low = points.reduce((a, b) => (b.value < a.value ? b : a));
    const avg = points.reduce((s, p) => s + p.value, 0) / points.length;

    // Máximo histórico previo (para saber si el máximo del año fue un ATH)
    const beforeHigh = prices.filter((p) => p.date < high.date);
    const priorHigh = beforeHigh.length ? beforeHigh.reduce((a, b) => (b.value > a.value ? b : a)) : null;
    const highWasAth = !priorHigh || high.value > priorHigh.value;

    // Drawdown máximo dentro del año
    let peak = points[0];
    let maxDd = 0;
    let ddPeak = points[0];
    let ddTrough = points[0];
    for (const p of points) {
        if (p.value > peak.value) peak = p;
        const dd = p.value / peak.value - 1;
        if (dd < maxDd) {
            maxDd = dd;
            ddPeak = peak;
            ddTrough = p;
        }
    }

    // Agregados mensuales
    const months = [];
    const monthMap = new Map();
    for (const p of points) {
        const ym = p.date.slice(0, 7);
        if (!monthMap.has(ym)) {
            const m = { ym, open: p.value, close: p.value, high: p.value, low: p.value, days: 0 };
            monthMap.set(ym, m);
            months.push(m);
        }
        const m = monthMap.get(ym);
        m.close = p.value;
        m.high = Math.max(m.high, p.value);
        m.low = Math.min(m.low, p.value);
        m.days += 1;
    }
    for (const m of months) m.change = m.close / m.open - 1;
    const bestMonth = months.reduce((a, b) => (b.change > a.change ? b : a));
    const worstMonth = months.reduce((a, b) => (b.change < a.change ? b : a));

    const yearEvents = events
        .filter((e) => e.date.startsWith(`${year}-`))
        .slice()
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const firstDate = points[0].date;
    const lastDate = points[points.length - 1].date;
    let marker = 0;
    const chartEvents = yearEvents
        .filter((ev) => ev.date >= firstDate && ev.date <= lastDate)
        .map((ev) => ({ event: ev, marker: (marker += 1) }));

    const data = {
        year,
        points,
        open,
        close,
        high,
        low,
        avg,
        change: close.value / open.value - 1,
        maxDd,
        ddPeak,
        ddTrough,
        months,
        bestMonth,
        worstMonth,
        highWasAth,
        priorHigh,
        sinceStart: close.value / first.value - 1,
        events: yearEvents,
        chartEvents
    };
    yearData.set(year, data);
    return data;
}

// ---------------------------------------------------------------------------
// Formateo
// ---------------------------------------------------------------------------
const LOCALES = { es: 'es-ES', en: 'en-US' };
const CURRENCY_LOCALES = { usd: 'en-US', eur: 'es-ES' };

// Los separadores numéricos dependen del modo de moneda (US vs EU), no del idioma.
function num(value, lang, min = 2, max = 2) {
    return new Intl.NumberFormat(CURRENCY_LOCALES[CURRENCY], {
        useGrouping: 'always',
        minimumFractionDigits: min,
        maximumFractionDigits: max
    }).format(value);
}
function intFmt(value) {
    return new Intl.NumberFormat(CURRENCY_LOCALES[CURRENCY], {
        useGrouping: 'always',
        maximumFractionDigits: 0
    }).format(value);
}
function currencyWrap(body) {
    return CURRENCY === 'eur' ? `${body} €` : `$${body}`;
}
function priceFmt(value, lang) {
    const abs = Math.abs(value);
    let maxDigits = 2;
    if (abs < 0.01) maxDigits = 6;
    else if (abs < 1) maxDigits = 4;
    else if (abs < 10) maxDigits = 3;
    return currencyWrap(num(value, lang, 2, maxDigits));
}
function priceTick(value, lang) {
    if (Math.abs(value) >= 1000) {
        const compact = new Intl.NumberFormat(CURRENCY_LOCALES[CURRENCY], {
            notation: 'compact',
            maximumFractionDigits: 1
        }).format(value);
        return currencyWrap(compact);
    }
    if (Math.abs(value) >= 10) return currencyWrap(num(value, lang, 0, 0));
    if (Math.abs(value) >= 1) return currencyWrap(num(value, lang, 2, 2));
    return currencyWrap(num(value, lang, 2, 4));
}
function pctFmt(value, lang, digits = 1) {
    const sign = value > 0 ? '+' : value < 0 ? '−' : '';
    return `${sign}${num(Math.abs(value) * 100, lang, digits, digits)}%`;
}
function dateFmt(date, lang, opts = { day: 'numeric', month: 'long', year: 'numeric' }) {
    return new Intl.DateTimeFormat(LOCALES[lang], { timeZone: 'UTC', ...opts }).format(new Date(`${date}T00:00:00Z`));
}
function monthName(ym, lang, style = 'long') {
    return new Intl.DateTimeFormat(LOCALES[lang], { month: style, timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`));
}
function monthShort(ym, lang) {
    return monthName(ym, lang, 'short');
}
function esc(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}
function jsonLd(obj) {
    return JSON.stringify(obj).replaceAll('<', '\\u003c');
}
const tr = (lang, es, en) => (lang === 'es' ? es : en);
const catLabel = (cat, lang) =>
    ({
        Technology: tr(lang, 'Tecnología', 'Technology'),
        Market: tr(lang, 'Mercado', 'Market'),
        Adoption: tr(lang, 'Adopción', 'Adoption'),
        Regulation: tr(lang, 'Regulación', 'Regulation'),
        Security: tr(lang, 'Seguridad', 'Security'),
        Halving: tr(lang, 'Halving', 'Halving')
    })[cat] || cat;

function slugForYear(year, lang) {
    return lang === 'es' ? `/precio-bitcoin-${year}.html` : `/en/bitcoin-price-${year}.html`;
}
const dataPath = (lang) => (lang === 'es' ? '/datos.html' : '/en/data.html');
const cyclesPath = (lang) => (lang === 'es' ? '/ciclos.html' : '/en/cycles.html');

// ---------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------
const CSS = `
:root{
  --bg:#09090b;--fg:#f4f0ea;--muted:#a1a1aa;--border:rgba(255,255,255,.13);
  --card:#111114;--card-2:#17171b;--accent:#f7931a;--accent-ink:#09090b;
  --pos:#4ade80;--neg:#f87171;--radius:10px;
  color-scheme:dark light;
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font-family:"Helvetica Neue",Helvetica,Arial,"Liberation Sans",sans-serif;font-size:16px;line-height:1.65;text-rendering:optimizeLegibility}
a{color:var(--accent);text-decoration-thickness:1px;text-underline-offset:3px}
a:hover{color:var(--fg)}
.mono{font-family:ui-monospace,"JetBrains Mono",Consolas,monospace}
.label{font-family:ui-monospace,"JetBrains Mono",Consolas,monospace;font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
.wrap{max-width:1040px;margin:0 auto;padding:0 24px}
.skip{position:absolute;left:-9999px;top:0;background:var(--accent);color:var(--accent-ink);padding:8px 14px;z-index:10}
.skip:focus{left:12px;top:12px}
.site-header{border-bottom:1px solid var(--border);padding:18px 0}
.site-header .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.brand{display:inline-flex;align-items:center;gap:10px;color:var(--fg);text-decoration:none;font-weight:700;letter-spacing:-.02em;font-size:18px}
.brand .btc{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:50%;background:var(--accent);color:#09090b;font-size:15px;font-weight:700}
.nav{display:flex;align-items:center;gap:18px;flex-wrap:wrap;font-size:14px}
.nav a{color:var(--fg);text-decoration:none;opacity:.82}
.nav a:hover{opacity:1;color:var(--accent)}
.nav .lang{border:1px solid var(--border);border-radius:999px;padding:3px 11px;font-size:12px;font-family:ui-monospace,"JetBrains Mono",Consolas,monospace;letter-spacing:.08em;text-transform:uppercase}
.cur-switch{display:inline-flex;align-items:center;gap:2px}
.cur-btn{font-family:ui-monospace,"JetBrains Mono",Consolas,monospace;font-size:11px;letter-spacing:.08em;padding:3px 9px;border:1px solid var(--border);border-radius:999px;background:transparent;color:var(--muted);cursor:pointer;line-height:1.5}
.cur-btn:hover{color:var(--fg);border-color:var(--accent)}
.cur-btn.active{background:var(--accent);border-color:var(--accent);color:#09090b;font-weight:700}
html[data-currency='usd'] [data-currency-view='eur'],html[data-currency='eur'] [data-currency-view='usd']{display:none !important}
main{padding:40px 0 72px}
.crumbs{display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:0 0 28px;padding:0;font-size:13px;color:var(--muted)}
.crumbs a{color:var(--muted)}
.crumbs a:hover{color:var(--accent)}
.crumbs li+li::before{content:"/";margin-right:8px;opacity:.5}
.hero{margin-bottom:34px}
.hero h1{font-size:clamp(34px,5.2vw,56px);line-height:1.02;letter-spacing:-.035em;margin:12px 0 14px;font-weight:700}
.hero .lead{font-size:clamp(17px,2vw,20px);color:var(--muted);max-width:760px;margin:0}
h2{font-size:clamp(24px,3vw,32px);letter-spacing:-.02em;line-height:1.15;margin:0 0 14px}
h3{font-size:19px;letter-spacing:-.01em;margin:0 0 8px}
p{margin:0 0 14px}
.section{margin-top:52px;padding-top:30px;border-top:1px solid var(--border)}
.section:first-of-type{border-top:0;padding-top:0}
.accent-line{display:flex;align-items:center;gap:14px;margin-bottom:22px}
.accent-line::after{content:"";height:1px;flex:1;background:var(--border)}
.accent-line .label{color:var(--accent)}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:12px;margin:22px 0}
.stat{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px 16px 14px}
.stat .label{display:block;margin-bottom:6px}
.stat .value{font-size:clamp(20px,2.4vw,27px);font-weight:700;letter-spacing:-.025em;line-height:1.15}
.stat .sub{font-size:12px;color:var(--muted);margin-top:5px}
.pos{color:var(--pos)}.neg{color:var(--neg)}
.panel{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:20px}
.chart{margin:22px 0 8px;background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px 12px 8px;overflow-x:auto;-webkit-overflow-scrolling:touch}
.chart svg{display:block;width:100%;height:auto}
.chart figcaption{font-size:12px;color:var(--muted);padding:4px 8px 6px}
.table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--border);border-radius:var(--radius);background:var(--card)}
table{border-collapse:collapse;width:100%;font-size:14px}
caption{text-align:left;padding:12px 14px;font-size:12px;color:var(--muted)}
th,td{padding:9px 12px;text-align:right;white-space:nowrap;border-bottom:1px solid var(--border)}
th:first-child,td:first-child{text-align:left}
thead th{font-family:ui-monospace,"JetBrains Mono",Consolas,monospace;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);font-weight:500}
tbody tr:last-child td{border-bottom:0}
tbody tr:hover{background:var(--card-2)}
.year-chips{display:flex;flex-wrap:wrap;gap:6px;margin:18px 0 0;padding:0;list-style:none}
.year-chips a{display:inline-block;padding:4px 10px;border:1px solid var(--border);border-radius:999px;font-size:12.5px;text-decoration:none;color:var(--muted);font-family:ui-monospace,"JetBrains Mono",Consolas,monospace}
.year-chips a:hover{border-color:var(--accent);color:var(--accent)}
.year-chips a[aria-current="page"]{background:var(--accent);border-color:var(--accent);color:#09090b;font-weight:700}
.event-list{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.event{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:16px 18px}
.event-meta{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:6px}
.badge{display:inline-block;font-family:ui-monospace,"JetBrains Mono",Consolas,monospace;font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;padding:2px 8px;border-radius:999px;background:var(--accent-soft,rgba(247,147,26,.16));color:var(--accent)}
.cat-technology{--cat:#5b9bb0}.cat-market{--cat:#9b7fd4}.cat-adoption{--cat:#7fa36b}.cat-regulation{--cat:#c9707a}.cat-security{--cat:#6b86b5}.cat-halving{--cat:#f7931a}
.marker-num{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--cat,var(--accent));color:#fff;font-family:ui-monospace,"JetBrains Mono",Consolas,monospace;font-size:11px;font-weight:700;line-height:1}
.evt-point{cursor:pointer}
.evt-dot{fill:var(--cat,var(--accent));stroke:var(--card);stroke-width:2}
.evt-halo{fill:var(--cat,var(--accent));opacity:0;transition:opacity .15s}
.evt-point:hover .evt-halo,.evt-point:focus-visible .evt-halo,.evt-point.is-active .evt-halo{opacity:.28}
.evt-point:focus-visible{outline:none}
.evt-num{font-family:ui-monospace,"JetBrains Mono",Consolas,monospace;font-size:9.5px;font-weight:700;fill:var(--fg);paint-order:stroke;stroke:var(--card);stroke-width:3px;stroke-linejoin:round;pointer-events:none}
.chart-tooltip{position:absolute;left:0;top:0;z-index:200;max-width:min(20rem,calc(100vw - 1rem));border:1px solid var(--border);background:var(--bg);padding:8px 12px;font-size:14px;line-height:1.6;color:var(--fg);pointer-events:none;opacity:0;transition:opacity .15s ease}
.chart-tooltip.is-visible{opacity:1}
.chart-tooltip strong{display:block;font-weight:600;color:var(--fg)}
.chart-tooltip small{display:block;font-size:12px;color:var(--muted)}
.chart-tooltip hr{border:0;border-top:1px solid var(--border);margin:8px 0}
.chart-tooltip .desc{display:block}
.event time{font-family:ui-monospace,"JetBrains Mono",Consolas,monospace;font-size:12px;color:var(--muted)}
.event h3{margin:0 0 4px}
.event p{margin:0;color:var(--muted);font-size:14.5px}
.event .src{display:inline-block;margin-top:8px;font-size:13px}
details{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);padding:14px 18px;margin:10px 0}
details summary{cursor:pointer;font-weight:600;list-style:none;display:flex;justify-content:space-between;gap:16px;align-items:center}
details summary::-webkit-details-marker{display:none}
details summary::after{content:"+";color:var(--accent);font-family:ui-monospace,Consolas,monospace;font-size:20px;line-height:1}
details[open] summary::after{content:"−"}
details .answer{padding-top:10px;color:var(--muted);font-size:15px}
.btn-row{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0 6px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:8px;font-weight:600;font-size:14px;text-decoration:none;border:1px solid var(--accent);background:var(--accent);color:#09090b}
.btn:hover{background:var(--fg);border-color:var(--fg);color:var(--bg)}
.btn.ghost{background:transparent;color:var(--fg);border-color:var(--border)}
.btn.ghost:hover{border-color:var(--accent);color:var(--accent);background:transparent}
.pager{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px;margin-top:28px;font-size:14px}
.pager a{font-weight:600;text-decoration:none}
.note{font-size:13px;color:var(--muted);background:var(--card);border-left:3px solid var(--accent);border-radius:0 var(--radius) var(--radius) 0;padding:12px 16px;margin:18px 0}
.site-footer{border-top:1px solid var(--border);padding:26px 0 44px;font-size:13px;color:var(--muted)}
.site-footer .wrap{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px 28px}
.site-footer a{color:var(--muted)}
.site-footer a:hover{color:var(--accent)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:4px}
@media (prefers-color-scheme:light){
  :root{--bg:#fbfaf9;--fg:#18181b;--muted:#52525b;--border:rgba(9,9,11,.14);--card:#ffffff;--card-2:#f5f3ef;--accent:#c2410c;--accent-ink:#ffffff;--pos:#15803d;--neg:#b91c1c}
  .brand .btc,.year-chips a[aria-current="page"],.btn{color:#ffffff}
}
@media (max-width:640px){
  .wrap{padding:0 18px}
  th,td{padding:8px 9px}
  main{padding-top:28px}
  body{overflow-wrap:break-word}
  .nav{gap:10px 14px;font-size:13.5px}
  .chart{padding:12px 8px 8px}
  .chart svg{min-width:600px}
  .chart svg text{font-size:13px}
  .chart .evt-num{font-size:12px}
  .chart .evt-dot{r:7px}
  .chart .evt-halo{r:13px}
  .pager{flex-direction:column;gap:8px}
  .event .src{overflow-wrap:anywhere}
}
@media print{.site-header,.site-footer,.btn-row,.pager,.year-chips{display:none}body{background:#fff;color:#000}}
`.trim();

// ---------------------------------------------------------------------------
// Componentes HTML
// ---------------------------------------------------------------------------
function gtag() {
    return `<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '${GA_ID}');
</script>`;
}

function currencyBootScript() {
    return `<script>
(function(){try{var c=localStorage.getItem('bitcoinHistoryCurrency');if(c!=='usd'&&c!=='eur'){var l=(navigator.language||'en-US').toLowerCase().split('-');var lang=l[0],region=l[1]||'';var regions=['es','fr','de','it','pt','nl','be','at','ie','fi','gr','ee','lv','lt','lu','mt','cy','sk','si','hr'];var nonEur=['us','ca','au','nz','gb','mx','ar','cl','co','pe','ve','uy','py','bo','ec','cr','pa','do','gt','hn','ni','sv','pr','br','cu','jp','cn','kr','in','id','ph','th','vn','tr','ru','ua'];var eurLangs=['es','fr','de','it','pt','nl','ca','gl','eu','fi','el','sv','da','no','nb','is','pl','cs','sk','hu','ro','bg','hr','sl','et','lv','lt','mt','ga'];c=regions.indexOf(region)>-1||(eurLangs.indexOf(lang)>-1&&nonEur.indexOf(region)===-1)?'eur':'usd';}document.documentElement.setAttribute('data-currency',c);}catch(e){}})();
</script>`;
}

function currencyToggleScript() {
    return `<script>
document.addEventListener('click',function(e){var b=e.target&&e.target.closest?e.target.closest('[data-currency-set]'):null;if(!b)return;var c=b.getAttribute('data-currency-set');if(c!=='usd'&&c!=='eur')return;try{localStorage.setItem('bitcoinHistoryCurrency',c);}catch(_){}document.documentElement.setAttribute('data-currency',c);var all=document.querySelectorAll('[data-currency-set]');for(var i=0;i<all.length;i++){var on=all[i].getAttribute('data-currency-set')===c;all[i].classList.toggle('active',on);all[i].setAttribute('aria-pressed',on?'true':'false');}});
</script>`;
}

function head({ lang, title, description, canonicalPath, altPath, type = 'article', jsonLdObjs = [], ogImage = `${SITE}/assets/images/screenshot.png` }) {
    const canonical = `${SITE}${canonicalPath}`;
    const locale = lang === 'es' ? 'es_ES' : 'en_US';
    const altLocale = lang === 'es' ? 'en_US' : 'es_ES';
    let alternates = '';
    if (altPath) {
        const altUrl = `${SITE}${altPath}`;
        const esPath = lang === 'es' ? canonicalPath : altPath;
        const enPath = lang === 'es' ? altPath : canonicalPath;
        alternates = `
<link rel="alternate" hreflang="es" href="${SITE}${esPath}" />
<link rel="alternate" hreflang="en" href="${SITE}${enPath}" />
<link rel="alternate" hreflang="x-default" href="${SITE}${esPath}" />`;
    }
    const structured = jsonLdObjs
        .map((obj) => `<script type="application/ld+json">${jsonLd(obj)}</script>`)
        .join('\n');
    return `<!doctype html>
<html lang="${lang}" data-currency="usd">
<head>
${currencyBootScript()}
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
<meta name="author" content="Mikel Aramendia" />
<meta name="theme-color" content="#09090b" media="(prefers-color-scheme: dark)" />
<meta name="theme-color" content="#fbfaf9" media="(prefers-color-scheme: light)" />
<link rel="canonical" href="${canonical}" />${alternates}
<link rel="icon" type="image/png" href="/assets/favicon.png" />
<meta property="og:type" content="${type}" />
<meta property="og:site_name" content="Bitcoin History" />
<meta property="og:locale" content="${locale}" />
<meta property="og:locale:alternate" content="${altLocale}" />
<meta property="og:url" content="${canonical}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:image" content="${ogImage}" />
<meta property="og:image:width" content="1179" />
<meta property="og:image:height" content="914" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${ogImage}" />
${gtag()}
${structured}
<style>${CSS}</style>
</head>`;
}

function header(lang, altHref) {
    const t = (es, en) => tr(lang, es, en);
    const aria = t('Navegación principal', 'Main navigation');
    const isEur = CURRENCY === 'eur';
    return `<a class="skip" href="#contenido-${CURRENCY}">${t('Saltar al contenido', 'Skip to content')}</a>
<header class="site-header">
  <div class="wrap">
    <a class="brand" href="/"><span class="btc" aria-hidden="true">₿</span>Bitcoin History</a>
    <nav class="nav" aria-label="${aria}">
      <a href="/">${t('Gráfico', 'Chart')}</a>
      <a href="/halving.html">Halving</a>
      <a href="${dataPath(lang)}">${t('Datos', 'Data')}</a>
      <a href="${cyclesPath(lang)}">${t('Ciclos', 'Cycles')}</a>
      <span class="cur-switch" role="group" aria-label="${t('Moneda y formato', 'Currency and format')}">
        <button type="button" class="cur-btn${isEur ? '' : ' active'}" data-currency-set="usd" aria-pressed="${!isEur}" title="${t('Dólares, formato americano', 'US dollars, American format')}">USD</button>
        <button type="button" class="cur-btn${isEur ? ' active' : ''}" data-currency-set="eur" aria-pressed="${isEur}" title="${t('Euros, formato europeo', 'Euros, European format')}">EUR</button>
      </span>
      <a class="lang" href="${altHref}" hreflang="${lang === 'es' ? 'en' : 'es'}">${lang === 'es' ? 'EN' : 'ES'}</a>
    </nav>
  </div>
</header>`;
}

function footer(lang) {
    const t = (es, en) => tr(lang, es, en);
    const dataNote =
        CURRENCY === 'eur'
            ? t(
                  `Serie diaria de cierres BTC/USD convertida a EUR con el tipo de cambio histórico del BCE. Actualizada a ${dateFmt(last.date, 'es')}.`,
                  `Daily BTC/USD closes converted to EUR at historical ECB exchange rates. Updated to ${dateFmt(last.date, 'en')}.`
              )
            : t(
                  `Serie diaria de cierres BTC/USD actualizada a ${dateFmt(last.date, 'es')}.`,
                  `Daily BTC/USD closes updated to ${dateFmt(last.date, 'en')}.`
              );
    return `<footer class="site-footer">
  <div class="wrap">
    <div>
      <span class="label">${t('Datos', 'Data')} · BTC / ${CURRENCY === 'eur' ? 'EUR' : 'USD'}</span><br />
      ${dataNote}
    </div>
    <div>
      <a href="/">${t('Gráfico interactivo', 'Interactive chart')}</a> ·
      <a href="${dataPath(lang)}">${t('Metodología', 'Methodology')}</a> ·
      <a href="https://github.com/Mendiak/bitcoin.history" target="_blank" rel="noopener noreferrer">GitHub</a> ·
      <a href="https://github.com/Mendiak/bitcoin.history/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">ISC</a><br />
      © ${new Date().getFullYear()} Mikel Aramendia
    </div>
  </div>
</footer>`;
}

function crumbs(items, lang) {
    const parts = items.map((item, i) => {
        const name = esc(item.name);
        const content = item.href && i < items.length - 1 ? `<a href="${item.href}">${name}</a>` : name;
        const current = i === items.length - 1 ? ' aria-current="page"' : '';
        return `<li${current}>${content}</li>`;
    });
    return `<nav aria-label="${tr(lang, 'Miga de pan', 'Breadcrumb')}"><ol class="crumbs">${parts.join('')}</ol></nav>`;
}

function breadcrumbLd(items) {
    return {
        '@type': 'BreadcrumbList',
        itemListElement: items.map((item, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: item.name,
            ...(item.href ? { item: `${SITE}${item.href}` } : {})
        }))
    };
}

function faqLd(faqs) {
    return {
        '@type': 'FAQPage',
        mainEntity: faqs.map((f) => ({
            '@type': 'Question',
            name: f.q,
            acceptedAnswer: { '@type': 'Answer', text: f.a }
        }))
    };
}

function faqHtml(faqs, lang) {
    return `<h2>${tr(lang, 'Preguntas frecuentes', 'Frequently asked questions')}</h2>${faqs
        .map(
            (f) =>
                `<details><summary>${esc(f.q)}</summary><div class="answer">${esc(f.a)}</div></details>`
        )
        .join('\n')}`;
}

function chartSvg(points, lang, year, chartEvents = []) {
    const W = 760;
    const H = 250;
    const pad = { top: 18, right: 16, bottom: 30, left: 62 };
    const vals = points.map((p) => p.value);
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    if (min === max) {
        min *= 0.95;
        max *= 1.05;
    }
    const useLog = max / min > 5;
    const loBound = useLog ? min * 0.9 : min - (max - min) * 0.06;
    const hiBound = useLog ? max * 1.12 : max + (max - min) * 0.06;
    const fwd = (v) => (useLog ? Math.log10(v) : v);
    const inv = (t) => (useLog ? 10 ** t : t);
    const f0 = fwd(loBound);
    const f1 = fwd(hiBound);
    const y = (v) => {
        const t = (fwd(v) - f0) / (f1 - f0);
        return pad.top + (1 - t) * (H - pad.top - pad.bottom);
    };
    const x = (i) => pad.left + (i / Math.max(1, points.length - 1)) * (W - pad.left - pad.right);

    const coords = points.map((p, i) => [x(i), y(p.value)]);

    const gridLines = [];
    const ticks = 4;
    for (let i = 0; i < ticks; i += 1) {
        const v = inv(f0 + ((f1 - f0) * i) / (ticks - 1));
        const yy = y(v);
        gridLines.push(
            `<line x1="${pad.left}" y1="${yy.toFixed(1)}" x2="${W - pad.right}" y2="${yy.toFixed(1)}" stroke="currentColor" stroke-opacity=".13" stroke-dasharray="3 4" />` +
                `<text x="${pad.left - 8}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="currentColor" fill-opacity=".62">${esc(priceTick(v, lang))}</text>`
        );
    }
    // Etiquetas X
    const xLabels = [];
    const steps = points.length > 1 ? [0, Math.round((points.length - 1) / 3), Math.round((2 * (points.length - 1)) / 3), points.length - 1] : [0];
    const seen = new Set();
    for (const idx of steps) {
        if (seen.has(idx)) continue;
        seen.add(idx);
        const p = points[idx];
        const label = new Intl.DateTimeFormat(LOCALES[lang], { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
            new Date(`${p.date}T00:00:00Z`)
        );
        xLabels.push(
            `<text x="${x(idx).toFixed(1)}" y="${H - 8}" text-anchor="${idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'}" font-size="10.5" fill="currentColor" fill-opacity=".62">${esc(label)}</text>`
        );
    }

    const line = coords.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
    const area = `${line} L${coords[coords.length - 1][0].toFixed(1)},${H - pad.bottom} L${coords[0][0].toFixed(1)},${H - pad.bottom} Z`;

    const hi = points.reduce((a, b) => (b.value > a.value ? b : a));
    const loP = points.reduce((a, b) => (b.value < a.value ? b : a));

    // Marcadores de eventos históricos sobre la curva
    const markerEls = [];
    const placed = [];
    const candidates = [
        [0, -12],
        [0, 16],
        [-11, -12],
        [11, -12],
        [-11, 16],
        [11, 16],
        [0, -25],
        [0, 29],
        [0, -38],
        [0, 42]
    ];
    for (const { event: ev, marker } of chartEvents) {
        const evTime = Date.parse(`${ev.date}T00:00:00Z`);
        let idx = points.findIndex((p) => Date.parse(`${p.date}T00:00:00Z`) >= evTime);
        if (idx === -1) idx = points.length - 1;
        else if (idx > 0) {
            const dPrev = Math.abs(Date.parse(`${points[idx - 1].date}T00:00:00Z`) - evTime);
            const dCur = Math.abs(Date.parse(`${points[idx].date}T00:00:00Z`) - evTime);
            if (dPrev < dCur) idx -= 1;
        }
        const [px, py] = coords[idx];
        const evTitle = lang === 'es' ? ev.title_es : ev.title_en;
        const evTooltip = lang === 'es' ? ev.description_tooltip_es : ev.description_tooltip_en;
        const evDate = dateFmt(ev.date, lang, { day: 'numeric', month: 'short', year: 'numeric' });
        const full = `#${marker} · ${evDate} — ${evTitle}: ${evTooltip}`;

        let label = null;
        for (const [dx, dy] of candidates) {
            const tx = px + dx;
            const ty = py + dy;
            const box = { x1: tx - 6, x2: tx + 6, y1: ty - 9, y2: ty + 2 };
            if (box.x1 < pad.left - 4 || box.x2 > W - pad.right + 4) continue;
            if (box.y1 < 2 || box.y2 > H - pad.bottom + 6) continue;
            if (placed.some((b) => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1)) continue;
            placed.push(box);
            label = { tx, ty };
            break;
        }
        if (!label) {
            const ty = py < H / 2 ? py + 18 : py - 14;
            label = { tx: px, ty: Math.min(H - pad.bottom - 2, Math.max(10, ty)) };
        }

        markerEls.push(`<g class="evt-point cat-${ev.category.toLowerCase()}" transform="translate(${px.toFixed(1)},${py.toFixed(1)})" tabindex="0" role="img" aria-label="${esc(full)}" data-marker="${marker}" data-title="${esc(evTitle)}" data-date="${esc(evDate)}" data-desc="${esc(evTooltip)}">
    <title>${esc(full)}</title>
    <circle class="evt-halo" r="11" />
    <circle class="evt-dot" r="5.5" />
    <text class="evt-num" x="${(label.tx - px).toFixed(1)}" y="${(label.ty - py).toFixed(1)}" text-anchor="middle">${marker}</text>
  </g>`);
    }

    const eventsAria = chartEvents.length
        ? tr(
              lang,
              ` Incluye ${chartEvents.length} evento${chartEvents.length === 1 ? '' : 's'} histórico${chartEvents.length === 1 ? '' : 's'} numerado${chartEvents.length === 1 ? '' : 's'} sobre la curva.`,
              ` Includes ${chartEvents.length} numbered historical event${chartEvents.length === 1 ? '' : 's'} on the curve.`
          )
        : '';
    const aria = tr(
        lang,
        `Gráfico de línea del precio de Bitcoin durante ${year}: mínimo ${priceFmt(loP.value, 'es')} y máximo ${priceFmt(hi.value, 'es')}.${eventsAria}`,
        `Line chart of Bitcoin's price during ${year}: low ${priceFmt(loP.value, 'en')} and high ${priceFmt(hi.value, 'en')}.${eventsAria}`
    );
    const unit = tr(
        lang,
        `Cierres diarios en ${CURRENCY === 'eur' ? 'EUR' : 'USD'}`,
        `Daily closes in ${CURRENCY === 'eur' ? 'EUR' : 'USD'}`
    );
    const captionEvents = chartEvents.length
        ? tr(
              lang,
              ` · Puntos numerados: eventos históricos del año en la base de datos (pasa el cursor para ver el detalle).`,
              ` · Numbered points: the year's historical events from the database (hover for details).`
          )
        : '';

    return `<figure class="chart">
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}" preserveAspectRatio="xMidYMid meet">
  <defs>
    <linearGradient id="areaGrad-${CURRENCY}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="var(--accent)" stop-opacity=".28" />
      <stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
    </linearGradient>
  </defs>
  ${gridLines.join('\n  ')}
  <path d="${area}" fill="url(#areaGrad-${CURRENCY})" />
  <path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
  ${markerEls.join('\n  ')}
  ${xLabels.join('\n  ')}
</svg>
<figcaption>${esc(unit)} · ${esc(year)}${esc(captionEvents)}</figcaption>
</figure>`;
}

// Script autocontenido para los puntos de eventos del gráfico anual:
// mismo tooltip al pasar el cursor que los marcadores del gráfico principal.
function chartTooltipScript() {
    return `<script>
(() => {
  const points = document.querySelectorAll('figure.chart svg .evt-point');
  if (!points.length) return;
  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tooltip);
  let active = null;

  const position = (clientX, clientY) => {
    const margin = 8;
    const tipW = tooltip.offsetWidth;
    const tipH = tooltip.offsetHeight;
    let left = clientX + window.scrollX + 15;
    let top = clientY + window.scrollY - 28;
    const maxLeft = window.scrollX + document.documentElement.clientWidth - tipW - margin;
    if (left > maxLeft) left = clientX + window.scrollX - tipW - 15;
    left = Math.max(window.scrollX + margin, Math.min(left, maxLeft));
    const minTop = window.scrollY + margin;
    if (top < minTop) top = clientY + window.scrollY + 18;
    const maxTop = window.scrollY + document.documentElement.clientHeight - tipH - margin;
    top = Math.max(minTop, Math.min(top, maxTop));
    tooltip.style.left = Math.round(left) + 'px';
    tooltip.style.top = Math.round(top) + 'px';
  };

  const show = (point, clientX, clientY) => {
    if (active && active !== point) active.classList.remove('is-active');
    active = point;
    point.classList.add('is-active');
    const title = document.createElement('strong');
    title.textContent = point.dataset.title || '';
    const meta = document.createElement('small');
    meta.textContent = '#' + point.dataset.marker + ' \\u00b7 ' + point.dataset.date;
    const hr = document.createElement('hr');
    const desc = document.createElement('span');
    desc.className = 'desc';
    desc.textContent = point.dataset.desc || '';
    tooltip.replaceChildren(title, meta, hr, desc);
    const rect = point.getBoundingClientRect();
    const x = clientX === undefined ? rect.left + rect.width / 2 : clientX;
    const y = clientY === undefined ? rect.top : clientY;
    position(x, y);
    tooltip.setAttribute('aria-hidden', 'false');
    tooltip.classList.add('is-visible');
  };

  const hide = () => {
    if (active) active.classList.remove('is-active');
    active = null;
    tooltip.classList.remove('is-visible');
    tooltip.setAttribute('aria-hidden', 'true');
  };

  points.forEach((point) => {
    const nativeTitle = point.querySelector('title');
    if (nativeTitle) nativeTitle.remove();
    point.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      show(point, e.clientX, e.clientY);
    });
    point.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || active !== point) return;
      position(e.clientX, e.clientY);
    });
    point.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      hide();
    });
    point.addEventListener('focus', () => show(point));
    point.addEventListener('blur', hide);
    point.addEventListener('click', (e) => {
      if (active === point && e.detail === 0) return;
      if (active === point && point.dataset.touch === '1') {
        point.dataset.touch = '0';
        hide();
        return;
      }
      show(point, e.clientX || undefined, e.clientY || undefined);
      point.dataset.touch = e.pointerType === 'touch' ? '1' : '0';
    });
  });

  document.addEventListener('pointerdown', (e) => {
    if (!active) return;
    if (!(e.target instanceof Element) || !e.target.closest('.evt-point')) hide();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && active) hide();
  });
  window.addEventListener('scroll', hide, { passive: true });
})();
<\/script>`;
}

// ---------------------------------------------------------------------------
// Página de año
// ---------------------------------------------------------------------------
function renderYearView(year, lang) {
    const d = computeYear(year);
    const t = (es, en) => tr(lang, es, en);
    const other = lang === 'es' ? 'en' : 'es';
    const altPath = slugForYear(year, other);
    const canonicalPath = slugForYear(year, lang);

    const highAthText = d.highWasAth
        ? t(
              `El máximo de ${priceFmt(d.high.value, 'es')} del ${dateFmt(d.high.date, 'es')} fue un nuevo máximo histórico en ese momento.`,
              `The ${priceFmt(d.high.value, 'en')} high on ${dateFmt(d.high.date, 'en')} was a new all-time high at the time.`
          )
        : t(
              `El máximo de ${priceFmt(d.high.value, 'es')} del ${dateFmt(d.high.date, 'es')} no superó el máximo histórico previo de ${priceFmt(d.priorHigh.value, 'es')} (${dateFmt(d.priorHigh.date, 'es')}).`,
              `The ${priceFmt(d.high.value, 'en')} high on ${dateFmt(d.high.date, 'en')} did not exceed the previous all-time high of ${priceFmt(d.priorHigh.value, 'en')} (${dateFmt(d.priorHigh.date, 'en')}).`
          );

    const partial = d.close.date < `${year}-12-31` && year === latestYear;
    const periodText = partial
        ? t(
              `Año en curso: datos hasta el ${dateFmt(d.close.date, 'es')}.`,
              `Year to date: data through ${dateFmt(d.close.date, 'en')}.`
          )
        : '';

    const title = t(
        `Precio de Bitcoin en ${year}: máximo, mínimo y cierre del año | Bitcoin History`,
        `Bitcoin Price in ${year}: High, Low and Yearly Close | Bitcoin History`
    );
    const description = t(
        `Bitcoin abrió ${year} en ${priceFmt(d.open.value, 'es')} y cerró en ${priceFmt(d.close.value, 'es')} (${pctFmt(d.change, 'es')}). Máximo de ${priceFmt(d.high.value, 'es')} el ${dateFmt(d.high.date, 'es', { day: 'numeric', month: 'long' })} y mínimo de ${priceFmt(d.low.value, 'es')} el ${dateFmt(d.low.date, 'es', { day: 'numeric', month: 'long' })}. Gráfico, tabla mensual y eventos clave.`,
        `Bitcoin opened ${year} at ${priceFmt(d.open.value, 'en')} and closed at ${priceFmt(d.close.value, 'en')} (${pctFmt(d.change, 'en')}). High of ${priceFmt(d.high.value, 'en')} on ${dateFmt(d.high.date, 'en', { day: 'numeric', month: 'long' })} and low of ${priceFmt(d.low.value, 'en')} on ${dateFmt(d.low.date, 'en', { day: 'numeric', month: 'long' })}. Chart, monthly table and key events.`
    );

    const faqs = [
        {
            q: t(`¿Cuánto valía Bitcoin en ${year}?`, `How much was Bitcoin worth in ${year}?`),
            a: t(
                `Bitcoin comenzó ${year} en ${priceFmt(d.open.value, 'es')} y lo cerró en ${priceFmt(d.close.value, 'es')}. Su máximo fue de ${priceFmt(d.high.value, 'es')} el ${dateFmt(d.high.date, 'es')} y su mínimo de ${priceFmt(d.low.value, 'es')} el ${dateFmt(d.low.date, 'es')}.`,
                `Bitcoin started ${year} at ${priceFmt(d.open.value, 'en')} and ended it at ${priceFmt(d.close.value, 'en')}. Its high was ${priceFmt(d.high.value, 'en')} on ${dateFmt(d.high.date, 'en')} and its low was ${priceFmt(d.low.value, 'en')} on ${dateFmt(d.low.date, 'en')}.`
            )
        },
        {
            q: t(`¿Subió o bajó Bitcoin en ${year}?`, `Did Bitcoin rise or fall in ${year}?`),
            a: t(
                `Cerró ${year} con una variación de ${pctFmt(d.change, 'es')} respecto a la apertura. El mejor mes fue ${monthName(d.bestMonth.ym, 'es')} (${pctFmt(d.bestMonth.change, 'es')}) y el peor ${monthName(d.worstMonth.ym, 'es')} (${pctFmt(d.worstMonth.change, 'es')}). La mayor caída desde un máximo dentro del año fue del ${num(Math.abs(d.maxDd) * 100, 'es')}%.`,
                `Bitcoin ended ${year} ${d.change >= 0 ? 'up' : 'down'} ${num(Math.abs(d.change) * 100, 'en')}% from its opening price. The best month was ${monthName(d.bestMonth.ym, 'en')} (${pctFmt(d.bestMonth.change, 'en')}) and the worst was ${monthName(d.worstMonth.ym, 'en')} (${pctFmt(d.worstMonth.change, 'en')}). The largest peak-to-trough drop within the year was ${num(Math.abs(d.maxDd) * 100, 'en')}%.`
            )
        },
        {
            q: t(`¿Cuál fue el máximo histórico de Bitcoin en ${year}?`, `What was Bitcoin's all-time high in ${year}?`),
            a: highAthText
        }
    ];

    const crumbsItems = [
        { name: t('Inicio', 'Home'), href: '/' },
        { name: t('Precio por año', 'Price by year'), href: slugForYear(years[0], lang) },
        { name: String(year) }
    ];

    const monthlyRows = d.months
        .map(
            (m) => `<tr>
  <th scope="row">${esc(monthName(m.ym, lang))}</th>
  <td>${priceFmt(m.open, lang)}</td>
  <td>${priceFmt(m.close, lang)}</td>
  <td>${priceFmt(m.high, lang)}</td>
  <td>${priceFmt(m.low, lang)}</td>
  <td class="${m.change >= 0 ? 'pos' : 'neg'}">${pctFmt(m.change, lang)}</td>
</tr>`
        )
        .join('\n');

    const eventsHtml = d.events.length
        ? `<section class="section" aria-labelledby="eventos-${year}">
  <div class="accent-line"><span class="label">${t('Contexto', 'Context')}</span></div>
  <h2 id="eventos-${year}">${t(`Eventos históricos de ${year}`, `Historical events in ${year}`)}</h2>
  ${
      d.chartEvents.length
          ? `<p>${t(
                `Los puntos numerados del gráfico corresponden a los ${d.chartEvents.length} evento${d.chartEvents.length === 1 ? '' : 's'} marcado${d.chartEvents.length === 1 ? '' : 's'} con el mismo número en esta lista.`,
                `The numbered points on the chart match the ${d.chartEvents.length} event${d.chartEvents.length === 1 ? '' : 's'} marked with the same number in this list.`
            )}</p>`
          : ''
  }
  <ul class="event-list">
    ${d.events
        .map((ev) => {
            const title = lang === 'es' ? ev.title_es : ev.title_en;
            const tooltip = lang === 'es' ? ev.description_tooltip_es : ev.description_tooltip_en;
            const source = ev.links && ev.links[0];
            const markerEntry = d.chartEvents.find((ce) => ce.event === ev);
            const markerBadge = markerEntry
                ? `<span class="marker-num cat-${ev.category.toLowerCase()}" title="${t('Punto del gráfico', 'Chart point')}">${markerEntry.marker}</span>`
                : '';
            return `<li class="event">
      <div class="event-meta"><time datetime="${ev.date}">${dateFmt(ev.date, lang, { day: 'numeric', month: 'long', year: 'numeric' })}</time>${markerBadge}<span class="badge">${esc(catLabel(ev.category, lang))}</span></div>
      <h3>${esc(title)}</h3>
      <p>${esc(tooltip)}</p>
      ${source ? `<a class="src" href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(lang === 'es' ? source.text_es : source.text_en)} →</a>` : ''}
    </li>`;
        })
        .join('\n    ')}
  </ul>
</section>`
        : '';

    // Navegación entre años
    const prevYear = years.includes(year - 1) ? year - 1 : null;
    const nextYear = years.includes(year + 1) ? year + 1 : null;

    const stats = [
        {
            label: t('Apertura', 'Open'),
            value: priceFmt(d.open.value, lang),
            sub: dateFmt(d.open.date, lang, { day: 'numeric', month: 'short' })
        },
        { label: t('Cierre', 'Close'), value: priceFmt(d.close.value, lang), sub: dateFmt(d.close.date, lang, { day: 'numeric', month: 'short' }) },
        {
            label: t('Variación anual', 'Yearly change'),
            value: `<span class="${d.change >= 0 ? 'pos' : 'neg'}">${pctFmt(d.change, lang)}</span>`,
            sub: t('cierre vs. apertura', 'close vs. open')
        },
        { label: t('Máximo', 'High'), value: priceFmt(d.high.value, lang), sub: dateFmt(d.high.date, lang, { day: 'numeric', month: 'long' }) },
        { label: t('Mínimo', 'Low'), value: priceFmt(d.low.value, lang), sub: dateFmt(d.low.date, lang, { day: 'numeric', month: 'long' }) },
        {
            label: t('Mayor caída', 'Max drawdown'),
            value: `<span class="neg">${pctFmt(d.maxDd, lang)}</span>`,
            sub: `${dateFmt(d.ddPeak.date, lang, { day: 'numeric', month: 'short' })} → ${dateFmt(d.ddTrough.date, lang, { day: 'numeric', month: 'short' })}`
        }
    ];

    const jsonLdObjs = [
        {
            '@context': 'https://schema.org',
            '@graph': [
                {
                    '@type': 'Article',
                    headline: t(`Precio de Bitcoin en ${year}`, `Bitcoin Price in ${year}`),
                    description,
                    inLanguage: lang === 'es' ? 'es-ES' : 'en-US',
                    datePublished: `${d.open.date}`,
                    dateModified: last.date,
                    mainEntityOfPage: `${SITE}${canonicalPath}`,
                    author: { '@type': 'Person', name: 'Mikel Aramendia', url: 'https://mendiak.github.io/portfolio/' },
                    publisher: { '@type': 'Person', name: 'Mikel Aramendia', url: 'https://mendiak.github.io/portfolio/' },
                    about: { '@type': 'Thing', name: 'Bitcoin price history' },
                    isPartOf: { '@type': 'WebSite', name: 'Bitcoin History', url: SITE }
                },
                breadcrumbLd(crumbsItems),
                faqLd(faqs)
            ]
        }
    ];

    return {
        title,
        description,
        jsonLdObjs,
        body: `${header(lang, altPath)}
<main id="contenido-${CURRENCY}">
  <div class="wrap">
    ${crumbs(crumbsItems, lang)}
    <header class="hero">
      <span class="label">${t('Archivo histórico', 'Historical archive')}</span>
      <h1>${t(`Precio de Bitcoin en ${year}`, `Bitcoin Price in ${year}`)}</h1>
      <p class="lead">${t(
          `Bitcoin abrió ${year} en ${priceFmt(d.open.value, 'es')} y cerró en ${priceFmt(d.close.value, 'es')}, un ${pctFmt(d.change, 'es')} respecto a la apertura.${partial ? ' ' + periodText : ''}`,
          `Bitcoin opened ${year} at ${priceFmt(d.open.value, 'en')} and closed at ${priceFmt(d.close.value, 'en')}, ${pctFmt(d.change, 'en')} from the opening price.${partial ? ' ' + periodText : ''}`
      )}</p>
      <ul class="year-chips" aria-label="${t('Años disponibles', 'Available years')}">
        ${years
            .map(
                (y) =>
                    `<li><a href="${slugForYear(y, lang)}"${y === year ? ' aria-current="page"' : ''}>${y}</a></li>`
            )
            .join('')}
      </ul>
    </header>

    <section aria-label="${t('Resumen del año', 'Year summary')}">
      <div class="cards">
        ${stats
            .map(
                (s) => `<div class="stat"><span class="label">${esc(s.label)}</span><div class="value">${s.value}</div><div class="sub">${esc(s.sub)}</div></div>`
            )
            .join('\n')}
      </div>
    </section>

    <section class="section" aria-labelledby="grafico-${year}">
      <div class="accent-line"><span class="label">${t('Gráfico', 'Chart')}</span></div>
      <h2 id="grafico-${year}">${t(`Evolución del precio de Bitcoin en ${year}`, `Bitcoin price evolution in ${year}`)}</h2>
      <p>${t(
          CURRENCY === 'eur'
              ? 'Precios de cierre diarios convertidos a euros con el tipo de cambio histórico EUR/USD del BCE, sin ajuste por inflación.'
              : 'Precios de cierre diarios en dólares estadounidenses, sin ajuste por inflación.',
          CURRENCY === 'eur'
              ? 'Daily closing prices converted to euros at historical ECB EUR/USD rates, not adjusted for inflation.'
              : 'Daily closing prices in US dollars, not adjusted for inflation.'
      )} ${highAthText}</p>
      ${chartSvg(d.points, lang, year, d.chartEvents)}
    </section>

    <section class="section" aria-labelledby="meses-${year}">
      <div class="accent-line"><span class="label">${t('Tabla mensual', 'Monthly table')}</span></div>
      <h2 id="meses-${year}">${t(`Precio de Bitcoin mes a mes en ${year}`, `Bitcoin price month by month in ${year}`)}</h2>
      <div class="table-wrap">
        <table>
          <caption>${t(`Apertura, cierre, máximo y mínimo mensuales (${CURRENCY === 'eur' ? 'EUR' : 'USD'}). Variación calculada de apertura a cierre del mes.${partial ? ' Datos parciales hasta el ' + dateFmt(d.close.date, 'es') + '.' : ''}`, `Monthly open, close, high and low (${CURRENCY === 'eur' ? 'EUR' : 'USD'}). Change measured from the month's open to its close.${partial ? ' Partial data through ' + dateFmt(d.close.date, 'en') + '.' : ''}`)}</caption>
          <thead><tr><th scope="col">${t('Mes', 'Month')}</th><th scope="col">${t('Apertura', 'Open')}</th><th scope="col">${t('Cierre', 'Close')}</th><th scope="col">${t('Máximo', 'High')}</th><th scope="col">${t('Mínimo', 'Low')}</th><th scope="col">${t('Variación', 'Change')}</th></tr></thead>
          <tbody>${monthlyRows}</tbody>
        </table>
      </div>
    </section>

    ${eventsHtml}

    <section class="section" aria-labelledby="contexto-${year}">
      <div class="accent-line"><span class="label">${t('Perspectiva', 'Perspective')}</span></div>
      <h2 id="contexto-${year}">${t(`Bitcoin en ${year} en perspectiva`, `Bitcoin in ${year} in perspective`)}</h2>
      <p>${t(
          `Al cierre de ${year}, Bitcoin acumulaba una revalorización del ${num(d.sinceStart * 100, 'es', 0, 0)}% desde el primer precio de esta serie (${priceFmt(first.value, 'es')} el ${dateFmt(first.date, 'es')}). Su máximo histórico global es de ${priceFmt(globalHigh.value, 'es')}, alcanzado el ${dateFmt(globalHigh.date, 'es')}.`,
          `At the close of ${year}, Bitcoin was up ${num(d.sinceStart * 100, 'en', 0, 0)}% from the first price in this series (${priceFmt(first.value, 'en')} on ${dateFmt(first.date, 'en')}). Its global all-time high is ${priceFmt(globalHigh.value, 'en')}, reached on ${dateFmt(globalHigh.date, 'en')}.`
      )}</p>
      <p>${t(
          `Comparado con el máximo histórico de ${priceFmt(globalHigh.value, 'es')}, el cierre de ${year} estaba un ${num(Math.abs(d.close.value / globalHigh.value - 1) * 100, 'es')}% por debajo.`,
          `Compared with the all-time high of ${priceFmt(globalHigh.value, 'en')}, the ${year} close was ${num(Math.abs(d.close.value / globalHigh.value - 1) * 100, 'en')}% below it.`
      )}</p>
      <p>${t(
          `Consulta también la <a href="/">cronología interactiva de eventos</a>, la <a href="${dataPath(lang)}">metodología de los datos</a> y los <a href="${cyclesPath(lang)}">ciclos de mercado</a>.`,
          `See also the <a href="/">interactive event timeline</a>, the <a href="${dataPath(lang)}">data methodology</a> and the <a href="${cyclesPath(lang)}">market cycles</a>.`
      )}</p>
      <div class="pager">
        ${prevYear ? `<a href="${slugForYear(prevYear, lang)}">← ${t(`Bitcoin en ${prevYear}`, `Bitcoin in ${prevYear}`)}</a>` : '<span></span>'}
        ${nextYear ? `<a href="${slugForYear(nextYear, lang)}">${t(`Bitcoin en ${nextYear}`, `Bitcoin in ${nextYear}`)} →</a>` : '<span></span>'}
      </div>
    </section>

    <section class="section" aria-label="${t('Preguntas frecuentes', 'FAQ')}">
      ${faqHtml(faqs, lang)}
    </section>
  </div>
</main>
${footer(lang)}`
    };
}

function renderYearPage(year, lang) {
    setDataset('usd');
    const usd = renderYearView(year, lang);
    setDataset('eur');
    const eur = renderYearView(year, lang);
    const altPath = slugForYear(year, lang === 'es' ? 'en' : 'es');
    const canonicalPath = slugForYear(year, lang);

    return `${head({ lang, title: usd.title, description: usd.description, canonicalPath, altPath, jsonLdObjs: usd.jsonLdObjs })}
<body>
<div class="currency-view" data-currency-view="usd">
${usd.body}
</div>
<div class="currency-view" data-currency-view="eur">
${eur.body}
</div>
${chartTooltipScript()}
${currencyToggleScript()}
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// Página de datos / metodología
// ---------------------------------------------------------------------------
function renderDataView(lang) {
    const t = (es, en) => tr(lang, es, en);
    const other = lang === 'es' ? 'en' : 'es';
    const canonicalPath = dataPath(lang);
    const altPath = dataPath(other);
    const canonicalUrl = `${SITE}${canonicalPath}`;

    const yearsRange = `${years[0]}–${latestYear}`;
    const title = t('Datos y metodología del precio de Bitcoin | Bitcoin History', 'Bitcoin Price Data and Methodology | Bitcoin History');
    const description = t(
        `Dataset abierto con ${intFmt(prices.length)} cierres diarios de Bitcoin entre ${dateFmt(first.date, 'es')} y ${dateFmt(last.date, 'es')}, ${events.length} eventos históricos con fuentes y metodología transparente. Descarga en JSON.`,
        `Open dataset with ${intFmt(prices.length)} daily Bitcoin closes from ${dateFmt(first.date, 'en')} to ${dateFmt(last.date, 'en')}, ${events.length} sourced historical events and a transparent methodology. JSON download.`
    );

    const stats = [
        { label: t('Cierres diarios', 'Daily closes'), value: intFmt(prices.length), sub: `${dateFmt(first.date, lang, { day: 'numeric', month: 'short', year: 'numeric' })} → ${dateFmt(last.date, lang, { day: 'numeric', month: 'short', year: 'numeric' })}` },
        { label: t('Máximo histórico', 'All-time high'), value: priceFmt(globalHigh.value, lang), sub: dateFmt(globalHigh.date, lang) },
        { label: t('Mínimo histórico', 'All-time low'), value: priceFmt(globalLow.value, lang), sub: dateFmt(globalLow.date, lang) },
        { label: t('Eventos documentados', 'Documented events'), value: String(events.length), sub: t('con fuentes enlazadas', 'with linked sources') },
        { label: t('Ciclos de mercado', 'Market cycles'), value: String(cycles.length), sub: t('fases alcistas y bajistas', 'bull and bear phases') }
    ];

    const faqs = [
        {
            q: t('¿De dónde salen los datos de precio?', 'Where does the price data come from?'),
            a: t(
                'La serie histórica combina los cierres diarios de Kaggle y Bitcoinity para el periodo 2010-2014 con las velas diarias de Coinbase (BTC-USD) para los días posteriores. Cada día se incorpora el cierre en UTC.',
                'The historical series combines daily closes from Kaggle and Bitcoinity for 2010-2014 with daily Coinbase (BTC-USD) candles for later dates. Each day is added using the UTC close.'
            )
        },
        {
            q: t('¿Cada cuánto se actualizan los datos?', 'How often is the data updated?'),
            a: t(
                `Un flujo de trabajo de GitHub Actions se ejecuta cada día a las 03:17 UTC y añade los cierres que faltan. La serie actual llega hasta el ${dateFmt(last.date, 'es')}.`,
                `A GitHub Actions workflow runs every day at 03:17 UTC and appends any missing closes. The current series runs through ${dateFmt(last.date, 'en')}.`
            )
        },
        {
            q: t('¿Los precios están ajustados por inflación?', 'Are prices adjusted for inflation?'),
            a: t(
                'No. Todos los precios son dólares estadounidenses nominales. Un bitcoin de 2013 expresado en dólares de hoy sería una cifra distinta.',
                'No. All prices are nominal US dollars. A bitcoin from 2013 expressed in today’s dollars would be a different figure.'
            )
        },
        {
            q: t('¿Puedo reutilizar los datos?', 'Can I reuse the data?'),
            a: t(
                'Sí. El proyecto se publica bajo licencia ISC. Puedes descargar los JSON y citar la fuente enlazando a bitcoin-history.vercel.app.',
                'Yes. The project is released under the ISC licence. You may download the JSON files and cite the source by linking to bitcoin-history.vercel.app.'
            )
        }
    ];

    const crumbsItems = [
        { name: t('Inicio', 'Home'), href: '/' },
        { name: t('Datos y metodología', 'Data and methodology') }
    ];

    const jsonLdObjs = [
        {
            '@context': 'https://schema.org',
            '@graph': [
                {
                    '@type': 'Dataset',
                    name: t('Precio histórico de Bitcoin (cierre diario)', 'Bitcoin historical price (daily close)'),
                    description: t(
                        `Serie diaria del precio de cierre de Bitcoin en dólares estadounidenses desde el ${dateFmt(first.date, 'es')} hasta el ${dateFmt(last.date, 'es')}, junto con ${events.length} eventos históricos documentados.`,
                        `Daily Bitcoin closing price series in US dollars from ${dateFmt(first.date, 'en')} to ${dateFmt(last.date, 'en')}, paired with ${events.length} documented historical events.`
                    ),
                    url: canonicalUrl,
                    sameAs: `${SITE}/bitcoin-price-history.json`,
                    creator: { '@type': 'Person', name: 'Mikel Aramendia', url: 'https://mendiak.github.io/portfolio/' },
                    license: 'https://github.com/Mendiak/bitcoin.history/blob/main/LICENSE',
                    isAccessibleForFree: true,
                    temporalCoverage: `${first.date}/${last.date}`,
                    spatialCoverage: 'Global',
                    variableMeasured: 'BTC/USD daily close price',
                    keywords: ['Bitcoin', 'BTC', 'price history', 'halving', 'market cycles'],
                    distribution: [
                        { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE}/bitcoin-price-history.json` },
                        { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE}/events.json` },
                        { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE}/market-cycles.json` }
                    ]
                },
                breadcrumbLd(crumbsItems),
                faqLd(faqs)
            ]
        }
    ];

    const files = [
        { href: '/bitcoin-price-history.json', label: 'bitcoin-price-history.json', desc: t(`${intFmt(prices.length)} cierres diarios [timestamp_ms, precio_usd]`, `${intFmt(prices.length)} daily closes [timestamp_ms, usd_price]`) },
        { href: '/events.json', label: 'events.json', desc: t(`${events.length} eventos con título, descripción bilingüe y fuentes`, `${events.length} events with bilingual title, description and sources`) },
        { href: '/market-cycles.json', label: 'market-cycles.json', desc: t(`${cycles.length} ciclos de mercado (fechas, tipo y descripción)`, `${cycles.length} market cycles (dates, type and description)`) },
        { href: '/sitemap.xml', label: 'sitemap.xml', desc: t('Índice de todas las páginas del archivo', 'Index of every page in the archive') }
    ];

    return {
        title,
        description,
        jsonLdObjs,
        body: `${header(lang, altPath)}
<main id="contenido-${CURRENCY}">
  <div class="wrap">
    ${crumbs(crumbsItems, lang)}
    <header class="hero">
      <span class="label">${t('Datos abiertos', 'Open data')}</span>
      <h1>${t('Datos y metodología', 'Data and methodology')}</h1>
      <p class="lead">${t(
          CURRENCY === 'eur'
              ? `Este proyecto publica una serie diaria de precios de cierre de Bitcoin en dólares desde el ${dateFmt(first.date, 'es')} hasta el ${dateFmt(last.date, 'es')}, junto con ${events.length} eventos históricos documentados y ${cycles.length} ciclos de mercado. En esta vista los importes se convierten a euros con el tipo de cambio histórico EUR/USD del BCE. Todo es descargable y auditable.`
              : `Este proyecto publica una serie diaria de precios de cierre de Bitcoin en dólares desde el ${dateFmt(first.date, 'es')} hasta el ${dateFmt(last.date, 'es')}, junto con ${events.length} eventos históricos documentados y ${cycles.length} ciclos de mercado. Todo es descargable y auditable.`,
          CURRENCY === 'eur'
              ? `This project publishes a daily series of Bitcoin closing prices in US dollars from ${dateFmt(first.date, 'en')} to ${dateFmt(last.date, 'en')}, paired with ${events.length} documented historical events and ${cycles.length} market cycles. In this view amounts are converted to euros at historical ECB EUR/USD rates. Everything is downloadable and auditable.`
              : `This project publishes a daily series of Bitcoin closing prices in US dollars from ${dateFmt(first.date, 'en')} to ${dateFmt(last.date, 'en')}, paired with ${events.length} documented historical events and ${cycles.length} market cycles. Everything is downloadable and auditable.`
      )}</p>
    </header>

    <section aria-label="${t('Resumen del dataset', 'Dataset summary')}">
      <div class="cards">
        ${stats.map((s) => `<div class="stat"><span class="label">${esc(s.label)}</span><div class="value">${esc(s.value)}</div><div class="sub">${esc(s.sub)}</div></div>`).join('\n')}
      </div>
    </section>

    <section class="section" aria-labelledby="archivos">
      <div class="accent-line"><span class="label">${t('Descargas', 'Downloads')}</span></div>
      <h2 id="archivos">${t('Archivos del dataset', 'Dataset files')}</h2>
      <div class="table-wrap">
        <table>
          <caption>${t('Todos los archivos son JSON en abierto, salvo el sitemap en XML.', 'All files are open JSON except the XML sitemap.')}</caption>
          <thead><tr><th scope="col">${t('Archivo', 'File')}</th><th scope="col">${t('Contenido', 'Contents')}</th></tr></thead>
          <tbody>
            ${files
                .map(
                    (f) =>
                        `<tr><th scope="row"><a href="${f.href}"><span class="mono">${esc(f.label)}</span></a></th><td style="text-align:left;white-space:normal">${esc(f.desc)}</td></tr>`
                )
                .join('\n')}
          </tbody>
        </table>
      </div>
      <div class="btn-row">
        <a class="btn" href="/bitcoin-price-history.json" download>${t('Descargar precios (JSON)', 'Download prices (JSON)')}</a>
        <a class="btn ghost" href="/events.json" download>${t('Descargar eventos (JSON)', 'Download events (JSON)')}</a>
        <a class="btn ghost" href="https://github.com/Mendiak/bitcoin.history" target="_blank" rel="noopener noreferrer">${t('Ver código en GitHub', 'View code on GitHub')}</a>
      </div>
    </section>

    <section class="section" aria-labelledby="construccion">
      <div class="accent-line"><span class="label">${t('Proceso', 'Process')}</span></div>
      <h2 id="construccion">${t('Cómo se construye la serie', 'How the series is built')}</h2>
      <ol>
        <li>${t('Los cierres históricos de 2010 a 2014 provienen de Kaggle y Bitcoinity.', 'Historical closes from 2010 to 2014 come from Kaggle and Bitcoinity.')}</li>
        <li>${t('Los días posteriores se completan con velas diarias de Coinbase (BTC-USD), usando el cierre de las 23:59 UTC.', 'Later days are filled with daily Coinbase (BTC-USD) candles, using the 23:59 UTC close.')}</li>
        <li>${t('Un workflow de GitHub Actions se ejecuta cada día a las 03:17 UTC, añade los cierres que faltan y regenera las páginas estáticas de este archivo.', 'A GitHub Actions workflow runs daily at 03:17 UTC, appends missing closes and regenerates the static pages in this archive.')}</li>
        <li>${t(`Los ${events.length} eventos son una selección editorial con descripciones en español e inglés y fuentes enlazadas. Los ${cycles.length} ciclos son una delimitación manual de fases alcistas y bajistas.`, `The ${events.length} events are an editorial selection with Spanish and English descriptions and linked sources. The ${cycles.length} cycles are a manual delimitation of bull and bear phases.`)}</li>
      </ol>
    </section>

    <section class="section" aria-labelledby="limitaciones">
      <div class="accent-line"><span class="label">${t('Transparencia', 'Transparency')}</span></div>
      <h2 id="limitaciones">${t('Metodología y limitaciones', 'Methodology and limitations')}</h2>
      <ul>
        <li>${t(
            CURRENCY === 'eur'
                ? 'La serie original son <strong>dólares nominales</strong>; en esta vista se convierten a euros con el tipo de cambio histórico del BCE, sin ajustar por inflación.'
                : 'Los precios son <strong>dólares nominales</strong>, no ajustados por inflación.',
            CURRENCY === 'eur'
                ? 'The source series is <strong>nominal US dollars</strong>; in this view it is converted to euros at historical ECB exchange rates, not adjusted for inflation.'
                : 'Prices are <strong>nominal US dollars</strong>, not adjusted for inflation.'
        )}</li>
        <li>${t('Cada punto es un <strong>cierre diario</strong>, no un máximo o mínimo intradía. Los máximos y mínimos de las páginas por año también son cierres diarios.', 'Each point is a <strong>daily close</strong>, not an intraday high or low. The highs and lows on the yearly pages are also daily closes.')}</li>
        <li>${t('Las cifras de impacto de los eventos (+30, +90 y +365 días) son estadística descriptiva: correlación no implica causalidad.', 'Event impact figures (+30, +90 and +365 days) are descriptive statistics: correlation is not causation.')}</li>
        <li>${t('El último día de la serie puede revisarse cuando el mercado aún no ha cerrado.', 'The last day of the series may be revised while the market is still open.')}</li>
        <li>${t('El periodo de ' + latestYear + ' es parcial y llega hasta el ' + dateFmt(last.date, 'es') + '.', 'The ' + latestYear + ' period is partial and runs through ' + dateFmt(last.date, 'en') + '.')}</li>
      </ul>
      <div class="note">${t(
          '¿Detectas un error en un evento o una fuente? El dataset está abierto: puedes abrir un issue o un pull request en GitHub.',
          'Spotted an error in an event or a source? The dataset is open: feel free to open an issue or a pull request on GitHub.'
      )}</div>
    </section>

    <section class="section" aria-labelledby="anios">
      <div class="accent-line"><span class="label">${t('Por año', 'By year')}</span></div>
      <h2 id="anios">${t('Precio de Bitcoin año a año', 'Bitcoin price year by year')}</h2>
      <p>${t('Cada año tiene su propia página con gráfico, tabla mensual, eventos históricos y preguntas frecuentes.', 'Each year has its own page with a chart, monthly table, historical events and FAQs.')}</p>
      <ul class="year-chips">
        ${years.map((y) => `<li><a href="${slugForYear(y, lang)}">${y}</a></li>`).join('')}
      </ul>
    </section>

    <section class="section" aria-label="${t('Preguntas frecuentes', 'FAQ')}">
      ${faqHtml(faqs, lang)}
    </section>
  </div>
</main>
${footer(lang)}`
    };
}

function renderDataPage(lang) {
    setDataset('usd');
    const usd = renderDataView(lang);
    setDataset('eur');
    const eur = renderDataView(lang);
    const altPath = dataPath(lang === 'es' ? 'en' : 'es');
    const canonicalPath = dataPath(lang);

    return `${head({ lang, title: usd.title, description: usd.description, canonicalPath, altPath, type: 'website', jsonLdObjs: usd.jsonLdObjs })}
<body>
<div class="currency-view" data-currency-view="usd">
${usd.body}
</div>
<div class="currency-view" data-currency-view="eur">
${eur.body}
</div>
${currencyToggleScript()}
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// Página de ciclos
// ---------------------------------------------------------------------------
function cycleStats() {
    return cycles.map((c) => {
        const period = prices.filter((p) => p.date >= c.startDate && p.date <= c.endDate);
        if (!period.length) return { ...c, startPx: null };
        const startPx = period[0].value;
        const endPx = period[period.length - 1].value;
        const hi = period.reduce((a, b) => (b.value > a.value ? b : a));
        const loP = period.reduce((a, b) => (b.value < a.value ? b : a));
        const days = Math.round((Date.parse(c.endDate) - Date.parse(c.startDate)) / DAY_MS) + 1;
        return {
            ...c,
            startPx,
            endPx,
            high: hi,
            low: loP,
            days,
            change: endPx / startPx - 1,
            completed: c.endDate < last.date
        };
    });
}

function renderCyclesView(lang) {
    const t = (es, en) => tr(lang, es, en);
    const other = lang === 'es' ? 'en' : 'es';
    const canonicalPath = cyclesPath(lang);
    const altPath = cyclesPath(other);
    const stats = cycleStats();
    const bulls = stats.filter((c) => c.type === 'bull' && c.startPx != null);
    const bears = stats.filter((c) => c.type === 'bear' && c.startPx != null);
    const avg = (arr) => arr.reduce((s, c) => s + c.days, 0) / arr.length;
    const biggestBull = bulls.reduce((a, b) => (b.change > a.change ? b : a));
    const biggestBear = bears.reduce((a, b) => (b.change < a.change ? b : a));

    const title = t('Ciclos de mercado de Bitcoin: toros y osos desde 2010 | Bitcoin History', 'Bitcoin Market Cycles: Bull and Bear Phases Since 2010 | Bitcoin History');
    const description = t(
        `Los ${stats.length} ciclos de mercado de Bitcoin: fechas de inicio y fin, duración, variación y descripción. El mayor mercado bajista cayó un ${num(Math.abs(biggestBear.change) * 100, 'es', 0, 0)}% y el mayor ciclo alcista subió un ${num(biggestBull.change * 100, 'es', 0, 0)}%.`,
        `Bitcoin's ${stats.length} market cycles: start and end dates, duration, change and description. The deepest bear market fell ${num(Math.abs(biggestBear.change) * 100, 'en', 0, 0)}% and the biggest bull run rose ${num(biggestBull.change * 100, 'en', 0, 0)}%.`
    );

    const faqs = [
        {
            q: t('¿Cuántos ciclos de mercado ha tenido Bitcoin?', 'How many market cycles has Bitcoin had?'),
            a: t(
                `Desde 2010 se pueden distinguir ${bulls.length} fases alcistas y ${bears.length} fases bajistas, con una duración media de ${Math.round(avg(bulls))} días para las alcistas y ${Math.round(avg(bears))} días para las bajistas (incluyendo el rebote parcial de diciembre de 2026).`,
                `Since 2010 there have been ${bulls.length} bull phases and ${bears.length} bear phases, with an average duration of ${Math.round(avg(bulls))} days for bulls and ${Math.round(avg(bears))} days for bears (including the partial December 2026 rebound).`
            )
        },
        {
            q: t('¿Cuál ha sido el mayor mercado bajista de Bitcoin?', 'What has been Bitcoin\'s biggest bear market?'),
            a: t(
                `El mayor descenso entre el inicio y el final de una fase bajista fue del ${num(Math.abs(biggestBear.change) * 100, 'es')}%, entre el ${dateFmt(biggestBear.startDate, 'es')} y el ${dateFmt(biggestBear.endDate, 'es')} (de ${priceFmt(biggestBear.startPx, 'es')} a ${priceFmt(biggestBear.endPx, 'es')}).`,
                `The biggest drop from the start to the end of a bear phase was ${num(Math.abs(biggestBear.change) * 100, 'en')}%, between ${dateFmt(biggestBear.startDate, 'en')} and ${dateFmt(biggestBear.endDate, 'en')} (from ${priceFmt(biggestBear.startPx, 'en')} to ${priceFmt(biggestBear.endPx, 'en')}).`
            )
        },
        {
            q: t('¿Cómo se definen los ciclos en esta página?', 'How are cycles defined on this page?'),
            a: t(
                'Las fechas son una delimitación editorial basada en los grandes máximos y mínimos de la serie de precios. No son una verdad única ni una recomendación de inversión; otros analistas usan definiciones distintas.',
                'The dates are an editorial delimitation based on the major highs and lows of the price series. They are not an absolute truth or investment advice; other analysts use different definitions.'
            )
        }
    ];

    const crumbsItems = [{ name: t('Inicio', 'Home'), href: '/' }, { name: t('Ciclos de mercado', 'Market cycles') }];

    const jsonLdObjs = [
        {
            '@context': 'https://schema.org',
            '@graph': [
                {
                    '@type': 'Article',
                    headline: t('Ciclos de mercado de Bitcoin', 'Bitcoin Market Cycles'),
                    description,
                    inLanguage: lang === 'es' ? 'es-ES' : 'en-US',
                    dateModified: last.date,
                    mainEntityOfPage: `${SITE}${canonicalPath}`,
                    author: { '@type': 'Person', name: 'Mikel Aramendia', url: 'https://mendiak.github.io/portfolio/' },
                    publisher: { '@type': 'Person', name: 'Mikel Aramendia', url: 'https://mendiak.github.io/portfolio/' }
                },
                breadcrumbLd(crumbsItems),
                faqLd(faqs)
            ]
        }
    ];

    const rows = stats
        .filter((c) => c.startPx != null)
        .map((c) => {
            const label = lang === 'es' ? c.label : c.label_en;
            return `<tr>
  <td><span class="badge">${c.type === 'bull' ? t('Alcista', 'Bull') : t('Bajista', 'Bear')}</span></td>
  <th scope="row">${esc(label)}</th>
  <td>${c.startDate}</td>
  <td>${c.endDate}</td>
  <td>${c.days}</td>
  <td>${priceFmt(c.startPx, lang)}</td>
  <td>${priceFmt(c.endPx, lang)}</td>
  <td class="${c.change >= 0 ? 'pos' : 'neg'}">${pctFmt(c.change, lang)}</td>
  <td>${priceFmt(c.low.value, lang)}</td>
  <td>${priceFmt(c.high.value, lang)}</td>
</tr>`;
        })
        .join('\n');

    const cards = stats
        .filter((c) => c.startPx != null)
        .slice()
        .reverse()
        .map((c) => {
            const label = lang === 'es' ? c.label : c.label_en;
            const desc = lang === 'es' ? c.description_es : c.description_en;
            return `<article class="event">
  <div class="event-meta"><span class="badge">${c.type === 'bull' ? t('Alcista', 'Bull') : t('Bajista', 'Bear')}</span><span class="mono" style="font-size:12px;color:var(--muted)">${c.startDate} → ${c.endDate} · ${c.days} ${t('días', 'days')}</span><span class="${c.change >= 0 ? 'pos' : 'neg'}" style="font-weight:700">${pctFmt(c.change, lang)}</span></div>
  <h3>${esc(label)}</h3>
  <p>${esc(desc)}</p>
  <p style="margin-top:8px;font-size:13px">${priceFmt(c.startPx, lang)} → ${priceFmt(c.endPx, lang)} · ${t('mínimo', 'low')} ${priceFmt(c.low.value, lang)} (${dateFmt(c.low.date, lang, { day: 'numeric', month: 'short', year: 'numeric' })}) · ${t('máximo', 'high')} ${priceFmt(c.high.value, lang)} (${dateFmt(c.high.date, lang, { day: 'numeric', month: 'short', year: 'numeric' })})</p>
</article>`;
        })
        .join('\n');

    const statCards = [
        { label: t('Ciclos alcistas', 'Bull phases'), value: String(bulls.length), sub: `${t('duración media', 'average duration')}: ${Math.round(avg(bulls))} ${t('días', 'days')}` },
        { label: t('Ciclos bajistas', 'Bear phases'), value: String(bears.length), sub: `${t('duración media', 'average duration')}: ${Math.round(avg(bears))} ${t('días', 'days')}` },
        { label: t('Mayor subida', 'Biggest bull'), value: `<span class="pos">${pctFmt(biggestBull.change, lang)}</span>`, sub: `${biggestBull.startDate} → ${biggestBull.endDate}` },
        { label: t('Mayor caída', 'Deepest bear'), value: `<span class="neg">${pctFmt(biggestBear.change, lang)}</span>`, sub: `${biggestBear.startDate} → ${biggestBear.endDate}` }
    ];

    const curSymbol = CURRENCY === 'eur' ? '€' : '$';
    const conversionNote =
        CURRENCY === 'eur'
            ? t(' Precios convertidos a EUR con el tipo de cambio histórico EUR/USD del BCE.', ' Prices converted to EUR at historical ECB EUR/USD rates.')
            : '';

    return {
        title,
        description,
        jsonLdObjs,
        body: `${header(lang, altPath)}
<main id="contenido-${CURRENCY}">
  <div class="wrap">
    ${crumbs(crumbsItems, lang)}
    <header class="hero">
      <span class="label">${t('Ciclos', 'Cycles')}</span>
      <h1>${t('Ciclos de mercado de Bitcoin', 'Bitcoin Market Cycles')}</h1>
      <p class="lead">${t(
          `Bitcoin se ha movido históricamente en fases alcistas y bajistas de varios años. Esta página reúne los ${stats.length} ciclos identificados desde 2010, con su duración, variación y contexto. Datos actualizados al ${dateFmt(last.date, 'es')}.${conversionNote}`,
          `Bitcoin has historically moved in multi-year bull and bear phases. This page collects the ${stats.length} cycles identified since 2010, with their duration, change and context. Data updated to ${dateFmt(last.date, 'en')}.${conversionNote}`
      )}</p>
    </header>

    <section aria-label="${t('Resumen de ciclos', 'Cycle summary')}">
      <div class="cards">
        ${statCards.map((s) => `<div class="stat"><span class="label">${esc(s.label)}</span><div class="value">${s.value}</div><div class="sub">${esc(s.sub)}</div></div>`).join('\n')}
      </div>
    </section>

    <section class="section" aria-labelledby="tabla-ciclos">
      <div class="accent-line"><span class="label">${t('Tabla', 'Table')}</span></div>
      <h2 id="tabla-ciclos">${t('Todos los ciclos, en números', 'Every cycle, in numbers')}</h2>
      <div class="table-wrap">
        <table>
          <caption>${t('Variación medida entre el primer y el último cierre de cada fase; máximo y mínimo dentro del periodo.', 'Change measured between the first and last close of each phase; high and low within the period.')}${conversionNote}</caption>
          <thead><tr>
            <th scope="col">${t('Tipo', 'Type')}</th><th scope="col">${t('Ciclo', 'Cycle')}</th><th scope="col">${t('Inicio', 'Start')}</th><th scope="col">${t('Fin', 'End')}</th><th scope="col">${t('Días', 'Days')}</th><th scope="col">${t(`Inicio ${curSymbol}`, `Start ${curSymbol}`)}</th><th scope="col">${t(`Fin ${curSymbol}`, `End ${curSymbol}`)}</th><th scope="col">${t('Variación', 'Change')}</th><th scope="col">${t('Mínimo', 'Low')}</th><th scope="col">${t('Máximo', 'High')}</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="note">${t(
          `El último ciclo (${stats.at(-1).startDate} → ${stats.at(-1).endDate}) es un rebote incipiente desde el mínimo del 5 de diciembre de 2026. Las fechas de los ciclos son una delimitación editorial, no una recomendación de inversión.`,
          `The last cycle (${stats.at(-1).startDate} → ${stats.at(-1).endDate}) is an early rebound from the December 5, 2026 low. Cycle dates are an editorial delimitation, not investment advice.`
      )}</p>
    </section>

    <section class="section" aria-labelledby="fases">
      <div class="accent-line"><span class="label">${t('Fases', 'Phases')}</span></div>
      <h2 id="fases">${t('Cada ciclo, explicado', 'Every cycle explained')}</h2>
      <div class="event-list">
        ${cards}
      </div>
    </section>

    <section class="section" aria-label="${t('Preguntas frecuentes', 'FAQ')}">
      ${faqHtml(faqs, lang)}
    </section>

    <section class="section" aria-label="${t('Explorar', 'Explore')}">
      <p>${t(
          `Explora el <a href="/">gráfico interactivo</a>, el <a href="${dataPath(lang)}">dataset y la metodología</a> o las páginas de <a href="${slugForYear(latestYear, lang)}">${latestYear}</a> y años anteriores.`,
          `Explore the <a href="/">interactive chart</a>, the <a href="${dataPath(lang)}">dataset and methodology</a>, or the <a href="${slugForYear(latestYear, lang)}">${latestYear}</a> and earlier year pages.`
      )}</p>
    </section>
  </div>
</main>
${footer(lang)}`
    };
}

function renderCyclesPage(lang) {
    setDataset('usd');
    const usd = renderCyclesView(lang);
    setDataset('eur');
    const eur = renderCyclesView(lang);
    const altPath = cyclesPath(lang === 'es' ? 'en' : 'es');
    const canonicalPath = cyclesPath(lang);

    return `${head({ lang, title: usd.title, description: usd.description, canonicalPath, altPath, jsonLdObjs: usd.jsonLdObjs })}
<body>
<div class="currency-view" data-currency-view="usd">
${usd.body}
</div>
<div class="currency-view" data-currency-view="eur">
${eur.body}
</div>
${currencyToggleScript()}
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// sitemap.xml y llms.txt
// ---------------------------------------------------------------------------
function renderSitemap() {
    const urls = [];
    const add = (loc, lastmod, changefreq, priority, alternates = []) => {
        urls.push({ loc, lastmod, changefreq, priority, alternates });
    };
    add('/', last.date, 'daily', '1.0');
    add('/halving.html', last.date, 'monthly', '0.8');
    add('/datos.html', last.date, 'monthly', '0.8', [{ hreflang: 'en', href: '/en/data.html' }, { hreflang: 'x-default', href: '/datos.html' }]);
    add('/en/data.html', last.date, 'monthly', '0.7', [{ hreflang: 'es', href: '/datos.html' }, { hreflang: 'x-default', href: '/datos.html' }]);
    add('/ciclos.html', last.date, 'monthly', '0.8', [{ hreflang: 'en', href: '/en/cycles.html' }, { hreflang: 'x-default', href: '/ciclos.html' }]);
    add('/en/cycles.html', last.date, 'monthly', '0.7', [{ hreflang: 'es', href: '/ciclos.html' }, { hreflang: 'x-default', href: '/ciclos.html' }]);
    for (const y of years) {
        add(slugForYear(y, 'es'), last.date, 'monthly', '0.7', [
            { hreflang: 'es', href: slugForYear(y, 'es') },
            { hreflang: 'en', href: slugForYear(y, 'en') },
            { hreflang: 'x-default', href: slugForYear(y, 'es') }
        ]);
        add(slugForYear(y, 'en'), last.date, 'monthly', '0.6', [
            { hreflang: 'es', href: slugForYear(y, 'es') },
            { hreflang: 'en', href: slugForYear(y, 'en') },
            { hreflang: 'x-default', href: slugForYear(y, 'es') }
        ]);
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls
    .map(
        (u) => `  <url>
    <loc>${SITE}${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>${u.alternates
    .map((a) => `\n    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${SITE}${a.href}" />`)
    .join('')}
  </url>`
    )
    .join('\n')}
</urlset>
`;
}

function renderLlms() {
    const yearLinks = years.map((y) => `- \`/precio-bitcoin-${y}.html\` (ES) · \`/en/bitcoin-price-${y}.html\` (EN)`).join('\n');
    return `# Bitcoin History

Interactive archive of Bitcoin's price history (${first.date} to ${last.date}) mapped against the key technological, regulatory and market events that shaped the network. Bilingual Spanish/English.

## Pages

- \`/\` — Interactive price chart with event timeline, category filters and per-event price impact.
- \`/halving.html\` — Explainer of the halving mechanism and Bitcoin's emission curve.
- \`/datos.html\` (ES) · \`/en/data.html\` (EN) — Dataset summary, methodology, limitations and downloads.
- \`/ciclos.html\` (ES) · \`/en/cycles.html\` (EN) — The ${cycles.length} bull and bear market cycles, with dates, duration and change.
- Yearly price pages with chart, monthly table, events and FAQ:
${yearLinks}

## Data

- Price series: ${prices.length} daily BTC/USD closes from ${first.date} to ${last.date}, sourced from Kaggle, Bitcoinity and Coinbase (daily cron update at 03:17 UTC). Raw JSON: \`/bitcoin-price-history.json\`.
- Event dataset: ${events.length} documented milestones with category, date and bilingual descriptions, each with sources: \`/events.json\`.
- Market cycles: ${cycles.length} curated phases: \`/market-cycles.json\`.
- Full index: \`/sitemap.xml\`.

## Notes

- Prices are nominal USD, not inflation-adjusted.
- The newest daily close may be revised until the UTC day closes.
- Event impact figures show price change at +30, +90 and +365 days; correlation is not causation.
- Licence: ISC. Author: Mikel Aramendia (https://mendiak.github.io/portfolio/).
`;
}

// ---------------------------------------------------------------------------
// Escritura
// ---------------------------------------------------------------------------
mkdirSync(path.join(PUBLIC, 'en'), { recursive: true });

let count = 0;
for (const year of years) {
    writeFileSync(path.join(PUBLIC, `precio-bitcoin-${year}.html`), renderYearPage(year, 'es'));
    writeFileSync(path.join(PUBLIC, 'en', `bitcoin-price-${year}.html`), renderYearPage(year, 'en'));
    count += 2;
}
// Las páginas /datos.html y /ciclos.html en español las sirve el bundle de Vite
// (src/datos-main.js y src/cycles-main.js). Aquí solo generamos sus equivalentes
// ingleses con URL propia y hreflang, más las páginas por año.
writeFileSync(path.join(PUBLIC, 'en', 'data.html'), renderDataPage('en'));
writeFileSync(path.join(PUBLIC, 'en', 'cycles.html'), renderCyclesPage('en'));
writeFileSync(path.join(PUBLIC, 'sitemap.xml'), renderSitemap());
writeFileSync(path.join(PUBLIC, 'llms.txt'), renderLlms());
count += 4;

console.log(`Generadas ${count} páginas + sitemap.xml + llms.txt`);
console.log(`Datos: ${prices.length} cierres (${first.date} → ${last.date}), ${events.length} eventos, ${cycles.length} ciclos`);
