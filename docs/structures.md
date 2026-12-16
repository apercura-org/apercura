# Health centres and group practices

A French health centre (_centre de santé_) or multi-professional practice (_maison de santé
pluriprofessionnelle_) can manage its page on Apercura, and run the agendas practitioners have there.
Here a _structure_ is that establishment, and a _practice_ is the organization behind a
practitioner's own page.

| Feature               | Needs                                      | Off                                                                                                          |
| --------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| The page and its team | `FEATURE_STRUCTURES`                       | The pages answer 404, the procedures `NOT_FOUND`, nothing a structure stated is shown                        |
| Agendas it runs       | `FEATURE_STRUCTURES` and `FEATURE_BOOKING` | Those agendas take no booking and nobody reaches them; nothing is cancelled, and they come back as they were |

What ends something (an account, a page or a structure that goes, retention) works with both off.

## The page

How a structure claims its establishment page with a document and a call, hands it over, closes it,
what it states about itself and the professionals it presents:
[public site](./public-site.md#pages-managed-by-their-structure). Presenting a professional and
running their agenda are two separate agreements. Neither needs the other.

## Agendas a structure runs

By default every agenda belongs to the practitioner's own practice. A structure can run the one a
practitioner has **at its address**; their other places stay with their practice.

### The agreement

Either side asks, the other accepts (`care.structure_agendas`, one row per structure and
practitioner):

- the structure's owner, from **Agendas it runs**, by RPPS number or page address. The practitioner's
  page must be claimed, since its owner answers;
- the owner of the practitioner's page, from **Structures**, by FINESS number. The structure's page
  must be claimed, since its owner answers.

The other side gets a notification in its space. Nothing changes before it accepts. A request without
an answer is deleted after 90 days. After a refusal the same side cannot ask again for 90 days; the
side that refused may change its mind at any time.

When it is accepted, in one transaction under the practitioner's lock:

1. the structure gets its calendar for this practitioner: the one it already had, else a copy of the
   settings of the practice's agenda at that address, else a new one with the specialty's usual
   reasons, home visits left out;
2. the practice's own agenda at that address, if there is one, stops taking bookings;
3. the appointments that agenda already holds **stay with the practice**, unless the practitioner
   chose to hand them over. They say it when they accept, or when they ask.

Online booking starts closed: the structure's owner checks the hours and the reasons, then opens it.
The practice cannot open a second agenda at that address while the agreement stands.

### Who does what

| Person                                         | Day, week, requests, appointments, blocks | Settings of an agenda | Who hosts what, access log | Page and hours |
| ---------------------------------------------- | ----------------------------------------- | --------------------- | -------------------------- | -------------- |
| Structure's owner                              | every agenda it runs                      | yes                   | yes                        | yes            |
| Page manager (`practitioner` role)             | every agenda it runs                      | no                    | no                         | yes            |
| Secretary (`assistant` role)                   | every agenda it runs                      | no                    | no                         | no             |
| The practitioner (owner of their own practice) | their own agenda there                    | no                    | ends their own agreement   | no             |
| Their practice's assistants, their locum       | nothing                                   | no                    | no                         | no             |

The team works from **Today's agenda** (`/pro/structures/{id}/agenda`): one day across every
professional, the requests to answer, and a filter by professional, which adds the week and the entry
of appointments. The practitioner finds the agenda in their own Today and week, next to theirs, under
the structure's name. They are not a member of the structure's team: their access is narrowed to that
one agenda on every request (`hostedAgendasOf`), like a replacement's. When a structure's agenda
cannot be read, theirs is shown all the same, and the page names the one that is missing.

Fees and payment methods shown to patients are read from the practitioner's own page: only they state
them. A new booking is notified to the structure's team and to the practitioner.

### What goes with the agenda

| Module                                                   | On an agenda a structure runs                                                                                                                                                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Messages with patients](./patient-messages.md)          | Whoever sees the appointment reads and answers: the structure's team and the practitioner. The thread opens from the appointment or the notification. The list **Patients' messages** and its unread count are for practices only |
| [Reminders by text message](./sms.md)                    | The structure's owner turns them on, from the settings of an agenda, for every agenda the structure runs. They leave under the structure's name and count in its caps                                                             |
| [Paid services](./billing.md)                            | A structure cannot subscribe yet. With `FEATURE_BILLING` on, its text reminders are therefore refused and the setting is not shown                                                                                                |
| [Rounds of home visits](./home-rounds.md)                | The structure's team and the practitioner read and change the round of an agenda: from **Today's agenda** once a professional is chosen, and from the practitioner's own round. The structure's owner sets how travel is counted  |
| [Consultations by video](./teleconsultation.md)          | The structure's owner says which types are held by video. Only the practitioner whose agenda it is enters a consultation. The team, its owner and its page managers included, sees who waits                                      |
| [Phone assistant](./voice-assistant.md)                  | For practices only. It neither offers nor books times of an agenda a structure runs, even for the same practitioner                                                                                                               |
| Google, Microsoft and other calendars the agenda follows | The practitioner's own, linked from their practice's agenda only. A structure can neither link nor see one                                                                                                                        |

### Never booked twice

The database refuses two overlapping entries for one practitioner, whatever the calendar or the
organization (`care.appointments_no_overlap`), and every write takes the practitioner's lock. A
booking at the structure therefore closes the time at the practice, and the other way round. Each
side's free times leave out what the other holds, without saying why: the practice sees only that the
time is not free.

### For patients

The structure's page gives the next free time of each professional it runs the agenda of, with a link
to the usual booking panel set on that address. The practitioner's page offers every place, theirs
and the structures'. Nothing is loaded in addition on either page.

## Who can read what

An appointment is encrypted with the key of the organization that owns its agenda
(`ENCRYPTION_KEYS`, [self-hosting](./self-hosting.md)), and every read is written in that
organization's access log. The practitioner reads the hosted agenda with the structure's key and in
the structure's log.

| When                                          | The structure's team                                        | The practitioner                                                                                                                                   |
| --------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before the agreement                          | Nothing of the practitioner's agendas                       | Their practice's agendas                                                                                                                           |
| Accepted, appointments kept                   | What is booked from then on                                 | Both. The earlier ones stay in their practice's agenda                                                                                             |
| Accepted, appointments handed over            | Those too, from the hand-over on                            | Both. The practice's assistants no longer read those moved                                                                                         |
| Ended, the structure honours the appointments | All of its agenda                                           | What starts after the agreement ended, until the last one; the appointment under way then, until its end (a call by video, until somebody ends it) |
| Ended, the appointments handed over           | What had already started or was past. No longer those moved | Those moved, in their practice's agenda; not the structure's past                                                                                  |
| The agreement is over                         | Its own past appointments, until the agenda's retention     | Nothing of the structure's agenda                                                                                                                  |

A **hand-over** takes the appointments and requests that have not started, and the blocks. Each
one is decrypted and encrypted again under the key of the organization that receives it, in the same
transaction as its move. It keeps its identifier: the patient's link and emails go on working, and no
email is sent. Both access logs say so: `agenda_handover` in the one that gives, `agenda_received` in
the one that receives. What is past never moves.

What belongs to an appointment moves with it: its history, its emails to come, the patient's consent
to a text reminder and the messages exchanged, encrypted again like the rest. The former side keeps
no notification of a message it can no longer open; the new one is told of those still unread. A text
reminder that has not left goes under the new side's choice, name and cap. One that has left stays
counted, and billed, where it was, and no second one is sent.

- **Home visits** keep what the round needs: whether their time may move, and the hash of their
  commune, made again with the key of the organization that receives them.
- **Consultations by video** stay so, with the same link. The type they were booked with is copied as
  a type held by video. A call already open before its time stays with the side that holds it, like an
  appointment that has started; when a structure closes, it goes to the practice, which ends it.
- **The code given on the phone** goes too. It cancels only on the line of a practice that has the
  appointment: once a structure has it, the assistant answers that it finds no such appointment, and
  the patient calls the structure. The code works again if the appointment comes back.

When the receiver gets a copy of the agenda's settings, it has the same types held by video and the
same way to count travel. An agenda it already had there keeps its own. Calls, transcripts and
messages of the phone assistant stay with the practice whose line it is.

`APPOINTMENT_TABLES` (`hand-over.ts`) says what happens to each table. `hand-over.test.ts` reads the
schema and fails on a table of `care` nobody decided for.

## When it ends

Nothing below cancels an appointment silently.

| What happens                                                                                           | The agenda                                                                                      | The appointments to come                                                                                    |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| The structure ends it                                                                                  | Takes no more bookings; its blocks are lifted                                                   | The owner chooses: honour them, or hand them over to the practice                                           |
| The practitioner leaves                                                                                | The same                                                                                        | Stay with the structure, which may hand them over later                                                     |
| The structure closes, or its owner deletes the account with it                                         | Closed                                                                                          | Go to each practitioner's practice. Where no practice is left, cancelled, and the patient gets an email     |
| The structure is handed over to a manager                                                              | Goes on; private calendar feeds are revoked                                                     | Unchanged                                                                                                   |
| The practitioner deletes their account, removes their page, or their page is verified for someone else | Takes no more bookings; the structure is notified                                               | Stay with the structure, which sees the patients or writes to them. The former owner reads nothing any more |
| The structure's page is verified for someone else                                                      | Goes on under the new owner; the former team reads nothing any more and its feeds are revoked   | Unchanged: they belong to the structure, not to its team                                                    |
| The establishment leaves FINESS+                                                                       | Goes on: its team keeps its space while its claim stands. Its owner closes it to end everything | Unchanged                                                                                                   |

While appointments are still expected the agreement is `ending`: both sides see it, nothing new can be
added. `jobs:tick` deletes it after the last one.

## Where it is

| Path                                                  | What                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------- |
| `packages/db/src/schema/structures.ts`                | Professionals presented                                                   |
| `packages/db/src/schema/structure-agendas.ts`         | Agreements on agendas                                                     |
| `apps/web/src/server/structures/`                     | Claim, team, page, links                                                  |
| `apps/web/src/server/structures/agendas/service.ts`   | Asking, answering, ending                                                 |
| `apps/web/src/server/structures/agendas/hand-over.ts` | Moving an agenda between two organizations                                |
| `apps/web/src/server/structures/agendas/lifecycle.ts` | Closures, pages lost, clean-up                                            |
| `apps/web/src/server/structures/agendas/access.ts`    | What the practitioner reaches of a hosted agenda                          |
| `apps/web/src/trpc/routers/structure-agendas.ts`      | Procedures; the agendas themselves go through `agenda.*` and `calendar.*` |

## Limits

- Once the practitioner's account or page is gone, nobody of the structure can hold the consultations
  by video still booked: its team cancels them, or agrees on a visit with the patient.
- France only, for the establishments of FINESS+ that can be claimed.
- One agenda per practitioner and structure. An establishment with several FINESS numbers has several
  pages, each with its own agreements.
- The calendar a practitioner links to their practice's agenda closes its busy times everywhere, but
  only their practice's appointments are written to it. The private feed is per agenda: the
  structure's owner makes the one of an agenda it runs.
- A practitioner without a claimed page cannot have an agenda run by a structure: nobody could agree.
- Contracts between a structure and those who work there are theirs. Apercura records the agreement on
  the agenda, nothing else.
