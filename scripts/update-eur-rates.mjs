#!/usr/bin/env node
/**
 * Descarga y guarda el histórico diario del tipo de cambio EUR/USD del BCE
 * (a través de la API pública Frankfurter) en public/eur-usd-history.json.
 *
 * El archivo guarda cuántos euros vale 1 dólar estadounidense para cada fecha
 * de publicación del BCE. El cliente busca la última fecha disponible anterior
 * a cada dato, de modo que fines de semana y festivos usan el último tipo válido.
 *
 * Uso: node scripts/update-eur-rates.mjs [--dry-run]
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const START_DATE = '2010-07-01';
const API = 'https://api.frankfurter.app';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outPath = path.join(root, 'public', 'eur-usd-history.json');
const dryRun = process.argv.includes('--dry-run');

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

async function main() {
    const today = isoDay(Date.now());
    const url = `${API}/${START_DATE}..${today}?from=USD&to=EUR`;
    console.log(`Descargando EUR/USD del BCE: ${START_DATE} → ${today}`);

    const res = await fetch(url, {
        headers: { 'User-Agent': 'bitcoin-history/1.0 (+https://bitcoin-history.vercel.app)' },
    });
    if (!res.ok) throw new Error(`Frankfurter respondió ${res.status}: ${await res.text()}`);
    const json = await res.json();
    const fetched = json?.rates || {};

    // Conservamos lo que ya tuviéramos (por si la API devuelve un rango incompleto)
    let existing = {};
    try {
        const raw = JSON.parse(await readFile(outPath, 'utf8'));
        existing = raw?.rates || {};
    } catch {
        // Primera vez
    }

    const merged = { ...existing };
    let added = 0;
    for (const [date, value] of Object.entries(fetched)) {
        const eur = Number(value?.EUR);
        if (!Number.isFinite(eur) || eur <= 0) continue;
        if (merged[date] !== eur) {
            merged[date] = eur;
            added += 1;
        }
    }

    const dates = Object.keys(merged).sort();
    if (!dates.length) throw new Error('La API no devolvió tipos de cambio EUR/USD');

    const output = {
        source: 'European Central Bank via Frankfurter (frankfurter.app)',
        base: 'USD',
        quote: 'EUR',
        updated: dates[dates.length - 1],
        rates: Object.fromEntries(dates.map((date) => [date, merged[date]])),
    };

    console.log(`Tipos EUR/USD: ${dates.length} fechas (${dates[0]} → ${dates[dates.length - 1]}), ${added} novedades`);

    if (dryRun) {
        console.log('Dry run: no se escribe el archivo.');
        return;
    }

    await writeFile(outPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
    console.log(`Actualizado ${path.relative(root, outPath)}`);
}

main().catch((error) => {
    console.error(error.message);
    process.exit(1);
});
