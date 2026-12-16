# Replacements between practitioners

A practice that needs a replacement publishes a mission; a practitioner who takes replacements
applies, or is asked directly; once one side has accepted the other, both get an engagement with the
agreed terms. This page describes the model. What comes next is in the [roadmap](../ROADMAP.md#locum-marketplace).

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
one cannot apply. The matches, the search for locums and direct proposals follow the same rule.

| Organization permission | What it allows                                                                   | Roles                          |
| ----------------------- | -------------------------------------------------------------------------------- | ------------------------------ |
| `locum: read`           | missions, their applications, the locums that suit them, engagements, favourites | owner, practitioner, assistant |
| `locum: write`          | write, publish and withdraw missions, decline, keep favourites                   | owner, practitioner, assistant |
| `locum: engage`         | accept an application, propose a mission to locums, cancel an engagement         | owner, practitioner            |

## Tables

Schema `locum` (`packages/db/src/schema/locum.ts`, migrations `0062_locum` and
`0065_locum_matching`). Only `apercura_app`
has access to it.

| Table                                     | Content                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| `profiles`                                | one per person: their page, base town, radius, software, optional phone, presentation       |
| `missions`                                | the practice, the replaced practitioner, the place, the terms, the status and two revisions |
| `mission_days`                            | 1 to 184 civil days, each `full`, `morning` or `afternoon`                                  |
| `applications`                            | a locum's answer, with a message; one live application per profile and mission              |
| `engagements`                             | the agreement: terms, place and names of both parties, copied as printed that day           |
| `engagement_days`                         | its days, with the half-days they take                                                      |
| `availability`                            | the days a locum marked, each `full`, `morning` or `afternoon`; no row means unknown        |
| `mission_matches`                         | the open missions that suit each locum, with the distance and the days that fit             |
| `mission_alerts`                          | who was already told about a mission, and on which terms                                    |
| `proposals`                               | a mission proposed directly to a locum, with the last moment to answer                      |
| `favourite_locums`, `favourite_practices` | the private list of each side                                                               |

An engagement is a copy, so editing a mission, deleting an account or purging a page rewrites
nothing: its foreign keys are all `set null`. It does not need a mission, so that a later module can
create one another way. No foreign key restricts a deletion in `directory`: the purge of a removed
practitioner always goes through.

## Statuses

| Object      | Statuses                                          |
| ----------- | ------------------------------------------------- |
| Mission     | `draft`, `open`, `filled`, `cancelled`, `expired` |
| Application | `pending`, `accepted`, `rejected`, `withdrawn`    |
| Proposal    | `pending`, `accepted`, `declined`, `closed`       |
| Engagement  | `confirmed`, `completed`, `cancelled`             |

Days are civil dates in the time zone of the place. `expired` (the first day of an open mission has
passed), a proposal whose time is over and `completed` (the last day of an engagement has passed) are
derived on every read; the `locum` job only writes them down. "Urgent" (starts within 48 hours) is computed and never stored.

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

## Notifications

With [notifications](./configuration.md) on, each event below writes one, in the topic `locum`
(e-mail and devices by default; each account chooses). As for every topic, e-mails leave once an hour
at most, urgent ones at once. Everything works without them.

| To           | When                                                                              |
| ------------ | --------------------------------------------------------------------------------- |
| The locum    | new missions match: one digest an hour at most; an urgent mission at once         |
| The locum    | an application is accepted or declined; a practice proposes a mission             |
| The locum    | a mission they answered or were asked for is filled by someone else, or withdrawn |
| The practice | an application arrives; a proposal is accepted or declined                        |
| Either side  | the other side cancels the engagement                                             |

They hold a first day or a count, never a name or a place: the page they open says the rest to
whoever may read it. A locum is told of a mission once; again only if its days, rate or place change.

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

Limits: 10 missions published or reopened and 20 direct proposals a day per practice, 30 applications
a day per person, 200 favourites (`apps/web/src/server/locum/config.ts`).

## Before you start

The pages of a mission and of an engagement list the steps that the profession's code of conduct
asks for, each with its article. `packages/core/src/locum/rules.ts` holds the rules and article
numbers, the catalogs (`LocumRules`) the sentences. They are information to check against the
official texts, not legal advice. Add a rule only with its verified source.

## Leaving, and retention

- **Account deleted**, or page given back to its rightful owner after a contested claim: the
  person's engagements that are not over are cancelled, and their profile erased with their
  applications, marked days, matches, proposals and favourites, and their place in the practices' lists.
- **Practice closed**: its missions are withdrawn, the applications and proposals closed, its
  engagements that are not over cancelled, and the favourites on both sides deleted. A transferred practice keeps its missions; they are not offered again until
  its page has an owner with a verified claim.
- **Past engagements** keep the names they copied until `LOCUM_RETENTION_MONTHS` (24 by default)
  after their last day. `jobs:tick locum` then deletes them, with the missions, applications and
  proposals of the same age. Days gone by and the matches of a mission that is no longer open are
  deleted at once.
- The **account export** holds both sides: profile, marked days, matches, applications, proposals,
  favourites, engagements, and the missions of the practices the person owns. The people who applied to
  those, were asked or are in a practice's list are only counted.

## Not there yet

Messaging, licences of students allowed to replace, contracts, fee statements and countries other
than France are in the [roadmap](../ROADMAP.md#locum-marketplace).
