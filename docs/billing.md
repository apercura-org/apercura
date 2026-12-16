# Paid services

A practice in France can pay for the services that cost the platform something at each use: the
phone assistant (minutes) and the text messages. `FEATURE_BILLING` turns this on; it is off by
default, and an instance that leaves it off bills nobody and holds nothing back.

## What is never sold

Nothing that is free becomes paid with this module. The public pages, their verification, the
search, the directory, online booking (without any commission), the emails, the agenda, the team and
the export and deletion of one's data stay free, with or without a subscription.

No page, no place in the results, no ranking, no advertising and no visibility is sold. The search
and the public pages do not read the schema `billing`: nothing in them knows who pays. A change that
would make them read it goes against the project, and is to be refused in review.

`packages/core/src/billing` lists the only things that can be billed. A service may join the list
when each use of it costs the platform money, and for no other reason.

## How it works

- The card, the billing address and the invoices are on Stripe's pages: Checkout to subscribe, the
  customer portal for the rest. The site loads no script from Stripe and shows no card field. A
  button asks the server for the address of a page, then the browser goes there.
- `apps/web/src/server/billing/stripe.ts` calls Stripe's API with `fetch`, under a pinned version,
  with a time limit, and checks every answer.
- What a practice is subscribed to is always read from Stripe (`sync.ts`), never from what an event
  says: the order in which events arrive, or the loss of one, changes nothing.
- The page is `/pro/facturation`, for the owner of the practice alone (permission `billing`).
- Only a practice whose verified page is in France can subscribe. The page exists under France's
  addresses (`/fr`, `/fr-en`…) only.
- A health centre or a group practice cannot subscribe yet, so the paid services are refused on the
  [agendas it runs](structures.md#what-goes-with-the-agenda).

### For the modules that sell a service

Two functions, a third to give a use back, and nothing else of `server/billing`:

```ts
import { hasEntitlement } from "~/server/billing/entitlements";
import { recordUsage } from "~/server/billing/usage";

// Before starting: is there a subscription, and room under the cap?
if (!(await hasEntitlement(db, organizationId, "sms"))) return;

// In a transaction, before the unit is used. It has the last word.
const outcome = await db.transaction((tx) =>
	recordUsage(tx, { organizationId, kind: "sms", quantity: 2, idempotencyKey: `sms:${id}` }),
);
if (!outcome.recorded) return; // "not_entitled" or "cap_reached": do not send.
```

- Record a unit **before** it is used: a minute before it starts, a message before it leaves. That is
  how the cap holds when two calls run at once.
- The transaction must commit on a refusal too: the notice that the cap was reached is in it.
- The key names what was used, never a person, a number or a text. The same key counts once.
- A unit recorded is billed, even if the service then fails, unless it is given back (below). Record
  as late as possible.
- A use that certainly did not happen can be given back with `releaseUsage`, under the same key, as
  long as Stripe was never told of it. A module that may need to passes `heldUntilMs` to
  `recordUsage`: the job does not report the unit before that. The reminders by text message hold
  each one 10 minutes (`SMS_LIMITS.billingHoldMs`), five times as long as a message may take to
  leave; one to be tried again later is given back in between ([sms.md](sms.md#billing)).
- The phone assistant gives nothing back: the first minute is recorded in the transaction that
  creates the call, the next ones at each turn, the last ones at its end, one key for each minute
  ([voice-assistant.md](voice-assistant.md#billing)).
- With `FEATURE_BILLING` off, the first answers `true`, and the second records nothing.

## The spending cap

The owner sets the most the usage may cost over a billing period, from 0 to 10,000 euros, without
the fixed part of the subscription. Each unit is weighed against it under a lock, at Stripe's
prices, before it is used. At the cap the service stops until the next period or a higher cap, and
the owners are told by email, and by a notification where `FEATURE_NOTIFICATIONS` is on. Units
included in the plan go on. Without a cap, nothing stops the usage.

The cap is on the basis of the prices: if they exclude VAT, so does the cap.

## Setting it up in Stripe

Do all of it in a test environment first (`sk_test_…`), then again in the live one.

1. **Meters** (Billing, Meters): one for each service sold. Event name `apercura_voice_minute` or
   `apercura_sms` (or others, given in `STRIPE_METER_VOICE_MINUTE` and `STRIPE_METER_SMS`),
   aggregation _sum_, customer key `stripe_customer_id`, value key `value`.
2. **Products and prices**: in euros, recurring. A plan is at most one fixed price and one metered
   price for each kind of usage, all with the same interval. The name of the fixed price's product is
   the plan's name on the page. Steps (graduated or volume) are supported, packages
   (`transform_quantity`) are not. Set the tax behaviour of each price: the page says whether VAT is
   included only when Stripe knows.
3. **Customer portal**: allow the change of the payment method, the invoices and the cancellation.
   Allow a change of plan only between plans of `BILLING_PLANS`.
4. **Subscriptions**: limit customers to one subscription (Checkout settings). The app already
   refuses a second one; this closes the case of two pages paid at the same second.
5. **Invoices**: set the time before a renewal invoice is finalized to 72 hours, so that the usage
   of the last minutes of a period is in it. The job sends the usage every few minutes; past that
   time, Stripe bills it in no invoice.
6. **Webhook**: address `https://<your host>/api/billing/webhook`, API version `2026-11-18.endive`,
   events `checkout.session.completed`, `customer.subscription.created`, `.updated`, `.deleted`,
   `.paused` and `.resumed`. Its secret goes to `STRIPE_WEBHOOK_SECRET`.
7. **Key**: a restricted key is enough, with _write_ on Customers, Subscriptions, Checkout Sessions,
   Customer portal and Meter events, and _read_ on Prices, Products and Meters.

Stripe's documentation now sends new usage-based integrations to another of its products and keeps
Billing Meters for existing ones. Check that your account can create meters before anything else.

## Configuration

| Variable                    | Default                 | Role                                                                   |
| --------------------------- | ----------------------- | ---------------------------------------------------------------------- |
| `FEATURE_BILLING`           | `false`                 | Turns the module on. The next three are then required.                 |
| `STRIPE_SECRET_KEY`         |                         | Secret or restricted key.                                              |
| `STRIPE_WEBHOOK_SECRET`     |                         | Signing secret of the webhook (`whsec_…`).                             |
| `BILLING_PLANS`             |                         | What can be subscribed to, see below.                                  |
| `STRIPE_METER_VOICE_MINUTE` | `apercura_voice_minute` | Event name of the meter of the phone assistant's minutes.              |
| `STRIPE_METER_SMS`          | `apercura_sms`          | Event name of the meter of the text messages.                          |
| `STRIPE_AUTOMATIC_TAX`      | `false`                 | `true` lets Stripe Tax work out the VAT at checkout (set it up first). |

The app and the scheduler both need them.

`BILLING_PLANS` names the prices and what they open, never an amount. Plans are separated by commas:

```text
key:price_fixed+price_metered:feature+feature
```

For example `messages:price_1A+price_1B:sms,complete:price_2A+price_2B+price_2C:phone_assistant+sms`.
The features are `phone_assistant` and `sms`. A plan that should no longer be sold but still has
subscribers ends with `:closed`; removing it instead would cut their service while Stripe goes on
billing them. The app refuses to start on a plan it cannot read.

The page prints the amounts it reads from Stripe, kept an hour in memory. If Stripe does not answer
and nothing was read yet, the page says so and sells nothing.

## What the job does

`jobs:tick billing`, part of the default tick:

- handles the events that could not be handled when they arrived, with growing waits up to 6 hours;
- sends the usage to Stripe's meters. Each unit has an identifier that Stripe counts once within 24
  hours. A request left without an answer is sent again for 23 hours, then given up: a unit can be
  lost to the platform, never billed twice. A refusal is tried again for 35 days, Stripe's own limit.
  Units given up are counted in an error line of the log;
- reads again the subscriptions whose period ended more than an hour ago without news;
- emails the owners whose cap was reached;
- ends the subscriptions of closed practices (below);
- deletes the events after 30 days and the usage after 13 months.

The last two run with `FEATURE_BILLING` off too. Keep `STRIPE_SECRET_KEY` set after turning the
feature off, for as long as a practice may have a subscription.

Turning the feature off does not end the subscriptions: cancel them in Stripe first.

## When a practice ends

A subscription ends when its practice closes, when its page leaves the directory, when the page goes
to its rightful owner after a contest, and when the owner leaves and hands the practice over to a
member. In the last two cases the next owner sees neither the card nor the invoices of the former
one, and subscribes in their own name.

The link is cut in the same transaction; the job then expires the checkout pages left open, sends
the usage that remains (it waits 6 hours at most) and cancels the subscription at once, with a last
invoice for the usage. The fixed part already paid is not refunded by the app. It tries again
until Stripe confirms, and looks once more a day later, in case a checkout page was being paid for.
The rows are then deleted. The customer stays in Stripe with its invoices, which the law requires the
publisher to keep.

A payment that fails does not stop the service while Stripe tries again (`past_due`). It stops when
Stripe gives up, according to the account's settings.

## Data

Schema `billing` (`packages/db/src/schema/billing.ts`, migration `0080_billing`), open to the app's
role alone: the customers (organization, Stripe's id, cap), their subscriptions, the events received
(id, type, customer) and the usage (kind, quantity, time, key). No card, no address, no invoice and
no patient data. Stripe receives the identifier of the organization, then what the buyer types on its
pages, and quantities. The usage of a practice never says who called or was written to.

An account's export holds the cap, the subscriptions and the usage by month of the practices it owns.

## Tests

No test calls Stripe. `apps/web/src/test/fake-stripe.ts` answers in its place: in memory for the unit
and integration tests, on a local port for `apps/web/e2e/billing.spec.ts`, whose server reads its
address from `STRIPE_TEST_URL`. The app refuses that variable with a live key, or for an address
that is not on the same machine.

## Before turning it on

The publisher of the instance must:

- confirm what the privacy notice and the terms say of Stripe and of the paid options while this is on
  (`LegalModules.privacy.billing`, `terms.account.paid`), and what the
  [records of processing](legal/records-of-processing.md) (C-4k) leave open: the legal bases, the
  transfers outside the EEA and how long Stripe keeps what it holds;
- publish terms of sale (prices, renewal, cancellation, invoicing) and link them in Stripe's
  Checkout settings;
- settle the VAT with their accountant, and fill in what French invoices must show in Stripe's
  invoice settings.
