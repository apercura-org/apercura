# Territory pages

A department, an intercommunal body or a CPTS (a local association of health professionals) pays for
the page of its area: what its practices look for, who already practises there, and the body's own
words. It pays for a page and its support. Nothing here ranks, highlights or sorts a practitioner: no
query of a listing, of the search or of a practitioner's page reads the tables of this module.

- **Off by default**: `FEATURE_TERRITORIES=true` turns it on ([configuration](./configuration.md)).
  Off, the pages and the frames answer 404, the procedures `NOT_FOUND`, and nothing links to them.
- **France only**, as the [openings](./openings.md) and the [replacements](./locum.md) it prints.
- **Payers are public bodies**, never a practitioner, an establishment or a company. The app takes no
  payment: the agreement is made outside, and an administrator sets the page up.

## The public page

`/fr/remplacement/territoires/{slug}` (`/fr-en/locum/territories/{slug}`…) prints, in this order:

1. a visible line: who pays for the page, and that this changes no ranking;
2. the body's logo, text, contact and official website, when an administrator approved them;
3. with `FEATURE_OPENINGS` on, the area's openings that their practice shows to everyone, as the
   [national page](./openings.md#the-public-page) prints them and in its order;
4. with `FEATURE_LOCUM` on, the open replacements, as a number and days (below);
5. the area's facts, from the directory's own rows: practitioners and establishments by kind (someone
   who practises in two of its towns counts once), how many practitioners say that they take new
   patients ("fewer than 5" for one to four, as for the missions), links to the directory pages of
   the places chosen and to their pharmacies on duty. The kinds link to a listing when the territory
   is a single department or town.

The JSON-LD holds the page and its trail, nothing more. The page is in France's sitemap once it is
published. Before that, and once suspended, its address answers 404: there is no public page to mark
`noindex`, and the preview is in the practitioner space.

It is **rendered for each request**, not static: the flags are read when the server runs, and an
opening taken back or a page suspended must be gone at once. The area's facts are cached for a day
(`getTerritoryFacts`), under the tags of the listings, of its departments' hubs and
`territory:{id}`, which a change of its places expires. A shared cache keeps the page and the frame
for a minute. The proxy decides the 404 (`missingTerritoryPage`), because a page that renders per
request has already started to answer 200.

### What it says of replacements

A practice shows a mission to practitioners of its profession who take replacements, never to its
patients. The public page therefore never prints a name, a town, a profession, a fee or a text:

- the number of open missions, or "fewer than 5" for one to four;
- the days asked for, only when at least five different practices are looking, so that no day points
  at a practice whose practitioner is away.

## Which places

An administrator types official codes: department numbers (`29`, `2A`, `974`) and INSEE codes of towns
(`29019`, `97411`), 300 at most. Each is looked up in `directory.places`; a code no place bears is named in
the refusal. Only what was chosen is stored (`directory.territory_places`). What is inside is read
each time (`server/territories/area.ts`):

- a department holds its communes and arrondissements, by the department the source gives them, never
  by the first characters of a code;
- a city holds its arrondissements (Paris, Lyon, Marseille);
- a commune that merged is the one it merged into.

## Who does what

| Person                  | Where                    | What                                                                                     |
| ----------------------- | ------------------------ | ---------------------------------------------------------------------------------------- |
| Platform administrator  | `/pro/admin/territoires` | Creates, names, chooses the places, links editors, reviews the text, publishes, suspends |
| Editor of the territory | `/pro/territoire`        | Writes the text, the logo, the contact; sends them; reads the figures; copies the frame  |

Creating a territory creates its organization. An editor is an existing account with a confirmed
address and a second factor, linked by an administrator. Its role in the organization, `territory`,
is none of the practices' roles and opens nothing of a practice. The right is read from the database
at each call. An administrator who is not an editor cannot write in the body's name.

## Review

What an editor saves is a draft beside the page. "Send for review" makes it wait; any later change
makes it a draft again. An administrator approves or sends back **the revision on their screen**: if
the text changed meanwhile, the decision is refused and they read it again. An approval copies the
draft to the page; until then the page keeps its former text. A refusal needs a reason, which the
editors read. Nobody is notified by e-mail: the waiting texts are first in the administrator's list.

The text is plain, 4,000 characters at most, with a few formats (`territoryTextBlocks`): `## ` for a
heading, `- ` for a list, `**bold**`, an empty line between paragraphs. HTML and Markdown links are
refused. The logo is a JPEG, PNG or WebP of 5 MB at most, re-encoded without metadata; a replaced one
is deleted by `jobs:tick` once no page shows it.

The address of a page that was published never changes. Creations, changes, publications, suspensions,
editors and decisions are in the platform's audit log, as ids and counts.

## On the territory's own website

`/fr/widget/territoire/{slug}?theme=light|dark|auto` is the area's latest openings and the number of
replacements in one small document, without a script, a cookie or an image, which any site may frame. Editors copy
its code, and a plain link, at `/pro/territoire`. It answers 404 with the page.

## Figures

Editors read what the area has now and what each of the last twelve weeks brought: the public openings,
the missions, the pages claimed. Counts only. Openings are exact, since everyone can read each of them;
missions and claimed pages read "fewer than 5" from one to four. They count the rows that still exist.

## Data

| Table                        | Holds                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `directory.territories`      | Name, address, status, organization, and the approved text, logo and contact |
| `directory.territory_places` | The places chosen                                                            |
| `directory.territory_drafts` | The text being written, its revision, its review and the reason of a refusal |

They are in schema `directory` because they are about its places and hold public texts: nothing of a
patient (`care`) nor of a replacement (`locum`). The import has no access to them. The contact is a
department or a role, as the form asks. Deleting an account removes its link to the territory, and the
page stays. Nothing expires: a suspended territory is kept until an administrator of the database
deletes it.
