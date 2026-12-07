# Local news and practical guides

The existing French guides remain at their URLs. The editorial catalog extends
`/guides` in any indexed market language with reviewed news or evergreen content.
An empty market has no editorial index, footer link or sitemap entry; no translated
placeholder pages. The initial four articles are verified administrative and
access-to-care information for France and England, not treatment recommendations.

## Preparing an edition

The daily `apercura-editorial` skill researches each currently imported market in
its own language and prepares two candidates (news and evergreen) outside the
repository. Record the source watch first, then review each candidate against its original publisher.
Only verified administrative/access-to-care material is eligible for the daily publication
runner; clinical advice and unsupported or stale news remain drafts. Do not publish to fill a quota.
See [the editorial plan](editorial-plan.md) and
[Google's people-first guidance](https://developers.google.com/search/docs/fundamentals/creating-helpful-content).

For an accepted draft, add a JSON file to `apps/web/content/editorial/`, with
the exact indexed locale, unique slug, type (`news` or `guide`), title,
description, publication/update dates, original event date for news, source
titles/URLs/publishers/check dates and sections with zero-based evidence
references. Review and add the exact official source host to the locale's
allowlist in `apps/web/src/lib/editorial/catalog.ts`, then run `bun scripts/register-editorial.ts` to regenerate the explicit build-time imports.
The scheduled publisher only accepts exact already-reviewed hosts, checks source availability
and opens a signed editorial PR; full CI is required before merging. The catalog rejects malformed dates, non-official hosts, invalid
source references and stale initial news. All claims are checked by the editor;
source validation is not a substitute for that review.

Keep each task, signed branch and PR small; do not create daily tracking issues. Validate with the catalog unit tests,
the guide accessibility and metadata tests, and the normal full CI before merge.
The footer, index, canonical article metadata, source links, structured data and
the market's static sitemap are generated from accepted articles only.

Every registered article has an end-to-end metadata check: canonical, indexability, matching
Article/NewsArticle identity and dates, citations, attribution and static sitemap lastmod.
The daily runner separately records the same checks against the deployed public pages.

The separate healthcare-service publishers approved in #428 include public patient portals,
health ministries and statutory insurers. They are approved as sources for original editorial
explanations of access and administration only. Citation of an official page (including
1177 or the HSE GP finder) is not permission to bulk copy its directory or other database.
