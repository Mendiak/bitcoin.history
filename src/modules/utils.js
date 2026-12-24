export const getStoredTheme = () => {
    try {
        return localStorage.getItem('theme');
    } catch {
        return null;
    }
};

export const setStoredTheme = (theme) => {
    try {
        if (theme) {
            localStorage.setItem('theme', theme);
        } else {
            localStorage.removeItem('theme');
        }
    } catch {
        // Sin almacenamiento disponible: el tema sigue funcionando sin persistir
    }
};

export const getSystemTheme = () => (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

export const getPreferredTheme = () => {
    const storedTheme = getStoredTheme();
    if (storedTheme === 'light' || storedTheme === 'dark') {
        return storedTheme;
    }
    return getSystemTheme();
};

export const setTheme = (theme) => {
    document.documentElement.setAttribute('data-bs-theme', theme);
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
        // "light dark" = seguir al sistema; un valor literal fija el esquema elegido
        meta.content = getStoredTheme() || 'light dark';
    }
    // Sincroniza la barra del navegador (theme-color) con el tema realmente mostrado
    document.querySelectorAll('meta[name="theme-color"][data-theme]').forEach((tag) => {
        tag.media = tag.dataset.theme === theme ? 'all' : 'not all';
    });
};

/**
 * Alterna entre el tema del sistema y su opuesto (control de dos estados).
 * Si el nuevo tema coincide con el del sistema, se borra la preferencia guardada
 * para volver a seguir al sistema operativo.
 */
export const toggleTheme = () => {
    const rendered = getPreferredTheme();
    const target = rendered === 'dark' ? 'light' : 'dark';
    setStoredTheme(target === getSystemTheme() ? null : target);
    setTheme(target);
    return target;
};

export const getPreferredLanguage = () => {
    try {
        const stored = localStorage.getItem('bitcoinHistoryLang');
        if (stored === 'es' || stored === 'en') return stored;
    } catch {
        // Sin almacenamiento: seguimos con la preferencia del navegador
    }
    return (navigator.language || 'es').toLowerCase().startsWith('es') ? 'es' : 'en';
};

export const injectGlossary = (text, glossary) => {
    if (!text || !glossary) return text;

    // Sort keys by length (descending) to avoid partial matches (e.g., matching "Wallet" inside "Wallets")
    const terms = Object.keys(glossary).sort((a, b) => b.length - a.length);

    let processedText = text;

    terms.forEach((term) => {
        // Find the term but only if it's not already inside a tag or part of another word
        // Simple regex: word boundary, the term (case insensitive), word boundary
        const regex = new RegExp(`\\b(${term})\\b`, 'gi');

        // We use a placeholder to avoid nested replacements if one term contains another
        // Actually, since we sorted by length, we should be mostly fine,
        // but let's be careful not to replace inside already injected spans.
        // A safer way is to split by tags and only replace in text nodes.

        // For simplicity in this minimalist setup, we'll do a basic replace
        // but ensure we don't double-wrap.
        processedText = processedText.replace(regex, (match) => {
            // Botón real para que el término sea enfocable y activable con teclado/táctil
            return `<button type="button" class="glossary-term" data-term="${term}">${match}</button>`;
        });
    });

    return processedText;
};

let themeListenersBound = false;

const applyThemeAndNotify = () => {
    const theme = getPreferredTheme();
    setTheme(theme);
    window.dispatchEvent(new CustomEvent('themechange', { detail: { theme } }));
};

export const initTheme = () => {
    setTheme(getPreferredTheme());
    if (themeListenersBound) return;
    themeListenersBound = true;

    // Sincroniza el tema entre pestañas abiertas
    window.addEventListener('storage', (event) => {
        if (event.key === 'theme' || event.key === null) {
            applyThemeAndNotify();
        }
    });

    // Si no hay override manual, sigue los cambios del sistema operativo
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (!getStoredTheme()) {
            applyThemeAndNotify();
        }
    });
};

/**
 * Envía un evento a GA4 si gtag está disponible. Sirve para medir qué partes
 * del gráfico y de la cronología se usan de verdad.
 */
export const trackEvent = (name, params = {}) => {
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
        window.gtag('event', name, params);
    }
};
