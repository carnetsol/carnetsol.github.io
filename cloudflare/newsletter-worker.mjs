// Cloudflare Worker : inscription à la lettre, avec double confirmation (Brevo).
// GitHub Pages étant statique, ce petit service reçoit le formulaire à sa place.
//
// Secrets / variables du Worker :
//   BREVO_API_KEY (secret), BREVO_LIST_ID, BREVO_DOI_TEMPLATE_ID, NEWSLETTER_REDIRECT_URL
//   facultative : ALLOWED_ORIGINS (séparées par des virgules ; défaut https://carnetsol.fr)

const CONFIRM =
  'Presque fini : un message de confirmation vient de partir. Cliquez sur le lien qu’il contient pour valider l’inscription (pensez à regarder dans les indésirables).';

export default {
  async fetch(req, env) {
    const allowed = (env.ALLOWED_ORIGINS || 'https://carnetsol.fr').split(',').map((s) => s.trim());
    const origin = req.headers.get('origin') || '';
    const originOk = allowed.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin);

    const cors = originOk
      ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'Origin' }
      : {};
    const reply = (status, message) =>
      new Response(JSON.stringify({ ok: status < 400, message }), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors },
      });

    if (req.method === 'OPTIONS') return new Response(null, { status: originOk ? 204 : 403, headers: cors });
    if (req.method !== 'POST') return reply(405, 'Méthode non autorisée.');
    if (!originOk) return reply(403, 'Origine refusée.');

    let data;
    try { data = await req.json(); } catch { return reply(400, 'Requête illisible.'); }

    // Pièges à robots : champ leurre rempli, ou formulaire envoyé en moins de 2,5 s (réponse « ok » volontaire).
    if (data.website || !(Date.now() - Number(data.ts) > 2500)) return reply(200, CONFIRM);

    const email = String(data.email || '').trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return reply(400, 'Cette adresse e-mail ne semble pas valide.');
    }

    const { BREVO_API_KEY, BREVO_LIST_ID, BREVO_DOI_TEMPLATE_ID, NEWSLETTER_REDIRECT_URL } = env;
    if (!BREVO_API_KEY || !BREVO_LIST_ID || !BREVO_DOI_TEMPLATE_ID || !NEWSLETTER_REDIRECT_URL) {
      console.error('variables manquantes');
      return reply(500, 'Inscription momentanément indisponible.');
    }

    const res = await fetch('https://api.brevo.com/v3/contacts/doubleOptinConfirmation', {
      method: 'POST',
      headers: { 'api-key': BREVO_API_KEY, accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        includeListIds: [Number(BREVO_LIST_ID)],
        templateId: Number(BREVO_DOI_TEMPLATE_ID),
        redirectionUrl: NEWSLETTER_REDIRECT_URL,
      }),
    });

    if (res.ok) return reply(200, CONFIRM);

    let body = {};
    try { body = await res.json(); } catch { /* corps vide */ }
    // Adresse déjà connue : même réponse, pour ne pas révéler qui est inscrit.
    if (res.status === 400 && /already|exist/i.test(String(body.message))) return reply(200, CONFIRM);

    console.error('Brevo', res.status, body.code || '', String(body.message || '').slice(0, 120));
    return reply(502, 'Inscription impossible pour le moment. Réessayez dans quelques minutes.');
  },
};
