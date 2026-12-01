---

name: Apercura
description: The open directory and free booking tool for every registered health practitioner in Europe, drawn by the Astryx design system with Apercura's brand on top, in light and dark.
---

# Design System: Apercura

## Overview

**Creative North Star: "The Clear Practice Card"**

Every registered practitioner already has a page, filled in from the national register. The page answers one question first: what can I do next? Patients arrive worried, on a phone, often older; practitioners are busy and wary of platforms. The interface is calm, dense where it has to be, and honest about what it does not know.

Astryx draws the interface: density, surfaces, cards, elevation, control states. Apercura adds only its brand: the teal accent, the Allo typeface, the practitioner stamp, the seal, and its honesty conventions. When Astryx already has an answer, we use it as it comes.

Apercura is a public-interest project, not a government service: no Marianne, no tricolour, no DSFR component. It borrows what makes appointment apps easy (a search up front, quick ways in by specialty) and rejects the rest: no bright blue, no ratings or reviews, no paid ranking, no stock photos of people, no ads.

**Status.** The code is moving to this system over several PRs: the theme first, then thin component wrappers, tables, links and buttons, the page structure on Astryx's layout primitives, and the pro area and the booking flow last. Where the code and this file disagree, this file says where the code is going.

## Tokens

`packages/ui/src/astryx/apercura.ts` is the only source of colour, radius, type and motion. It is a `defineTheme` on Astryx's Neutral theme, generated from three `themePalette` seeds: the accent (teal), a cool neutral, and the danger red. `bun run --cwd packages/ui theme:build` writes the built theme to `packages/ui/src/astryx/built/` (generated, never edited); `theme:check`, run by the package's tests, fails when it is stale.

Values are read from `apercura.ts`, the built theme, or Astryx's docs (`cd packages/ui && bunx astryx docs tokens`). They are never copied into this file or any other doc.

- `packages/ui/src/styles/theme.css` keeps only the Tailwind aliases that point at Astryx variables, plus the stamp, closed-hatch and MapLibre rules.
- `packages/ui/src/tokens/index.ts` keeps only the map palettes.

## Colours

Colours are roles, not values. Astryx's semantic tokens carry them: the page body, surfaces and cards, muted backgrounds, primary and secondary text, the border and its emphasised form, the accent and the text on it, and the status colours (error first). All of them come from the three seeds.

- **The accent law.** The accent means the visitor's next step (search, book, call, confirm), a verified page, a booked slot, and the keyboard focus. On a patient page, that next step is the patient's. The practitioner's own actions there ("Revendiquer cette page") are secondary buttons, never the accent. A selection that is not a booking (a chosen date, a checked box, a selected tab, the current language) uses Astryx's native selected state, not the accent. The accent covers about 10 % of a screen or less. `apps/web/src/lib/stamp-law.test.ts` fails if the accent carries a step back, a cancellation or a removal.
- **The red law.** Red is for errors only, and every error also carries an icon and words.
- **The text law.** Running text is primary or secondary text, never the accent or red. Badges and the error line are the exceptions, and both also carry an icon or a border.
- **Contrast.** WCAG 2.2 AA in both themes. `packages/ui/src/tokens/tokens.test.ts` checks the pairs against the built theme.
- **What stays light in the dark theme.** QR codes (`apps/web/src/components/pro/qr-code.tsx`) and the share kit's poster preview stay dark on white, because scanners need it and print is white. Photos are dimmed slightly on a dark ground. Emails are not themed.

## Theme

Light, dark, or the system's (the default), chosen in the footer and remembered on the device (`localStorage`, key `apercura-theme`).

- `/theme.js` (`apps/web/src/app/theme.js/route.ts`, body in `apps/web/src/lib/theme.ts`) is a small same-origin script that every root layout loads in `<head>`, before the first paint. It sets `data-theme="light|dark"` on `<html>` when a choice is stored, and `data-js` always. It also drives the theme control, so the control ships no React code. The CSP (`script-src 'self'`) is unchanged.
- The root layouts print `data-astryx-theme="apercura"` on `<html>`. There is no `<Theme>` provider: it would be a client component, and the built theme's CSS needs only the attribute.
- The pages stay static: the HTML is the same for every visitor and theme, and no request reads the choice.
- `color-scheme` follows the choice or the system, and Astryx's `light-dark()` colours follow `color-scheme`. Without JavaScript the system decides and the theme control stays hidden.
- The map re-inks itself from the map palettes (`packages/ui/src/map/map-runtime.ts`) and follows a theme change while open.

## Typography

**Allo** (Josh Puckett, SIL OFL 1.1), the only family. A humanist-leaning grotesque with softened corners: calm and friendly without being cute.

- **Scale.** Astryx's type scale from an 18 px base, ratio 1.2. Body text is 18 px or more on patient surfaces, at most 65 ch wide.
- **Files.** `apps/web/src/fonts/allo/build.sh` cuts the variable font to what the site sets (weights 400 to 700, latin and latin-ext, plus `tnum`, `case`, `cv03`, `cv04`) and vendors it with `OFL.txt`. `apps/web/src/app/fonts.ts` loads it from the site's own origin with `font-display: swap`; the latin file is preloaded. The fallback in `apps/web/src/app/fonts.css` is Arial scaled to Allo's metrics, so the swap does not reflow.
- **Open Graph images** use static cuts in `apps/web/src/fonts/allo/og`, listed in `apps/web/src/server/og/font-files.ts`. Allo draws no Greek: Cyprus's images take it from Noto Sans cuts in `apps/web/src/fonts/noto-sans/og` (SIL OFL 1.1), never from a font fetched at render time. Each image is printed in the language of the page that shares it.
- **Legibility.** Body copy turns on the tailed l and the serifed I (`cv03`, `cv04`), so Il1 never read alike.
- **Figures.** Times, fees, counts, phone and register numbers use tabular figures.
- Hierarchy comes from size, weight and space, never colour. No capitals for emphasis, no tracked-out labels, no kicker above a heading.

## Logo

The symbol ("Pin a") is a round tile with one sharp corner, a map pin tipped onto its point, and a single-storey a whose counter holds a dot: the point of care. The wordmark is "apercura" in Allo. No cross, no snake, no state emblem.

- **Source.** One geometry, `packages/ui/src/brand/geometry.ts`, read by everything that draws the logo (`BrandLogo`, `BrandLockup`, `BrandSymbol` in `packages/ui/src/brand/logo.tsx`). The standalone files and the usage note are in `docs/brand/`; `brand.test.ts` keeps them equal to the geometry.
- **Colours.** Primary text for the tile and the wordmark, the accent for the dot. The dot is the one use of the accent outside the accent law: it is the brand, not an action. Mono files draw everything in the current colour.
- **Header.** `BrandLogo`: the symbol as inline SVG and the wordmark as live text, hidden from assistive technology. The link around it carries the name ("Apercura, accueil").
- **Icons.** `apps/web/src/app/icon.svg` is the scheme-aware favicon; `icon.tsx` renders 48, 192 and 512 px; `apple-icon.tsx` and `apps/web/src/app/brand/[file]/route.ts` render the app icon, the maskable icons and the Organization logo.
- **Use.** Clear space of a quarter of the symbol's height; never under 16 px high, and the symbol alone below about 24 px. Don't stretch, rotate, outline or recolour it.

## Layout

- One centred column, `max-width: 72rem`, on one ground: the surface (white, deep graphite in dark). No card per section: whitespace and a heading set sections apart, never boxes or rules.
- **The hero band, on the homes and the specialty hubs only** (the market homes, the international `/`, a market's specialty hubs such as `/fr/medecin-generaliste`). One band per page, full width, breaking out of the column (`apps/web/src/components/hero-band.tsx`; the hubs' is `compact`, with less padding and the headline size). White type (`--color-on-dark`), its quiet print in `--color-text-on-hero-secondary`, and the focus ring white on it. Its search bar is the one element with a soft elevation of its own (Astryx's `--shadow-med`). The colours come from the theme's own ramps (`apercura.ts`, `localTokens`) and are checked in `tokens.test.ts`. No other page has a band.
  - **Light**: the deep teal of `--color-background-hero` (a deep step of the accent's ramp), the search bar white.
  - **Dark**: no green ground. The band is a neutral surface one step lighter than the page (the neutral ramp), with a faint teal glow from the top (`--color-hero-glow`, the accent at 14 % alpha: the one gradient allowed) and a hairline where it meets the page. The search bar is raised one step further (`--color-background-hero-bar`) with a clear edge (`--color-border-hero-bar`) and its own lighter hints (`--color-text-hero-bar-secondary`). The teal lives in the actions: the search button, the quick links' edges, the focus ring.
- **Rhythm** (`apps/web/src/lib/rhythm.ts`), on Astryx's 4 px spacing scale: 8 within a group, 16 between related items, 24 to 32 between blocks, 48 to 64 between sections. A heading sits closer to its content than a section to the next. One left edge: the column's gutters.
- **Type** carries the hierarchy, in few sizes: the page title, the section title, 18 px body, small muted print.
- The shell (header, footer, pro area) is built from Astryx's layout primitives (`Layout`, `LayoutHeader`, `LayoutContent`, `LayoutFooter`, `TopNav`), not hand-made boxes.
- **The pro area** (`apps/web/src/components/pro/pro-shell.tsx`): the header (logo, sign out), then its navigation beside the page from 1024 px and under a "Menu" disclosure below. The navigation is Astryx's `SideNav` drawn by the server (`nav-item`, `nav-heading`): its groups of links, the current page on Astryx's selected fill, never the accent. Astryx's own `SideNav` shares its layer runtime with the booking panel's drawer, and printing it in the pro area splits the patients' booking bundle. Each view has one accent button, the practitioner's next step (open booking, publish the page, send the invitation); sections are a heading and one line, set apart by whitespace; dense data is a table; dialogs and the week grid are the only containers.
- The header holds the logo (28 px high), "Professionnels de santé" as a quiet button (Astryx's ghost button, 44 px), then the country menu and the language menu: two separate choices, the market and the language. On a phone the two menus take a second row.
- Every target is at least 44 px (52 px for large controls such as the search); the layout survives 400 % zoom.

### Page patterns

- **Practitioner page.** The stamp, then the next step first: the page's one contained block (a card with a border, no shadow), sticky in the side column from 1024 px. Then the places of practice, unboxed: name, address, the phone as a `tel:` link, the establishment, one quiet "Itinéraire" menu (three plain links without JavaScript) and a small map. Then the facts, label over value, spaced, not ruled, with one consolidated sources note under them. Then one quiet line for the practitioner ("C’est vous ? Revendiquer cette page") and small muted links. Related pages are plain link lists.
- **Every page** opens on one frame (`apps/web/src/components/page-frame.tsx`): the trail, the page title and its lead, then the sections on the page rhythm, with no band and no rule (the homes and the specialty hubs open on their hero band instead). A section is its heading, one line saying what follows, then its content (`PageSection`).
- **Listing.** Narrowing first: the places of the listing at the top, the first few as links with their counts and the rest behind a disclosure that works without JavaScript. Then the results as list items (`apps/web/src/components/results.tsx`): the name as the link and the profession, the place (its name, its address) under it, and its next action (call, the establishment, booking) on the right from 768 px and under the place on a phone. Then the pager (previous, next and the page numbers, 44 px targets), the figures, the establishments. Search results use the same list items.
- **Home.** One template for every market (`apps/web/src/app/[locale]/page.tsx`, `apps/web/src/components/home-sections.tsx`), a product landing page:
  - **The hero band**: the title, a lead with the market's real page count (from the cached overview), the search as one joined bar ("Qui ?" | "Où ?" | "Chercher", leading icons, the `hero` variant of the search), the country and "Autour de moi" as quiet controls under it, then a row of pill links to the six most common listings.
  - **By specialty**: tiles (a line icon per kind of care, the label, the count), eight shown and the rest behind a disclosure that works without JavaScript; then the largest places as a compact multi-column list and the directory by place.
  - **How it works**: three numbered steps beside the sample stamp.
  - **The commitments** as a row of icon, title and text; **the figures** as large numbers with their source and date, as many to a row as fit (two on a phone, five at most in the column), wrapping to more rows rather than squeezing a label under its width.
  - **The pro band**: a closing tinted panel (the muted ground) with a short pitch and a secondary button, never the accent: the hero's "Chercher" is the page's one accent action. On the muted band the button stands on the plain surface with the emphasised edge, so it does not fade into it.
  - A section with nothing to show is left out, heading and all.
- **Specialty hub.** The market-wide listing hub (`apps/web/src/app/[locale]/[specialite]/page.tsx`), shared by every market, in the home's language and shorter: the compact hero band (the trail, the listing's care-kind icon, the title, the count lead, and the search scoped to the listing: the joined bar with "Où ?" and the button only, the listing sent as `quoi` by the plain GET form, "near me" under it); the departments (or regions) as tiles with their counts, the largest first, closed by a tile to the directory by place; the facts as large numbers, drawn as the home's figures; the guides as a row of tiles; the market's other listings as pills.
- **Pills and tiles, on the homes and the specialty hubs only.** Pill links (Astryx's full radius) give quick access to the most common listings; tiles (the container radius, the border, no shadow) draw the specialty grid and the international home's country list. A tile is one link (or one link and its language links), never a card of actions.

## Elevation and shape

- **Astryx's elevation scale.** Overlays (menus, dialogs) take the theme's shadows. The one contained block of a page is a card with a border and no shadow. The hero's search bar is the one exception, on Astryx's medium elevation. Nothing invents its own shadow.
- **At most one container per page**: the next step on a practitioner's page. The homes and the specialty hubs have their hero band (the homes also their pro band), and tiles for their specialties, places, guides or countries. Everything else is separated by whitespace. A result in search or a listing is a list item.
- **Dense data is rows**: a table (`DataTable` on public pages, Astryx `Table` in the pro area) or a `List`, never a grid of cards.
- **Corners** come from the theme's radii. The stamp keeps its own.

## Components

Astryx components are used as they come, through thin wrappers in `packages/ui/src/components`. Check names with `cd packages/ui && bunx astryx component --list` and a component's guidance with `bunx astryx component <Name>`.

| Need       | Astryx component                                                                                               |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| Actions    | `Button` (primary is the accent, secondary, ghost; one primary per view), `IconButton`, `Link`                 |
| Fields     | `TextInput`, `TextArea`, `Selector`, `NumberInput`, `DateInput`, `TimeInput`, `Calendar`, `FileInput`, `Field` |
| Choices    | `CheckboxInput`, `RadioList`, `Switch`, `SegmentedControl` (theme switch, week or day)                         |
| Navigation | `Breadcrumbs`, `Pagination`, `TabList` and `Tab`, `DropdownMenu` (country, language, "Itinéraire")             |
| Overlays   | `Dialog`, `Drawer`, `Popover`, `Tooltip`, `Toast`                                                              |
| Content    | `Card`, `Table`, `List` and `ListItem`, `MetadataList`, `Badge`, `Banner`, `EmptyState`, `Skeleton`            |

Apercura's own pieces:

- **Stamp** (`packages/ui/src/domain/stamp.tsx`, `.stamp` in `theme.css`). The practitioner's page as a stamp: name, profession, address, a foot with the register number and the state in words. The face text is ink; the teal is its rule and its state label. Three states: outlined while unclaimed, solid once verified, a dashed rule over a faint hatch while a claim is checked.
- **Seal** (`packages/ui/src/seal/seal.tsx`). The deterministic engraved mark derived from the register number, the placeholder portrait. Line work in the text colour, the outer ring in the accent on a verified page. Decorative (`aria-hidden`).
- **SlotPicker** (`packages/ui/src/domain/slot-picker.tsx`). One row of slots per day; the booked slot is the accent with a tick; past slots are muted, taken slots struck through.
- **WeekGrid** (`packages/ui/src/domain/week-grid.tsx`). The agenda: one column per day, closed hours under the closed hatch, entries as tiles; confirmed entries take the accent.
- **Map** (`packages/ui/src/map/map-view.tsx`). MapLibre on the map palettes, light or dark, the pin in the accent, attribution always visible.
- **QR code** (`apps/web/src/components/pro/qr-code.tsx`). Always dark on a white quiet zone.
- **Suggestions** (`packages/ui/src/astryx/suggest-box.tsx`). The search's "Qui ?" and "Où ?" are a WAI-ARIA editable combobox on Astryx's layer, because Astryx's `Typeahead` keeps the typed text out of the form and its `Selector` has no free text. The text is free and submitted with a plain GET form.
- **Forms** (`packages/ui/src/components/form.tsx`). Astryx leaves validation to the app: native constraints on submit, server errors by field name, focus sent to the first invalid field.
- **Links and link buttons on public pages** (`apps/web/src/components/text-link.tsx`, `action-link.tsx`). Astryx's `Link` and `Button` are client components that bring Astryx's tooltip and layer runtime, about 100 KB of JavaScript, to every page that prints one and every page that prefetches it (Lighthouse CI caps a page at 330 KB). A text link, or a primary action that is only a link (call, the establishment's page, booking before the panel), is rendered on the server and is a `next/link` when internal. The "Itinéraire" `DropdownMenu` loads when its trigger is pointed at, focused or pressed. Astryx's interactive components stay in the islands that need them.
- **Astryx's controls, drawn by the server** (`packages/ui/src/styles/theme.css`, `packages/ui/src/controls.ts`). What a public page prints without a client component is drawn from one small set of classes on the built theme's variables, with Astryx's own sizes, corners, weights, overlays and states: `link` and `link-muted` (Astryx's `Link`, underlined), `button` with `button-primary` or `button-ghost` and `button-lg` or `button-icon` (Astryx's `Button`; `buttonClass(intent, size)` writes them), `badge` (`Badge`), `skeleton` (`Skeleton`), `notice` (`Banner`), `input` and `input-box` (a text field, for the plain GET forms), `menu` and `menu-item` (the header's country and language menus, a `<details>` that works without JavaScript, and the search's suggestions), `nav-item` and `nav-heading` (Astryx's `SideNav`: the pro area's navigation), and `segmented` (`SegmentedControl` on native radios: the theme switch, driven by `/theme.js`). `Badge`, `Notice`, `Skeleton` and `EmptyState` are server components on these classes. Inside client islands Astryx's components draw themselves, with no class over their look.
- **Facts** (`packages/ui/src/domain/fact-list.tsx`). `FactList` and `Fact` draw Astryx's `MetadataList` (label over value, spaced, as many columns as fit) as a plain `<dl>` rendered on the server: Astryx's is a client module that every page printing it, or prefetching such a page, would load. A label too long for its column breaks at a hyphen in the page's language (`hyphens: auto` under the page's `lang`, long words only), never into the next fact. The facts not provided are named together on one muted line under the others.
- **Tables on public pages** (`packages/ui/src/domain/data-table.tsx`). Astryx's `Table` is a client module of about 220 KB of JavaScript (gzip) with its plugins. A table of static data on a public page (the sources of the data pages, a guide's table) is a `DataTable`: rendered on the server, drawn like Astryx's table from the theme's variables (balanced density, a divider between rows, header cells in the secondary text colour), with a caption or a heading as its name, column and row headers, and tabular figures where numbers line up. With `stacked`, its rows read as label-over-value pairs below 768 px. Astryx's `Table` stays for the pro area's interactive tables.
- **Institutional pages** (`apps/web/src/components/legal-page.tsx`, `apps/web/src/lib/legal/`). One renderer draws every market's legal notice, privacy notice, terms, accessibility statement and data page; each market's module (`lib/legal/markets/<cc>.ts`) lists its sections, facts, authorities, sources and licences. Prose and headings, the facts as spaced label-over-value pairs, sources in a `DataTable`, no boxes or rules.
- **Astryx's own words** ("Close", "Loading") come from the app's catalogs (namespace `Astryx`, given to `AstryxStringsProvider` in `packages/ui/src/astryx/strings.tsx`), in every language the site has.

## Honesty conventions

- An empty field never disappears: the empty fields of a block are named together on one muted line under it ("Non renseigné : Horaires, Langues parlées"), from the data.
- The facts carry their sources and date: one consolidated note under them, each source named, with its attribution where its licence asks for it.
- No ratings, no ranking, no promotional badges.
- No invented figures: registry counts come with their source and date.
- Examples use synthetic, obviously fictitious data ("Dr Exemple Martin", RPPS 10000000009).

## Motion

Astryx's motion tokens, set calm in `apercura.ts`: short colour transitions on hover and focus, a short slip for overlays, a slower slide for drawers. `prefers-reduced-motion` removes all of it.

## Accessibility

WCAG 2.2 AA and RGAA 4.1 in both themes.

- The end-to-end suite runs axe on every page type in light and dark (`apps/web/e2e/axe.ts`).
- Targets are at least 44 px; the layout survives 400 % zoom.
- The focus ring is a 3 px accent outline 2 px off the element, and `Highlight` in forced colours. Every page stays usable in forced colours.

## Do's and Don'ts

**Do**

- Let Astryx draw: its surfaces, cards, elevation and control states, as they come.
- Say what is missing and what the patient can do next, in every state.
- Keep one primary button per page, the visitor's next step; everything else is a text link, and keep the accent for the next step, verified, booked and focus.
- Use tabular figures for every number that lines up.
- Keep body text at 18 px or more on patient surfaces and targets at 44 px.
- Check a new surface in light and dark, and keep what is printed or scanned light.

**Don't**

- Don't use the Marianne typeface, the tricolour, DSFR components or any state emblem.
- Don't use bright blue, ratings or reviews, paid ranking, stock photos of people, or ads.
- Don't add a band anywhere but the hero of the homes and the specialty hubs and the homes' pro band, or a shadow anywhere but overlays and the hero's search bar.
- Don't repaint Astryx components with custom recipes or `className` overrides of their look.
- Don't copy token values outside `packages/ui/src/astryx/apercura.ts`.
- Don't wrap dense rows in cards.
- Don't give the practitioner's actions the accent on a patient page, or use the accent for mere selection.
- Don't redraw, recolour or stretch the logo.
- Don't add a second family, capitals for emphasis, tracked-out labels, or a kicker above a heading.
- Don't add gradients or glass. The dark hero's faint teal glow is the one exception.
- Don't add ratings, or anything that ranks practitioners.
- Don't invent figures.
- Don't read the theme on the server or make a public page dynamic for it.
