// Lecture du flux RSS de Carnets sur sol + gabarit HTML de la lettre.
// Aucune dépendance : Node 18+ suffit.

export const FEED_URL = process.env.NEWSLETTER_FEED_URL || 'https://carnetsol.fr/css/rss.xml';
export const SITE_URL = 'https://carnetsol.fr/css/';
const TZ = 'Europe/Paris';

/* ---------- Entités et texte ---------- */

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

export function decode(s = '') {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const unwrap = (s) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1');
const one = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? unwrap(m[1]) : '';
};
const many = (xml, name) =>
  [...xml.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => unwrap(m[1]));

// Texte brut depuis du HTML (déjà décodé une fois du XML) ou du texte à résidus Markdown.
function plain(s) {
  return decode(s.replace(/<[^>]+>/g, ' '))
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // [texte](url) -> texte
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s*:\s*(?=[.,;])/g, '') // « voyez : . » une fois l'adresse retirée
    .replace(/[*_]{1,2}([^*_\n]+?)[*_]{1,2}/g, '$1') // *italique*, _italique_, **gras**
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(s, max = 300) {
  if (s.length > max) {
    const head = s.slice(0, max);
    const sentence = head.lastIndexOf('. ');
    if (sentence > max * 0.6) return head.slice(0, sentence + 1);
    s = head.slice(0, head.lastIndexOf(' '));
  } else if (/[.!?»”)…]$/.test(s)) {
    return s;
  } else if (s.length < 40) {
    return s;
  } else {
    // Texte probablement coupé net par le flux : on retire le mot tronqué.
    s = s.slice(0, s.lastIndexOf(' '));
  }
  return s.replace(/[\s,;:–—-]+$/, '') + '…';
}

/* ---------- Flux ---------- */

export function parseFeed(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map(([, it]) => {
      const title = plain(one(it, 'title'));
      const link = decode(one(it, 'link')).trim();
      const date = new Date(decode(one(it, 'pubDate')).trim());
      const cats = many(it, 'category').map((c) => decode(c).trim());
      const desc = decode(one(it, 'description')).trim();
      const html = decode(one(it, 'content:encoded'));
      const yt = html.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/);
      const isVideo = Boolean(yt) || cats.some((c) => /vid[ée]os/i.test(c));

      let excerpt = plain(desc);
      if (!excerpt) {
        const body = html
          .replace(/<figure[\s\S]*?<\/figure>/g, '')
          .replace(/<p class="recuperation">[\s\S]*?<\/p>/g, '');
        excerpt = plain(body);
      }
      if (!excerpt && isVideo) excerpt = 'Nouvelle vidéo sur la chaîne YouTube de Carnets sur sol.';

      return { title, link, date, cats, isVideo, videoId: yt ? yt[1] : null, excerpt: excerpt ? shorten(excerpt) : '' };
    })
    .filter((i) => i.title && i.link && !Number.isNaN(i.date.getTime()));
}

/* ---------- Fuseau Europe/Paris sans dépendance ---------- */

function parisParts(date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(date).map((x) => [x.type, Number(x.value)])
  );
  return p;
}
const parisOffset = (date) => {
  const p = parisParts(date);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
};
function parisMidnight(y, m, d) {
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - parisOffset(new Date(guess));
  return new Date(guess - parisOffset(new Date(first)));
}

/** Semaine [lundi 00:00, lundi suivant 00:00[ en heure de Paris. Par défaut : la dernière semaine écoulée. */
export function weekWindow(now = new Date(), monday) {
  let y, m, d;
  if (monday) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(monday)) throw new Error(`--week attend AAAA-MM-JJ (reçu : ${monday})`);
    [y, m, d] = monday.split('-').map(Number);
    if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() !== 1) throw new Error(`${monday} n'est pas un lundi.`);
  } else {
    const p = parisParts(now);
    const dow = (new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() + 6) % 7; // lundi = 0
    const prev = new Date(Date.UTC(p.year, p.month - 1, p.day - dow - 7));
    [y, m, d] = [prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate()];
  }
  const next = new Date(Date.UTC(y, m - 1, d + 7));
  return {
    start: parisMidnight(y, m, d),
    end: parisMidnight(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()),
    label: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
  };
}

const fmt = (date, opts) => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, ...opts }).format(date);

/* ---------- Gabarit de l'e-mail ---------- */

const C = {
  fond: '#e9e0cb', papier: '#fbf7ec', encre: '#2a211c', doux: '#6b5d52',
  bordeaux: '#7a1c2c', or: '#a8822d', filet: '#d8c9a3',
};
const FONT = "'EB Garamond', Garamond, 'Palatino Linotype', Palatino, Georgia, serif";

function itemHtml(it) {
  const kind = it.isVideo ? 'Vidéo' : 'Notule';
  const day = fmt(it.date, { weekday: 'long', day: 'numeric', month: 'long' });
  const cta = it.isVideo ? 'Voir la vidéo' : 'Lire la notule';
  const thumb = it.videoId
    ? `<tr><td style="padding:0 0 14px 0"><a href="${esc(it.link)}"><img src="https://carnetsol.fr/medias/youtube/${it.videoId}.jpg" width="536" alt="Miniature de la vidéo : ${esc(it.title)}" style="display:block;width:100%;max-width:536px;height:auto;border:0"></a></td></tr>`
    : '';
  const cats = it.cats.length
    ? `<tr><td style="padding:0 0 10px 0;font:italic 15px/1.4 ${FONT};color:${C.doux}">Rubriques : ${esc(it.cats.join(', '))}</td></tr>`
    : '';
  return `
<tr><td style="padding:28px 32px 0 32px">
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
  <tr><td style="padding:0 0 4px 0;font:italic 15px/1.4 ${FONT};color:${C.doux}">${kind} du ${esc(day)}</td></tr>
  <tr><td style="padding:0 0 12px 0;font:600 23px/1.25 ${FONT};color:${C.bordeaux}"><a href="${esc(it.link)}" style="color:${C.bordeaux};text-decoration:none">${esc(it.title)}</a></td></tr>
  ${thumb}
  ${it.excerpt ? `<tr><td style="padding:0 0 10px 0;font:17px/1.6 ${FONT};color:${C.encre}">${esc(it.excerpt)}</td></tr>` : ''}
  ${cats}
  <tr><td style="padding:0 0 26px 0;font:600 16px/1.4 ${FONT}"><a href="${esc(it.link)}" style="color:${C.bordeaux};text-decoration:underline">${cta}</a></td></tr>
  <tr><td style="border-top:1px solid ${C.filet};font-size:0;line-height:0">&nbsp;</td></tr>
 </table>
</td></tr>`;
}

export function renderEmail(items, win) {
  const first = fmt(win.start, { weekday: 'long', day: 'numeric', month: 'long' });
  const lastDay = new Date(win.end.getTime() - 3600e3);
  const last = fmt(lastDay, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const n = items.length;
  const shortRange = `${fmt(win.start, { day: 'numeric', month: 'long' })} au ${fmt(lastDay, { day: 'numeric', month: 'long' })}`;

  const subject = `Carnets sur sol : ${n} publication${n > 1 ? 's' : ''}, du ${shortRange}`;
  const previewText = shorten(items.map((i) => i.title).join(' ; '), 140);

  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.fond}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.fond}"><tr><td align="center" style="padding:24px 12px">
 <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${C.papier};border-top:4px double ${C.or}">
  <tr><td style="padding:30px 32px 0 32px;font:600 34px/1.15 ${FONT};color:${C.bordeaux}"><a href="${SITE_URL}" style="color:${C.bordeaux};text-decoration:none">Carnets sur sol</a></td></tr>
  <tr><td style="padding:4px 32px 0 32px;font:italic 18px/1.4 ${FONT};color:${C.doux}">Musiques interlopes depuis 2005.</td></tr>
  <tr><td style="padding:22px 32px 0 32px;font:17px/1.5 ${FONT};color:${C.encre}">Du ${esc(first)} au ${esc(last)} : ${n} publication${n > 1 ? 's' : ''}.</td></tr>
  <tr><td style="padding:18px 32px 0 32px"><div style="border-top:1px solid ${C.filet};font-size:0;line-height:0">&nbsp;</div></td></tr>
  ${items.map(itemHtml).join('\n')}
  <tr><td style="padding:22px 32px 30px 32px;font:15px/1.55 ${FONT};color:${C.doux}">
   Vous recevez cette lettre parce que vous vous y êtes abonné depuis le site.
   <a href="{{ unsubscribe }}" style="color:${C.bordeaux}">Se désinscrire</a> (un clic suffit).<br>
   Carnets sur sol, de David Le Marrec : <a href="${SITE_URL}" style="color:${C.bordeaux}">carnetsol.fr/css</a>.
  </td></tr>
 </table>
</td></tr></table>
</body></html>`;

  return { subject, previewText, html };
}
