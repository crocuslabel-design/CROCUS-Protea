// Автоматичний пошук посилань на платформи для релізів у releases.json.
// Потрібен Node 18+. Без ключів і без оплати:
//   Apple Music/iTunes  - iTunes Lookup API за UPC
//   Deezer              - публічний Deezer API за UPC
//   Spotify, YouTube Music, YouTube, SoundCloud, Amazon - через Odesli (song.link), без ключа, до 10 запитів/хв
// Beatport додається вручну (поле links.beatport).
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
  if (!r.ok) throw new Error(`${r.status} ${url}`);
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

async function fromApple(upc) {
  for (const c of COUNTRIES) {
    try {
      const d = await getJson(`https://itunes.apple.com/lookup?upc=${upc}&country=${c}`);
      const hit = (d.results || []).find(x => x.collectionViewUrl);
      if (hit) {
        const a = clean('apple', hit.collectionViewUrl);
        return a ? { apple: a, itunes: clean('itunes', hit.collectionViewUrl) } : {};
      }
    } catch (e) { if (e.rate) throw e; }
  }
  return {};
}

async function fromDeezer(upc) {
  try {
    const d = await getJson(`https://api.deezer.com/album/upc:${upc}`);
    return d && d.id && !d.error ? { deezer: `https://www.deezer.com/album/${d.id}` } : {};
  } catch (e) { if (e.rate) throw e; return {}; }
}

const ODESLI_MAP = {
  spotify: 'spotify', appleMusic: 'apple', itunes: 'itunes', amazonMusic: 'amazon',
  youtubeMusic: 'ytmusic', youtube: 'youtube', soundcloud: 'soundcloud', deezer: 'deezer',
};
async function fromOdesli(seedUrl) {
  const d = await getJson(`https://api.song.link/v1-alpha.1/links?url=${encodeURIComponent(seedUrl)}&userCountry=US`);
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
    try {
      if (r.upc) {
        Object.assign(found, await fromApple(r.upc));
        Object.assign(found, await fromDeezer(r.upc));
      }
      const seed = r.seed || r.links.apple || found.apple || r.links.deezer || found.deezer || r.links.spotify;
      if (seed) {
        await sleep(wait);
        const o = await fromOdesli(seed);
        for (const [k, v] of Object.entries(o)) if (!found[k]) found[k] = v;
      }
    } catch (e) {
      if (e.rate) { console.log('Ліміт запитів. Зупиняюсь, продовжу наступного разу.'); break; }
      console.log(`${tag}: помилка - ${e.message}`); continue;
    }
    let added = [];
    for (const [k, v] of Object.entries(found)) {
      if (force || !r.links[k]) { if (r.links[k] !== v) { r.links[k] = v; added.push(k); } }
    }
    if (added.length) changed++;
    console.log(`${tag}: ${added.length ? 'додано ' + added.join(', ') : 'нових немає'}`);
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
