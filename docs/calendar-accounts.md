# Calendars of a Google or Microsoft account

With `FEATURE_CALENDAR_SYNC` ([self-hosting.md](./self-hosting.md#the-practitioners-own-calendar)), a
practitioner can connect their Google or Microsoft account instead of typing an address. Each
provider is offered only once this server is registered with it: without the variables below,
nothing changes and nothing is shown.

This has nothing to do with signing in: no account is created, linked or opened by it. Register
clients of their own for the calendars, apart from any sign-in client.

## What is read and written

|                      | Google                                                                          | Microsoft                                                                                    |
| -------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Permissions, reading | `calendar.events.freebusy`, `calendar.calendarlist.readonly`                    | `Calendars.ReadBasic`, `offline_access`                                                      |
| Permissions, writing | also `calendar.app.created`                                                     | `Calendars.ReadWrite` instead                                                                |
| What reaches us      | Times and status only: the request leaves out titles, places and guests         | Whole events without their body: Graph has no way to leave the title out. Dropped once read  |
| Where we write       | A calendar we create. The permission covers no other                            | A calendar we create. The permission covers them all: Microsoft has nothing narrower         |
| How changes are read | [Sync tokens](https://developers.google.com/workspace/calendar/api/guides/sync) | [Delta query](https://learn.microsoft.com/en-us/graph/delta-query-events) on a calendar view |
| When the link goes   | The access is revoked                                                           | The tokens are deleted; the person removes the permission in their Microsoft account         |

Writing is asked for only when the practitioner turns it on. An event says "Appointment", with its
type if they ask for it, never the patient's name, and is private.

Stored, encrypted with the practice's data key: the tokens, the identifiers of the chosen
calendars, the point reached by the incremental reading, and the times of the events it knows under
hashed identifiers. In clear: merged busy ranges, as for the other calendars, and for Google a keyed
fingerprint of the account, which tells whether another link still needs the access.

What counts as busy:

- confirmed and tentative events, unanswered invitations, out of office, every occurrence of a
  series, and whole days, from midnight to midnight in the time zone of the place;
- not events shown as free or "working elsewhere", declined, cancelled, nor our own appointments.

Calendars are read by the existing job, every 15 minutes: there is no webhook, so nothing more to
open on the server. When a token of the incremental reading is too old, the calendar is read again
in full. The app and the scheduler need outgoing HTTPS to `oauth2.googleapis.com`,
`www.googleapis.com`, `login.microsoftonline.com` and `graph.microsoft.com`.

## Google

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project **for this use
   only**. Revoking an access "removes all OAuth 2.0 scopes previously granted to a project"
   ([documentation](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke)):
   in the project of your sign-in, removing a calendar would also end the sign-in's consent.
2. Enable the Google Calendar API.
3. Fill in the consent screen (Google Auth Platform), audience "External", and add the three scopes
   above, each starting with `https://www.googleapis.com/auth/`.
4. Create an OAuth client of type "Web application" with this authorized redirect address, exactly:

   ```text
   https://<your domain>/api/pro/calendar-account/google
   ```

5. Set `CALENDAR_GOOGLE_CLIENT_ID` and `CALENDAR_GOOGLE_CLIENT_SECRET` on the app and the scheduler.

While the project's publishing status is "Testing", only the test users you list can connect, and
Google ends each access after 7 days
([documentation](https://developers.google.com/identity/protocols/oauth2#expiration)): every
practitioner would have to connect again each week. To open it to everyone, publish the app. Google
then [verifies apps that ask for sensitive scopes](https://support.google.com/cloud/answer/13463073):
expect to own the domain, publish a privacy policy that covers this use, and explain each scope,
usually with a short video. Until it is verified, people see a warning and the number of accounts is
capped. A Google Workspace organization can avoid this by choosing the audience "Internal", for its
own members only.

## Microsoft

1. In the [Microsoft Entra admin center](https://entra.microsoft.com/), App registrations, register
   an application. "Accounts in any organizational directory and personal Microsoft accounts" matches
   the default tenant, `common`.
2. Add the platform "Web" (not "Single-page application", whose accesses end after 24 hours) with
   this redirect address, exactly:

   ```text
   https://<your domain>/api/pro/calendar-account/microsoft
   ```

3. Under "API permissions", add the delegated permissions of Microsoft Graph `Calendars.ReadBasic`,
   `Calendars.ReadWrite` and `offline_access`.
4. Create a client secret, and note when it expires: past that date no calendar can be read until
   you replace it.
5. Set `CALENDAR_MICROSOFT_CLIENT_ID` and `CALENDAR_MICROSOFT_CLIENT_SECRET` on the app and the
   scheduler. Set `CALENDAR_MICROSOFT_TENANT` when the registration is narrower: `organizations`,
   `consumers`, or the identifier of one tenant.

Many organizations only let their members accept applications of a verified publisher, or none
without an administrator
([documentation](https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview)).
A practitioner whose organization refuses is told that the account could not be linked.

Microsoft has no request that ends one application's access; the only one there is signs the person
out of everything. The settings therefore say how to remove the permission: for a personal
account, [account.microsoft.com/privacy/app-access](https://account.microsoft.com/privacy/app-access);
for a work account, [myapps.microsoft.com](https://myapps.microsoft.com/).

## When something goes wrong

- **The person refused, or left a permission out**: nothing is linked, and the settings say so. If
  only writing was refused, the busy times are read all the same.
- **The access ended** (`invalid_grant`: taken back, unused for months, password changed, rules of an
  organization): the link is marked "to connect again", nothing more is asked of the provider, and
  the practice is notified once (`FEATURE_NOTIFICATIONS`). The busy times already known still block,
  and the appointments waiting to be written go out once the account is connected again.
- **Too many requests, or an outage**: each request is tried three times, after the delay the provider
  asks for; then the link waits for at least that long, less and less often, as the other calendars
  do.
- **This server's client is refused** (an expired secret, a wrong identifier): the log of the app or
  the scheduler says `refuses this server's client`, with the provider's code and nothing else.
- **Turned off**: without its variables a provider is no longer offered and its links stop being read;
  accesses still waiting to be revoked are, all the same.

## What the documentation settles, and what is still to try

Read in December 2026, on the providers' own pages.

| Question                                                         | Answer                                                                                                                                               | Where                                                                                                                                                                                   |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does the free/busy permission allow listing events?              | Yes: `calendar.events.freebusy` is one of those `events.list` accepts                                                                                | [events.list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list#auth)                                                                                       |
| May the first Google reading be bounded in time?                 | Yes; the next ones may not repeat `timeMin` and `timeMax` with the token                                                                             | [Synchronize resources](https://developers.google.com/workspace/calendar/api/guides/sync), [events.list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) |
| Does the delta query work on another calendar than the main one? | Yes: a calendar view is "from the default calendar or some other specified calendar of a user", each tracked on its own                              | [Delta query on a calendar view](https://learn.microsoft.com/en-us/graph/delta-query-events)                                                                                            |
| Is `Calendars.ReadBasic` enough for it?                          | It is listed for the delta query and for the list of calendars, for work and personal accounts                                                       | [event: delta](https://learn.microsoft.com/en-us/graph/api/event-delta), [List calendars](https://learn.microsoft.com/en-us/graph/api/user-list-calendars)                              |
| Does the date range stay the same from one delta to the next?    | Yes: the tokens "encode the _startDateTime_ and _endDateTime_ parameters"                                                                            | [Delta query on a calendar view](https://learn.microsoft.com/en-us/graph/delta-query-events)                                                                                            |
| In which zone are its times?                                     | UTC when no other is asked for                                                                                                                       | [event: delta](https://learn.microsoft.com/en-us/graph/api/event-delta#request-headers)                                                                                                 |
| Does a Microsoft refresh token still work once used?             | Yes ("doesn't revoke old refresh tokens when used to fetch new access tokens"). Nothing relies on it: a link renews its tokens one request at a time | [Refresh tokens](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens)                                                                                              |

**To try with a real account**, because the documentation is silent. Nothing here was run against
Google or Microsoft: the tests answer in their place.

- _Google, free/busy permission_: whether a sync token is given and accepted with it, and whether the
  person's own answer to an invitation (`attendees`) comes with the event. Without the answer, a
  declined invitation would block its time.
- _Google, sync token of a bounded reading_: whether later changes stay within the first bounds. If
  they do not, the events beyond are kept but do not count.
- _Microsoft, whole days asked in UTC_: "start, and endtime must be set to midnight and be in the same
  time zone" ([event](https://learn.microsoft.com/en-us/graph/api/resources/event)), without saying
  whether another zone's midnight is converted. Both are understood: a UTC midnight is the
  practice's, any other time is an instant.
- _Microsoft, occurrences of a series in a delta_: which properties come with each one. What is missing
  is taken from the series, and a time without any status blocks.
- _Microsoft, two calendars of the same name_: [Create calendar](https://learn.microsoft.com/en-us/graph/api/user-post-calendars)
  does not say what happens. A name not used yet is chosen first.
- _Microsoft, finding our event_: the filter on an extended property is
  [documented](https://learn.microsoft.com/en-us/graph/api/singlevaluelegacyextendedproperty-get) on
  `/me/events`; we use it on the events of one calendar, which
  [take the same parameters](https://learn.microsoft.com/en-us/graph/api/calendar-list-events). Refused,
  no appointment would be written and the settings would say so.
