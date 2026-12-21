# Configurer Vonage SMS et Brevo Email

Assurialis Mail utilise Vonage pour les SMS et Brevo Transactional Email pour les e-mails. Les clés sont enregistrées côté serveur chiffrées; les APIs de réglages n'en renvoient jamais la valeur au navigateur.

## Vonage SMS

1. Créez/connectez-vous à un compte Vonage et ouvrez le tableau de bord API. Créez une application/clé SMS et copiez **API Key** et **API Secret**.
2. Dans **Campagnes SMS**, renseignez ces deux valeurs et enregistrez. Elles restent vides dans le formulaire ensuite; une nouvelle saisie remplace les clés enregistrées.
3. Dans Vonage, confirmez le solde/les crédits disponibles et les règles d'essai du compte. Les comptes d'essai peuvent n'autoriser que des destinataires vérifiés, restreindre les pays ou afficher un crédit limité. Il n'est pas possible de garantir 10 SMS gratuits ou délivrés: vérifiez d'abord le tableau de bord et le tarif du pays destinataire.
4. Configurez un numéro ou Sender ID autorisé pour le pays destinataire; les règles d'enregistrement et l'assistance des Sender ID varient selon le pays. Utilisez les numéros internationaux au format E.164 (`+216…`). Le champ du formulaire accepte aussi un Sender ID alphanumérique lorsque Vonage et le pays l'autorisent.
5. Sélectionnez une audience dont chaque contact porte un téléphone et les éléments de preuve du consentement SMS. La création envoie le premier lot immédiatement; d'autres messages peuvent rester en file. Les désinscriptions STOP sont conservées dans les suppressions.

### Essai prudent de 10 SMS

Après avoir confirmé que votre compte dispose d'au moins 10 unités SMS/crédits vers le pays voulu et que les destinataires sont autorisés, créez une liste de test de dix numéros que vous contrôlez, obtenez leur consentement documenté, puis envoyez un message court et non sensible. Un SMS multi-segment consomme plusieurs unités. Commencez par un destinataire si les crédits ou restrictions sont incertains, examinez l'état et les coûts dans Vonage, puis augmentez jusqu'à dix. Une réponse API acceptée ne garantit pas la livraison; le suivi des statuts nécessite la configuration webhook appropriée dans Vonage.

## Brevo Email

1. Dans Brevo, générez une clé API v3 avec droits d'envoi transactionnel et validez l'adresse expéditeur (et le domaine, idéalement avec SPF/DKIM).
2. Dans **Paramètres → comptes d'envoi**, choisissez **Brevo Transactional Email API**. Le nom d'utilisateur reste `api`; collez la clé API dans le champ du mot de passe, saisissez un expéditeur validé et enregistrez/activez.
3. La vérification de la clé appelle l'API compte Brevo. Le bouton de test envoie réellement un e-mail à l'adresse choisie; il ne s'agit pas d'une simple vérification de connexion.
4. Les plafonds et règles de l'offre gratuite/du compte sont fixés par Brevo et peuvent changer. Consultez votre tableau de bord pour connaître le quota courant et les exigences d'expéditeur.

## Variables et diagnostic

- Gardez les clés dans les formulaires protégés; ne les placez jamais dans le code client, une URL, un dépôt ou un journal.
- Les accusés de réception sortants sont joints à chaque SMS Vonage à l'aide de `APP_URL` public et d'un jeton dérivé de l'API Secret Vonage enregistré; aucune URL de statut séparée n'est à configurer dans Vonage. Vérifiez que `APP_URL` est l'origine HTTPS publique correcte. L'endpoint reçoit les accusés Vonage en GET ou POST. `SMS_WEBHOOK_SECRET` reste l'option HMAC pour les callbacks POST d'un fournisseur générique. Les webhooks entrants STOP/réponses sont distincts des accusés sortants.
- Les SMS ne sont envoyés qu'aux contacts consentants avec numéro et justificatifs. Respectez les règles locales, les heures d'envoi et les désinscriptions.
- Aucun test d'envoi externe n'est effectué par la procédure d'installation. Validez avec un petit essai autorisé; aucun résultat de livraison n'est garanti par l'application.
