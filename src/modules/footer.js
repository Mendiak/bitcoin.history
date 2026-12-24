/**
 * Footer compartido por todas las páginas.
 * Se monta dentro de `<footer id="site-footer">` desde `initUI()`.
 * Los textos usan `data-i18n-key`, así que se traducen solos al cambiar de idioma.
 */
import { state } from './state.js';

const FOOTER_YEAR = new Date().getFullYear();

const PAGE_LINKS = [
    { href: '/', key: 'navChart' },
    { href: '/halving.html', key: 'navHalving' },
    { href: '/ciclos.html', key: 'navCycles' },
    { href: '/datos.html', key: 'navData' },
];

const LINK_CLASS =
    'inline-flex py-1 text-sm font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:text-bitcoin-orange hover:decoration-bitcoin-orange';
const PLAIN_LINK_CLASS =
    'inline-flex py-1 text-sm font-medium text-foreground transition-colors hover:text-bitcoin-orange';

export function renderFooter() {
    const mount = document.getElementById('site-footer');
    if (!mount || mount.dataset.rendered === 'true') return;
    mount.dataset.rendered = 'true';

    const pageLinks = PAGE_LINKS.map(
        ({ href, key }) => `<li><a href="${href}" class="${PLAIN_LINK_CLASS}" data-i18n-key="${key}"></a></li>`
    ).join('');

    mount.innerHTML = `
        <div class="grid grid-cols-1 gap-10 md:grid-cols-12 md:gap-8">
            <div class="md:col-span-5">
                <a href="/" class="inline-flex items-baseline gap-2 text-base font-semibold tracking-tight text-foreground transition-colors hover:text-bitcoin-orange">
                    <span>Bitcoin History</span>
                    <span id="footer-currency-badge" class="font-mono text-xs font-normal text-muted-foreground">BTC / ${state.currency === 'eur' ? 'EUR' : 'USD'}</span>
                </a>
                <p class="mt-3 max-w-sm text-[15px] leading-relaxed text-muted-foreground" data-i18n-key="footerTagline"></p>
                <p class="mt-4 max-w-md text-[13px] leading-relaxed text-muted-foreground" data-i18n-key="dataSource"></p>
            </div>

            <nav class="md:col-span-4" aria-label="Pie de página">
                <h2 class="editorial-label mb-4" data-i18n-key="footerExplore"></h2>
                <ul class="space-y-2">
                    ${pageLinks}
                </ul>
            </nav>

            <div class="md:col-span-3">
                <h2 class="editorial-label mb-4" data-i18n-key="footerAuthor"></h2>
                <p class="mb-1">
                    <a
                        href="https://mendiak.github.io/portfolio/"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="${PLAIN_LINK_CLASS}"
                        >Mikel Aramendia</a
                    >
                </p>
                <ul class="mt-3 space-y-2">
                    <li>
                        <a
                            href="https://github.com/Mendiak/bitcoin.history"
                            target="_blank"
                            rel="noopener noreferrer"
                            class="${LINK_CLASS}"
                            data-i18n-key="footerSourceCode"
                        ></a>
                    </li>
                    <li>
                        <a href="#" id="view-glossary-link" class="${LINK_CLASS}" data-i18n-key="viewGlossary"></a>
                    </li>
                </ul>
            </div>
        </div>

        <div id="footer-quote" class="mt-10 max-w-2xl border-l-2 border-border pl-4 text-[15px] leading-relaxed text-muted-foreground"></div>

        <div class="mt-10 flex flex-col gap-4 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
            <p class="text-[13px] text-muted-foreground">© ${FOOTER_YEAR} Bitcoin History · Mikel Aramendia</p>
            <div class="flex flex-wrap items-center gap-x-6 gap-y-1">
                <a
                    href="https://www.buymeacoffee.com/Mendiak"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="${PLAIN_LINK_CLASS}"
                    data-i18n-key="footerCoffee"
                ></a>
                <a href="#top" class="${PLAIN_LINK_CLASS}" data-i18n-key="footerBackTop"></a>
            </div>
        </div>
    `;
}
