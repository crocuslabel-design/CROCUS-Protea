// Генерує статичні сторінки артистів для пошуку: <site>/artist/<slug>/index.html,
// а також sitemap.xml і robots.txt. Запускається в GitHub Actions після копіювання сайту в _site.
//   node scripts/build-artists.mjs _site
// Змінна середовища SITE_URL (адреса сайту без слеша в кінці) потрібна для canonical, og:image і sitemap.
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2] || '_site';
const SITE = (process.env.SITE_URL || '').replace(/\/+$/, '');
const artists = fs.existsSync('artists.json') ? JSON.parse(fs.readFileSync('artists.json', 'utf8')) : [];
const releases = fs.existsSync('releases.json') ? JSON.parse(fs.readFileSync('releases.json', 'utf8')) : [];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isUrl = u => /^https?:\/\//i.test(u || '');
const NAMES = { instagram: 'Instagram', spotify: 'Spotify', apple: 'Apple Music', soundcloud: 'SoundCloud', youtube: 'YouTube', tiktok: 'TikTok',
  facebook: 'Facebook', beatport: 'Beatport', deezer: 'Deezer', telegram: 'Telegram', x: 'X', website: 'Website' };
const ORDER = Object.keys(NAMES);
const abs = p => (SITE && p && !/^https?:\/\//i.test(p)) ? `${SITE}/${p.replace(/^\/+/, '')}` : p;

function ytId(u) {
  try { const x = new URL(u); return /youtu\.be$/.test(x.hostname) ? x.pathname.slice(1) : (x.searchParams.get('v') || ''); }
  catch { return ''; }
}
function shortDesc(bio) {
  const t = String(bio || '').replace(/\s+/g, ' ').trim();
  if (t.length <= 160) return t;
  const cut = t.slice(0, 157), i = cut.lastIndexOf(' ');
  return (i > 100 ? cut.slice(0, i) : cut) + '\u2026';
}

const CSS = `:root{--bg:#0f0d14;--text:#efebe4;--muted:#9a95a6;--line:#2f2b38;--cr:#3a2a78;--cr2:#f0b73a;--pr:#1f3d33;--pr2:#ee8478;--f:"Bricolage Grotesque","Helvetica Neue",Arial,sans-serif;box-sizing:border-box;padding-bottom:env(safe-area-inset-bottom,0px)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:400 17px/1.6 var(--f)}a{color:inherit}
:focus-visible{outline:3px solid var(--cr2);outline-offset:3px}
.bar{display:flex;height:8px;padding-top:env(safe-area-inset-top,0px);box-sizing:content-box}.bar i{flex:1}.bar i:first-child{background:var(--cr)}.bar i:last-child{background:var(--pr2)}
main{max-width:560px;margin:0 auto;padding:36px 22px 56px}
.photo{width:180px;height:180px;border-radius:50%;object-fit:cover;display:block;margin:0 auto 18px;background:var(--cr)}
.ph{display:flex;align-items:center;justify-content:center;font-weight:800;font-size:56px;color:var(--cr2)}
h1{font-size:clamp(34px,8vw,48px);line-height:1;letter-spacing:-.03em;margin:0 0 8px;text-align:center;font-weight:800}
.tags{text-align:center;color:var(--muted);font-size:15px;margin:0 0 20px}.bio p{margin:0 0 12px}
h2{font-size:15px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:34px 0 12px;font-weight:700}
.btns{display:grid;gap:10px}
.btns a{display:flex;justify-content:space-between;align-items:center;padding:15px 22px;border:1.5px solid var(--text);border-radius:999px;text-decoration:none;font-weight:700;transition:background .2s,color .2s,border-color .2s}
.btns a span{font-weight:400;color:var(--muted)}.btns a:hover{background:var(--cr);border-color:var(--cr);color:#fff}.btns a:hover span{color:inherit}
.vids{display:grid;gap:12px}.vids a{display:block;position:relative;text-decoration:none}
.vids img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;border-radius:10px;background:var(--line)}
.vids a::after{content:"\\25B6";position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:44px;color:#fff;text-shadow:0 2px 12px rgba(0,0,0,.6)}
.rels{list-style:none;margin:0;padding:0;display:grid;gap:2px}.rels a{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--line);text-decoration:none}
.rels a span{color:var(--muted);font-size:14px;white-space:nowrap}
footer{text-align:center;color:var(--muted);font-size:14px;padding:0 0 40px}`;

function page(a) {
  const url = SITE ? `${SITE}/artist/${a.slug}/` : '';
  const desc = shortDesc(a.bio);
  const img = a.photo ? abs(a.photo) : '';
  const links = a.links || {};
  const sameAs = [...ORDER.map(k => links[k]), ...(a.extra || []).map(x => x.url)].filter(isUrl);
  const ld = { '@context': 'https://schema.org', '@type': 'Person', name: a.name, jobTitle: 'DJ and producer', description: desc,
    ...(url ? { url } : {}), ...(img ? { image: img } : {}), ...(sameAs.length ? { sameAs } : {}) };
  const ldJson = JSON.stringify(ld).replace(/</g, '\\u003c');

  const btns = [];
  ORDER.forEach(k => { if (isUrl(links[k])) btns.push(`<a href="${esc(links[k])}" target="_blank" rel="noopener">${NAMES[k]}<span>Open</span></a>`); });
  (a.extra || []).forEach(x => { if (isUrl(x.url)) btns.push(`<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || 'Link')}<span>Open</span></a>`); });

  const vids = (a.videos || []).filter(isUrl).map(u => ({ u, id: ytId(u) })).filter(v => v.id)
    .map(v => `<a href="${esc(v.u)}" target="_blank" rel="noopener" aria-label="Watch video"><img src="https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg" alt="" loading="lazy"></a>`);

  const nm = String(a.name || '').toLowerCase();
  const rels = releases.filter(r => nm && String(r.artist).toLowerCase().includes(nm)).sort((x, y) => x.date < y.date ? 1 : -1)
    .map(r => `<li><a href="../../#${esc(r.label)}${esc(r.num)}">${esc(r.title)}<span>${r.label === 'crocus' ? 'CROCUS' : 'Protea'}${esc(r.num)} \u00b7 ${esc(r.date)}</span></a></li>`);

  const photo = a.photo ? `<img class="photo" src="../../${esc(a.photo)}" alt="${esc(a.name)}">`
                        : `<div class="photo ph">${esc((a.name || '?').charAt(0).toUpperCase())}</div>`;
  const bio = String(a.bio || '').split(/\n+/).filter(p => p.trim()).map(p => `<p>${esc(p.trim())}</p>`).join('');
  const title = `${a.name} | DJ, CROCUS & Protea`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index,follow">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${url ? `<link rel="canonical" href="${esc(url)}">\n<meta property="og:url" content="${esc(url)}">` : ''}
<meta property="og:type" content="profile">
<meta property="og:title" content="${esc(a.name)}">
<meta property="og:description" content="${esc(desc)}">
${img ? `<meta property="og:image" content="${esc(img)}">` : ''}
<meta name="twitter:card" content="${img ? 'summary_large_image' : 'summary'}">
<meta name="twitter:title" content="${esc(a.name)}">
<meta name="twitter:description" content="${esc(desc)}">
${img ? `<meta name="twitter:image" content="${esc(img)}">` : ''}
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,700;12..96,800&display=swap">
<style>${CSS}</style>
<script type="application/ld+json">${ldJson}</script>
</head>
<body>
<div class="bar"><i></i><i></i></div>
<main>
${photo}
<h1>${esc(a.name)}</h1>
${(a.tags && a.tags.length) ? `<p class="tags">${esc(a.tags.join(' \u00b7 '))}</p>` : ''}
<div class="bio">${bio}</div>
${btns.length ? `<div class="btns">${btns.join('')}</div>` : ''}
${vids.length ? `<h2>Videos</h2><div class="vids">${vids.join('')}</div>` : ''}
${rels.length ? `<h2>Releases</h2><ul class="rels">${rels.join('')}</ul>` : ''}
</main>
<footer><a href="../../">&copy; CROCUS &amp; Protea</a></footer>
</body>
</html>
`;
}

let n = 0;
for (const a of artists) {
  if (!/^[a-z0-9-]{2,40}$/.test(a.slug || '')) continue;
  const dir = path.join(OUT, 'artist', a.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), page(a));
  n++;
}

if (SITE) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = [`${SITE}/`, ...artists.filter(a => /^[a-z0-9-]{2,40}$/.test(a.slug || '')).map(a => `${SITE}/artist/${a.slug}/`)];
  fs.writeFileSync(path.join(OUT, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map(u => `  <url><loc>${esc(u)}</loc><lastmod>${today}</lastmod></url>`).join('\n') + `\n</urlset>\n`);
  fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
}
console.log(`Artist pages built: ${n}`);
