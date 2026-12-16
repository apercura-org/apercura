# Replacements between practitioners

A practice that needs a replacement publishes a mission; a practitioner who takes replacements
applies, or is asked directly; once one side has accepted the other, both get an engagement with the
agreed terms. They may sign a [contract](#contracts), then settle the fees with
[statements](#statements). This page describes the model.
What comes next is in the [roadmap](../ROADMAP.md#locum-marketplace). Collaborations and successions
are a module of their own: [openings.md](./openings.md).

- **Off by default**: `FEATURE_LOCUM=true` turns it on ([configuration](./configuration.md)). Off,
  the pages answer 404, the procedures `NOT_FOUND`, and nothing links to them. The cleanup below
  runs either way.
- **France only**, five professions: doctors (10), dentists (40), midwives (50), nurses (60) and
  physiotherapists (70).
- **No patient data**, in any field. The forms say so next to every free text.

## Who takes part

One function decides it for each side (`apps/web/src/server/locum/eligibility.ts`). It reads the
database on every call and again inside the transaction that commits the two sides.

- **A practice** is an organization that owns an active page, not withheld, of one of the five
  professions, whose verified claim belongs to an account that is not frozen.
- **A locum** is a person who holds the verified claim of such a page, is an owner of the
  organization that owns it, and activated a locum profile. The registry's `locum` activity is not
  required. Profession and specialty come from the page and are never typed.
- **A student** takes part as a locum without a page, once an administrator has approved their
  replacement licence and until its last day ([below](#students)).

A person can be on both sides, but cannot apply to a practice they belong to. Applying needs the
same profession and, for doctors, the same specialty: other specialties are listed with the reason
one cannot apply. The matches, the search for locums and direct proposals follow the same rule.

| Organization permission | What it allows                                                                                                                    | Roles                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `locum: read`           | missions, their applications, the locums that suit them, engagements, favourites                                                  | owner, practitioner, assistant |
| `locum: write`          | write, publish and withdraw missions, decline, keep favourites, prepare contracts and statements, message locums, write the notes | owner, practitioner, assistant |
| `locum: engage`         | publish the locum's name, open and close their access to the agenda                                                               | owner, practitioner            |

## Tables

Schema `locum` (`packages/db/src/schema/locum.ts` and `locum-handover.ts`, migrations `0062_locum`,
`0065_locum_matching`, `0066_locum_statements`, `0067_locum_messages`, `0070_locum_contracts`,
`0071_locum_handover`, `0072_locum_students` and `0076_statement_corrections`). Only `apercura_app` has
access to it.

| Table                                     | Content                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| `profiles`                                | one per person: their page or licence, base town, radius, software, phone, presentation     |
| `student_licences`                        | a student's licence: what they typed, its sealed document, the review and its result        |
| `missions`                                | the practice, the replaced practitioner, the place, the terms, the status and two revisions |
| `mission_days`                            | 1 to 184 civil days, each `full`, `morning` or `afternoon`                                  |
| `applications`                            | a locum's answer, with a message; one live application per profile and mission              |
| `engagements`                             | the agreement: terms, place and names of both parties, copied as printed that day           |
| `engagement_days`                         | its days, with the half-days they take                                                      |
| `contracts`                               | the contracts of an engagement: content, status, version, hashes and keys of the PDFs       |
| `contract_events`                         | their trail: proposals, signatures, changes, sendings; append-only                          |
| `statements`                              | what was collected over an engagement or one of its months, the terms, and who owes whom    |
| `statement_days`                          | one amount of fees and one of travel allowances per worked day                              |
| `billing_details`                         | an organization's name, address and SIREN on its fee notes, and the last number it used     |
| `fee_notes`                               | a fee note as issued: its number, a copy of both parties, the VAT choice                    |
| `worked_day_lists`, `worked_days`         | the days worked before a cancellation: proposed by one side, then agreed                    |
| `availability`                            | the days a locum marked, each `full`, `morning` or `afternoon`; no row means unknown        |
| `mission_matches`                         | the open missions that suit each locum, with the distance and the days that fit             |
| `mission_alerts`                          | who was already told about a mission, and on which terms                                    |
| `proposals`                               | a mission proposed directly to a locum, with the last moment to answer                      |
| `favourite_locums`, `favourite_practices` | the private list of each side                                                               |
| `agenda_access`                           | a locum's temporary access to the replaced practitioner's agenda: its window, who opened it |
| `handover_sheets`                         | the practice's practical notes for an engagement                                            |
| `conversations`                           | one per practice and locum, with who closed it and when                                     |
| `messages`                                | their messages, numbered, each text encrypted                                               |
| `conversation_reads`                      | how far each person has read                                                                |

An engagement is a copy, so editing a mission, deleting an account or purging a page rewrites
nothing: its foreign keys are all `set null`. It does not need a mission, so that a later module can
create one another way. No foreign key restricts a deletion in `directory`: the purge of a removed
practitioner always goes through.

## Statuses

| Object      | Statuses                                                                        |
| ----------- | ------------------------------------------------------------------------------- |
| Mission     | `draft`, `open`, `filled`, `cancelled`, `expired`                               |
| Application | `pending`, `accepted`, `rejected`, `withdrawn`                                  |
| Proposal    | `pending`, `accepted`, `declined`, `closed`                                     |
| Engagement  | `confirmed`, `completed`, `cancelled`                                           |
| Statement   | `draft`, `sent`, `contested`, `accepted`, `superseded`                          |
| Licence     | `pending`, `approved`, `refused`, `withdrawn`, `revoked`, `replaced`, `expired` |
| Contract    | see [Contracts](#contracts)                                                     |

Days are civil dates in the time zone of the place. `expired` (the first day of an open mission has
passed), a proposal whose time is over, `completed` (the last day of an engagement has passed) and
the `expired` licence (its last day has passed) are derived on every read; the `locum` job only
writes them down. "Urgent" (starts within 48 hours) is computed and never stored.

## Students

Doctors, dentists and midwives may be replaced by a student who holds a replacement licence
(_licence de remplacement_) from a departmental council of the Ordre. Nurses and physiotherapists
may not: their rules name a registered colleague only, and the page prints the article instead of a
form.

**The request** (`/pro/remplacements/licence`, `apps/web/src/server/locum/licences.ts`) holds the
first and last name, the profession, the specialty for a doctor, the council, the last day, an
optional RPPS number and the licence itself (PDF or image). Nothing else is asked. It needs the
object storage and `ENCRYPTION_KEYS`: without them the page says that a licence cannot be sent on
this instance. The document follows the rules of the claims' documents, in the code they share
(`apps/web/src/server/sealed-documents.ts`): type read from its bytes, 10 MB at most, sealed with
the platform key, deleted 30 days after the decision. Someone whose claimed page already lets them
replace needs none, and cannot send one.

**The review** is a person's, never automatic. An administrator of the platform opens the document,
compares it with what was typed, asks the council, then ticks both checks and says by which channel
and on which day the council confirmed. They can refuse, or revoke an approved licence, with a
reason the person reads. Nobody reviews their own. Opening the document and every decision are
written to `directory.platform_audit_events`. Two administrators at once: the second reads that it
is done.

**One live request per person.** A renewal is a new request: the licence it renews goes on until its
own last day, or until the new one is approved. The holder is told of each decision, and once, 30
days before the last day, unless a renewal already waits.

**What it opens.** `locumStanding` answers `via: "student_licence"`, with the name, profession and
specialty of the reviewed request, its last day and the council, while the licence is approved, its
last day is not over (the practice's civil day, or Paris where there is no practice) and the account
is not frozen. A claimed page wins when the person has both, and their profile moves to it.
Everything else (matches, search, proposals, applications, favourites, messages, statements) is the
same, without a link to a page.

- **The practice always knows.** "Student, licence valid until …, issued by the council of …" is
  next to the name wherever it accepts or proposes, and on the engagement, which keeps a copy. It
  never sees the document.
- **A mission says whether it accepts students**: yes by default, asked only in the three
  professions. Students do not see the missions that refuse them in the search, and are not matched
  with them.
- **No day after the last day.** A mission that ends after the licence cannot be applied to,
  proposed or accepted: the refusal names the date. It is checked again in the transaction that
  commits the two sides, under a lock on the person's profile that a revocation takes too.
- **Once confirmed, nothing is cancelled for them.** If the licence is revoked, or ends before the
  replacement does, both sides are told, and the engagement says so.
- **The steps** printed with the engagement start with the authorisation of the council, which the
  replaced practitioner asks for, per replacement.
- **The contract** names their licence instead of a registration, and nobody signs it once the licence
  no longer covers the last day ([contracts](#contracts)).
- **On the practice's page** their name is printed without a link, with the fact that they study that
  profession, and **the agenda** closes with the licence ([handing over](#handing-over)).

## Agreeing

- **Revisions.** Every change to a mission bumps `revision`; a decision names the one it was taken
  on and is refused if it is stale. `terms_revision` moves only when the days, the rate or the place
  change: the practice cannot accept an earlier application until the locum confirms the new terms.
- **Accepting** is one transaction: lock the mission, then the profile, then the application; check
  the status, the revision and both sides again; create the engagement and its days; reject the other
  pending applications as `filled`; set the mission `filled`. A partial unique index allows one live
  engagement per mission.
- **No double booking.** `engagement_days.slot` numbers the two halves of a civil day
  (`[2d, 2d+1)` is the morning, `[2d+1, 2d+2)` the afternoon) and the constraint
  `engagement_days_no_overlap` refuses a second live engagement on a half-day already given. The
  practice reads the dates on which the locum is no longer available, never with whom. The locum sees
  which of their pending applications now overlap; nothing is withdrawn for them.
- **Cancelling.** Either side may cancel an engagement that is not over, with a short reason. The
  half-days are free at once, and the practice may reopen the mission or withdraw it.
- **Refused applicants.** Someone the practice declined cannot apply to that mission again.

## Availability

A locum marks the days they can work, one by one or on chosen weekdays of a period, up to a year
ahead. **A day without a mark is unknown, never a refusal.** The half-days an engagement takes are
shown as taken and cannot be marked; the rest of such a day can. A mission's day fits when the locum
marked at least the part it asks for and no engagement takes it. Days gone by are deleted.

## Matching

`jobs:tick locum` compares missions and locums (`apps/web/src/server/locum/matching.ts`); no request
ever does, so publishing stays as fast with a thousand locums as with one. A mission is compared when
it is published or changed, a locum when their profile, their days or their engagements change, and
every mission again once a day, for what changes elsewhere (a page, an account, a town). Runs may
overlap: each takes rows the other does not hold.

A locum matches an open mission when they may apply to it, live within **their own** radius of the
place (a PostGIS distance, the limit included) and are not engaged on its days. Those who marked days
need at least one that fits; those who marked none are matched on the distance alone. Only the last
revision of a mission has matches, and a mission whose terms moved shows none until the next run.

The "For you" tab lists them by first day, then by distance, with the reason in words. There is no
score, and no way to pay for a place.

## Being found, and direct proposals

- **"Practices may find me"** is off until the person ticks it. With it on, a practice reads from
  one of its **open missions** the locums it suits: name, page, base town, distance, software and
  number of days that fit, sorted by those days, then by distance. Never the calendar, the phone or
  the e-mail address.
- **Proposing.** A member with `engage` proposes the mission to one or several of them, and so agrees
  in advance: the first who accepts has the mission, through the same function and the same
  constraints as an accepted application (`engage` in `engagements.ts`). The others are told that it
  is filled.
- **Time to answer**: 48 hours by default, 12 hours to 7 days, and never after the first day starts.
  For a mission proposed on its first day, until the end of that day. If the first day moves earlier,
  so does the limit.
- The locum accepts the terms they read: a proposal is refused if they changed meanwhile. Someone who
  declined a mission cannot be asked again for it.

**Favourites** are a private list on each side, of people already met or visible: a name, the last
replacement done together, no note and no rating. The other side is never told.

## Messages

A practice and a locum have **one conversation**, whatever brought them together
(`apps/web/src/server/locum/messages.ts`). It is opened from an application, a proposal or an
engagement between them, never from a name in a list: there is no way to write to someone one has
nothing in common with.

- **Who.** The locum, and the members of the practice with `locum: write`, who share it. Each
  message names its author. Anyone else, administrators included, gets `NOT_FOUND`.
- **What.** Plain text, 2,000 characters at most, no attachment. An address is printed as text;
  only a page of this instance becomes a link. The page says "No patient data here" above the field.
- **Encrypted** with the platform key (`ENCRYPTION_KEYS`), each text bound to its own row: a
  conversation belongs to two sides, so neither practice's key fits. `jobs:tick rotate-keys` moves
  them to a new key. Without `ENCRYPTION_KEYS`, sending fails. No text is written to a notification,
  a log or an error.
- **Kept as written.** A message is never edited. Its author may delete it: the text is erased, and
  "Message deleted" stays in its place.
- **Read state** is each person's own, and shown to nobody else. The page asks for new messages every
  15 seconds while it is in front.
- **Closing.** Either side may close the conversation, and nobody writes in it any more. It opens
  again with an application or an engagement created after that. A proposal does not open it: the
  practice alone decides to send one, so it would undo what the locum closed.
- **Reporting** sends the administrators what the person writes, with the other side's page and the
  person's e-mail address, in the queue of the directory's reports. They do not see the messages.

Messages are numbered under a lock on their conversation, so two sent at once, or one sent while the
other side closes, are always in one order.

With `FEATURE_MESSAGING` on, these conversations are also listed in the
[inbox](./messaging.md#the-inbox) of the messages between professionals. Their rules stay the ones above.

## Handing over

From a confirmed engagement, `/pro/remplacements/engagements/[id]/passation` gathers what the
practice hands to the locum (`apps/web/src/server/locum/handover`). Each part is separate, and can be
taken back.

**The name on the public page.** The locum agrees first, with a switch on their side that is off by
default. The practice then publishes in one press: each run of consecutive whole days takes the
absence that already covers it, else enters one. The absences of `/pro/horaires` stay the only
source of the dates; `practitioner_absences.engagement_id` says which replacement goes with them.

- The name, and the link when the locum's own page is online, are read from the engagement on every
  rendering, never copied. The page names only the replaced days within the absence.
- A student has no page: their name has no link, and a sentence says that they study that profession,
  on the page, in the booking panel and in its confirmation. It never says that the licence is valid.
- Half-days are not printed: an absence covers whole days, and the practitioner works the other half.
- An absence that covers only part of the days is refused, for the owner to correct.
- Online booking stays open on the absences entered here. Before confirming, the patient reads that
  the locum will receive them; so does one who moves an appointment to such a day.
- Taking it off the page deletes the absences it entered and gives back the owner's own. When the
  locum withdraws their consent, or either side cancels, the absence stays and the name goes; the
  cache tags of the page are expired in the same request.
- The name is printed on the practitioner's own page and in the booking panel only: not in lists, the
  practice's web site, the widget or the MCP server.

**Temporary access to the agenda.** A member with `engage` opens the replaced practitioner's agenda
to the locum, from the first day to the last, with 0 to 7 days more on each side. It needs
`FEATURE_BOOKING` and an agenda.

- The access is a row of `locum.agenda_access`, **not a member of the organization**: the team, the
  notifications, the calendar feeds, the transfer of a practice and the other modules read
  `directory.member` and never meet it. Only the guard does (`findMembership`).
- The guard compares the window with the server's clock on every request, and checks that the
  engagement is not cancelled, that the profile is still this person's and that their account is not
  frozen. The job only deletes what is over.
- For a student it also requires an approved licence, not past its last day at the practice. Revoking
  it closes the agenda at once, while the engagement stays confirmed: both sides read why on this page,
  and no access can be opened. A renewal, once approved, opens the window again.
- It grants the agenda part of the `assistant` role, the narrowest that runs a day: read the entries,
  add, block, accept, decline, cancel, mark as missed. Each is limited to the calendars of that
  practitioner and to the entries that start within the window; the rest is answered as unknown.
- The agenda's rules apply unchanged: second factor, rate limits, encryption, and the practice's
  access log, which also holds the grant, its window and its end.
- The owner sees the open and planned accesses on the team page.

**Appointments already taken** on the replaced days are listed by date, time and reason, without the
patients. Nothing is sent: the practice opens the day in its agenda and decides.

**Practical notes**: software, way in, opening and closing, alarm, waste, laundry, on-call duty, and
contacts as a role and a phone number. The locum reads them while the engagement is confirmed, until
its last day; they are deleted when it is cancelled, and with it. A text that obviously holds a code
or a password is refused with the reason (`holdsSecret`). The check catches a careless note, not
someone who means to get around it. Every field says that nothing about a patient belongs there.

## Notifications

With [notifications](./configuration.md) on, each event below writes one, in the topic `locum`
(e-mail and devices by default; each account chooses). As for every topic, e-mails leave once an hour
at most, urgent ones at once. Everything works without them.

| To           | When                                                                                   |
| ------------ | -------------------------------------------------------------------------------------- |
| The locum    | new missions match: one digest an hour at most; an urgent mission at once              |
| The locum    | an application is accepted or declined; a practice proposes a mission                  |
| The locum    | a mission they answered or were asked for is filled by someone else, or withdrawn      |
| The practice | an application arrives; a proposal is accepted or declined                             |
| Either side  | the other side cancels the engagement                                                  |
| Either side  | a [contract](#contracts) awaits them, is signed by both, or is to be sent to a council |
| The practice | the locum completes the contract or asks for a change                                  |
| Either side  | the other side sends, accepts or contests a statement, or issues its fee note          |
| Either side  | a [correction](./locum-corrections.md#notifications) awaits them or was made           |
| Either side  | a student's licence no longer covers a confirmed engagement                            |

They hold a first day or a count, never a name or a place: the page they open says the rest to
whoever may read it. The one exception is a message, "New message from" the name on the sender's
public page, without its text; once read, its e-mail is not sent. A locum is told of a mission once;
again only if its days, rate or place change.

A student reads the answers about their own licence, and the reminder before its last day, in the
topic `account`, and by e-mail whether or not notifications are on.

About a [statement](#statements), each step is told once, without the amount nor the reason of a
disagreement. In a practice, a statement to answer is told to the members with `engage`, the rest to
those with `write`. Opening the statement settles what the person was told of it. When its writer
takes it back, or a side leaves before it is accepted, its alerts are deleted: they would lead to a
page that no longer opens.

About a [contract](#contracts), each step is told once. In a practice, a change asked for and a
contract signed by both are told to the members with `write`, the rest to those with `engage`.
Opening the page of the contracts settles what the person was told of them.

## Who sees what

- A locum sees open missions and their own applications, proposals and engagements, never another
  applicant or another person who was asked.
- A practice sees its own missions. With each application it received, closed ones included, it
  sees the person's name, page, town, distance and message, and the software and presentation of
  their profile as it is today (a software the mission names too is marked). Apart from the locums who
  chose to be found, it sees them nowhere else, and never the contact details.
- The e-mail addresses of both accounts, and the locum's phone if they gave one, are shown to both
  sides of a confirmed engagement until 30 days after its last day, and no longer once it is
  cancelled.

Distances are measured from the locum's base town, or from a chosen town, to the position of the
place, else to the centre of its town. A mission with no position at all is listed last, without a
distance.

Limits: 10 missions published or reopened and 20 direct proposals a day per practice, 30
applications and 5 licence requests a day per person, 200 favourites, 60 messages an hour and 5
reports a day per person (`apps/web/src/server/locum/config.ts`).

## Contracts

`FEATURE_LOCUM_CONTRACTS=true` adds a written contract to an engagement
(`/pro/remplacements/engagements/{id}/contrat`) and a public generator (`/remplacement/contrat`).
Nothing without `FEATURE_LOCUM`. Signing needs the S3 storage and the encryption keys. Either side may
also do without: a contract is never required here to write a statement.

**The text** is ours and always in French: French law applies and French councils read it. It lives in
`packages/core/src/locum/contract`, one template version per profession (`medecin-2026-12`), with the
articles it cites. No council of the Ordre approved it, and the interface says so. Dentists have none:
article R. 4127-275 makes their Ordre's own model compulsory, so the page links to it. Changing a
sentence needs a new template version: a contract proposed with the former one must then be proposed
again before anyone signs it, and a signed one never changes.

**A student** has a template version of their own (`medecin-etudiant-2026-12`,
`sage-femme-etudiant-2026-12`): in place of a registration it names the licence, the council that
issued it and its last day, with an RPPS number only if there is one. It says that the replacement
needs the authorisation of the council, which the replaced practitioner asks for: three months at
most, renewable (L. 4131-2 and D. 4131-2 for doctors, L. 4151-6 and D. 4151-16 for midwives). The
download of the dentists' Ordre holds its model for students too.

| Status            | Next                                                                               |
| ----------------- | ---------------------------------------------------------------------------------- |
| `draft`           | the practice proposes it (a PDF, its SHA-256, a version) or gives it up (`void`)   |
| `proposed`        | a signature, a change asked (back to `draft`), "signed on paper", given up         |
| `partly_signed`   | the same; a change or new details void the signature already given                 |
| `signed`          | final: a trigger refuses any change. An amendment is another contract linked to it |
| `signed_on_paper` | final too, unless one side says it was not signed                                  |

- **The parties, days and place** are copied from the engagement and never typed. Each side types its
  own address and council; the locum's make a new version. A student types an address only: the
  council and the last day are those of the reviewed licence. One contract at a time is open.
- **Reading** goes through `/api/pro/locum/contracts/{id}`, for the two sides only. The PDFs are in
  S3, encrypted under the platform key, and have no public address.
- **Signing** is a simple electronic signature (eIDAS, article 25), not a qualified one, and either
  side may sign on paper instead. It takes the verified claim of the page named in the contract, or
  for the student it names their approved licence, which must cover the last day for either side to
  sign. It also takes a second factor checked in the last 15 minutes, the name as printed, and the
  hash of the document read. The server makes the PDF again and compares the hash.
  `locum.contract_events` keeps the person, the server's time, the hash, the template version and
  the name; the app cannot change or delete a row. No IP address or browser is recorded. The last
  page of the signed PDF prints all of it.
- **The council of the Ordre**: each side prepares a message in its own mailbox and says when it
  sent the contract. Apercura sends nothing to a council and does not keep its address. The page
  asks for it before the first day and shows the legal limit, one month after signing (L. 4113-9).
  Until a side says it is done, `jobs:tick locum` notifies it twice: three days after signing, or
  two days before the start when that is sooner, then three weeks after signing. A student is
  registered with no council: the replaced practitioner alone sends the contract, whose message names
  the licence, and is reminded.
- **Cancelled engagement**: its contract stays readable, marked as ended; nothing new can be signed.
- **Public generator**: for doctors and midwives it asks whether the locum is registered (the
  default) or a student, whose licence then replaces the RPPS number. The form is posted once to
  `/api/locum/contract` with a proof of work and 10 contracts an hour per client. The PDF comes back
  in the answer; nothing is stored or logged.

## Statements

Once the replacement has started, the side that received the patients' payments writes what it
collected, and the other side accepts or contests it. The result says who owes whom how much. The
code is in `apps/web/src/server/locum/statements.ts` and `packages/core/src/locum/statement.ts`,
which uses the same fee split as the public calculator (`packages/core/src/retrocession`).

- **Who collects**, the locum or the practice, is said once on the engagement by either side. It
  cannot change while a statement is being written or waits for an answer.
- **The amounts** are one total of fees and one of travel allowances per worked day, never a patient
  or an act. A day left blank was not worked; 0 was worked without fees. Two foreign keys refuse a
  day outside the engagement, and a day to come is refused too. The only free text is one accounting
  note of 300 characters.
- **The terms** (share of the fees, share of the travel allowances, guaranteed daily minimum) come
  from the latest concluded [contract](#contracts), else from the engagement, which says nothing of
  the travel allowances. They may be adjusted: the other side then reads both. The minimum tops up
  each worked day below it. The split is rounded once, on the total of the period.
- **The period** is the whole engagement or one calendar month of it, and a statement is sent from
  its last day on. Exclusion constraints allow one statement being written and one accepted
  over the same days.
- **Draft, sent, accepted.** A draft is invisible to the other side. Once sent it no longer changes;
  contested, with a short reason, it goes back to its writer. An answer names the revision it was
  given on. Once accepted it is final: triggers refuse any change to it or to its days.
- **Correcting** an accepted statement is a new one over the same period. The first one counts until
  the correction is accepted, then becomes `superseded`.
- **A cancelled engagement**, or one whose other side left, accepts no new statement. With
  `FEATURE_LOCUM_CORRECTIONS`, a replacement cancelled after it began can be settled for the days
  both sides agree were worked: [locum-corrections.md](./locum-corrections.md).

### Fee notes

The side that is owed the money may issue one note per accepted statement
(`statement-billing.ts`). Its own name, address and SIREN are typed once, per organization.

- **Numbers** are continuous per issuer: the counter is a column of `billing_details`, incremented
  under its row lock in the transaction that writes the note, so a failure leaves no gap. A database
  sequence would. The app's role can neither update nor delete a note.
- **After a correction**, the new note names the one it cancels and replaces. With
  `FEATURE_LOCUM_CORRECTIONS`, a credit note of the same series cancels the former note, and a new
  one follows if something is still due. Both ways are in the tax authority's doctrine on invoices
  ([BOI-TVA-DECLA-30-20-20-20, § 210](https://bofip.impots.gouv.fr/bofip/142-PGP.html)); what it
  says and what stays to check with an accountant is in
  [locum-corrections.md](./locum-corrections.md#the-rules-and-their-sources).
- **VAT is never decided here.** The issuer picks one of two exemption sentences; any other case
  gets no note from Apercura and is sent to an accountant.
- A note prints what `statement-text.ts` holds, and states no late-payment term or discount. Add a
  mention only with its verified source. The documents are in French whatever the language of the
  interface.

### Year and exports

`/pro/remplacements/releves` adds up the accepted statements of a year by beneficiary, with a
reminder of the DAS2 threshold: a help for the declaration, not a declaration. Statements and notes
download as PDF, the year as CSV (`/api/pro/locum/**`). The PDF helpers, usable by any other
document, are in `apps/web/src/server/pdf/document.ts`; they embed static cuts of Allo
(`apps/web/src/fonts/allo/pdf`, made by `build.sh`), which `next.config.ts` adds to the standalone
output.

## Before you start

The pages of a mission and of an engagement list the steps that the profession's code of conduct
asks for, each with its article. `packages/core/src/locum/rules.ts` holds the rules and article
numbers, the catalogs (`LocumRules`) the sentences. They are information to check against the
official texts, not legal advice. Add a rule only with its verified source.

## Leaving, and retention

- **Account deleted**, or page given back to its rightful owner after a contested claim: the
  person's engagements that are not over are cancelled, and their profile erased with their
  applications, marked days, matches, proposals and favourites, and their place in the practices'
  lists.
- What was handed over goes with either: the access to the agenda is closed, the name is off the page
  and the notes are deleted, at once.
- **A student's licence** goes with the account, its document at once. A refused or withdrawn
  request is deleted with its document; a licence that ended is kept `LOCUM_RETENTION_MONTHS`, then
  deleted, with the profile when nothing else lets the person replace.
- **Practice closed**: its missions are withdrawn, the applications and proposals closed, its
  engagements that are not over cancelled, and the favourites on both sides deleted. A transferred
  practice keeps its missions; they are not offered again until its page has an owner with a
  verified claim.
- **Contracts** follow the engagement, files included. When a side leaves, one that is not concluded
  yet is erased; a concluded one stays for the other side.
- **Statements** follow the engagement too. When a side leaves, the statements not yet accepted and
  its billing details are erased; accepted ones and fee notes stay for the other side.
- **Their messages** go with them, on either side: the text and the author's name are erased, with
  the alerts that named them. The other side keeps reading what it wrote itself, and nobody can write
  any more. Once both sides are gone, the conversation is deleted. When a member deletes their account
  and the practice goes on, only that member's messages are erased and the conversation stays open.
- **Conversations** are deleted `LOCUM_RETENTION_MONTHS` after their last message.
- **Past engagements** keep the names they copied until `LOCUM_RETENTION_MONTHS` (24 by default)
  after their last day. `jobs:tick locum` then deletes them, with their contracts, statements and
  fee notes, and the missions, applications and proposals of the same age. Accounting records must
  be kept for longer than that: the pages tell both sides to download theirs. Days gone by and the
  matches of a mission that is no longer open are deleted at once.
- **Kept longer**: once a contract is concluded, either side may ask on its page to keep the
  engagement past that date. All of it stays, for both sides: days, contracts, statements and fee
  notes. It ends when neither side asks any more, or when the one that asked leaves.
- The **account export** holds both sides: profile, marked days, matches, applications, proposals,
  favourites, engagements with the consent and the access to the agenda, contracts, statements, fee
  notes and billing details, and the missions and notes of the practices the person owns. The people
  who applied to those, were asked or are in a practice's list are only counted. So are the messages
  received: it holds the text of those the person wrote.

## Not there yet

Countries other than France are in the [roadmap](../ROADMAP.md#locum-marketplace).
