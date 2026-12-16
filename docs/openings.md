# Collaborations, associations and practices to take over

A practice says what it looks for in the long term; another practitioner answers with a message; the
practice accepts the contact, and each side sees the other's e-mail address. Apercura stops there: it
draws up no contract, prints no price of a list of patients and gives no valuation. The module stands
next to the [replacements](./locum.md) and follows their rules on who may take part.

- **Off by default**: `FEATURE_OPENINGS=true` turns it on ([configuration](./configuration.md)), with
  or without `FEATURE_LOCUM`. Off, the pages answer 404, the procedures `NOT_FOUND`, and nothing links
  to them. The cleanup below runs either way.
- **France only**, five professions: doctors (10), dentists (40), midwives (50), nurses (60) and
  physiotherapists (70).
- **No patient data**, in any field. The forms say so next to the free texts.
- **Free, never ranked by payment.** The list is sorted by date of publication or by distance, and
  says which above the results. A confirmation does not move an opening up.

## Kinds

| Kind            | What the practice looks for             | Who publishes it     | Who may answer      |
| --------------- | --------------------------------------- | -------------------- | ------------------- |
| `collaboration` | a collaborator (collaboration libérale) | the five professions | the same profession |
| `assistant`     | an assistant (assistanat libéral)       | physiotherapists     | the same profession |
| `association`   | a partner                               | the five professions | any of the five     |
| `succession`    | a successor                             | the five professions | the same profession |
| `premises`      | someone to share or rent a room         | the five professions | any of the five     |

`assistant` is offered to physiotherapists alone: their code names it (article R. 4321-131 of the Code
de la santé publique) and their Ordre publishes a model contract. No official page confirmed it for
dentists when this was written (December 2026), so it is left out for them. A specialty is printed,
never used to refuse an answer: the practice reads the page and decides.

## Publishing

The practice's side needs the permission `locum: write` (owner, practitioner, assistant), in a
practice whose page is verified and online. Accepting a contact needs `locum: engage` (owner,
practitioner): it gives the practice's address away.

An opening holds its kind, one of the practitioner's places, a start (a month, a date, or as soon as
possible), and, when the practice says so: days a week, a text of 2,000 characters, the software,
reception staff, home visits, and what it asks for, either an amount a month or a share of the fees.
That figure is printed as the practice's own statement. A succession has none: an amount there would
read as the price of a list of patients.

Two switches, both off until the practice turns them on:

- **Also visible to people without an account.** The form says that patients may then read it.
- **Show my name, my page and my address**, for a succession only. Otherwise another practitioner
  reads the profession, the town and the facts. The text is refused when it holds the practitioner's
  first or family name, an e-mail address, a link or a phone number, and distances are measured to the
  centre of the town. The form warns that in a small town this may not be enough. Once the practice
  accepts a contact, that person sees its e-mail address, and nothing else.

The other kinds print the name to signed-in practitioners, and never to people without an account:
their text is checked in the same way when they are public.

### The public page

`/fr/remplacement/cabinets-a-reprendre` (`/fr-en/locum/practices-to-take-over`…) lists the openings
whose practice turned the first switch on, by kind and department, the latest first, 200 at most. It
prints the facts and the text, and a name, a page and an address only for a succession that asked
for them. It is rendered on the server for each request, with no script of its own, indexable and in
France's sitemap. A shared cache keeps it a minute (`apps/web/src/lib/public-cache.ts`), so that an
opening taken back does not linger; a search engine may keep its own copy longer. Other markets
answer 404.

### Statuses and expiry

| Object  | Statuses                                                                  |
| ------- | ------------------------------------------------------------------------- |
| Opening | `draft`, `published`, `filled`, `withdrawn`, and `expired`, never stored  |
| Answer  | `pending`, `accepted`, `declined`, `withdrawn`, `closed` with the opening |

An opening is shown for 90 days after the practice last said that it still stands. The `openings` job
tells the practice a week before; one press keeps it for 90 more days, also after it expired. A
practice has 10 openings on show at most. Once published, an opening keeps its kind. `filled` and
`withdrawn` are final and close the answers still waiting.

## Answering

A practitioner whose own page is verified and online answers an opening once, with a message. No locum
profile is needed. The practice reads their name, their page and the message, then accepts the contact
or declines. Accepting commits nobody and leaves the opening as it is, so several contacts may be
accepted. Each side reads the other's account e-mail until 30 days after the opening ends. With
`FEATURE_MESSAGING` on, "Write a message" also opens their [conversation](./messaging.md#a-conversation).

The author may take an answer back at any time: its text is erased, the practice no longer sees it, and
they cannot answer that opening again.

Messages are encrypted with the platform key (`apps/web/src/server/openings/answer-text.ts`), as a text
that belongs to two sides; `jobs:tick rotate-keys` moves them to a new one. Notifications use the topic
`locum` and say what happened, never who, where or which kind.

## The contract

Under an opening, the page recalls what the texts ask of the contract that follows, with the articles
(`packages/core/src/openings/rules.ts`). Each line was read on a page of the profession's Ordre in
December 2026. Nothing is printed for a kind and a profession that no official page confirmed: a
succession, a room to share, and an association between dentists. Add a line only with its source.

| Profession       | Source read                                                                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Doctors          | [Code de déontologie, Conseil national de l'Ordre des médecins](https://www.conseil-national.medecin.fr/sites/default/files/CNOM-Code-de-deontologie.pdf)   |
| Dentists         | [La Lettre no. 155, Ordre national des chirurgiens-dentistes](https://www.ordre-chirurgiens-dentistes.fr/wp-content/uploads/2020/12/La_Lettre_155_2017.pdf) |
| Midwives         | [Contracts, Ordre des sages-femmes](https://www.ordre-sages-femmes.fr/categories-faq/contrats/)                                                             |
| Nurses           | [Commented code, Ordre national des infirmiers](https://www.ordre-infirmiers.fr/system/files/inline-files/CodeDeontologieCommente-01.10.2021.pdf)           |
| Physiotherapists | [Code de déontologie, Ordre des masseurs-kinésithérapeutes](https://www.ordremk.fr/wp-content/uploads/2021/05/code-de-deontologie.pdf)                      |

## Data

Schema `locum`, tables `openings` and `opening_answers` (`packages/db/src/schema/locum-openings.ts`,
migration `0073_openings`). Only `apercura_app` has access to them.

- **Retention**: `OPENINGS_RETENTION_MONTHS` (12 by default) after an opening is filled, withdrawn or
  expired, or after the last change of a draft. Its answers go with it.
- **An account that closes** takes its answers along. A practice that closes has its openings
  withdrawn, tells the people who were waiting, and loses them with the organization.
- **A contested page** that goes back to its rightful owner: what the former account published is
  withdrawn, and the answers it gave are erased.
- **Export**: the answers the person gave with their text, and the openings of the practices they own
  with the number of answers received, never who sent them.

## Tests

`packages/core/src/openings/openings.test.ts` (rules, statuses, names in a text),
`apps/web/src/server/openings/openings.integration.test.ts` (rights, the name that never leaves the
server, expiry, one answer a person, decisions at once, erasure, the flag) and
`apps/web/e2e/openings.spec.ts` (the whole path in a browser).
