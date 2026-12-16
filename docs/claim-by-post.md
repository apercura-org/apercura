# Claiming a page with a code sent by post

The register gives every practice a postal address. A practitioner, or the person in charge of a
health centre or a maison de santé, can ask for a letter to that address; the code it carries proves
that they receive its mail. It is one more proof next to Pro Santé Connect, the registry's email
address and a document with a call to the registry's phone number.

- **Off by default**: `FEATURE_CLAIM_BY_POST=true` turns it on ([configuration](./configuration.md)).
  Off, the pages answer 404, the procedures `NOT_FOUND`, and nothing links to them. The cleanup
  below runs either way.
- **France only**: the claim policy of the other markets does not list this proof
  (`packages/core/src/claims.ts`).
- **It needs people**: an administrator prints the letters, posts them and says so. Turn it on only
  if somebody does it every week.
- It also needs `ENCRYPTION_KEYS`, `ENCRYPTION_ACTIVE_KEY` and `BLIND_INDEX_KEY`: without them it
  stays off.

## What the claimant sees

1. On the page of their claim, the address the letter will go to: the register's, shown as such.
   Nobody can type or change one. A wrong address is corrected in the register, or another proof is
   used.
2. Where the letter stands: asked for, posted (with an email), returned (with an email), cancelled.
3. Once it is printed, a field for the code. An email reminds them once, 7 days before the code stops
   working.

The letter prints a short address, `/fr/pro/courrier`: after signing in, it leads to the claim whose
code is awaited.

**A practitioner's page.** The right code verifies the claim, through the same function as the other
proofs: same notices, and booking opens 7 days later. When the page has an owner, the claim is a
contest and goes to the administrators, whatever the proof; if they accept it, the former owner is
told by email as after any contest.

**A structure's page.** The address proves the place, not that the person may act for it. The code
stands for the call to the register's number, so a structure the register has no number for can be
claimed; the document that names the person in charge, or their mandate, is still needed, and an
administrator always decides.

**Which address.** A practitioner's main activity first, then the others, among practices and health
centres: a hospital's mail room proves nothing. A structure's is its own. It must have a street or a
post-office box, a five-digit postcode and a town. A place added by the owner of a page never counts.

## Rules

| Rule                 | Value                                                            |
| -------------------- | ---------------------------------------------------------------- |
| Letters under way    | one per page and account                                         |
| Letters per page     | 3 over 365 days, whoever asks                                    |
| Letters per account  | 5 over 365 days, whatever the pages                              |
| Requests per account | 5 a day, those given up included                                 |
| Code                 | 8 characters, without `0 O 1 I L 2 Z 5 S 8 B U V`                |
| Validity             | 30 days from the print, counted again from the day it was posted |
| Wrong codes          | the fifth ends the letter; 20 codes an hour per account          |
| Uses                 | one                                                              |

The limits per page and per account count the letters posted or waiting to be: one given up or
cancelled before it left costs nothing.

**The address is the one of the day of the request.** If the register no longer holds it when the
file is printed, when the code is typed, or when the job runs on a letter not posted yet, the letter
is cancelled and another can be asked for. Accents, case and punctuation do not count, nor does the
name of the practice or the floor.

## The administrators' side

`/pro/admin/courriers` lists the letters to post, by day of request (Paris time), then those under
way. The usual alert says when there are new ones (`ADMIN_NOTIFY_EMAIL`).

1. **Print.** One PDF per day, one sheet per letter, printed on one side. Read the names first: the
   claimant's is typed by them. Downloading the file again gives the same letters. Each letter in a
   downloaded file is written to the audit log (`claim_letter.print`).
2. **Post.** Fold each sheet in three, use a window envelope (DL, 110 x 220 mm, window on the right),
   check that the whole address shows, then mark the letters as sent. The claimants are told. Up to
   five lines always show; a longer address may need an envelope without a window.
3. **Follow.** When the post brings an envelope back, find its reference in the list and mark it
   returned. A letter can also be cancelled at any time.

Delete the file once it is printed: it holds the codes. An administrator cannot print, mark or cancel
the letter of their own claim: another one does.

The letter is in French. It names the addressee as the register does, says who asked, gives the code
and the address where to type it, and what to do if nobody asked: nothing, the code alone opens the
page. It carries no link to follow, no picture and no tracker. Its sender is `LEGAL_PUBLISHER_NAME`
and `LEGAL_PUBLISHER_ADDRESS`, where the post returns it, and its contact `LEGAL_CONTACT_EMAIL`.

## How it is stored

`directory.claim_letters` (migration 0083), one row per letter, for the app alone: neither the import
nor the read-only role can read it.

- The code is kept as an HMAC, compared in constant time. Its key is derived from `BLIND_INDEX_KEY`
  and it is bound to the letter: the database alone does not let anyone try every code. The print
  needs the code itself, so an encrypted copy (platform key, bound to its row) stays until the letter
  is posted, then is deleted. No page, email, log nor export ever shows it. The hash is deleted when
  the letter ends. A letter nobody prints has no end date: it waits until the claimant gives it up,
  an administrator cancels it or the claim is decided.
- A key rotation encrypts the copies again (`jobs:tick rotate-keys`).
- `jobs:tick claim-letters` ends the codes past their 30 days, cancels the letters whose address
  changed before they were posted, sends the reminders, and deletes a row 12 months after its
  letter's end: the yearly limits count on it. Withdrawing or deciding the claim ends its letter;
  deleting the claim, the page or the account deletes it.

## Another way to post

`LetterProvider` (`apps/web/src/server/claims/letters/provider.ts`) is where a postal service with an
API would fit: it receives the id of a letter just asked for and answers `queued` or `sent`. The
manual queue is the only one implemented, and no outside service is called. A provider would be one
more recipient of names and addresses: the [records of processing](./legal/records-of-processing.md)
(C-3b) would have to say so first.
