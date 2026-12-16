# Rounds of home visits

A practice that visits patients at home can count travel from the distance between the towns it
serves, read the round of a day in order, print it, and be offered a shorter order. Apercura plans
nothing by itself: no appointment changes until the practice confirms each new time.

- **Off by default**: `FEATURE_HOME_ROUNDS=true` turns it on ([configuration](./configuration.md)),
  with `FEATURE_BOOKING`. The app and the scheduler both need it. Off, the page answers 404, the
  procedures `NOT_FOUND`, nothing links to them, and the fixed travel times apply as before. The purge
  runs either way.
- **Nothing changes for an existing practice** when the instance turns it on: each place of the
  agenda keeps its fixed travel times until its owner chooses the distance.
- **No map, no geocoding, no third party**. Distances are between the centres of communes, which the
  directory already holds. An address is never sent anywhere.

## Travel time

Each home visit type has a travel time (Agenda, Settings, Appointment types). In **Settings, Home
visit rounds**, the owner chooses for each place of the agenda:

| Choice            | Time kept between two appointments, one of them at home                         |
| ----------------- | ------------------------------------------------------------------------------- |
| Fixed (default)   | the travel time of the type                                                     |
| From the distance | worked out between the centres of both communes, never less than the fixed time |

The distance rule (`distanceTravelMin` in `packages/core/src/booking/travel.ts`):

1. the straight line between the two centres, times 1.3, since a road is not straight;
2. at 25 km/h in town or 50 km/h in the country, stops and parking included, as the owner chose;
3. rounded **up** to 5 minutes;
4. never under the travel time of the type (the floor), never over 4 hours.

Two visits in one commune keep the floor. Care at the practice counts from the practice's own commune.
A block and a busy time of the practitioner's own calendar have no known place: the floor applies.

The factor and the speeds are rough averages, not measures. They do not know traffic, a river, or the
time of day, and the centre of a large rural commune can be far from the patient. The page says so.

### One rule, offered and checked

The slot engine (`availableSlots`) and the check made by every write (`assertTravelFree`) use one
function, `distanceConflict`. It first applies the fixed rule, then asks for more room, so whatever it
accepts the fixed rule accepts too. The database's overlap constraint is untouched and still has the
last word. Property tests cover this in `travel.test.ts`.

Appointments already taken keep their times, even when the distance would now refuse them. The round
then says which ones cannot be reached in time.

### What patients are offered

A patient chooses a time before typing an address, so the page does not know their commune yet. A home
visit is offered only where it suits **every commune of the service area**:

- a time offered is never refused afterwards because of the address;
- nobody can learn where the practitioner's other patients live by trying one commune after another.

The price is fewer times offered in a wide area. A practice can split its area into two appointment
types, one for each side of it. An appointment the practice enters itself is checked with the commune
typed.

## A routing server (optional)

Without one, distances are straight lines. An instance can run its own
[OSRM](https://project-osrm.org) server, on OpenStreetMap data, for travel times by road. The steps
of [its own documentation](https://github.com/Project-OSRM/osrm-backend#using-docker):

```sh
mkdir -p osrm
# Put an extract of your area in osrm/area.osm.pbf first, for example one from download.geofabrik.de.
docker run --rm -v "$PWD/osrm:/data" ghcr.io/project-osrm/osrm-backend osrm-extract -p /opt/car.lua /data/area.osm.pbf
docker run --rm -v "$PWD/osrm:/data" ghcr.io/project-osrm/osrm-backend osrm-partition /data/area.osrm
docker run --rm -v "$PWD/osrm:/data" ghcr.io/project-osrm/osrm-backend osrm-customize /data/area.osrm
docker run -d --name osrm -v "$PWD/osrm:/data" ghcr.io/project-osrm/osrm-backend \
  osrm-routed --algorithm mld /data/area.osrm
```

Then set `ROUTING_URL` (`http://osrm:5000` when the container is on the network of the app) for the
app and the scheduler. Do not point it at a public server: those are for demonstrations, and the
communes a practice serves are its own business.

- Apercura calls the [table service](https://project-osrm.org/docs/v5.24.0/api/#table-service),
  `GET /table/v1/driving/…`, with the centres of communes and nothing else: no address, no patient, no
  practice.
- Only the job `travel-times` of `jobs:tick` calls it, never a page. It asks for the communes of the
  calendars that count travel from the distance, 50 by 50 (`osrm-routed` refuses tables of more than
  100 coordinates by default), for 30 seconds a run at most.
- Answers are kept in `care.commune_travel_times`, asked again after 90 days, and deleted after 180
  days without a new one.
- A pair without an answer, a server that is down, or `ROUTING_URL` removed: the straight line.
- Rounding and floor are the same as above. Road times come without traffic.

## The round of a day

`/pro/agenda/tournee`, linked from the agenda, for one place and one day (`?jour=YYYY-MM-DD`):

- the stops in order, with the time, the commune, the address and the telephone of home visits; care
  at the practice and blocks only say that the time is taken;
- the travel to each stop, the way back, and the total. It starts and ends at the practice. Travel is
  worked out from the distance here even when bookings use the fixed time;
- the stops that cannot be reached in time, and by how many minutes.

Members see it with the rights they have on the agenda: the page decrypts the same fields, for the same
reason, with the same row in the access log and the same limit of readings. The page is for members of
the practice; a structure's team has the same round for the
[agendas it runs](./structures.md#what-goes-with-the-agenda), and the practitioner finds those agendas in
theirs. The temporary access of a locum has no page of its own here; the procedures hold it to
its practitioner and dates, like those of the agenda.

**Printing** gives the round alone, without menus. The page reminds that the sheet holds names and
addresses.

**Open in the map app** hands the street and the commune to the map application of the device, through a
`geo:` address ([RFC 5870](https://www.rfc-editor.org/rfc/rfc5870)) built when the button is pressed.
The name and the lines after the first one (floor, door code) are left out, and the page says that the
application may send the address to its publisher. Some devices open no application for such an address,
so **Copy the address** stands beside it.

## A shorter order

A time given to a patient is fixed. The practice marks the visits whose time may move, then asks for an
order. Only confirmed visits still to come can be marked; a request is answered first.

`proposeRound` (`packages/core/src/booking/rounds.ts`) looks for the order with the least travel in
which every stop is reached in time, fixed stops keep their time, and the day neither starts earlier
nor ends later than it does now (a day whose travel does not fit today may end as late as its present
order needs):

- up to 9 stops, every order is compared;
- above, the nearest neighbour then 2-opt, which may miss the best order.

A moved visit stays as close to its own time as the new order allows. The opening hours are not
looked at: the new times stand between those of the same day.

The practice then ticks each new time. Those ticked are moved together or not at all
(`homeRounds.move`), through the same checks as any change of the agenda, so a time taken meanwhile is
refused. Each patient with a confirmed e-mail address gets the usual message of a moved appointment;
the page names the others, to call. A visit moved is fixed again.

There is no proposal when today's order already is the shortest, when no visit is marked, or when two
fixed visits are too close to each other whatever is done between them.

## Presets

With the feature on, physiotherapists, midwives and general practitioners are offered a home visit
preset among the appointment types (`homeVisitPresets`). Nurses already have theirs. They are starting
points: duration and travel time are the practice's to set.

## Data

| Table                       | Content                                                                 | Deleted                                  |
| --------------------------- | ----------------------------------------------------------------------- | ---------------------------------------- |
| `care.home_round_settings`  | the choice of each place of the agenda                                  | with the calendar                        |
| `care.home_visits`          | for a visit: a keyed hash of its commune, and whether its time may move | with the patient's details, by the purge |
| `care.commune_travel_times` | road times between commune centres, about nobody                        | after 180 days                           |

The commune of a visit stays encrypted on the appointment. The hash (HMAC-SHA256, a key for each
organization) lets the server compare it with the communes of the service area without decrypting
anything each time a patient looks at the free times. INSEE codes are public and few, so the key, which
is not in the database, is what protects it; the read-only database role cannot read the column. A
commune taken out of every service area since is no longer recognised: the floor applies to that visit.

Visits booked before the feature was on have no hash. It is written once, with a row in the access log,
when the owner chooses the distance.
