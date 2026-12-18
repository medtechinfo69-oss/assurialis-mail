# Assurialis — espace e-mail privé

Plateforme privée de gestion de contacts et de préparation des e-mails marketing d’Assurialis. Interface en français, prête pour l’internationalisation, charte navy `#0B2A5B` / teal `#0FA3B1` / blanc, slogan « L’assurance en toute confiance », accès réservé à un administrateur.

> **État : phases 1 à 5 prêtes.** Les migrations des phases 1 à 4 sont appliquées sur Supabase (`eu-central-1`, RLS actif sur toutes les tables `public`, aucun droit pour `anon`/`authenticated`) et la Phase 4 a été déployée sur Vercel (`https://assurialis-mail.vercel.app`). La **Phase 5 (Analyses & rapports)** ajoute le tableau de bord Recharts (KPIs, tendances, entonnoir, série temporelle, carte de chaleur 7×24 UTC, appareils, clients mail, géographie, carte de chaleur des liens dans l’e-mail, filtre Apple MPP, chronologie par contact et exports Excel/CSV/PDF). L’envoi réel de campagnes reste sécurisé par un gate serveur strict : tant que les variables SMTP, `APP_URL`, QStash et `MAIL_WEBHOOK_SECRET` ne sont pas renseignées dans Vercel et qu’un domaine + expéditeur ne sont pas vérifiés, aucun e-mail réel n’est envoyé. Le compte administrateur `medtechinfo69@gmail.com` utilise une adresse e-mail et un mot de passe (sans 2FA afin d’éviter tout blocage).

### Phase 5 — analyses et rapports

- Tableau de bord `/analytics` propulsé par Recharts : envoyés SMTP, livrés, ouvertures (avec bascule **exclure Apple MPP / scanners**), clics, CTOR, rebonds, désinscriptions, plaintes spam et variations par rapport à la période ou campagne précédente.
- Graphiques interactifs : évolution ouvertures/clics dans le temps, entonnoir d’engagement, carte de chaleur 7×24 UTC, répartition appareils et clients mail/proxys, liens les plus cliqués, pays/villes (en-têtes Vercel `x-vercel-ip-*`).
- Carte de chaleur superposée sur les blocs CTA d’une campagne sélectionnée (`/analytics?campaignId=...`).
- Chronologie détaillée par contact avec filtres rapides (ouverts sans clic, cliqués, leads chauds, non ouverts, rebonds, désinscrits, plaintes) et recherche.
- Exports `.xlsx` multi-onglets (`Synthèse`, `Liens cliqués`, `Contacts`), `.csv` UTF-8 sécurisé et impression PDF native (`@media print`).
- En-têtes de sécurité globaux dans `next.config.mjs` (`X-Robots-Tag: noindex, nofollow, noarchive`, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`).
- **Multi-expéditeurs SMTP (`/settings`)** : en plus du compte serveur principal défini dans Vercel (`SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM_EMAIL` + liste optionnelle `SMTP_ALLOWED_FROM`), l’administrateur peut enregistrer plusieurs comptes SMTP (Gmail, Google Workspace, Brevo, OVH, Amazon SES SMTP ou personnalisé) avec mot de passe chiffré AES-256-GCM en base (`AUTH_SECRET`), plafond quotidien individuel, test d’envoi en un clic et sélection par campagne.

## Phases livrées

### Phase 1 — accès privé, contacts et imports

- Authentification Auth.js par adresse e-mail et mot de passe uniquement. Pas de création de compte publique ni de vérification 2FA. Mot de passe hashé avec bcrypt ; compte administrateur limité à l’adresse configurée.
- Interface responsive de marque, tableau de bord et pages de feuille de route.
- Contacts : ajout, édition, suppression RGPD, recherche, statuts, tags, listes, segments enregistrés, actions en masse et exports CSV / Excel `.xlsx`. Créer ou réactiver un contact actif exige une source et une date de consentement explicites.
- Import CSV / Excel : mapping, aperçu, source/date du consentement, validation d’e-mail, domaines jetables, MX, doublons et adresses de rôle.
- Imports volumineux : upload direct vers Vercel Blob, lots de 1 000 lignes et jobs QStash chaînés ; rapport CSV.
- Le navigateur chiffre le fichier avant upload (AES-256-GCM). Les objets Blob ne contiennent que du texte chiffré ; la clé est chiffrée côté serveur avec `AUTH_SECRET`. Les objets sont supprimés après traitement et les uploads abandonnés sont nettoyés par cron.

### Phase 2 — domaines et identités d’expéditeur

- Ajout de domaines possédés par l’administrateur ; validation du nom, du sous-domaine de suivi et des enregistrements DNS.
- **Amazon SES par défaut** : création/récupération de l’identité de domaine, récupération des tokens Easy DKIM et synchronisation des statuts SES.
- **SMTP générique en option** : l’administrateur fournit l’include SPF et les hôtes/types/valeurs DKIM exacts de son prestataire.
- Contrôle DNS réel de SPF, chaque CNAME DKIM SES ou enregistrement DKIM SMTP, et DMARC. Le domaine n’est déclaré vérifié que si les DNS requis sont conformes et, pour SES, si SES autorise l’envoi et DKIM est en succès.
- Enregistrement d’une identité expéditeur uniquement sur le domaine vérifié ; e-mail de confirmation individuel, lien à usage unique valable 24 h, renvoi temporisé, vérification et suppression. Aucun envoi n’est permis depuis une adresse qui n’appartient pas au domaine et n’a pas été confirmée.
- Guidance sur l’unique enregistrement SPF, DMARC en surveillance, BIMI optionnel et réservation d’un sous-domaine de suivi. **Aucune cible tracking n’est devinée** : la Phase 4 utilise `APP_URL`; un domaine de marque nécessitera la cible exacte d’un service configuré.
- Réglages préparatoires de warm-up (paliers quotidiens et plafond horaire), enregistrés en base mais non appliqués à des envois tant que la file de campagnes n’existe pas.
- Cron quotidien protégé par `CRON_SECRET` pour recontrôler les domaines et nettoyer les tokens de vérification expirés.

### Phase 3 — modèles, éditeur et prévisualisation

- Bibliothèque de modèles avec quatre bases de contenu Assurialis (habitation, automobile, santé/prévoyance, service client) et modèles personnalisés enregistrés en base. Les modèles intégrés sont consultables et duplicables, sans écrasement.
- Éditeur structuré par blocs (titre, texte, bouton, séparateur), avec réorganisation, modification des métadonnées, objet et pré-en-tête. Aucun HTML arbitraire n’est exécuté.
- Variables disponibles dans l’objet, le pré-en-tête et le contenu : `{{prenom}}`, `{{nom}}`, `{{email}}`. Les autres variables sont rejetées à l’enregistrement.
- Aperçu en direct bureau/mobile avec données fictives modifiables ; les valeurs utilisateur sont échappées, les liens CTA doivent être HTTPS et l’aperçu est isolé dans un iframe sandboxé.
- Cette phase ne crée pas de campagne, ne sélectionne pas de destinataires et n’envoie aucun message. Les informations de garanties et mentions réglementaires doivent être validées par Assurialis avant réutilisation.

### Phase 4 — campagnes, file et suivi

- Brouillons enregistrables à partir d’un modèle intégré ou personnalisé ; contenu conservé comme instantané, pour qu’une modification ultérieure du modèle ne change pas une campagne existante. L’éditeur autorise uniquement les blocs validés (titre, paragraphe, bouton HTTPS, séparateur).
- Ciblage sur tous les contacts, une liste ou un segment enregistré. L’estimation et la préparation excluent les contacts inactifs, désinscrits, en rebond/plainte, adresses de rôle, MX invalides et fiches sans source/date de consentement. L’éligibilité et l’état du contact sont revérifiés juste avant chaque envoi ; les destinataires sont inscrits une seule fois par campagne.
- QStash orchestre une préparation paginée et des lots d’envoi persistés en base. Les jobs ont un identifiant de déduplication, un verrou de reprise, une file de récupération et un état par destinataire. Le worker n’envoie qu’un message par adresse/campagne et ne réessaie jamais automatiquement un résultat SMTP incertain : SMTP ne fournit pas une garantie d’« exactement une fois » lorsqu’une connexion tombe après acceptation.
- Le dispatch principal dépend de QStash ; le job Vercel de récupération est déclaré comme Schedule toutes les 15 minutes (`vercel.json`), avec la fenêtre de dispersion Hobby de 15 minutes. Une cadence plus rapide ou une précision à la minute demande un plan Vercel adapté.
- Les plafonds horaires et quotidiens de warm-up sont réservés atomiquement à travers toutes les campagnes ; les tentatives refusées par SMTP consomment aussi une réservation, par prudence. Une limite atteinte reporte le job à la prochaine fenêtre UTC. Le tableau de suivi distingue les messages acceptés par le serveur SMTP des rebonds et ne promet pas une arrivée en boîte de réception.
- Envoi campagne **SMTP uniquement**. Le lancement exige `MAIL_PROVIDER=smtp`, identifiants SMTP, `SMTP_FROM_EMAIL` identique à l’expéditeur confirmé sélectionné, `APP_URL` HTTPS, QStash et ses deux clés de signature, identité expéditeur `VERIFIED` et domaine récemment vérifié par les contrôles DNS SMTP. Aucun fallback SES n’est utilisé.
- Les e-mails comprennent des en-têtes `List-Unsubscribe` et `List-Unsubscribe-Post` RFC 8058, un lien visible de confirmation, un pixel d’ouverture et des liens de clic signés. Les jetons dérivés d’`AUTH_SECRET` sont persistés uniquement sous forme de hash ; un changement de `AUTH_SECRET` après création des jobs invalide les jetons existants et peut interrompre l’envoi. Les ouvertures peuvent être gonflées par les proxys d’images.
- `/api/webhooks/mail` accepte les événements génériques `delivered`, `bounce` et `complaint` signés avec HMAC-SHA256 via `MAIL_WEBHOOK_SECRET`, `X-Assurialis-Timestamp` et `X-Assurialis-Signature`. Le fournisseur SMTP (ou une passerelle) doit relayer le `Message-ID` défini par l’application et fournir un identifiant d’événement unique ; les rebonds/plaintes mettent immédiatement le contact en suppression. Ce contrat générique remplace l’intégration SES/SNS pour le fournisseur SMTP choisi.
- L’interface de programmation, les actions pause/reprise/annulation, le suivi et les routes publiques de désinscription/tracking sont implémentés. Le webhook est optionnel pour le gate de démarrage mais fortement recommandé avant des envois réels. Aucun fournisseur, expéditeur ni secret SMTP/webhook n’est configuré et aucun envoi réel n’a été testé.

## Stack

Next.js 15 App Router, TypeScript, Tailwind CSS, Lucide, Auth.js, Prisma, PostgreSQL (Supabase compatible), Vercel Blob, Upstash QStash, AWS SESv2, EmailJS pour SMTP, XLSX / PapaParse. Les routes sont conçues pour les fonctions serverless ; aucun worker persistant, Redis/BullMQ ou file en mémoire.

## Développement local

Prérequis : Node.js 20+, npm et Docker Compose.

1. Installer les dépendances et démarrer PostgreSQL local :

   ```bash
   cp .env.example .env
   docker compose up -d postgres
   npm install
   ```

2. Remplacer les valeurs de sécurité dans `.env` :

   ```bash
   openssl rand -base64 32
   ```

   Utilisez des secrets aléatoires indépendants d’au moins 32 caractères pour `AUTH_SECRET` et `CRON_SECRET`. Configurez `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `AUTH_SECRET`, `APP_URL`, `DATABASE_URL` et `DIRECT_URL`. La connexion administrateur utilise uniquement l’adresse e-mail et le mot de passe ; aucun secret TOTP n’est requis. Pour les imports réels, ajoutez `BLOB_READ_WRITE_TOKEN`. En développement, QStash est facultatif ; en production, il est requis pour les imports volumineux.

   **Important :** `AUTH_SECRET` est aussi utilisé pour chiffrer des clés d’import stockées en base. Ne le faites pas tourner sans migrer ces valeurs ; une perte de ce secret rend les valeurs chiffrées irrécupérables.

3. Appliquer les migrations et initialiser l’administrateur :

   ```bash
   npx prisma migrate deploy
   npm run db:seed
   ```

   Le seed initialise l’administrateur et des données de démonstration (dont un brouillon de campagne ; aucun e-mail n’est envoyé).

4. Lancer l’application :

   ```bash
   npm run dev
   ```

   Ouvrir `http://localhost:3000`. La connexion est sur `/login`. En développement, l’aperçu non connecté à `/preview` utilise uniquement des données fictives.

### Configurer SES (par défaut)

Dans `.env` ou les variables Vercel :

- `MAIL_PROVIDER=ses`
- `SES_ACCESS_KEY`, `SES_SECRET_KEY` et `SES_REGION` (région SES proche, par défaut `eu-west-1`)
- Une adresse de confirmation contrôlée par l’organisation dans `SENDER_VERIFICATION_FROM` ou `SES_FROM_EMAIL` ; elle doit appartenir au domaine en cours de configuration
- `APP_URL` avec l’origine HTTPS réelle de l’application
- Facultatif : `SES_CONFIGURATION_SET`

Le rôle IAM utilisé par l’application doit disposer uniquement des actions requises, notamment `ses:CreateEmailIdentity`, `ses:GetEmailIdentity` et `ses:SendEmail`, limitées aux identités nécessaires selon votre politique. Ajoutez le domaine dans **Domaines & expéditeurs** ; recopiez les CNAME DKIM et autres valeurs affichées, publiez-les chez votre gestionnaire DNS, puis relancez le contrôle. Attendez les délais de propagation. En environnement SES Sandbox, vérifiez les restrictions de destinataires et demandez la sortie du sandbox avant d’envoyer à des contacts réels.

### Configurer un fournisseur SMTP

- Définir `MAIL_PROVIDER=smtp` (obligatoire pour la Phase 4 ; aucun fallback SES).
- Renseigner `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` et `SMTP_FROM_EMAIL`. Pour les campagnes, `SMTP_FROM_EMAIL` doit correspondre exactement à l’identité expéditeur confirmée sélectionnée.
- Renseigner `SMTP_SPF_INCLUDE` avec l’include exact recommandé par le prestataire, sans `include:`.
- À l’ajout du domaine, saisir exactement les hôtes, types et valeurs DKIM communiqués par le prestataire, publier les DNS puis relancer le contrôle SMTP. Le domaine doit être vérifié dans les 7 derniers jours.
- Pour les campagnes en production, configurer `APP_URL` en HTTPS et `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`. Les valeurs QStash restent côté serveur.
- Recommandé avant envoi : configurer `MAIL_WEBHOOK_SECRET` avec au moins 32 caractères aléatoires et relayer au format documenté dans la section Phase 4 les rebonds/plaintes du prestataire SMTP.

Le champ expéditeur des e-mails de confirmation doit appartenir au même domaine vérifié. L’application ne fournit aucun enregistrement générique à copier à la place des valeurs du prestataire. Une seule entrée SPF doit exister pour le domaine racine : fusionnez l’include du fournisseur avec le SPF existant plutôt que d’en publier un deuxième.

### DNS, DMARC, BIMI et suivi

- Le SPF suggéré est un **exemple à fusionner**, pas une instruction de remplacer aveuglément une politique existante.
- Commencez DMARC par une politique de surveillance (`p=none`), utilisez une adresse `rua` qui reçoit les rapports, puis durcissez progressivement la politique après analyse.
- BIMI est facultatif et demande un SVG Tiny PS conforme ; certains fournisseurs exigent un certificat VMC.
- Réservez un sous-domaine de suivi dédié si vous souhaitez un jour un domaine de marque. La Phase 4 utilise actuellement l’origine HTTPS `APP_URL` pour ses pixels et redirections signées ; elle ne prétend pas utiliser `TRACKING_DOMAIN` ni `TRACKING_CNAME_TARGET`. N’ajoutez `TRACKING_CNAME_TARGET` qu’avec la cible réelle d’un service de suivi configuré.

## Réglages, conformité et garde-fous

- Sur Supabase, RLS est activé sur les tables de `public`, aucun accès n’est accordé aux rôles `anon` et `authenticated`, et les privilèges par défaut restent fermés. L’application doit utiliser Prisma côté serveur avec des identifiants gardés secrets.
- Tous les écrans d’administration et API de configuration exigent une session authentifiée ; la route de confirmation publique exige un jeton aléatoire à usage unique dont seul le hash est stocké en base.
- La vérification d’adresse n’est pas une création de compte et n’ouvre pas d’accès à la plateforme.
- Les domaines sont recontrôlés quotidiennement par Vercel Cron ; les endpoints cron vérifient `CRON_SECRET`.
- Les paramètres de warm-up sont appliqués par la file Phase 4 via des réservations horaires/journalières atomiques ; ils limitent les tentatives SMTP, même en cas de rejet.
- Les campagnes utilisent les en-têtes `List-Unsubscribe` HTTPS et one-click, la suppression des contacts désinscrits/rebondis/ayant porté plainte, le tracking par jeton et des événements SMTP signés. Les pixels peuvent être préchargés par des proxys ; les ouvertures ne sont donc qu’un signal.
- Les exigences RGPD phase 1 (consentement, export, suppression) restent en place. La sélection d’audience et le job revérifient le consentement avant l’envoi ; aucun statut de contact supprimé/inactif n’est réactivé automatiquement.

## Base de données et tests

Le `docker-compose.yml` sert uniquement au développement local. Le projet Supabase Assurialis utilise la référence `pqsenzjisheljfgfyozu` en région `eu-central-1`. Dans le tableau de bord Supabase, ouvrez **Connect** et copiez les URI exactes : pour l’application serverless, utilisez le **Transaction pooler** (port 6543) comme `DATABASE_URL`, avec `pgbouncer=true&connection_limit=1`; pour les migrations Prisma, utilisez la connexion directe IPv6 comme `DIRECT_URL`, ou le **Session pooler** (port 5432) si l’environnement n’a pas IPv6. L’hôte partagé du pooler varie : ne le déduisez pas du nom de région. Réinitialisez le mot de passe de base de données dans le tableau de bord avant toute utilisation en production, puis remplacez les espaces réservés et encodez les caractères réservés dans l’URI. Garder ces secrets côté serveur ; ne jamais utiliser une variable `NEXT_PUBLIC_*`. Le mot de passe de base de données doit être conservé dans un gestionnaire de secrets ou les variables d’environnement de l’hébergeur, pas dans le dépôt ni dans le chat.

Migrations versionnées :

- `20261215100000_phase1_contacts`
- `20261215120000_phase2_domains`
- `20261215140000_phase3_templates`
- `20261215150000_supabase_rls` (RLS Supabase, SQL brut)
- `20261215160000_phase4_campaigns` (campagnes, destinataires, jobs, événements et plafonds de débit ; appliquée en production le 15 décembre 2026, enregistrée dans Supabase et `_prisma_migrations`)

Vérifications :

```bash
ESLINT_USE_FLAT_CONFIG=false npm run lint -- --dir src --dir tests --no-cache
npm run typecheck
npm test
npx prisma validate
```

Le lint utilise la configuration `.eslintrc.json` existante avec le mode de compatibilité ESLint 9. Le script `npm run build` applique les migrations avant le build local ou de production, et saute les migrations en environnement Vercel Preview. Un build de production exige `DATABASE_URL` et `DIRECT_URL`; configurez ces deux secrets côté production. Les previews ne reçoivent pas les credentials de base de données production.

Les tests couvrent le parseur d’import, les fichiers XLSX / CSV, la normalisation des domaines, les enregistrements DNS, les règles de warm-up, les en-têtes one-click, la validation/rendu des campagnes, les signatures de suivi et de webhook, et les gates SMTP. Les tests DNS sont unitaires ; la propagation DNS réelle, QStash, les identifiants SMTP, le webhook du prestataire et tout envoi de confirmation/campagne doivent être vérifiés par l’opérateur après configuration. Aucun message réel n’est envoyé par la suite de tests.

## Déployer sur Vercel

1. Le projet Vercel `assurialis-mail` existe déjà et sert la version Phases 1 à 3 à `https://assurialis-mail.vercel.app`. Pour déployer Phase 4, relier la source à ce projet et vérifier le contenu de la release avant `vercel --prod`. Sans Git, utiliser une archive source à jour et le Vercel CLI (`vercel login`, puis `vercel link` vers le projet existant) ; ne pas remplacer la racine du projet par `src`.
2. Utiliser la région `cdg1` (Paris, proche de la France et de la Tunisie).
3. Pour Vercel, configurer `DATABASE_URL` avec le Transaction pooler (port 6543, `pgbouncer=true&connection_limit=1`) et `DIRECT_URL` avec le Session pooler (port 5432) pour les migrations. Pour ce projet, l’hôte pooler confirmé est `aws-0-eu-central-1.pooler.supabase.com` et le nom pooler `postgres.pqsenzjisheljfgfyozu` ; ne pas utiliser l’hôte direct IPv6 dans Vercel. Réinitialiser le mot de passe DB avant la mise en production et mettre à jour les deux variables ; ajouter aussi les autres variables d’environnement requises.
4. Configurer `APP_URL` sur l’origine HTTPS publique, `MAIL_PROVIDER=smtp`, les identifiants SMTP, `SMTP_FROM_EMAIL`, QStash et `CRON_SECRET`. Pour le traitement des rebonds/plaintes, configurer aussi `MAIL_WEBHOOK_SECRET` et relayer les événements selon le contrat Phase 4.
5. Déployer : le script `build` exécute `prisma migrate deploy`, puis `next build`; `postinstall` exécute `prisma generate`.
6. Sur `/domains`, confirmer un domaine contrôlé, publier les valeurs exactes, attendre leur propagation et obtenir le statut « Vérifié » avant d’ajouter les adresses expéditeur.
7. Tester les e-mails de confirmation uniquement sur des boîtes contrôlées par l’organisation. Confirmer une identité et vérifier que les adresses non confirmées ne sont pas proposées comme expéditeurs.

Ne pas lancer de campagne réelle avant que la migration Phase 4 soit appliquée, le SMTP générique et QStash soient configurés, que le domaine et l’identité expéditeur soient vérifiés avec SMTP, et que l’opérateur ait contrôlé l’audience/le contenu. Le gate serveur refuse le lancement si ces conditions ne sont pas satisfaites. Le webhook de rebond/plainte est fortement recommandé ; aucun fournisseur SMTP ni expéditeur n’est actuellement configuré/testé.

## Phases livrées (Phases 1 à 7)

- **Phase 1 :** contacts, tags, listes, segments et import sécurisé CSV/XLSX.
- **Phase 2 :** domaines vérifiés (SPF/DKIM/DMARC) et identités expéditeurs.
- **Phase 3 :** éditeur de modèles e-mail et prévisualisation mobile/bureau.
- **Phase 4 :** campagnes, file de jobs QStash, suivi ouvertures/clics/désinscriptions et multi-expéditeurs SMTP chiffrés AES-256-GCM (`/settings`).
- **Phase 5 :** tableau de bord analytique approfondi (`/analytics`) et export CSV.
- **Phase 6 :** vérificateur de risque anti-spam FR/EN avec aperçu boîte de réception et vérification DNS/SMTP (`/spam-checker`).
- **Phase 7 :** automatisations e-mail, formulaires de capture RGPD hébergés (`/forms/[slug]`) avec code HTML intégrable, et journal d’activité (`/automations`).

## SMS, provider settings and consent safeguards (December 2026)

The SMS addition uses the existing Next.js/Prisma/Supabase stack and does not replace email sending. It adds SMS campaign drafts, contact-list expansion, E.164 checks, consent checks, GSM-7/Unicode segment estimates, a DB-backed send queue, status callbacks, and global suppression rows. SMS requires `Contact.phone` and all three consent fields (`consentAt`, `consentSource`, `consentTextVersion`). Existing contacts without these values are deliberately skipped; record documented consent before any send. SMS text gets a STOP SMS footer automatically. Never send to people who have not consented.

### Migration and Vercel setup

1. Back up the database. Deploy the new additive Prisma migration using the same `DIRECT_URL` as other migrations: `npx prisma migrate deploy`.
2. Set `SMS_PROVIDER` (`twilio`, `vonage`, or `generic`) and its corresponding server-only credentials in Vercel: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`; `VONAGE_API_KEY`, `VONAGE_API_SECRET`; or `SMS_GATEWAY_URL`, `SMS_GATEWAY_TOKEN`. Set a random `SMS_WEBHOOK_SECRET` (32+ characters). Do not use `NEXT_PUBLIC_` variables.
3. Register `/api/webhooks/sms` with the selected carrier. The custom gateway must provide `x-sms-signature`, HMAC-SHA256 of the exact raw request body using `SMS_WEBHOOK_SECRET`. Verify the selected carrier's signature mechanism before connecting it; carrier-specific signing is not assumed by this generic signed webhook. Do not expose the webhook secret.
4. Vercel Cron invokes `/api/cron/sms-send` every 15 minutes (cadence matches the platform's 15-minute scheduling jitter). It is protected by `Authorization: Bearer ${CRON_SECRET}`. Sends are batched (20 per campaign per invocation); retry failures up to four attempts. Review SMS provider throughput and consent before production use.
5. Set `phone` in E.164 format and collect consent time, source and text-version through an appropriate consent process. `/sms` lets an authenticated operator create drafts; status and delivery counts are displayed there.

`/api/settings/providers` supports authenticated configuration metadata and encrypted credential storage. The existing SMTP account settings and email campaign routes remain the current email sending path. Provider credentials stored in that registry are not yet wired as dynamic transport credentials: use existing SMTP configuration for email, and the environment variables above for SMS. Never treat a provider as configured until its connection is verified. Provider prices and limits are intentionally operator-entered. SMS sender fields and quota policy helpers are groundwork; the existing SMTP worker has not been switched to a new round-robin scheduler, and DNS authentication is still validated through the current Domains workflow.

Tests: `npm test -- tests/sms.test.ts tests/sender-quota.test.ts`; `npm run typecheck`; `npx prisma validate`; then test SMS only with owned/opted-in numbers and provider sandbox credentials. Do not test against purchased or scraped lists. The test suite makes no real send requests.
