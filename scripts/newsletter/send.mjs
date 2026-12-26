#!/usr/bin/env node
// Lettre hebdomadaire de Carnets sur sol : lit le flux RSS, assemble la semaine écoulée
// (lundi 00:00 → lundi suivant 00:00, heure de Paris) et l'envoie via Brevo.
//
// Usage :
//   node scripts/newsletter/send.mjs                      # envoi réel de la semaine écoulée
//   node scripts/newsletter/send.mjs --dry-run            # aperçu : écrit newsletter-preview.html, n'envoie rien
//   node scripts/newsletter/send.mjs --week 2026-12-14    # une semaine précise (un lundi)
//   node scripts/newsletter/send.mjs --test moi@exemple.fr  # crée le brouillon et l'envoie à cette seule adresse
//   node scripts/newsletter/send.mjs --feed-file flux.xml # lit un flux local (essais hors ligne)
//   node scripts/newsletter/send.mjs --force              # ignore le garde-fou « déjà envoyée »
//
// Variables d'environnement : BREVO_API_KEY, BREVO_LIST_ID, NEWSLETTER_SENDER_EMAIL
// (facultatives : NEWSLETTER_SENDER_NAME, NEWSLETTER_REPLY_TO, NEWSLETTER_FEED_URL)

import { readFile, writeFile } from 'node:fs/promises';
import { FEED_URL, parseFeed, weekWindow, renderEmail } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };

const dryRun = flag('dry-run') || process.env.DRY_RUN === 'true';
const week = opt('week') || process.env.INPUT_WEEK || undefined;
const testTo = opt('test');
const feedFile = opt('feed-file');
const out = opt('out') || 'newsletter-preview.html';

const env = (k) => process.env[k]?.trim();
const need = (k) => { const v = env(k); if (!v) throw new Error(`Variable manquante : ${k}`); return v; };

async function brevo(path, { method = 'GET', body } = {}) {
  const res = await fetch(`https://api.brevo.com/v3${path}`, {
    method,
    headers: { 'api-key': need('BREVO_API_KEY'), accept: 'application/json', 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Brevo ${method} ${path} → ${res.status} : ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : {};
}

async function main() {
  const xml = feedFile
    ? await readFile(feedFile, 'utf8')
    : await fetch(FEED_URL, { headers: { 'user-agent': 'carnetsol-lettre/1.0' } }).then((r) => {
        if (!r.ok) throw new Error(`Flux illisible (${r.status}) : ${FEED_URL}`);
        return r.text();
      });

  const win = weekWindow(new Date(), week);
  const items = parseFeed(xml)
    .filter((i) => i.date >= win.start && i.date < win.end)
    .sort((a, b) => a.date - b.date); // chronologique : les séries se lisent dans l'ordre

  console.log(`Semaine du ${win.label} : ${items.length} publication(s) dans le flux.`);
  if (items.length === 0) { console.log('Rien à envoyer.'); return; }

  const { subject, previewText, html } = renderEmail(items, win);
  const name = `CSS lettre hebdo ${win.label}`;

  if (dryRun) {
    await writeFile(out, html, 'utf8');
    console.log(`Objet : ${subject}\nAperçu : ${previewText}\nFichier : ${out} (aucun envoi)`);
    return;
  }

  const listId = Number(need('BREVO_LIST_ID'));
  const sender = { name: env('NEWSLETTER_SENDER_NAME') || 'Carnets sur sol', email: need('NEWSLETTER_SENDER_EMAIL') };

  if (!testTo && !flag('force')) {
    const { campaigns = [] } = await brevo('/emailCampaigns?limit=50&sort=desc');
    const done = campaigns.find((c) => c.name === name);
    if (done) { console.log(`Déjà créée (« ${name} », statut ${done.status}) : rien à faire.`); return; }
  }

  const campaign = await brevo('/emailCampaigns', {
    method: 'POST',
    body: {
      name: testTo ? `${name} (essai)` : name,
      subject,
      previewText,
      sender,
      ...(env('NEWSLETTER_REPLY_TO') ? { replyTo: env('NEWSLETTER_REPLY_TO') } : {}),
      type: 'classic',
      htmlContent: html,
      recipients: { listIds: [listId] },
    },
  });
  console.log(`Campagne créée : n° ${campaign.id}`);

  if (testTo) {
    await brevo(`/emailCampaigns/${campaign.id}/sendTest`, { method: 'POST', body: { emailTo: [testTo] } });
    console.log(`Essai envoyé à ${testTo}. Le brouillon reste dans Brevo (rien n'est parti vers la liste).`);
    return;
  }

  await brevo(`/emailCampaigns/${campaign.id}/sendNow`, { method: 'POST' });
  console.log(`Envoyée à la liste ${listId} : « ${subject} »`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
