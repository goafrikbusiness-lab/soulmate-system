# Soulmate COD — système de gestion COD (Cloudflare Workers + D1)

Version adaptée du cahier des charges « COD Store Management System » pour **Cloudflare** + **GitHub**
(le PDF recommande Next.js + SQLite sur un serveur Node ; ici : Workers + D1, qui est du SQLite hébergé).

## Ce qui est fait
Auth (cookie httpOnly), rôles, multi-marques · Nouvelle commande (nonce anti double envoi, stock réservé AVANT Ozon puis rendu si Ozon refuse, contrôle prix mini/combo/coupon) ·
Suivi (filtres, bloqués, retour reçu = stock rendu une seule fois) · Leads YouCan (webhook + token, SKU inconnu = « produit à choisir », doublons) ·
Bon de livraison (add-delivery-note → add-parcel → save) · Stock (+/−/fixer, journal, jours restants, statuts, à commander) · Rapport hebdo (règles Dim→Sam / Lun→Dim, gel dimanche) ·
Paramètres (clés chiffrées AES-GCM, jamais renvoyées au navigateur) · Cron toutes les 10 min (sync Ozon) + gel hebdo.

## Pas encore fait (phase 2)
Réclamations automatiques Ozon (la modif est enregistrée + mise en file `reclamations`), blacklist Ozon, import BL PDF/Excel, page Finance (profit, commissions payées, dépenses, virements),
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

Local : copie `.dev.vars.example` en `.dev.vars`, `npm run db:migrate:local`, `npm run dev`. Tests des règles : `npm test`.

## À savoir
- **Sauvegarde** : D1 a le « Time Travel » (restauration jusqu'à 30 jours) — remplace le backup quotidien du PDF.
- **Plan Workers** : la sync Ozon fait ~1 appel par colis (40 max par passage de 10 min). Le plan gratuit limite les sous-requêtes ; le plan payant (5 $/mois) est recommandé dès que tu as du volume.
- **Cron en UTC** : « 59 22 * * 0 » = dimanche 23:59 heure du Maroc hors Ramadan ; ajuste si besoin.
- **À vérifier avec ton compte sandbox Ozon** : les noms exacts des champs des réponses JSON (`lib/ozon.ts` est tolérant mais pas testé en réel) et le payload YouCan (`saveLead`).
- Règles que j'ai dû interpréter (voir `lib/rules.ts`) : statut « Livré » = texte sans « livraison » (« En cours de livraison » / « Livraison programmée » = en transit) ; CPA = pub TTC (×1,2 une seule fois) ÷ livrées.
