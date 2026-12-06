# Local news and practical guides

The existing French guides remain at their URLs. The editorial catalog extends
`/guides` in any indexed market language with reviewed news or evergreen content.
An empty market has no editorial index, footer link or sitemap entry; no translated
placeholder pages. The initial four articles are verified administrative and
access-to-care information for France and England, not treatment recommendations.

## Preparing an edition

The daily `apercura-editorial` skill researches each currently imported market in
its own language and prepares two candidates (news and evergreen) outside the
repository. Drafts require editorial review; do not publish to fill a quota.
See [the editorial plan](editorial-plan.md) and
[Google's people-first guidance](https://developers.google.com/search/docs/fundamentals/creating-helpful-content).

For an accepted draft, add a JSON file to `apps/web/content/editorial/`, with
the exact indexed locale, unique slug, type (`news` or `guide`), title,
description, publication/update dates, original event date for news, source
titles/URLs/publishers/check dates and sections with zero-based evidence
references. Review and add the exact official source host to the locale's
allowlist in `apps/web/src/lib/editorial/catalog.ts`, then register the file
there. The catalog rejects malformed dates, non-official hosts, invalid
source references and stale initial news. All claims are checked by the editor;
source validation is not a substitute for that review.

Keep each issue, signed branch and PR small. Validate with the catalog unit tests,
the guide accessibility and metadata tests, and the normal full CI before merge.
The footer, index, canonical article metadata, source links, structured data and
the market's static sitemap are generated from accepted articles only.
