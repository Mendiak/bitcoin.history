import { initTheme, toggleTheme, getPreferredLanguage } from './utils.js';
import { setTranslations, setLanguage } from './i18n.js';
import { initUI, renderEducationalContent } from './ui.js';
import { renderIcons } from './icons.js';
import { applyPreferredCurrency, setupCurrencyToggle } from './currency.js';
import { state } from './state.js';

/**
 * Arranque común para páginas de contenido estático (ciclos, datos).
 * Aplica tema, traducciones, modales/glosario y enlaza los controles de idioma y tema.
 */
export async function initContentPage({ onLanguageChange, onCurrencyChange } = {}) {
    initTheme();

    const response = await fetch('translations.json');
    const translations = await response.json();
    setTranslations(translations);
    await applyPreferredCurrency();
    initUI();
    renderEducationalContent(translations);

    const applyLanguage = (lang) => {
        setLanguage(lang, {
            onLanguageChange: () => {
                if (onLanguageChange) onLanguageChange(lang);
                renderEducationalContent(translations);
            },
        });
    };

    document.getElementById('lang-es')?.addEventListener('click', () => applyLanguage('es'));
    document.getElementById('lang-en')?.addEventListener('click', () => applyLanguage('en'));

    setupCurrencyToggle({
        onCurrencyChange: () => {
            if (onCurrencyChange) onCurrencyChange(state.currency);
            if (onLanguageChange) onLanguageChange(state.lang);
            renderEducationalContent(translations);
        },
    });

    const themeToggle = document.getElementById('theme-toggle');
    const renderThemeIcon = (theme) => {
        if (!themeToggle) return;
        themeToggle.innerHTML = `<i data-lucide="${theme === 'dark' ? 'sun' : 'moon'}" class="w-4 h-4"></i>`;
        renderIcons();
    };
    themeToggle?.addEventListener('click', () => renderThemeIcon(toggleTheme()));
    renderThemeIcon(document.documentElement.getAttribute('data-bs-theme'));

    applyLanguage(getPreferredLanguage());
}
