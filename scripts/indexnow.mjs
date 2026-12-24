#!/usr/bin/env node
/**
 * Notifica a IndexNow (Bing, Yandex y otros) que las URLs del archivo han cambiado.
 * Requiere que el archivo /<KEY>.txt esté publicado en el dominio.
 * Lee las URLs desde public/sitemap.xml para no olvidar ninguna página generada.
 *
 * Uso: node scripts/indexnow.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = 'bitcoin-history.vercel.app';
const KEY = '949ccd040be5de489ea82b3d66610686';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sitemap = readFileSync(path.join(root, 'public', 'sitemap.xml'), 'utf8');
const URLS = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

if (!URLS.length) {
    console.error('No se han encontrado URLs en public/sitemap.xml');
    process.exit(1);
}

const response = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
        host: HOST,
        key: KEY,
        keyLocation: `https://${HOST}/${KEY}.txt`,
        urlList: URLS,
    }),
});

console.log(`IndexNow: ${response.status} ${response.statusText} (${URLS.length} URLs)`);
if (!response.ok) {
    console.error(await response.text());
    process.exit(1);
}
