# Consultations by video

A practice can hold some of its appointment types by video, on a media server the instance runs
itself ([LiveKit](https://docs.livekit.io/transport/self-hosting/), Apache-2.0). Off by default:
without `FEATURE_TELECONSULTATION=true` the pages answer 404 and the procedures `NOT_FOUND`.

> **Do not switch it on before the app and the media server are hosted by a certified host of
> health data** (HDS in France, or what your country requires). The sound and picture of a
> consultation are health data, as is the fact that it took place. Nothing in the app checks this.

This is the call and its waiting room. Payment, prescriptions, documents and recording are not part
of it, and using it does not by itself meet the rules your country sets for care at a distance.

## How it works

1. The owner marks an appointment type as held by video, in the booking settings. Only types at the
   practice can be: a home visit cannot. Appointments already booked keep their place.
   The link goes by email, so the phone assistant does not book these types, and the agenda warns
   whoever enters such an appointment without the patient's address.
2. The patient's emails and their appointment page carry a link, `/{locale}/rdv/teleconsultation`,
   with the token of the appointment page in its fragment, which browsers never send to a server.
   No account, nothing to install.
3. The link opens 10 minutes before the appointment and closes 30 minutes after its end. The page
   shows the country's emergency numbers, checks the camera and the microphone (neither is
   required), then holds the patient in the waiting room. Until they are let in, the media server
   knows nothing of them.
4. The practitioner opens the appointment in the agenda, sees whether the patient waits, opens the
   room and lets them in. Both can turn their microphone and camera off and leave; the practitioner
   can also share a screen, and ends the call for both.

A call under way does not stop with the link: until the practitioner ends it, and for two hours after
the planned end at most, whoever loses the connection can come back. The room is then closed.

Owners, practitioners and a locum within their access can hold a call. An assistant sees who waits
and cannot enter. On an [agenda a structure runs](./structures.md#what-goes-with-the-agenda), only the
practitioner whose agenda it is can enter.

## Access

- A room has a random 256-bit name, is made for one appointment and two participants, and is
  deleted when the practitioner ends the call. A call opened again gets a new one.
- Each side gets an [access token](https://docs.livekit.io/frontends/authentication/tokens/) when it
  connects: signed by the app, for one room and one role, valid for two minutes. Its only identity
  is `practitioner` or `patient`. No name reaches the media server.
- The media server must have `room.auto_create: false`, so that a token still valid cannot open a
  deleted room again.
- The camera, the microphone and the media server are allowed on the two pages of a call only
  (`Permissions-Policy` and `Content-Security-Policy`).

## What is kept

`care.video_consultations` holds when the call started and ended, and whether each side came, as a
role. The room's name and the waiting times are erased when the call ends or, at the latest, by the
`video-calls` job, and the row with the rest of the appointment's details. Opening, admitting,
joining and ending are in the practice's access log. The name of a room is never logged by the app.

Media is encrypted between each browser and the server (DTLS-SRTP), and the server can read it: it
is not end-to-end encrypted. This is why the server has to be yours.

## The media server

`docker/compose.livekit.yml` runs one node; its header has the ports to open and the notes on TURN.

1. Point two names at the host, such as `media.example.org` and `turn.example.org`.
2. Create a key pair: any identifier for the key, and `openssl rand -hex 32` for the secret.
3. Add to `docker/.env.selfhost`:

   ```sh
   FEATURE_TELECONSULTATION=true
   LIVEKIT_URL=wss://media.example.org
   LIVEKIT_API_KEY=apercura
   LIVEKIT_API_SECRET=…
   LIVEKIT_NODE_IP=203.0.113.10
   LIVEKIT_TURN_DOMAIN=turn.example.org
   ```

4. Serve `media.example.org` over HTTPS with your reverse proxy, passing requests and WebSocket
   upgrades to `127.0.0.1:7880`. Caddy needs only `reverse_proxy 127.0.0.1:7880`. Leave the path
   out of its access log: the browser's token is in the query string.
5. Start the media server, then recreate the app and the scheduler.

The app calls the same address over HTTPS to create and delete rooms: its container has to reach
it. If it does not answer, a practitioner cannot open a call and is told so; a call that has ended
is over for the app at once, and the job deletes its room later.

### Before you switch it on

**A real call has never been tried with this code**: the automated tests answer in place of the media
server, so they cover who may enter, the waiting room and the end of a call, not the picture, the
sound or the compose file above. Hold one yourself first, with invented details, on an instance
patients do not use:

1. Book an appointment of a type held by video that starts within ten minutes, and open both sides on
   two different networks, one of them a phone's.
2. Check that each side sees and hears the other, then turn each control off and on, and share the
   practitioner's screen.
3. Cut one side's network for a few seconds, then for a minute: it reconnects, or offers to.
4. Open the same side in a second window: the first one must say the call is open elsewhere.
5. Try again from a network that blocks UDP, to check TURN.
6. End the call: both pages must say it has ended.
