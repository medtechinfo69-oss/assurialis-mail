# SMS.to SMS et Brevo Email

Les campagnes SMS utilisent SMS.to et les e-mails transactionnels utilisent Brevo. La clé SMS.to est enregistrée chiffrée côté serveur et n'est jamais renvoyée au navigateur.

## Configurer SMS.to

1. Dans le tableau de bord SMS.to, créez ou copiez une clé API depuis la section API Clients.
2. Dans **Campagnes SMS** (ou Réglages), collez la clé API et enregistrez. Ne la placez pas dans le dépôt, dans une URL ou dans un message de support.
3. Vérifiez le solde, les tarifs et les pays autorisés dans votre compte SMS.to. Utilisez le Sender ID alphanumérique approuvé dans SMS.to (lettres, chiffres et espaces uniquement; l'application limite à 11 caractères). Un signe `+` initial est retiré automatiquement; les autres signes ne sont pas acceptés. Les destinataires, eux, doivent être au format international E.164 (`+216…`) et avoir donné leur consentement.
4. Pour un essai, choisissez d'abord un numéro contrôlé et autorisé, un message court et non sensible. L'acceptation par l'API ne garantit pas la réception par l'appareil; contrôlez le suivi et les coûts depuis SMS.to.

## Intégration technique

L'application envoie une requête JSON `POST https://api.sms.to/sms/send` avec `Authorization: Bearer <clé>`, `Content-Type: application/json` et le corps `sender_id`, `to`, `message`. L'API doit renvoyer une réponse de succès avec un identifiant de message; les rejets sont remontés dans l'interface et classés selon le code/réponse retourné.

Les campagnes préservent le consentement explicite, le contrôle des numéros, la suppression STOP et le traitement en file. Le statut `SENT` signifie que l'API a accepté la demande, pas que le SMS est livré. Les accusés de réception ne sont pas automatiquement garantis par cette intégration. Configurez séparément un callback SMS.to avant de considérer les statuts `DELIVERED` comme vérifiés.

## E-mail Brevo

L'intégration e-mail Brevo et ses paramètres sont décrits dans la configuration e-mail de l'application. Les clés API restent chiffrées côté serveur.
