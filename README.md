# Bitcoin History

Interactive archive of Bitcoin's price history, paired with the events that shaped it. Built with D3.js, bilingual (ES/EN), and updated automatically every day.

[![Live demo](https://img.shields.io/badge/demo-bitcoin--history.vercel.app-f7931a?style=flat-square)](https://bitcoin-history.vercel.app/)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![D3.js](https://img.shields.io/badge/D3.js-7-F9A03C?style=flat-square&logo=d3&logoColor=white)](https://d3js.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Lighthouse](https://img.shields.io/badge/Lighthouse-100%20accessibility-2ea44f?style=flat-square)](#accessibility--seo)
[![Data](https://img.shields.io/badge/data-updated%20daily-f7931a?style=flat-square)](#data)

![Bitcoin History screenshot](https://github.com/Mendiak/bitcoin.history/blob/main/public/assets/images/screenshot.png?raw=true)

---

## Why this project

Most Bitcoin charts answer *"how much was it worth?"*. This one tries to answer *"what happened, and what changed afterwards?"*. Every milestone is dated, categorised, sourced and measured against the price series itself.

- **5,990+ daily closes** from July 2010 to today.
- **61 historical events** with bilingual descriptions and sources, including the 2026 quantum scare and cycle low.
- **Measured impact**: each event shows the price change at +30, +90 and +365 days.
- **Static archive pages**: 17 year-by-year price pages (ES/EN) with charts, monthly tables and FAQ, plus data/methodology and market-cycle pages, all generated from the same dataset.

## Features

- **Interactive D3 chart** with logarithmic scale by default, so the whole history is readable at a glance.
- **Brush-to-zoom** on the context chart and a reset control.
- **Category filters** (Technology, Market, Adoption, Regulation, Security, Halving) that update chart markers and timeline together.
- **Timeline as an archive**: grouped by year with sticky year labels, compact rows and live marker highlighting on hover.
- **Event modals** with a long-form explanation, sources, and a price-impact summary with a sparkline.
- **Market cycles** overlaid as bull/bear bands, with legend.
- **Live price** in the stats strip (Coinbase → Kraken → CoinGecko fallbacks).
- **Bilingual** Spanish/English, including dates, chart axes and number formatting.
- **USD / EUR modes**: an independent `USD` / `EUR` switch (remembered in `localStorage`) shows prices in US dollars with American formatting (`1,234.56 $`) or in euros with European formatting (`1.234,56 €`), converting each historical price with the ECB EUR/USD rate for its date. Available on every page, including the static yearly archive and the data/cycles pages.
- **Light and dark themes**, following system preference with manual override.
- **Dataset transparency**: visible data cutoff date and a link to the raw JSON.
- **Accessibility**: keyboard-accessible timeline, focus states, ARIA labelling of the chart, `prefers-reduced-motion` respected.
- **Static, crawlable year pages**: `/precio-bitcoin-{año}.html` (ES) and `/en/bitcoin-price-{año}.html` (EN) with inline SVG chart, monthly table, events, FAQ and `hreflang`.
- **Data & cycles pages**: `/datos.html` and `/ciclos.html` (ES) plus `/en/data.html` and `/en/cycles.html` (EN) with methodology and downloadable JSON.
- **SEO**: canonical URLs, `hreflang`, Open Graph/Twitter cards, `robots.txt`, a generated `sitemap.xml` with all 40 URLs, `llms.txt`, JSON-LD (`WebSite`, `WebPage`, `Dataset`, `BreadcrumbList`, `Article`, `FAQPage`), and GA4 tracking on every page.

## Data

| Dataset | File | Coverage | Source |
| --- | --- | --- | --- |
| Daily BTC/USD close | `public/bitcoin-price-history.json` | 2010-07-17 → today | Kaggle, Bitcoinity, extended with Coinbase candles |
| Events | `public/events.json` | 2008 → 2026 | 61 curated events, with per-event sources |
| Market cycles | `public/market-cycles.json` | 2010 → 2026 | 15 curated phases |
| EUR/USD daily rates | `public/eur-usd-history.json` | 2010-07-01 → today | European Central Bank via Frankfurter (`frankfurter.app`) |
| UI copy | `public/translations.json` | — | ES/EN |

A GitHub Actions workflow (`.github/workflows/update-prices.yml`) runs every day at 03:17 UTC, appends the missing daily candles, refreshes the EUR/USD rates, regenerates the static pages/sitemap and commits only when something changes.

The static pages and `sitemap.xml` / `llms.txt` are generated from the JSON datasets by `scripts/generate-pages.mjs`; it also runs automatically before `npm run build` (`prebuild`).

```bash
npm run update:prices            # append missing daily closes
npm run update:prices -- --dry-run
npm run update:rates             # refresh EUR/USD history from the ECB
npm run generate:pages           # rebuild year/data/cycle pages + sitemap + llms.txt
```

Historical closes are UTC-based. The source price series is nominal USD, not inflation-adjusted. EUR figures are converted per date with the ECB EUR/USD reference rate and are not inflation-adjusted either. Event impact figures are descriptive statistics; correlation is not causation.

## Tech stack

- **Vite 5** — build tool and dev server.
- **D3.js 7** — chart, scales, brushes, date formatting.
- **Tailwind CSS 3** — design tokens and layout.
- **Lucide** — icon set, registered once in `src/modules/icons.js`.
- **ES modules**, ESLint and Prettier.

## Run locally

```bash
git clone https://github.com/Mendiak/bitcoin.history.git
cd bitcoin.history
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run preview    # serve the production build
npm run lint
```

## Project structure

```
.
├── .github/workflows/
│   └── update-prices.yml      # daily data cron
├── public/
│   ├── bitcoin-price-history.json
│   ├── events.json
│   ├── market-cycles.json
│   ├── translations.json
│   ├── robots.txt
│   ├── sitemap.xml             # generated (40 URLs, hreflang)
│   ├── llms.txt                # generated
│   ├── precio-bitcoin-YYYY.html      # 17 generated year pages (ES)
│   ├── en/bitcoin-price-YYYY.html    # 17 generated year pages (EN)
│   ├── en/data.html · en/cycles.html # generated English pages
│   └── assets/
├── scripts/
│   ├── update-prices.mjs      # Coinbase candles → JSON
│   ├── update-eur-rates.mjs   # ECB EUR/USD history → JSON
│   ├── generate-pages.mjs     # year/data/cycle pages + sitemap + llms.txt
│   └── indexnow.mjs
├── src/
│   ├── main.js                # chart page entry point
│   ├── halving-main.js        # halving page entry point
│   ├── datos-main.js          # data & methodology page
│   ├── cycles-main.js         # market cycles page
│   ├── index.css              # Tailwind + editorial design tokens
│   └── modules/
│       ├── chart.js           # D3 chart, zoom, tooltips
│       ├── ui.js              # timeline, filters, modals, impact
│       ├── stats.js           # ATH, network age, live price
│       ├── i18n.js            # translations + JSON-LD
│       ├── currency.js        # USD/EUR toggle, rates and number formatting
│       ├── dateLocale.js      # d3 locales (es/en)
│       ├── data.js            # loading + live price sources
│       ├── halving.js         # emission infographic
│       ├── cycles.js          # cycle calculations
│       ├── footer.js          # shared footer
│       ├── icons.js           # single Lucide registry
│       └── utils.js           # theme, glossary, analytics
├── index.html
├── halving.html
├── datos.html
├── ciclos.html
└── vite.config.js
```

## Accessibility & SEO

Audited with Lighthouse and Chrome DevTools against the production build:

| | Accessibility | Best practices | SEO |
| --- | --- | --- | --- |
| Desktop (dark) | 100 | 100 | 100 |
| Desktop (light) | 100 | 100 | 100 |
| Mobile | 100 | 100 | 100 |

Contrast is AA across both themes, the chart exposes an accessible description, headings follow a valid order, and the page has a `main` landmark. Colour is never the only carrier of meaning: categories also have labels and icons.

## License

ISC © Mikel Aramendia. See [LICENSE](LICENSE).

---

Built by [Mikel Aramendia](https://mendiak.github.io/portfolio/).
