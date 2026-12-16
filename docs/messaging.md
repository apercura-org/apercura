# Messages between professionals

A health professional writes to a colleague, and finds every conversation in one inbox.

- **Off by default**: `FEATURE_MESSAGING=true` turns it on ([configuration](./configuration.md)), with
  or without `FEATURE_LOCUM` and `FEATURE_OPENINGS`. Off, the pages answer 404, the procedures
  `NOT_FOUND`, and nothing links to them. The cleanup below runs either way.
- **France only**, every profession of the directory.
- **Professionals only.** No attachments, no groups, and no patients: what a practice and a patient
  write about an appointment is [another feature](./patient-messages.md), kept apart. The page asks for
  new messages every 15 seconds while it is in front; there is no real-time server.
- **No patient data.** The form says so next to the field, and names the service made for it (below).

## Who takes part

Someone whose practitioner page is theirs: the claim is verified, the page is online and not withheld,
they own its organization, and their account is not frozen. One function decides
(`apps/web/src/server/claims/standing.ts`), on every call and again under lock before anything is
written. The replacements ask the same function, then for one of their five professions.

Students and members of a team have no page of their own and do not take part. When `FEATURE_LOCUM` is
on, they still find their replacement conversations in the inbox.

## Finding a colleague

`/pro/messagerie/nouveau` searches by name, with a profession and a town if wanted. It answers only
people who can be written to, with what their public page prints: name, specialty, town. Two characters
at least, 20 results at most, 100 searches an hour. `?a=<slug of a page>` opens the first message to
that person. A page that does not exist, is not claimed, or whose owner turned messages off gets the
same answer.

**"Colleagues may write to me"** is on by default, on the inbox page. Off, the person is no longer found
and receives no new request. Their open conversations go on.

## A conversation

Two people have one conversation, whoever wrote first.

- **The first message is a request.** Its author writes nothing more until the other side accepts.
  Answering accepts. If both write at the same time, one conversation opens.
- **Declining** is not told: the author goes on reading that the other side has not answered, and cannot
  ask again. Whoever declined may still accept later.
- **Blocking** is open to both sides at any time. Nobody writes any more, neither finds the other, and
  only the person who blocked can undo it. The other side reads that the conversation is closed, not by
  whom. An author blocked before any answer goes on reading that there is none.
- **From an opening** ([openings.md](./openings.md)), once the contact is accepted, "Write a message"
  opens the conversation without a request. It does not undo a block, nor a refusal made after the
  contact was accepted. When the opening leaves the practice's name out, only the practice has the
  button, and reads that writing shows its name.
- **Kept as written.** A message is plain text, 2,000 characters at most. Its author may delete it:
  "Message deleted" stays in its place. An address is text; only a page of this instance is a link.
- **Read state** is each person's own, and shown to nobody else.
- **Reporting** sends the administrators what the person writes, with the other side's page, in the
  queue of the directory's reports. They do not see the messages.

Messages are numbered under a lock on their conversation.

## The inbox

`/pro/messagerie` lists the requests to answer, then every conversation, the latest first. With
`FEATURE_LOCUM` on, it also lists the conversations about [replacements](./locum.md#messages), labelled
"Replacement"; each opens on its own page, with its own rules. The list is one query over both modules,
with one order and one cursor. It never shows a piece of a message.

## Limits

| What                     | Limit            |
| ------------------------ | ---------------- |
| First messages           | 10 a day         |
| Messages                 | 60 an hour       |
| Reports                  | 5 a day          |
| Searches and `?a=` pages | 100 an hour      |
| Length                   | 2,000 characters |

They live in `apps/web/src/server/messaging/config.ts`, per person.

## Notifications

Topic `messages`, with its own line in the settings. A conversation has one alert until it is read. A
request and an accepted request each have their own sentence. An alert names the other person and never
holds the text. A refusal and a block send nothing.

## Health data

Apercura is not a secure health messaging service. In France, health data between professionals goes
through MSSanté. The Agence du Numérique en Santé describes it as
["the national secure healthcare messaging system"](https://gnius.esante.gouv.fr/en/regulations/regulation-profiles/secure-health-messaging-professionals-and-citizens-mssante),
which lets authorized professionals "exchange messages including health data, of a personal nature,
securely and with respect for patient privacy" (read in December 2026). The interface names MSSanté and
links nothing.

## Data

Schema `messaging` (`packages/db/src/schema/messaging.ts`, migration `0074_messaging`): the
conversations, their messages, how far each person has read, and each person's setting. Only
`apercura_app` has access to it.

- **Encrypted** with the platform key (`ENCRYPTION_KEYS`), each text bound to its own row;
  `jobs:tick rotate-keys` moves them to a new key. Without `ENCRYPTION_KEYS`, sending fails. No text is
  written to a notification, a log or an error.
- **Retention**: `MESSAGING_RETENTION_MONTHS` (24 by default) after the last message, by
  `jobs:tick messaging`. A blocked conversation loses its messages and keeps its row, so that the block
  stands until one of the two accounts is deleted.
- **An account that is deleted** takes its texts, its name and the alerts that gave it. The other side
  keeps its own texts. A conversation the other side never wrote in is deleted.
- **A page withdrawn, contested or frozen**: nobody writes any more. The side that still stands reads the
  conversation, without the other's name; the other side reads nothing until it stands again.
- **Export**: the person's own texts, the names of the people they wrote with, and the dates. Not the
  other side's texts.

## Tests

`apps/web/src/server/messaging/messaging.integration.test.ts` (rights, states, races, limits, search,
the inbox over both modules, key rotation, deletion, retention, the flag) and
`apps/web/e2e/messaging.spec.ts`.
