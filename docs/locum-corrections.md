# Corrections of replacement statements

Two things the [statements](./locum.md#statements) of a replacement could not do: settle the days
worked before a cancellation, and lower or cancel an amount already billed.

- **Off by default**: `FEATURE_LOCUM_CORRECTIONS=true` turns it on, nothing without `FEATURE_LOCUM`
  ([configuration](./configuration.md)). Off, a cancelled replacement accepts no new statement, a new
  fee note names the one it cancels and replaces, and the procedures and the export below answer
  `NOT_FOUND`. The statements, notes and credit notes made while it was on stay readable; with the
  agreed days, they stay in the account export and go with the replacement.
- **Tables**: `locum.worked_day_lists` and `locum.worked_days`
  (`packages/db/src/schema/locum-worked-days.ts`), two columns in `locum.statement_days` and
  `locum.fee_notes`, all in the migration `0076_statement_corrections`.

## A replacement cancelled after it began

- **The days.** One side lists what was worked of each planned day, up to the day of the
  cancellation, that day included. The other confirms, or sends its own list instead. An empty list
  is an answer too: nothing was worked. A full day may have been worked for one half; a day that was
  not planned is refused.
- **Who.** The locum, and in the practice whoever may engage it (owner, practitioner). A list waits
  for the other side: nobody confirms their own. Confirming names the list that was read, so a list
  sent meanwhile is never confirmed by mistake.
- **Once agreed**, the list takes the place of the planned days everywhere something is settled: the
  periods and the days of a statement, the guaranteed daily minimum of a half day, the yearly
  summary and the exports. The page of the contract shows it beside the contract, which stays as
  signed. A list of favourites gives the last day worked together.
- **Statements already there.** One that nobody accepted yet keeps what it says of the days that were
  worked and becomes a draft again, for its writer to check and send. An accepted one is final: a
  list cannot leave out nor change a day it settles.
- **A mistake in an agreed list** is another list, confirmed in turn. The statement follows with a
  correction.
- **Nothing changes** for a replacement cancelled before its first day, for the access to the agenda
  nor for the handover notes: they end with the cancellation, whatever was worked. Alerts about the
  days go by the first day of the replacement alone.
- One function says which days count: `settledDays` in `apps/web/src/server/locum/engagement-days.ts`.

## A note already issued

An issued fee note is never changed nor deleted. Once both sides have accepted a correction:

1. **Nothing to do** when the side that issued the note is still owed the same amount: the note
   stands. The page says so.
2. **A credit note** otherwise, issued by that side. It cancels the note in full, names it by its
   number and date, and takes the next number of the same series. It says why: the corrected
   statement, and the day both sides accepted it.
3. **A new note** follows when something is still owed. It cannot come before the credit note. If
   the correction turns the debt round, the other side issues its own.

Nothing is issued by itself: the side that is owed decides, after being told to check the form with
its accountant.

- **One table.** A credit note is a row of `locum.fee_notes` with `credits_id`. The unique index on
  the issuer and the number therefore covers both, the counter is the same column read under the same
  row lock, and the app's role can neither update nor delete either. A note is cancelled once (unique
  index), on its own statement (composite foreign key).
- **One amount.** Neither document stores it: it is what the frozen statement says is due. So notes
  less credit notes are always what the last accepted statement says, once the steps above are done.
  `packages/core/src/locum/billing.ts` decides the next step and is tested on random corrections.
- **A note issued before this was on** may name the one it replaces at once. It counts for the
  difference in the sums.
- **The year** adds a list of the notes and credit notes by the day they were issued, with the net
  sum billed by each side, and its CSV (`/api/pro/locum/billing-export?year=`). A credit note counts
  in the year it was issued, a statement in the year it was first accepted: the two totals may
  differ from one year to the next.
- **The PDF** of a credit note is `/api/pro/locum/credit-notes/<statement>`, named by the statement
  of the note it cancels.

## Notifications

In the topic `locum`, by the first day of the replacement alone, without an amount nor a reason:

| Kind                         | To                                                                      |
| ---------------------------- | ----------------------------------------------------------------------- |
| `locum_statement_corrected`  | the side that answers a corrected statement, in place of `…_sent`       |
| `locum_credit_note_issued`   | the side that was billed                                                |
| `locum_worked_days_proposed` | the side that confirms the list; in a practice, those who may engage it |
| `locum_worked_days_agreed`   | the side that sent the list                                             |

## The rules and their sources

Read on the tax authority's site (BOFiP) on 16 December 2026, both documents in force:

- A document that changes an invoice and refers to it specifically and without ambiguity is treated
  as an invoice, with the mandatory mentions
  ([BOI-TVA-DECLA-30-20-20-20](https://bofip.impots.gouv.fr/bofip/142-PGP.html), § 180).
- When an invoiced transaction is cancelled or reduced, the issuer sends either a new invoice that
  cancels and replaces the former one, or a credit note (same document, § 210). Apercura does the
  first without this feature and the second with it.
- The corrective document refers to the number and the date of the invoice it corrects, and carries
  the other mentions, save those of 2° and 12° of I of article 242 nonies A of annex II to the CGI
  (same document, § 220).
- Numbers are unique and follow a chronological and continuous sequence
  ([BOI-TVA-DECLA-30-20-20-10](https://bofip.impots.gouv.fr/bofip/140-PGP.html), § 70); separate
  series are possible when the business justifies them (§ 80 and 90).

**Not confirmed, so not asserted to the user:**

- whether these rules, written for VAT invoices, bind the fee note of a replacement exempt from VAT;
- whether a credit note has to share the series of the invoices. One series is what this feature
  does: it has no gap either way.

The page therefore says, before a credit note is issued, that Apercura cannot tell which form
applies and that it is to be checked with an accountant.

## Not there

- A credit note for part of a note: the whole is cancelled, then billed again.
- A correction once the other side has left: nobody could accept it. A credit note that an accepted
  correction already calls for can still be issued.
