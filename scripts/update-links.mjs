// Автоматичний пошук посилань на платформи для релізів у releases.json.
// Потрібен Node 18+. Без ключів і без оплати працюють:
//   Apple Music/iTunes  - iTunes Lookup API за UPC
//   Deezer              - публічний Deezer API за UPC
// Spotify, YouTube Music, YouTube, SoundCloud, Amazon шукає Odesli (song.link). З 2026 року Odesli без API-ключа
// відповідає 401, тому цей крок працює лише якщо задано змінну ODESLI_API_KEY (ключ видає developers@song.link).
// Інакше ці платформи додаються вручну в адмінці. Beatport теж додається вручну (поле links.beatport).
//
// Запуск:  node scripts/update-links.mjs            (лише релізи з "auto": true)
//          node scripts/update-links.mjs --all      (усі релізи, де є upc або seed)
//          node scripts/update-links.mjs --force    (перезаписати вже знайдені посилання)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = { 'user-agent': 'crocus-protea-link-updater/1.0' };
const COUNTRIES = ['us', 'de', 'gb', 'ua'];

async function getJson(url) {
  const r = await fetch(url, { headers: UA });
  if (r.status === 429) { const e = new Error('RATE_LIMIT'); e.rate = true; throw e; }
  if (!r.ok) { const e = new Error(`${r.status} ${url.replace(/([?&]key=)[^&]+/, '$1***')}`); e.status = r.status; throw e; }
  return r.json();
}

// --- нормалізація посилань: прибираємо трекінг, зводимо до єдиного вигляду
function clean(platform, url) {
  try {
    const u = new URL(url);
    if (platform === 'apple' || platform === 'itunes') {
      const id = (u.pathname.match(/\/(\d+)\/?$/) || [])[1];
      if (!id) return null;
      const base = `https://music.apple.com/us/album/${id}`;
      return platform === 'itunes' ? base + '?app=itunes' : base;
    }
    if (platform === 'youtube') {
      const id = u.hostname.includes('youtu.be') ? u.pathname.slice(1) : u.searchParams.get('v');
      return id ? `https://youtu.be/${id}` : null;
    }
    if (platform === 'ytmusic') {
      const list = u.searchParams.get('list');
      if (list) return `https://music.youtube.com/playlist?list=${list}`;
      const v = u.searchParams.get('v');
      return v ? `https://music.youtube.com/watch?v=${v}` : null;
    }
    return u.origin + u.pathname; // spotify, soundcloud, amazon, deezer
  } catch { return null; }
}

// Один і той самий код буває записаний як UPC-A (12 цифр) або EAN-13 (13 цифр, з нулем попереду).
function upcVariants(upc) {
  const d = String(upc).replace(/\D/g, '');
  const v = new Set([d]);
  if (d.length === 13 && d.startsWith('0')) v.add(d.slice(1));
  if (d.length === 12) v.add('0' + d);
  if (d.length === 14 && d.startsWith('0')) { v.add(d.slice(1)); v.add(d.slice(2)); }
  return [...v].filter(Boolean);
}

async function fromApple(upc) {
  for (const code of upcVariants(upc)) {
    for (const c of COUNTRIES) {
      try {
        const d = await getJson(`https://itunes.apple.com/lookup?upc=${code}&country=${c}`);
        const hit = (d.results || []).find(x => x.collectionViewUrl);
        if (hit) {
          const a = clean('apple', hit.collectionViewUrl);
          return a ? { apple: a, itunes: clean('itunes', hit.collectionViewUrl) } : {};
        }
      } catch (e) { if (e.rate) throw e; }
      await sleep(300);
    }
  }
  return {};
}

async function fromDeezer(upc) {
  for (const code of upcVariants(upc)) {
    try {
      const d = await getJson(`https://api.deezer.com/album/upc:${code}`);
      if (d && d.id && !d.error) return { deezer: `https://www.deezer.com/album/${d.id}` };
    } catch (e) { if (e.rate) throw e; }
  }
  return {};
}

const ODESLI_MAP = {
  spotify: 'spotify', appleMusic: 'apple', itunes: 'itunes', amazonMusic: 'amazon',
  youtubeMusic: 'ytmusic', youtube: 'youtube', soundcloud: 'soundcloud', deezer: 'deezer',
};
const ODESLI_KEY = process.env.ODESLI_API_KEY || '';
let odesliDown = false;   // після першої відповіді 401/403 більше не звертаємось до Odesli в цьому запуску
async function fromOdesli(seedUrl) {
  let d;
  try {
    d = await getJson(`https://api.song.link/v1-alpha.1/links?url=${encodeURIComponent(seedUrl)}&userCountry=US` +
      (ODESLI_KEY ? `&key=${encodeURIComponent(ODESLI_KEY)}` : ''));
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      odesliDown = true;
      throw new Error(ODESLI_KEY ? 'ключ Odesli не прийнято' : 'Odesli вимагає API-ключ (ODESLI_API_KEY)');
    }
    throw e;
  }
  const out = {};
  for (const [k, v] of Object.entries(d.linksByPlatform || {})) {
    const p = ODESLI_MAP[k];
    if (!p || !v.url) continue;
    const c = clean(p, v.url);
    if (c) out[p] = c;
  }
  return out;
}

const CORE = ['spotify', 'apple', 'deezer', 'youtube'];
const daysSince = d => (Date.now() - new Date(d + 'T00:00:00Z').getTime()) / 864e5;

export async function main(file = 'releases.json', opts = {}) {
  const all = opts.all ?? process.argv.includes('--all');
  const force = opts.force ?? process.argv.includes('--force');
  const wait = opts.wait ?? 7000; // пауза між запитами до Odesli (ліміт 10/хв)
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  let changed = 0;

  for (const r of data) {
    const tag = `${r.label.toUpperCase()}${r.num}`;
    if (!(all || r.auto === true)) continue;
    if (!r.upc && !r.seed && !(r.links && (r.links.apple || r.links.deezer || r.links.spotify))) {
      console.log(`${tag}: немає upc/seed - пропускаю`); continue;
    }
    r.links = r.links || {};
    const found = {};
    const notes = [];
    let rate = false;
    const step = async (label, fn) => {
      try { const o = await fn(); notes.push(`${label}: ${Object.keys(o).length ? 'знайдено (' + Object.keys(o).join(', ') + ')' : 'нічого'}`); return o; }
      catch (e) { if (e.rate) rate = true; notes.push(`${label}: помилка ${e.message}`); return {}; }
    };
    if (r.upc) {
      notes.push(`UPC ${r.upc} (варіанти: ${upcVariants(r.upc).join(', ')})`);
      Object.assign(found, await step('Apple', () => fromApple(r.upc)));
      if (!rate) Object.assign(found, await step('Deezer', () => fromDeezer(r.upc)));
    }
    if (!rate) {
      const seed = r.seed || r.links.apple || found.apple || r.links.deezer || found.deezer || r.links.spotify;
      if (odesliDown) {
        notes.push('Odesli: пропущено (потрібен API-ключ)');
      } else if (seed) {
        notes.push(`Odesli шукає за: ${seed}`);
        await sleep(wait);
        const o = await step('Odesli', () => fromOdesli(seed));
        for (const [k, v] of Object.entries(o)) if (!found[k]) found[k] = v;
      } else {
        notes.push('Odesli: немає відправної точки (потрібен Apple/Deezer/Spotify)');
      }
    }
    if (rate) { console.log(`${tag}: ліміт запитів. Зупиняюсь, продовжу наступного разу.`); break; }
    let added = [];
    for (const [k, v] of Object.entries(found)) {
      if (force || !r.links[k]) { if (r.links[k] !== v) { r.links[k] = v; added.push(k); } }
    }
    if (added.length) changed++;
    console.log(`${tag}: ${added.length ? 'додано ' + added.join(', ') : 'нових немає'}`);
    console.log('  ' + notes.join('; '));
    if (!r.links.beatport) console.log(`  ! для ${tag} додайте links.beatport вручну`);
    const done = CORE.every(k => r.links[k]) || daysSince(r.date) > 21;
    if (r.auto === true && done) { r.auto = false; console.log(`  ${tag}: завершено, auto вимкнено`); }
  }
  if (changed || true) fs.writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
  return changed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then(n => console.log(`Готово. Оновлено релізів: ${n}`)).catch(e => { console.error(e); process.exit(1); });
}
