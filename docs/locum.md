# Replacements between practitioners

A practice that needs a replacement publishes a mission; a practitioner who takes replacements
applies; the practice accepts, and both sides get an engagement with the agreed terms. This page
describes the model. What comes next is in the [roadmap](../ROADMAP.md#locum-marketplace).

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

A person can be on both sides, but cannot apply to a practice they belong to. Applying needs the
same profession and, for doctors, the same specialty: other specialties are listed with the reason
one cannot apply.

| Organization permission | What it allows                                | Roles                          |
| ----------------------- | --------------------------------------------- | ------------------------------ |
| `locum: read`           | missions, their applications, engagements     | owner, practitioner, assistant |
| `locum: write`          | write, publish and withdraw missions, decline | owner, practitioner, assistant |
| `locum: engage`         | accept an application, cancel an engagement   | owner, practitioner            |

## Tables

Schema `locum` (`packages/db/src/schema/locum.ts`, migration `0062_locum`). Only `apercura_app`
has access to it.

| Table             | Content                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------- |
| `profiles`        | one per person: their page, base town, radius, software, optional phone, presentation       |
| `missions`        | the practice, the replaced practitioner, the place, the terms, the status and two revisions |
| `mission_days`    | 1 to 184 civil days, each `full`, `morning` or `afternoon`                                  |
| `applications`    | a locum's answer, with a message; one live application per profile and mission              |
| `engagements`     | the agreement: terms, place and names of both parties, copied as printed that day           |
| `engagement_days` | its days, with the half-days they take                                                      |

An engagement is a copy, so editing a mission, deleting an account or purging a page rewrites
nothing: its foreign keys are all `set null`. It does not need a mission, so that a later module can
create one another way. No foreign key restricts a deletion in `directory`: the purge of a removed
practitioner always goes through.

## Statuses

| Object      | Statuses                                          |
| ----------- | ------------------------------------------------- |
| Mission     | `draft`, `open`, `filled`, `cancelled`, `expired` |
| Application | `pending`, `accepted`, `rejected`, `withdrawn`    |
| Engagement  | `confirmed`, `completed`, `cancelled`             |

Days are civil dates in the time zone of the place. `expired` (the first day of an open mission has
passed) and `completed` (the last day of an engagement has passed) are derived on every read; the
`locum` job only writes them down. "Urgent" (starts within 48 hours) is computed and never stored.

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

## Who sees what

- A locum sees open missions and their own applications and engagements, never another applicant.
- A practice sees its own missions. With each application it received, closed ones included, it
  sees the person's name, page, town, distance and message, and the software and presentation of
  their profile as it is today (a software the mission names too is marked). It sees them nowhere
  else, and never the contact details.
- The e-mail addresses of both accounts, and the locum's phone if they gave one, are shown to both
  sides of a confirmed engagement until 30 days after its last day, and no longer once it is
  cancelled.

Distances are measured from the locum's base town, or from a chosen town, to the position of the
place, else to the centre of its town. A mission with no position at all is listed last, without a
distance.

Limits: 10 missions published or reopened a day per practice, 30 applications a day per person
(`apps/web/src/server/locum/config.ts`).

## Before you start

The pages of a mission and of an engagement list the steps that the profession's code of conduct
asks for, each with its article. `packages/core/src/locum/rules.ts` holds the rules and article
numbers, the catalogs (`LocumRules`) the sentences. They are information to check against the
official texts, not legal advice. Add a rule only with its verified source.

## Leaving, and retention

- **Account deleted**, or page given back to its rightful owner after a contested claim: the
  person's engagements that are not over are cancelled, and their profile and applications erased.
- **Practice closed**: its missions are withdrawn, the applications closed and its engagements that
  are not over cancelled. A transferred practice keeps its missions; they are not offered again until
  its page has an owner with a verified claim.
- **Past engagements** keep the names they copied until `LOCUM_RETENTION_MONTHS` (24 by default)
  after their last day. `jobs:tick locum` then deletes them, with the missions and applications of
  the same age.
- The **account export** holds both sides: profile, applications, engagements, and the missions of the
  practices the person owns. The people who applied to those are only counted.

## Not there yet

No e-mail or notification is sent about replacements, and the pages say so: both sides must come back
to the page. Alerts, the availability calendar, the search for locums, direct booking, messaging,
favourites, student licences, contracts and fee statements are in the
[roadmap](../ROADMAP.md#locum-marketplace).
