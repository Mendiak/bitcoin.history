import './index.css';
import { initTheme, toggleTheme, getPreferredLanguage } from './modules/utils.js';
import { setTranslations, setLanguage } from './modules/i18n.js';
import { initHalvingInfographic } from './modules/halving.js';
import { initUI, renderEducationalContent } from './modules/ui.js';
import { renderIcons } from './modules/icons.js';
import { applyPreferredCurrency, setupCurrencyToggle } from './modules/currency.js';

async function init() {
    initTheme();

    try {
        const response = await fetch('translations.json');
        const translations = await response.json();
        setTranslations(translations);
        await applyPreferredCurrency();

        initUI(); // Initialize modals and glossary links
        renderEducationalContent(translations); // Initialize footer quote

        const savedLang = getPreferredLanguage();

        setupCurrencyToggle({
            onCurrencyChange: () => {
                initHalvingInfographic();
            },
        });

        // Setup language switcher
        document.getElementById('lang-es').addEventListener('click', () =>
            setLanguage('es', {
                onLanguageChange: () => {
                    initHalvingInfographic();
                    renderEducationalContent(translations);
                },
            })
        );
        document.getElementById('lang-en').addEventListener('click', () =>
            setLanguage('en', {
                onLanguageChange: () => {
                    initHalvingInfographic();
                    renderEducationalContent(translations);
                },
            })
        );

        // Setup theme toggle
        const themeToggleButton = document.getElementById('theme-toggle');
        const updateThemeButtonIcon = (theme) => {
            themeToggleButton.innerHTML =
                theme === 'dark'
                    ? '<i data-lucide="sun" class="w-4 h-4"></i>'
                    : '<i data-lucide="moon" class="w-4 h-4"></i>';
            renderIcons();
        };

        themeToggleButton.addEventListener('click', () => {
            const newTheme = toggleTheme();
            updateThemeButtonIcon(newTheme);
        });

        updateThemeButtonIcon(document.documentElement.getAttribute('data-bs-theme'));
        window.addEventListener('themechange', (event) => {
            updateThemeButtonIcon(event.detail.theme);
        });
        setLanguage(savedLang, {
            onLanguageChange: () => {
                initHalvingInfographic();
                renderEducationalContent(translations);
            },
        });
    } catch (error) {
        console.error('Error initializing halving page:', error);
    }
}

document.addEventListener('DOMContentLoaded', init);
