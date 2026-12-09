# Site Split Design: employer-facing bustamam.tech, business on ai.bustamam.tech

Date: 2026-12-09
Status: Parts 1 and 2 are built and open as pull requests 213 and 214 (not
merged). DNS and Caddy for the new host are not done. Part 3 has no plan yet.

Claims in this document are tagged MEASURED (read from the repo or the résumé
on 2026-12-09) or ASSUMED (not checked).

## Objective

Make `bustamam.tech` a visually impressive portfolio Rasheed can send to
prospective employers. Today the site sells consulting and AI training, which
reads well to clients and badly to employers.

## Decisions already made

Made by Rasheed on 2026-12-09:

- No new domain.
- `bustamam.tech` becomes the employer-facing site.
- The consulting and AI pages move to `ai.bustamam.tech`.
- The move is URL-only: a moved page keeps its path and its content, and the
  old URL redirects to the new one.
- `ai.bustamam.tech/` opens on the AI guides hub. The consulting pitch sits one
  level down.

## Scope

In scope:

- Serving the business pages on `ai.bustamam.tech` from the same build
- 301 redirects from every moved path on `bustamam.tech`
- A new portfolio home page at `bustamam.tech/`
- Removing consulting calls to action from the pages that stay
- Correct canonical URLs, social cards, sitemaps and feeds per host

Out of scope:

- Rewriting the AI guides, training, cohort or quiz pages
- Changing the intake services' behavior
- A second repository or a second build
- Renaming paths on the new host (`ai.bustamam.tech/ai-guides/` stays as is)

## Host map

| Path | Host after the split | Change |
|---|---|---|
| `/` | `bustamam.tech` | New portfolio home |
| `/work`, `/work/<slug>` | `bustamam.tech` | None |
| `/writing`, `/writing/<slug>`, `/series/*` | `bustamam.tech` | Closing CTA removed |
| `/rss.xml`, `/feed.json` | `bustamam.tech` | None |
| `/about` | `bustamam.tech` | Rewritten for employers |
| `/contact` | `bustamam.tech` | Consulting card removed |
| `/colophon` | `bustamam.tech` | None |
| `/` | `ai.bustamam.tech` | Redirects to `/ai-guides/` |
| `/consulting/` | `ai.bustamam.tech` | Today's consulting home, moved as is |
| `/consulting/contact/` | `ai.bustamam.tech` | Today's contact page, moved as is |
| `/ai-guides/*` | `ai.bustamam.tech` | Host only |
| `/ai-training`, `/ai-training/reserved` | `ai.bustamam.tech` | Host only |
| `/ai-quiz` | `ai.bustamam.tech` | Host only |
| `/ai-cohort/*` | `ai.bustamam.tech` | Host only |
| `/automation` | `ai.bustamam.tech` | Host only |
| `ai-demo.bustamam.tech` | unchanged | Its two links to `/automation/` repointed |

The two general-audience posts (`ai-literacy-not-competition`,
`hands-on-ai-cohort`) stay on `bustamam.tech/writing`. Teaching is not a
consulting pitch, and moving them would break their URLs for no gain.

## Mechanism

One build, routed by host in nginx. `ai-demo.bustamam.tech` already works this
way: its page is built at `/ai-demo/index.html` and a `server` block serves it
at that host's root (MEASURED, `nginx.conf`).

### No page exists on both hosts

The consulting home and today's contact page move under `/consulting/`, a
prefix the portfolio does not use, so no path has to be served differently per
host. There is no separate business "about" page: the AI host's footer links
to `bustamam.tech/about`.

`ai.bustamam.tech/` answers with a 302 to `/ai-guides/`. A 302 is used, not a
301, so the root can become a real landing page later without browsers
holding a cached permanent redirect.

### One list of which path belongs to which host

A new `src/consts/hosts.ts` holds the business path prefixes
(`/ai-guides`, `/ai-training`, `/ai-quiz`, `/ai-cohort`, `/automation`,
`/consulting`) and exports `originFor(pathname)` and `hrefFrom(from, to)`.
Everything that needs a host
reads it:

- `BaseHead.astro` builds the canonical URL, `og:url` and the social card URL
  from `originFor(Astro.url.pathname)` instead of `Astro.site` alone.
- `SiteHeader.astro` and `SiteFooter.astro` pick the portfolio nav or the
  business nav.
- The sitemap filter in `astro.config.mjs` drops AI-host pages from the main
  sitemap. The AI host gets its own sitemap and `robots.txt`.

`nginx.conf` has to repeat the list. A test fails when the two disagree.

### Links between hosts

Links from a business page to `/work` or `/writing` become absolute links to
`bustamam.tech`. Links from portfolio pages to a business page become absolute
links to `ai.bustamam.tech`. Links within one host stay root-relative.

### Shared static files

`/_astro/`, `/fonts/`, `/og/`, `/downloads/` and the favicons are served on
both hosts from the same directory.

## Redirects

All are 301 and keep the query string (`$is_args$args`), except the AI
host's root, which is a 302.

On `bustamam.tech`:

| From | To |
|---|---|
| `/ai-guides/*` | `https://ai.bustamam.tech/ai-guides/*` |
| `/ai-training/*` | `https://ai.bustamam.tech/ai-training/*` |
| `/ai-quiz` | `https://ai.bustamam.tech/ai-quiz` (path kept exactly, so one more hop adds the slash) |
| `/ai-cohort/*` | `https://ai.bustamam.tech/ai-cohort/*` |
| `/automation` | `https://ai.bustamam.tech/automation/` |
| `/ai-cohort-1` | `https://ai.bustamam.tech/ai-training/#everyday` (was a same-host redirect) |
| `/ai-cohort-2` | `https://ai.bustamam.tech/ai-training/#connect` (was a same-host redirect) |
| `/consulting/*` | `https://ai.bustamam.tech/consulting/*` |

On `ai.bustamam.tech`:

| From | To |
|---|---|
| `/` | `/ai-guides/` (302) |
| `/about`, `/contact` | the same path on `https://bustamam.tech` |
| `/work/*`, `/writing/*`, `/series/*`, `/colophon` | the same path on `https://bustamam.tech` |
| `/rss.xml`, `/feed.json` | the same path on `https://bustamam.tech` |

The existing `/blog/<slug>`, `/services`, `/projects` and `/work/cdk-global`
redirects stay on `bustamam.tech` and need no change.

## Portfolio home

Six sections, in order. Copy below is a draft for review.

1. **Hero.** Name, a headline, two lines of positioning, and the existing
   terminal widget running an employer script (`whoami`, `work`, `stack`,
   `resume`). No availability badge.
   - Draft headline: "I build fast, AI-powered products."
   - Draft positioning: "Senior Software Engineer at Salty. Before that, Staff
     Engineer at CDK Global and four years as Edvo's founding engineer."
2. **Four numbers.** Each links to the case study it comes from.
   - 1,000 ms to under 100 ms interaction latency at 120 fps (Edvo, WebAssembly)
   - 81 to 0 duplicate driver pairs in a replay of a week of production calls (Salty)
   - About $150M: CDK Global's acquisition of Salty (already sourced on the site)
   - 49 tools in the GavelUp MCP connector
3. **Career line.** 2015 to now on one horizontal line, acquisitions marked.
4. **Case studies.** Three, full width, each with problem, what I did, outcome
   and one visual: the current Salty role, Edvo, and CDK Global.
5. **Writing picks.** Three engineering posts.
6. **Stack and contact.** Skills counted from the `skills` field of the work
   entries, then email, LinkedIn, GitHub and the résumé.

### Visuals without screenshots

`src/assets/work` holds only logos (MEASURED). Product screenshots of employer
systems may not be publishable (ASSUMED). The design therefore draws its
visuals from numbers: a before-and-after latency chart, the duplicate-pair
drop, an architecture diagram per case study. No screenshot is required.

### Tone

The page does not say "open to roles". Rasheed is employed full time and
anyone can open the link, so that statement belongs in the message sent with
the link. A neutral portfolio also still works as proof for consulting
clients arriving from the AI host.

## Consulting traces to remove from bustamam.tech

- `SITE_TITLE` and `SITE_DESCRIPTION` in `src/consts.ts` ("Fractional Founding
  Engineer & Technical Advisor")
- `AvailabilityCard` at the end of every post (`BlogPost.astro`)
- The terminal's `offers` and `capacity` commands on the portfolio home
- "one-person practice" and "taught by" in the portfolio footer
- The "I work there full time, so I only take on a few startups" paragraph and
  the engagement line in `/about`
- The consulting card in `/contact`

`/about` mentions the practice in one line and links to
`ai.bustamam.tech/consulting/`. The portfolio nav has no link to it.

## Content differences between the site and the résumé

The résumé is not in the repo. It carries a phone number and a personal email
address, and this repository is public (MEASURED), so it must not be committed
as is.

| Item | Site today | Résumé |
|---|---|---|
| Current role | `salty-ai.md`, not flagship | Lead entry, five bullets with figures |
| Edvo | Flagship; metrics are years and app count | WebAssembly latency work, real-time engine, Playwright suite |
| CDK Global | "Front-End Engineer → Staff Engineer" | "Staff Software Engineer" |
| LayerOne | Flagship case study | Not listed |
| XY Findables | "Front-End Engineer" | "Senior Front-End Engineer" |
| CoNarrative | "Front-end Engineer / Web Developer", 2015 | "Junior Front-End Engineer", Dec 2015 |
| GavelUp | Not on the site | Listed under projects |

The résumé's bullets are stronger than the work entries. Bringing them into
`/work` is phase 3 below.

### Content decisions

Made by Rasheed on 2026-12-09:

- **Flagships.** The current Salty role (`salty-ai.md`) becomes a flagship.
  LayerOne moves to the timeline and keeps its "acquired" badge.
- **Titles.** The résumé is right wherever the two differ: Staff Software
  Engineer at CDK Global, Senior Front-End Engineer at XY Findables, Junior
  Front-End Engineer at CoNarrative from December 2015. XYO acquired LayerOne,
  which is why the résumé lists XY and not LayerOne.
- **One title at CDK Global.** The case study shows "Staff Software Engineer"
  only. The older list of roles and the "promoted" wording are removed.
- **Public résumé.** It carries the personal Gmail address already on the
  résumé and no phone number. The site's own pages keep
  `admin@bustamam.tech`.
- **GavelUp.** It is public at `https://gavelup.app`, so the portfolio lists
  it as a project and links to it.

## Outside this repo

MEASURED on 2026-12-09 unless marked:

- **Caddy.** It runs in the `caddy` container on the Hetzner box. Its config is
  `/srv/Caddyfile`, and `/srv` is a checkout of `abustamam/hetzner-deploy`. The
  `bustamam.tech` block sends `/api/ai-quiz*` to `ai-quiz-intake:3000` and the
  rest to `portfolio-blog:80`. The new host needs a block that does the same.
- **DNS.** `ai.bustamam.tech` has no record. `ai-demo.bustamam.tech` is an A
  record straight to the server; `bustamam.tech` goes through Cloudflare.
- **Forms.** Every moved page that posts a form posts to `/api/ai-quiz/...`
  on its own host, so no origin allowlist is involved. No `intake-gateway`
  container runs on the server.
- **The API on `bustamam.tech` stays.** Stripe's webhook and the links in
  mails already sent point there (ASSUMED for Stripe; not checked in the
  Stripe dashboard).
- **Stripe payment links** return to `/ai-training/reserved` (ASSUMED). The
  redirect keeps the query string, which was measured in a test container;
  updating the links in Stripe is cleaner.
- `publicBaseUrl` in `services/n8n-intake/businesses/bustamam-tech.json` and
  `SHARE_URL` in `src/consts/aiReserved.ts` point at `bustamam.tech`.

Known one-time loss: the cohort prework checklist (`cohort-1-prework`) and the
theme choice are kept in browser storage per host, so they reset for returning
visitors.

## Rollout

Training sign-ups are closed (`TRAINING.open` is `false`, MEASURED), so few
people are mid-flow. Three parts, each its own plan and pull request:

1. **Bring the AI host up** (`docs/superpowers/plans/2026-12-09-ai-host.md`,
   pull request 213 for the repo part).
   The host list, the nginx `server` block, DNS and Caddy. Nothing on
   `bustamam.tech` changes. Canonical URLs stay on `bustamam.tech` for now: a
   canonical that points at a host before it is live tells search engines to
   drop the page.
2. **Content** (`docs/superpowers/plans/2026-12-09-work-content.md`, pull
   request 214). Bring the résumé's material into `/work`, swap the flagships,
   correct the titles, add GavelUp. It can run alongside part 1. It goes
   before the switch so that every figure on the new home page has a case
   study behind it.
3. **Switch.** Per-host canonical URLs and navigation, the consulting pages
   under `/consulting/`, the portfolio home, the consulting traces removed,
   the redirects on. One pull request, so there is no moment with no home
   page.

## Testing

- For every row of both redirect tables: request the path with the matching
  `Host` header against the built container, and assert the status code and
  the `Location` header.
- For every built page: the canonical URL's origin equals `originFor(path)`.
- Every built page belongs to exactly one host, and the prefix list in
  `nginx.conf` equals the list in `hosts.ts`.
- No page on `bustamam.tech` renders `AvailabilityCard`, and the home, about
  and contact pages there do not contain "limited capacity", "fractional" or
  "hire me".
- The existing Playwright specs for the AI pages run against the AI host.
- Each new check is shown to fail once by reverting the code it guards.

## De-slop work in the same files

Issues 207 to 211 remove interface decoration (spec:
`2026-12-09-deslop-design.md`). Each of those issues carries a "Site split"
section saying what the split changes for it. From this side:

- Parts 1 and 2 are pull requests 213 and 214. Part 1 shares no file with the
  de-slop work. Part 2 adds a Projects section to `/work` in the page's current
  style: one `§` label, six `font-mono` uses and one card grid (MEASURED: `§`
  lines 26 on `main`, 27 with part 2; `font-mono` 240 and 246). Issues 209, 210
  and 211 remove those along with the rest.
- De-slop 1 and 2 remove two things on this spec's list of consulting text:
  `one-person practice` in the footer and `limited availability` in the window
  bar.
- The switch (part 3) shares `src/pages/index.astro`, `SiteHeader.astro`,
  `BaseLayout.astro`, `SiteFooter.astro`, `BlogPost.astro` and
  `src/pages/ai-demo/index.astro` with de-slop 1 to 5. Its plan is written
  against `main` as it stands then. Recommended, not decided: write it after
  de-slop 4 merges, so the new home and the per-host navigation are built once,
  on the cleaned-up header and type classes.
- When the switch lands it adds `/consulting/` to `PAGES` in
  `tests/slop.spec.ts`, and it builds the header search link with `hrefFrom`.

## Open questions

1. The public résumé needs a copy without the phone number. Either Rasheed
   exports one, or phase 3 adds a `/resume` page that prints to PDF from the
   work entries.
