# Soulmate COD — système de gestion COD (Cloudflare Workers + D1)

Version adaptée du cahier des charges « COD Store Management System » pour **Cloudflare** + **GitHub**
(le PDF recommande Next.js + SQLite sur un serveur Node ; ici : Workers + D1, qui est du SQLite hébergé).

## Ce qui est fait
Auth (cookie httpOnly), rôles, multi-marques · Nouvelle commande (nonce anti double envoi, stock réservé AVANT Ozon puis rendu si Ozon refuse, contrôle prix mini/combo/coupon) ·
Suivi (filtres, bloqués, retour reçu = stock rendu une seule fois) · Leads YouCan (webhook + token, SKU inconnu = « produit à choisir », doublons) ·
Bon de livraison (add-delivery-note → add-parcel → save) · Stock (+/−/fixer, journal, jours restants, statuts, à commander) · Rapport hebdo (règles Dim→Sam / Lun→Dim, gel dimanche) ·
Finance (encaissé des colis livrés − charges saisies à la main, TVA 20 % sur les ads) ·
Paramètres (clés chiffrées AES-GCM, jamais renvoyées au navigateur) · Cron toutes les 10 min (sync Ozon) + gel hebdo.

## Pas encore fait (phase 2)
Réclamations automatiques Ozon (la modif est enregistrée + mise en file `reclamations`), blacklist Ozon, import BL PDF/Excel, commissions payées et virements,
PDF hebdo WhatsApp, sync YouCan par API (le webhook suffit pour démarrer), Combos/prix par style en UI, produits & variantes complets, restock PDF.

## Déploiement
1. `git init && git add . && git commit -m init` puis push vers un repo GitHub privé.
2. `npm install`, puis `npx wrangler login`.
3. `npx wrangler d1 create soulmate-cod` → copie le `database_id` dans `wrangler.jsonc`.
4. `npx wrangler d1 migrations apply soulmate-cod --remote`
5. Secrets : `npx wrangler secret put ENCRYPTION_KEY` et `npx wrangler secret put SESSION_SECRET` (longues chaînes aléatoires). Ne les perds pas : sans ENCRYPTION_KEY les clés Ozon enregistrées sont illisibles.
6. `npm run deploy` → URL en `*.workers.dev`. Domaine perso : Cloudflare → Workers → ton worker → Settings → Domains.
7. Déploiement auto : dans GitHub → Settings → Secrets, ajoute `CLOUDFLARE_API_TOKEN` (modèle « Edit Cloudflare Workers ») et `CLOUDFLARE_ACCOUNT_ID`. Chaque push sur `main` redéploie (`.github/workflows/deploy.yml`).
8. Ouvre le site → « Première installation ? » pour créer le compte owner, puis Paramètres : Customer ID + clé Ozon, webhook YouCan.

## YouCan (store Soulmate ↔ app COD)
Ce que ça fait :
- Nouvelle commande sur le store → webhook `order.created` → l'app relit la commande complète par l'API (nom, téléphone, ville, adresse, SKU) → elle apparaît dans **Leads site web**. Les SKU YouCan doivent être identiques aux codes articles, sinon le lead est marqué « produit à choisir ».
- Retour des statuts vers YouCan (file `youcan_updates`, envoyée par le cron 5 min après chaque sync Ozon) :
  colis créé → livraison « processing » · ramassé/en route → « shipped » · livré → commande « fulfilled » (avec le n° de suivi Ozon) + paiement « paid » · retour/refus/annulé → livraison « canceled » · lead annulé au téléphone → commande « canceled-by-seller ».
  Pour changer ces règles : `YOUCAN_STATUS_MAP` dans `src/worker/lib/youcan.ts`.

Mise en place (une seule fois) :
1. YouCan Partners → ton app → **Redirect URL** = `https://TON-DOMAINE/api/youcan/callback` (le domaine exact du worker).
2. `npx wrangler secret put YOUCAN_CLIENT_ID` puis `npx wrangler secret put YOUCAN_CLIENT_SECRET` (valeurs de l'app Partners).
3. `npm run db:migrate:remote` (ajoute `0003_youcan.sql`) puis `npm run deploy`.
4. Dans l'app : Paramètres → carte **YouCan** → « Connecter YouCan » → accepter sur YouCan (droits : lire/modifier les commandes, webhooks).
5. Fais une commande test sur le store. Si rien n'arrive : Paramètres → YouCan → Diagnostic (dernier webhook reçu + erreurs).

Local : copie `.dev.vars.example` en `.dev.vars`, `npm run db:migrate:local`, `npm run dev`. Tests des règles : `npm test`.

## À savoir
- **Sauvegarde** : D1 a le « Time Travel » (restauration jusqu'à 30 jours) — remplace le backup quotidien du PDF.
- **Plan Workers** : la sync Ozon fait ~1 appel par colis (40 max par passage de 10 min). Le plan gratuit limite les sous-requêtes ; le plan payant (5 $/mois) est recommandé dès que tu as du volume.
- **Cron en UTC** : « 59 22 * * 0 » = dimanche 23:59 heure du Maroc hors Ramadan ; ajuste si besoin.
- **À vérifier avec ton compte sandbox Ozon** : les noms exacts des champs des réponses JSON (`lib/ozon.ts` est tolérant mais pas testé en réel) et le payload YouCan (`saveLead`).
- Règles que j'ai dû interpréter (voir `lib/rules.ts`) : statut « Livré » = texte sans « livraison » (« En cours de livraison » / « Livraison programmée » = en transit) ; CPA = pub TTC (×1,2 une seule fois) ÷ livrées.
