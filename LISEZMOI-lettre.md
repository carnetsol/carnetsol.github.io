# Lettre hebdomadaire de Carnets sur sol

Chaque lundi, un script lit `https://carnetsol.fr/css/rss.xml`, assemble les publications de la semaine écoulée
(lundi 00:00 → lundi 00:00, heure de Paris) et envoie une campagne Brevo à la liste des abonnés.
Le site étant sur GitHub Pages (statique), les inscriptions passent par un petit Worker Cloudflare gratuit, avec double confirmation.

## Contenu de l'archive (à dézipper à la racine du dépôt `carnetsol`)

| Fichier | Rôle |
|---|---|
| `src/components/NewsletterForm.astro` | Formulaire d'abonnement, à placer où vous voulez |
| `src/pages/lettre/confirmee.astro` | Page affichée après clic sur le lien de confirmation (`/lettre/confirmee/`) |
| `cloudflare/newsletter-worker.mjs` | Inscription : reçoit le formulaire et le transmet à Brevo (double opt-in) |
| `scripts/newsletter/lib.mjs`, `send.mjs` | Lecture du flux, gabarit de l'e-mail, envoi |
| `.github/workflows/lettre-hebdo.yml` | Déclenchement automatique le lundi (et à la demande) |

## Mise en route

### 1. Brevo
1. Créez un compte et une **liste** de contacts (notez son numéro).
2. Créez un **modèle de double opt-in** (Contacts > Formulaires/Modèles, ou Campagnes > Modèles transactionnels marqué DOI).
   Il doit contenir le lien `{{ params.DOIurl }}`. Notez son numéro.
3. **Authentifiez un domaine expéditeur** (DKIM/DMARC). N'utilisez pas une adresse Gmail comme expéditeur : elle serait
   rejetée ou classée en indésirable. Une adresse `lettre@carnetsol.fr` convient si vous pouvez créer la redirection
   ou la boîte chez votre hébergeur de domaine.
4. Créez une **clé API** (SMTP et API > Clés API).

### 2. Cloudflare Workers (compte gratuit)
1. Workers & Pages > Create > Worker, nommez-le `lettre-carnetsol`, déployez, puis « Edit code » et collez le contenu de `cloudflare/newsletter-worker.mjs`.
2. Settings > Variables and Secrets : secret `BREVO_API_KEY` ; variables `BREVO_LIST_ID`, `BREVO_DOI_TEMPLATE_ID`,
   `NEWSLETTER_REDIRECT_URL` = `https://carnetsol.fr/lettre/confirmee/`.
3. Reportez l'adresse du Worker (`https://lettre-carnetsol.<compte>.workers.dev`) dans la constante `ENDPOINT` de `NewsletterForm.astro`.

### 3. GitHub (Settings > Secrets and variables > Actions)
- Secret : `BREVO_API_KEY`
- Variables : `BREVO_LIST_ID`, `NEWSLETTER_SENDER_EMAIL`, et facultativement `NEWSLETTER_SENDER_NAME`, `NEWSLETTER_REPLY_TO`

### 4. Dans le site
```astro
---
import NewsletterForm from '../components/NewsletterForm.astro';
---
<NewsletterForm />
```
Le style est autonome (parchemin, bordeaux, or) et reprend la police du site.

### 5. Essais avant la mise en service (PowerShell)
```powershell
# Aperçu sans envoi : écrit newsletter-preview.html à ouvrir dans le navigateur
node scripts/newsletter/send.mjs --dry-run --week 2026-12-14

# Brouillon Brevo envoyé à votre seule adresse (vérifie le lien de désinscription)
$env:BREVO_API_KEY="..."; $env:BREVO_LIST_ID="12"; $env:NEWSLETTER_SENDER_EMAIL="lettre@carnetsol.fr"
node scripts/newsletter/send.mjs --week 2026-12-14 --test vous@exemple.fr
```
Puis, dans GitHub > Actions > « Lettre hebdomadaire » > Run workflow : le mode aperçu est coché par défaut.

## Comportement
- Semaine vide : rien n'est envoyé.
- Relancer le script pour une semaine déjà traitée : refusé (nom de campagne unique `CSS lettre hebdo AAAA-MM-JJ`), sauf `--force`.
- Un échec fait échouer le workflow, et GitHub vous écrit.
- GitHub suspend les workflows planifiés d'un dépôt public inactif depuis 60 jours : vos `git push` réguliers l'évitent.

## À vérifier au premier essai
- Le gabarit utilise la variable Brevo `{{ unsubscribe }}` ; si Brevo la refuse, l'erreur apparaît à la création de la campagne.
- Vérifiez dans Brevo les mentions légales exigées en pied de campagne (identité, éventuellement adresse) et le quota quotidien de votre offre.
- Mentionnez le traitement (finalité, Brevo comme sous-traitant, droit de désinscription) dans vos mentions légales.

## Pistes d'amélioration
- Anti-robots renforcé : Cloudflare Turnstile en plus du champ leurre et du délai déjà en place.
- Vignettes pour les notules : le flux RSS ne porte pas les images ; il faudrait les ajouter au flux (`<enclosure>`) côté Astro.
