# Reminders by text message

One text message before an appointment, for patients who ask for it, in practices that offer it. Off
by default (`FEATURE_SMS`), and nothing without online booking (`FEATURE_BOOKING`) nor without a
provider. The e-mails of an appointment do not change.

Three choices come before a message leaves:

1. **The server** has a provider (below) and `FEATURE_SMS=true`, for the app and the scheduler.
2. **The practice** turns the reminders on in its agenda settings: 24 or 48 hours before, and how
   many message parts a month at most. Only its owner can, for every place of the practice.
3. **The patient** ticks a box while booking. It is never ticked in advance, and shows only when the
   practice offers reminders and the number is a French mobile one (mainland or overseas). The link
   of the appointment withdraws it until the message has left.

## What the message says

The date, the time, the practice's name and the link of the appointment, in the language the patient
booked in, and that it is held by video when it is. Never the reason, the specialty nor the patient's name: a text message shows on a locked
screen and stays in the operators' records. The practice's name is the one of its account: the
agenda settings show the message as a patient receives it, so that a practice whose name says too
much can see it.

The text uses the 7-bit alphabet of GSM where it can (typographic signs become plain ones, letters
the alphabet lacks lose their accent). It then fits in one part of 160 characters with a short
practice name, in two with a long one (cut at 40 characters). A name in another script sends it in
UCS-2, 70 characters a part. Operators bill by part, and the caps count by part.

## When it leaves

`jobs:tick sms` (every 5 minutes with the rest) sends what is due:

- At the appointment's own time of day, one or two days before, on the practice's clock. Nothing
  leaves from 20:00 to 8:00 there: a message that would is moved earlier, to 19:30 the evening
  before. If the jobs were stopped at that time, it waits for 8:00.
- Not for an appointment booked after that time, nor less than three hours before it starts.
- Once at most per appointment, even when it is moved after the message has left. When it is moved
  before, the message follows the new date.
- Never for an appointment that is not confirmed any more: its state, the patient's consent and the
  practice's choice are read again just before the request. A message already handed to the provider
  cannot be called back.
- A message the provider certainly did not take (no connection, `401`, `402`, `403`, `404`, `429` or
  `503`) is tried again, after the same delays as the e-mails. One that may have left (no answer in
  15 seconds, a cut connection, another `5xx`, a worker stopped in between) is not: a patient gets
  no reminder rather than two.

## The caps

`SMS_MONTHLY_CAP` (500 by default) is the number of message parts each practice may send in a month
(UTC); a practice can choose less in its settings. The parts of a message are counted before it
leaves, and stay counted when nobody knows whether it did. Once the cap is reached, the other
reminders of the month are skipped, and the settings say how many. The settings also show the
messages sent, the parts counted and the messages the provider reported as not delivered.

## A gateway of your own

For a modem, or for any provider behind a small adapter:

```sh
FEATURE_SMS=true
SMS_PROVIDER=gateway
SMS_GATEWAY_URL=https://sms.example.org/messages
SMS_GATEWAY_SECRET=... # openssl rand -hex 32
```

The address must be `https://` in production; `SMS_GATEWAY_ALLOW_INSECURE=true` accepts `http://`
for a gateway on the server's own network.

**Sending.** The server posts JSON:

```http
POST /messages
Content-Type: application/json
X-Apercura-Timestamp: 1797500000
X-Apercura-Signature: <signature>

{"to":"+33612345678","text":"Rappel : RDV …","reference":"0b9a1c5e-…"}
```

The signature is the HMAC-SHA256, in lowercase hexadecimal, of `{timestamp}.{body}` with
`SMS_GATEWAY_SECRET`; the timestamp is in seconds. Check both, and refuse a timestamp more than five
minutes away. Answer `2xx` once the message is taken, with `{"id":"…"}` if it has a number of its
own. Any other answer means that it was not, and the list above says which ones are tried again. Use
`reference` to refuse a message you have already taken. Redirects are not followed.

**Reporting a delivery** (optional). Post to `APP_URL/api/sms/report`, with the same two headers,
computed with the same secret over your own body:

```json
{ "reference": "0b9a1c5e-…", "status": "delivered" }
```

`status` is `delivered` or `undelivered`; anything else is accepted and ignored. A wrong or missing
signature, or a timestamp more than five minutes away, answers `401`.

## OVHcloud

[OVHcloud](https://www.ovhcloud.com/fr/sms/) is a French provider with a documented API.

1. Order SMS credits, and have a **sender name** validated: a message with a link cannot go out from
   a short number ([FAQ](https://docs.ovhcloud.com/en/guides/web-cloud/messaging/sms/faq-sms)).
2. Create a **service account**, an OAuth2 client made for servers
   ([guide](https://github.com/ovh/docs/blob/develop/pages/manage_and_operate/api/manage-service-account/guide.en-gb.md)).
   In the [API console](https://eu.api.ovh.com/console/), signed in with your own account:
   - `POST /v1/me/api/oauth2/client` with `callbackUrls` `[]`, `flow` `CLIENT_CREDENTIALS`, and a name
     and a description of your choice. The answer holds `clientId` and `clientSecret`; the secret is
     never shown again.
   - `GET /v1/me/api/oauth2/client/{clientId}`: note `identity`, the account's URN.
   - `GET /v1/sms/{serviceName}`: note `iam.urn`, the URN of the SMS account.
3. Give it **one right**, with `POST /v2/iam/policy`. The only call the server makes is
   `POST /v1/sms/{serviceName}/jobs`, whose IAM action is `sms:apiovh:jobs/create`:

   ```json
   {
     "name": "apercura-sms",
     "description": "Send appointment reminders, nothing else",
     "identities": ["<identity of the service account>"],
     "resources": [{ "urn": "<iam.urn of the SMS account>" }],
     "permissions": { "allow": [{ "action": "sms:apiovh:jobs/create" }] }
   }
   ```

   The credentials do not expire: delete the service account, or its policy, to withdraw them. The
   server exchanges them for a token of about an hour at `https://www.ovh.com/auth/oauth2/token`, which it
   keeps in memory. If no token can be had, the message has not left and is tried again.
4. Set the variables and recreate the app and the scheduler:

   ```sh
   FEATURE_SMS=true
   SMS_PROVIDER=ovhcloud
   SMS_OVH_CLIENT_ID=...
   SMS_OVH_CLIENT_SECRET=...
   SMS_OVH_SERVICE_NAME=sms-xx00000-1
   SMS_OVH_SENDER=...
   SMS_OVH_REPORT_KEY=... # openssl rand -hex 32
   ```

5. For the delivery reports, set the callback address of the SMS user in OVHcloud's customer area to
   `APP_URL/api/sms/report?key=<SMS_OVH_REPORT_KEY>`. The documentation describes no signature for
   these requests: the key in the address is what proves them. Do not log the query string of that
   path in your reverse proxy, and change the key if the address was shown to anyone.
6. Send one message to a phone of yours before any practice turns the reminders on. No message has
   been sent through OVHcloud from this code, and its guides do not say whether a callback address
   may already hold a query string, as the one above does.

The messages go out with `noStopClause`, which OVHcloud documents for messages that are not
commercial. Its guide lists the main codes of the reports, not all: one it does not list counts as
not delivered when the report's own state says failed, and is ignored otherwise.

## What is kept

| Where               | What                                                                       | Until                                                                   |
| ------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `care.sms_settings` | The practice's choice: on or off, delay, cap                               | The practice closes                                                     |
| `care.sms_consents` | That a patient agreed for one appointment, when, and when they withdrew it | The patient data of the appointment is erased, or the practice closes   |
| `care.sms_outbox`   | One line per message: state, parts, dates, the provider's number for it    | The appointment is over and 62 days have passed, or the practice closes |

Neither the number nor the text is written in any of them, nor in a log. The number stays encrypted
with the appointment, and is read when the message leaves; each reading is in the access log, as
for the e-mails (`notify:sms_reminder`). The owner's data export has the practice's choice.

The provider is a processor of personal data: it receives the number, and that the person has an
appointment with the practice at a given time. Before turning the feature on, sign an agreement with
it (GDPR, article 28), and confirm what the privacy notice says of it while the feature is on
(`LegalModules.privacy.sms`, without its name) and the
[records of processing](legal/records-of-processing.md) (P-1d, to confirm).

## Billing

With `FEATURE_BILLING` off, every practice may send reminders and nothing is recorded. With it on
([billing.md](billing.md)), they are a paid service, the feature `sms` of a plan, and
`apps/web/src/server/sms/billing.ts` is the one place where the two meet:

- A practice without a subscription that includes them, or whose spending cap is reached, sends
  nothing. Its agenda settings say so, the box is no longer offered to the patients who book
  meanwhile, and the messages due are skipped for good (`BILLING_REFUSED`). The e-mails still leave.
- The parts of a message are recorded just before the request, after the caps above, in the
  transaction that makes the last checks: the spending cap holds whatever the number of workers. Both
  caps apply, the one in parts a month and the one in euros over a billing period.
- A message that certainly did not leave (refused, or to be tried again) is given back at once, and
  counted anew, at its new size, if it is tried again. One that may have left stays billed, as it
  stays counted: the provider may bill it.
- The organization that holds the appointment when the message leaves is the one that pays. After a
  [hand-over](structures.md#who-can-read-what), a message already sent stays billed to the former one.
- A health centre or a group practice cannot subscribe yet: with billing on, the
  [agendas it runs](structures.md#what-goes-with-the-agenda) send no text message.

## Turning it off

A practice that turns the reminders off sends nothing more, whatever is waiting. `FEATURE_SMS=false`
removes the box, the setting and the report route at once; the jobs still erase what is over.
