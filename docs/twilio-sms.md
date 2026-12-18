# Twilio SMS setup (Assurialis Mail)

This guide connects Assurialis Mail to a Twilio account. Twilio provides the SMS network; Assurialis Mail does not create a free Twilio account, provide free SMS credit, or promise free/unlimited sending. A Twilio trial may be available when you register, but trial credit, verification rules, destinations, sender requirements, and prices vary by country and can change. Check the current terms and rates in the Twilio Console before sending. No price or provider limit is hard-coded in this app.

## 1. Create a Twilio account and sender

1. Register or sign in at [Twilio Console](https://console.twilio.com/).
2. Start a trial if Twilio offers one for your account and country. Complete any required account verification.
3. In Twilio, obtain an SMS-capable phone number or other sender approved for your destination. Trial accounts can be restricted to verified recipient numbers; confirm the current restriction in the Console.
4. Copy the Account SID and Auth Token from the account credentials screen. Keep the Auth Token private; do not paste it into chat, source code, or a public document.

## 2. Connect Twilio inside Assurialis Mail

1. Sign in to Assurialis Mail and open **SMS**.
2. In **Connecter Twilio**, enter the Account SID and Auth Token, then choose **Enregistrer Twilio**.
3. The form sends credentials only to the authenticated server endpoint. The server encrypts them at rest using the app's `AUTH_SECRET`; the credentials are not returned to the browser. Keep `AUTH_SECRET` stable and configured in the production environment. Rotating it without a re-encryption plan makes stored provider credentials unreadable.
4. The page should report **Twilio configuré**. If it does not, check the server's deployment logs for the provider configuration error; never expose the token in logs.

The app's internal campaign API is not a Twilio API key and is not open to anonymous callers. `GET/POST /api/sms/campaigns` requires an authenticated Assurialis session. The worker uses the saved default SMS provider configuration server-side.

## 3. Configure inbound STOP handling in Twilio

1. Copy the **Webhook de statut / STOP** URL shown in the SMS page; it should be `https://<your-production-domain>/api/webhooks/sms`.
2. In the Twilio Console, set the incoming-message webhook for the SMS-capable sender or Messaging Service to that exact URL, using **HTTP POST**.
3. Outgoing delivery-status callbacks are attached by the app to each Twilio send using `APP_URL`. Ensure `APP_URL` is the exact public HTTPS origin used for the webhook, with no extra path.
4. Twilio signs its requests. The app validates `X-Twilio-Signature` using the stored Auth Token; unsigned or invalid requests are rejected. STOP messages are added to the shared SMS suppression list and activity log.
5. Verify Twilio's opt-out/STOP settings for the sender and region as well. Test with a number you control before any campaign.

## France-specific configuration

There is no separate France region selector in Assurialis Mail. Twilio routes based on the destination number; save French recipients in E.164 format (for example, `+33612345678`). Before sending to French mobile networks:

- Use a brand-specific alphanumeric Sender ID for A2P traffic. Avoid numeric/mobile senders and generic names. Twilio's France guidance says special characters in alphanumeric IDs are strictly forbidden; some sensitive IDs may require a Letter of Authorization.
- Follow Twilio's current France rules for marketing: 08:00–21:30 French local time, Monday through Saturday. Sunday and public-holiday marketing traffic can be filtered or blocked. Transactional messages are treated differently; verify your use case with Twilio.
- French marketing campaigns must offer an opt-out in the recipient's local language. Twilio lists a web opt-out link as acceptable and prohibits using a mobile phone number as the opt-out mechanism. Make sure the opt-out mechanism you include actually records the request and suppresses the number.
- The current campaign composer appends `STOP SMS` generically and the inbound STOP webhook only works when Twilio can deliver a reply to the configured sender. This is not a complete France-specific opt-out-link flow. Do not use the current automatic suffix as proof of French compliance; configure and test a compliant opt-out method with Twilio before marketing sends to France.

Consult [Twilio's France SMS guidelines](https://www.twilio.com/en-us/guidelines/fr/sms) before launch; carrier rules may change.

## 4. Add numbers and prepare recipients

1. Open **Contacts**, create or edit a contact, and enter its mobile number in international E.164 form, for example `+21612345678` (plus sign, country code, and digits only).
2. Put the contact into the intended contact list. Lists remain the easiest way to manage a reusable SMS audience.
3. On the contact record, fill out the consent source and date and the **Version du texte de consentement SMS**. Keep evidence that the person explicitly opted in to SMS. A contact without consent evidence, a valid phone number, or one already suppressed cannot receive a campaign.
4. In **SMS**, choose either **Toute une liste** or **Contacts choisis**. The contact picker shows whether a selected record appears ready for SMS; the server independently checks consent, phone validity, and suppressions before queueing.
5. The message appends `STOP SMS` if it is not already present. The segment estimate is only an estimate; Twilio's final encoding and segment billing can differ.

The campaign endpoint accepts either a `listId` or a set of `contactIds` (not both):

```json
{
  "name": "Rappel de renouvellement",
  "message": "Bonjour {prenom}, votre échéance approche.",
  "senderId": "+21612345678",
  "listId": "<contact-list-id>"
}
```

Or replace `listId` with `contactIds: ["<contact-id>"]` to target selected contacts. The placeholders above are documentation examples, not IDs to copy. This endpoint requires an authenticated session and validates consent on the server.

## 5. Safe test checklist

- Save the Twilio credentials in the SMS page; confirm only the configured status is shown (the secret must never be displayed again).
- Use a small audience of contacts whose numbers you control and whose SMS consent has been recorded.
- Verify one accepted message in Twilio and in the campaign list; check a delivered callback updates its status.
- Reply `STOP` from a test phone and confirm the phone is suppressed. Confirm future campaigns exclude it.
- Confirm invalid signatures receive HTTP 401 and are not processed.
- Review Twilio's current regional sender registration, trial-account, and pricing requirements before expanding to real recipients.

## Provider/account limits

All trial credits, per-country price, throughput, sender-ID support, number registration, and destination limits are determined by Twilio and are not represented as fixed values by Assurialis Mail. Ask Twilio or inspect the Console for current details. The app's provider settings model can store operator-entered limits/costs, but they should only reflect values verified for the account and route actually in use.
