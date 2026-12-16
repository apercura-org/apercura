# Messages between a practice and its patients

A practice and the patient of an appointment can write to each other about that appointment. It is
off by default (`FEATURE_PATIENT_MESSAGES`), and nothing without online booking (`FEATURE_BOOKING`).
It shares nothing with the [messages between professionals](./messaging.md), which must not hold
patient data: neither tables, nor keys, nor pages, nor alerts.

> **These messages are health data.** Switch the feature on only where everything that stores them
> (the database, its backups, the server that runs the app) is hosted under a certification for
> health data: HDS in France (article L.1111-8 of the Code de la santé publique). Encryption in the
> application does not replace it. See [Health data and HDS](./self-hosting.md#health-data-and-hds).
> Also confirm what the privacy notice says of them (`LegalModules.privacy.patientMessages`), and
> complete the processor agreement and the impact assessment first.

## What it is, and is not

- One conversation per appointment, which ends with it. There is no way to write to a doctor
  without an appointment, and no list of contacts.
- Plain text, 1,000 characters a message, 200 messages a conversation, no attachment.
- Apercura never answers, sorts, interprets or forwards a message, and gives no advice.
- It is not for emergencies. The patient's page says so before the field, with the emergency
  numbers of the practitioner's country (15 or 112 in France), and says that an answer may take
  several days.

## Who writes, and until when

|            | Patient                                                            | Practice                                                                           |
| ---------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| From where | The page that manages the appointment, by its signed link (`/rdv`) | The appointment in the agenda, or **Patients' messages** in the practitioner space |
| Needs      | The agenda's switch, and an address the patient confirmed          | The right to write in the agenda, and the same confirmed address                   |
| Until      | 30 days after the end of the appointment                           | The same                                                                           |
| Stopped by | The practice closing the conversation, a cancelled appointment     | The same                                                                           |

The switch "Patients may write to the practice" is in the settings of each agenda, off until
someone turns it on. With it off, the practice can still write: the patient reads, and is asked to
call.

An appointment whose address the patient has not confirmed has no conversation. The practice may
have mistyped it, and the messages would reach a stranger.

Closing a conversation stops both sides at once; what was written can still be read. The practice
can open it again. Cancelled, declined and lapsed appointments take no new message either.

Anybody who sees the appointment in the agenda sees its messages: the owner, the practitioners and
the assistants of the practice, and a locum with a temporary access, only for the appointments that
access covers. On an [agenda a structure runs](./structures.md#agendas-a-structure-runs), those are the
structure's team and the practitioner, who open the conversation from the appointment or from the
notification: the list **Patients' messages** is for practices only. Managing a page without its
agenda gives no right to them.

## Alerts

- **The practice** gets a notification in its practitioner space (`FEATURE_NOTIFICATIONS`), with the
  day and the hour of the appointment: never a name, never a word of the message. It has a topic of
  its own (`patient_messages`), whose e-mail is on unless a member turns it off: the booking e-mails
  tell the practice of everything else, not of this. An e-mail of the topic leaves at most once an
  hour. The agenda also marks the appointment, in words.
- **Turn `FEATURE_NOTIFICATIONS` on with this feature.** Without it, the marks in the agenda are the
  only sign, and a message can be missed.
- **The patient** gets an e-mail saying that their practice wrote, with the link to the page. It
  holds neither the text, nor the name of the patient, nor that of the practitioner.
- One alert until the conversation is read: ten messages in a row make one e-mail. For the
  practice, the first member who opens it settles the alert of the others.
- On an agenda a structure runs, its team and the practitioner are alerted, like a practice's team.

## Limits

- A patient can write 10 messages an hour to one practice, counted on the blind index of their
  address, whatever the appointment or the link (`BOOKING_LIMITS.messagesPerPatient`).
- The manage page keeps its own limit of 30 calls an hour per client address. It has no proof of
  work, here as for a cancellation: nobody reaches it without the 256-bit token of the link.

## Data

| Where                       | What                                                                    |
| --------------------------- | ----------------------------------------------------------------------- |
| `care.message_threads`      | One row per appointment: how far each side has read, when it was closed |
| `care.appointment_messages` | The messages: number, side, member who wrote, encrypted text            |
| `care.calendars`            | `patient_messages_enabled`, the switch                                  |

The text is encrypted like the patient's details (AES-256-GCM, the data key of the practice, bound
to its row by `appointment_messages.text_enc.<id>`), and only `server/phi` decrypts it. Each reading
writes a row in the practice's access log before the text is returned, named after the appointment:
it counts in the alert raised when somebody reads more than 500 records in an hour. The import and
the read-only database role have no access to either table.

### Retention and erasure

- The messages are deleted when the patient's details of the appointment are erased: at the end of
  the retention set for the agenda (30 to 365 days), by `jobs:tick purge`, whether or not the
  feature is on.
- Closing a practice deletes them with its appointments, then destroys its data keys.
- An appointment handed over between a practice and a structure takes its messages along, encrypted
  again under the key of the one that receives it. The other can no longer read them.
- A member who deletes their account leaves the messages to the practice, without their name.
- The copy of an account's data holds the messages that account wrote in the practices it is still
  a member of; never those of the patients, nor who they are.

Switching the feature off hides the messages at once, everywhere. They stay in the database until
their appointment's retention: switch it off for good only after telling the practices.

## Code

| Part                      | Where                                                          |
| ------------------------- | -------------------------------------------------------------- |
| Who may write, and when   | `packages/core/src/booking/messages.ts`                        |
| Tables                    | `packages/db/src/schema/patient-messages.ts`, migration `0075` |
| Service                   | `apps/web/src/server/booking/patient-messages.ts`              |
| Encryption and access log | `apps/web/src/server/phi/index.ts`                             |
| Procedures                | `booking.manage.sendMessage`, `agenda.messages.*`              |
| Patient's page            | `apps/web/src/components/booking/appointment-messages.tsx`     |
| Practitioner space        | `apps/web/src/components/pro/agenda/message-thread.tsx`        |
