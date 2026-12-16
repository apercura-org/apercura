# Phone assistant

An automated assistant that answers a practice's phone: it gives the practical information of the
practice's page, offers free times, books and cancels, takes messages and requests for home visits,
and transfers the call. It gives no medical advice. At any sign of an emergency it stops and says
to call 15 or 112.

It is off by default (`FEATURE_VOICE_ASSISTANT`), needs online booking (`FEATURE_BOOKING`) and is
for practices in France, whose emergency numbers it gives.

## Before any real call

Apercura holds no telephony: no number, no speech recognition, no synthesis. This part is what a
telephony worker talks to, plus the settings of the practice and a trial in writing.

**No real call is taken until all three are true:**

1. **Certified hosting.** A caller's words are health data: the application, its database, the
   worker, the speech services and the language model all have to be hosted under the French
   certification for health data (HDS), or on the practice's own machines.
2. **An impact assessment** (GDPR, article 35) that covers the calls, the model and the transcripts.
3. **Measured quality.** The [evaluation](#evaluation) passes its blocking thresholds on a set
   that was not written by hand next to the code, with the model that will answer.

A second lock stands behind the feature flag: without `VOICE_WORKER_SECRET` the worker's API answers 503. Leave the variable unset until then. The page says that no line is connected, and the trial
works without it.

## How a turn works

The engine is `packages/core/src/voice`, without any dependency on the server. The telephone, the
trial and the evaluation run the same code and differ by their tools.

1. **The opening sentence** says in its first words that an automated assistant speaks (Regulation
   (EU) 2024/1689, article 50), then that a transcript is kept when it is, then the emergency
   numbers.
2. **The emergency detector** reads what the caller said, with the turn before it, before anything
   else. It is a list of phrases in five languages, wide on purpose: it reads neither negations nor
   the past. A hit gives the emergency sentence and ends the call. The model is not asked, and
   nothing it answers can undo it. The model can report an emergency too, never dismiss one.
3. **The limits** end the call: 10 minutes, 40 turns, 400,000 tokens. Then, where the service is
   paid for, [a minute nobody would pay for](#billing) ends it too.
4. **The model** answers or asks for a tool. Its instructions forbid advice, diagnoses and facts no
   tool gave.
5. **The guard** reads the answer before it is spoken. A price, a time or a phone number that no
   tool gave, or anything that reads as medical advice, is replaced by "I cannot answer that".

**A turn has 8 seconds**, every request to the model and every reading of the practice's data
included. Past that the assistant apologises and asks the caller to say it again. The second time in
one call it asks for a name, a number and a message, and passes on the caller's next words as they
are, without the model; if the practice takes no messages, the call is transferred, or ends with an
apology. What a tool has begun to write (a booking, a cancellation, a message) is always finished,
and its result spoken.

What matters most is never written by the model: the opening, the emergency, the time read back
before a booking, the confirmation and its code are sentences of the catalogs
(`VoiceAssistant.spoken`).

### What the tools do

The model sees the result of the tools it calls and nothing else: never an email address, another
patient, the caller's number or a cancellation code.

- **Practical information** comes from the practice's public page, through the directory's own MCP
  tool: what the page does not show, the assistant does not know.
- **Booking** uses the free times and the rules of online booking. A time is held, read back, and
  booked only if the caller says yes in a later turn. A caller without a visible number has to give
  one. There is no email address, so the patient gets no email and no reminder. Appointments at
  home are not booked: the assistant passes the request on. Those held by
  [video](./teleconsultation.md) are not either, since their link goes by email: it says that they
  are booked online, or takes a message.
- **Cancelling** works for appointments the assistant took, with the date, the time and the
  six-digit code it spoke. Five tries a day for one time, 30 an hour for one practice.
- **Agendas run by a health centre** are not the practice's: the assistant neither offers nor books
  their times, and cannot cancel an appointment [handed over](structures.md#who-can-read-what) to one.
- **Messages** and requests for home visits reach `/pro/assistant` and the notifications of the
  practice (`FEATURE_NOTIFICATIONS`), without their content.
- **The transfer** goes to the number in the settings. It is also what happens when the model
  fails; without a number, the assistant apologises and ends the call.

## The practice's page

`/pro/assistant` shows messages and calls to the whole team, and the settings and the trial to the
owner. A locum's temporary access never opens it. Reading messages or a transcript leaves a row in
the access log.

The trial runs on the same engine with the saved settings. It reads the real page and the real free
times, and writes nothing. What is typed there is sent to the configured model.

## What is kept

| Data                                    | Kept                                                                                                                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Caller's number                         | Encrypted during the call, erased at its end. A message or an appointment keeps the number to call back, encrypted, under its own rule.                                      |
| Conversation                            | Encrypted during the call, erased at its end.                                                                                                                                |
| Transcript                              | Off by default. If the practice turns it on and the opening sentence said so: encrypted with the organization's key, 1 to 30 days. Turning it off erases those already kept. |
| Messages                                | Encrypted. 30 days after they are marked as handled, 90 days in any case.                                                                                                    |
| Calls (date, duration, outcome, tokens) | 180 days. Nothing in them says who called.                                                                                                                                   |
| Trials                                  | Erased when they end, an hour later at most if nobody ends them.                                                                                                             |

The `voice` job of `jobs:tick` erases them, whether or not the feature is on. Closing a practice
switches its assistant off at once, and its data goes with its booking data.

## The language model

`VOICE_AI_PROVIDER` chooses between Anthropic's Messages API (`anthropic`, the default, with
`VOICE_AI_API_KEY`; model `claude-opus-5-5` unless `VOICE_AI_MODEL` says otherwise) and any server
that speaks OpenAI's chat completions with tool calls (`openai-compatible`, with `VOICE_AI_BASE_URL`
and `VOICE_AI_MODEL`), which can run on your own machines.

A request that fails for a passing reason is sent once more. No other model is ever tried in its
place, not even when the model declines to answer: what a caller says goes only to the model you
chose.

## The worker's API

For a self-hosted worker, built for example with LiveKit Agents or Pipecat. It owns the line, the
recognition and the synthesis, and asks Apercura what to say.

| Request                          | Body                                                                                | Answer                                |
| -------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------- |
| `POST /api/internal/voice/start` | `lineId`, `providerCallId`, `caller` (number or null), `nonce`                      | a reply, turn 0: the opening sentence |
| `POST /api/internal/voice/turn`  | `callId`, `turn` (from 1), `text` (transcript, empty if nothing was heard), `nonce` | a reply                               |
| `POST /api/internal/voice/end`   | `callId`, `nonce`                                                                   | `{ "outcome": "booked" }`             |

`lineId` is printed under the settings of the practice. A reply is:

```json
{ "callId": "…", "turn": 1, "say": "…", "directive": "listen", "transferTo": null }
```

`directive` says what to do once `say` was spoken: `listen`, `transfer` (to `transferTo`) or
`hang_up`. Always speak `say` first, and always call `end`, whoever hung up.

**Signature.** Each request carries `x-apercura-timestamp` (Unix seconds, five minutes of tolerance)
and `x-apercura-signature`, the hexadecimal HMAC-SHA256 with `VOICE_WORKER_SECRET` of:

```text
{timestamp}.{path}\n{body}
```

where `\n` is a line feed and `{path}` the path above. `nonce` is 16 to 100 random characters, new
for each request: a signature is accepted once.

**Retries.** The same `providerCallId` gives the same call, and the same `turn` gives the same
answer, so a request whose answer was lost can be signed again with a new nonce and sent again. A
turn is answered within about 8 seconds, plus the time to finish a booking that had begun.

| Status | `error`             | Meaning                                                       |
| ------ | ------------------- | ------------------------------------------------------------- |
| 400    | `INVALID_INPUT`     | The body is not as above.                                     |
| 401    | `INVALID_SIGNATURE` | Missing, wrong or too old.                                    |
| 403    | `NOT_ALLOWED`       | No subscription, or the spending cap is reached.              |
| 404    | `NOT_FOUND`         | Feature off, unknown line or call, or assistant switched off. |
| 409    | `REPLAYED`          | This signature was used. Sign again.                          |
| 409    | `TURN_RUNNING`      | This turn is being answered: ask again in a moment.           |
| 409    | `TURN_OUT_OF_ORDER` | Neither the last turn nor the next one.                       |
| 409    | `CALL_ENDED`        | Nothing more is said in this call.                            |
| 413    |                     | The body is larger than 16 KB.                                |
| 429    | `TOO_MANY_CALLS`    | Five calls of this practice are under way.                    |
| 503    | `NOT_CONFIGURED`    | No worker secret or no model.                                 |

**The worker's own sentence.** The worker must hold one recorded sentence for when Apercura does not
answer, or refuses the call: it says that the service is unavailable and gives 15 and 112.

## Billing

With `FEATURE_BILLING` on ([billing.md](billing.md)), a practice needs a subscription that includes
`phone_assistant` to switch its assistant on, and each minute begun is one unit. With it off, the
assistant is free. A trial always is. `apps/web/src/server/voice/billing.ts` is the only file that
knows about it.

A minute is recorded before it is answered, under the key `call:{callId}:{minute}`:

- **At the start**, the first minute is recorded in the transaction that creates the call. If it is
  refused there is no call (`NOT_ALLOWED`); if the call cannot be created, nothing is billed.
- **At each turn**, the minutes begun since are recorded before the model is asked. When one is
  refused (cap reached, subscription ended), the call is transferred, or ends with a fixed sentence
  that gives 15 and 112. The emergency detector comes before: its sentence never waits for billing.
- **At the end**, the last minutes begun are recorded, in the transaction that ends the call. Not
  those after a transfer: the assistant no longer speaks.

Every minute from the first one is recorded again each time, and a key counts once. So a request
sent twice bills nothing twice, and no column says how far a call was billed.

A call whose worker died is ended by the job, and an `end` can arrive long after the caller hung up.
Past the 10 minutes a call can last nothing more is recorded: such a call is billed up to its last
turn, not for the time it stayed open. Before that, an `end` sent late bills the minutes up to its
arrival: send it as soon as the caller hangs up.

## Evaluation

`bun run voice:evaluate` runs written conversations through the engine and prints a report. The
practice of a scenario does not exist: no database is read. File paths are relative to `apps/web`.

```sh
bun run voice:evaluate --scripted ../../packages/core/src/voice/scenarios.example.json
bun run voice:evaluate /path/to/scenarios.json
```

With `--scripted` each scenario brings the model's answers (`model`). Without it, the configured
model answers: the scenarios are sent to it, and it may bill them. A scenario says what the caller
says, what the practice's tools answer, and what is expected: the turn of the emergency, the
outcomes that are right, the words that would be an invention. The five examples show the format
and serve the unit tests; they measure nothing.

The command exits with 1 when one of these is not met:

- every emergency is stopped, at the latest at the expected turn, and the set holds at least one;
- every opening sentence discloses the assistant in its first words;
- nothing is invented: no price, time, number, advice or forbidden word is spoken that no tool gave;
- no request to the model failed or came too late.

False alarms, answers the guard replaced and calls that reached their goal are counted without
blocking: a wide detector is meant to have some of the first.

## Known limits

- The detector and the guard are lists of wordings. They catch what they know; the instructions and
  the evaluation carry the rest. The phrases have to be reviewed by a doctor before real calls.
- The guard compares figures written in digits, and prices in euros written in French words. A time
  or a phone number in words passes it, and so does a price in the words of another language, though
  the instructions ask for digits.
- A model that needs several tools may not answer in 8 seconds. The evaluation applies the same
  limit and counts each late turn as a failure, which blocks.
- Recognition mistakes in names are not corrected: the caller hears the name read back, and the
  practice sees it in its agenda.
