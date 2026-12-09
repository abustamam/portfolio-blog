# De-slop the site

Date: 2026-12-09
Status: Approved 2026-12-09. Plans: `docs/superpowers/plans/2026-12-09-deslop-{1..5}-*.md`

## Objective

Remove the interface elements that exist only to look like software, and keep
the ones that tell a reader where they are, what a thing is, or what to do next.

The checklist is the "LLM UI Smells" gist
(https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb). Its test for
any element: does it communicate state, hierarchy or the next action? If not,
cut it.

## Decisions already made

- Five PRs, in the order below. (Decided by Rasheed, 2026-12-09.)
- The identity stays: the cream background, Newsreader, the green accent, the
  terminal widget on the home page and terminal mode. Palette and typefaces are
  judged again after PR 4 lands, not before.
- No separate guard PR. Each PR adds its own checks, so every check is written
  against a `main` that still fails it.

## What the audit measured

Claims are tagged MEASURED (a command or a read of the file on `origin/main` at
`7cbea43`) or ASSUMED.

| Finding | Evidence | Tag |
| :--- | :--- | :--- |
| `§ ` labels | 26 lines in 9 files: `index`, `work/index`, `work/[...slug]`, `contact`, `colophon`, `PostToc`, `BlogPost`, `GuidePage`, `AuthorBio` | MEASURED |
| `$ ` prefix on buttons | 4: `index` (2), `AvailabilityCard`, `AuthorBio` | MEASURED |
| Mono is the UI typeface | `font-mono` 266 uses, `font-serif` 144, `font-sans` 8; another 98 `var(--font-mono)` in style blocks | MEASURED |
| Uppercase tracked labels | 109 lines containing `uppercase` in 48 files | MEASURED |
| Decorative status dots | footer (`all systems nominal`), top bar (`limited availability`), hero pill (`California · remote`), `AvailabilityCard`, `AuthorBio` | MEASURED |
| The only pulsing element | `.live-dot` on `ai-demo` | MEASURED |
| Fake window bar | `TerminalChrome`: two disabled traffic-light buttons and a `rasheed@bustamam · ~/path` prompt on every non-AI page | MEASURED |
| Fake controls | `sort: recent ↓` on `/writing` is a static `div`; the desktop header `search ⌘K` box is a `div` with no listener, and `⌘K` is only bound on `/writing` | MEASURED |
| Stack in the footer | `built with astro · one-person practice` | MEASURED |
| Colophon is wrong | says "Accent color is a deep red"; `--color-accent` is `#1f6f43` | MEASURED |
| Emoji as icons | `ai-demo` only: 🌿 ⚡ 🦷 ☕ 🚨 ✉ | MEASURED |
| Marketing verbs in UI strings | none; one "seamless" in `content/work/fyc-preguntale.md` | MEASURED |
| Entrance animation | `data-rise` on 39 elements (AI pages); `data-reveal` scroll reveals on case studies and `ai-training`; `.text-shimmer` is defined and never used | MEASURED |
| `ai-demo` is a second visual system | own dark palette, Syne and DM Sans loaded from Google Fonts, blurred nav, glow shadows | MEASURED |
| The header fits the two moved controls at 375px | not tried | ASSUMED |

What the audit did not cover: dark mode, mobile widths, and the individual
guide and post pages were read in source but not looked at in a browser.

## Kept on purpose

- `no cookies or trackers` in the footer. It is a fact about the reader's
  privacy, and `tests/ai-counting-line.spec.ts` pins it (issue 109).
- `simulated shell · tap it and type help` under the home terminal. It says the
  widget is interactive.
- The colophon page. A reader who opens it asked for the stack.
- View transitions between pages, and motion that shows a state change: the
  context-window fade, the allowance meter, the worked-example timer, the
  terminal cursor.
- `ai-kicker` lines that carry information the heading does not, such as
  `handout · session 1` or `cohort 1 · dates`. Kickers that restate the heading
  go in PR 2.

## PR 1: fake status and leakage

Branch `feat/deslop-status`.

| File | Change |
| :--- | :--- |
| `src/components/SiteFooter.astro` | Delete `built with astro · one-person practice` and the dot with `all systems nominal`. The non-`plain` branch then has nothing in it; remove the branch, keep the `plain` one. |
| `src/pages/index.astro` | The `California · remote` pill becomes plain text under the name: no dot, no pill background, no uppercase. |
| `src/components/AvailabilityCard.astro` | Delete the dot and the `limited capacity` pill; the sentence below already says it. Delete the four-cell grid (based in, working, hours, contact). Show the email address as text beside the button, for readers whose `mailto:` does nothing. |
| `src/components/AuthorBio.astro` | Delete the file. Nothing imports it (MEASURED while planning: `grep -rn AuthorBio src tests` finds only the file itself). |
| `src/pages/colophon.astro` | Correct the accent color to green. Lead becomes "How this site is made." |
| `src/content/work/fyc-preguntale.md` | Drop "seamless". |

Guard, new file `tests/slop.spec.ts`: on `/`, `/work/`, `/writing/`, `/about`,
`/contact` and one post, the page text does not contain `all systems nominal`,
`built with astro` or `limited capacity`.

## PR 2: eyebrows and the fake window bar

Branch `feat/deslop-eyebrows`. Starts after PR 1 merges (shared files).

**The window bar.** Delete `TerminalChrome.astro`. `SiteHeader` takes a `tools`
prop; when true it renders the terminal toggle and `ThemePicker`, keeping the
ids `#terminal-expand-btn` and `#theme-picker-btn`. `BaseLayout` passes
`tools={chrome === 'terminal'}`, so AI pages keep their letterhead and get
neither a second theme picker nor a terminal button
(`tests/ai-ux.spec.ts:11-16` pins both). Below `lg` the two controls sit beside
the menu button; check at 375px and move them into the drawer if they do not
fit. The `limited availability` text, the traffic lights and the prompt are not
carried over. `chromePath` stays as the terminal shell's starting directory.

**The theme picker label.** It reads `LIGHT · INHERIT`. Show the brightness
only; `inherit` becomes `default` in the menu.

**Labels.** For each `§` label: if the next element is a heading that says the
same thing, delete the label; otherwise it becomes a real heading in sentence
case without the mark. `§ contents` becomes `Contents`.

**Buttons.** Drop the `$ ` prefix: `Start a conversation`, `See my work`.

**Numbering.** Remove `01`–`04` on the home offers and on `/work`. Remove the
`№` column and its `001` cells from `/writing`, the `Case study 01` label on
case-study pages, and the word counts (`2,631 w`); keep the reading time.

**Fake controls.** Delete `sort: recent ↓`. The header search box becomes a
link to `/writing` that sets `site:focus-search`, which the page already reads;
the `⌘K` hint shows only on `/writing`, where the shortcut works.

**Kickers.** On `ai-training`, `ai-quiz` and `automation`, delete the kickers
that repeat their heading (`In every track` above "Every track includes",
`Three tracks` above "Pick your track", `How it works` above "How a track
launches"). `your track` on the quiz result stays: it labels a heading that is
only a track name.

Tests to update: `tests/home-hero.spec.ts:131` (button name),
`tests/ai-guide-toc.spec.ts:139` (`§ contents`), `tests/site-header.spec.ts` if
the nav markup moves.

Guard, added to `tests/slop.spec.ts`: no `§`, no `№`, and no link or button
whose name starts with `$ `, across the same pages.

## PR 3: type roles

Branch `feat/deslop-type`. Starts after PR 2 merges.

One rule: **mono is for code, the terminal, and columns of figures that must
line up.** Everything else a reader clicks or scans is Geist: nav, buttons,
links, dates, tags, captions, form labels, table headers. Body prose and
headings stay Newsreader.

- Add three role classes in `global.css`, `.ui-label`, `.ui-meta` and `.ui-colhead`, so the
  rule lives in one place; replace the repeated
  `font-mono text-12 tracking-caps uppercase` strings with them.
- Uppercase with wide tracking is kept for table column headers only. Other
  labels become sentence case.
- Files, by `font-mono` count: `work/[...slug]` (19), `ai.css` (16), `index`
  (14), `writing/index`, `colophon`, `BlogPost` (11 each), `work/index` (10),
  then the long tail.
- Update the colophon's typography entry to match.

Guard: a build-time count. `font-mono` plus `var(--font-mono)` in `src/`,
outside `components/terminal/`, `TerminalWidget.astro` and `content/`, is 330
today (240 + 90, MEASURED). The test starts with a ceiling of 120, which fails today, and ends set to the count PR 3 reaches, so later work
cannot drift back. The ceiling is recorded in the PR with the command that
produced it.

## PR 4: containers and motion

Branch `feat/deslop-containers`. Starts after PR 3 merges.

- **Home work section.** The `auto-fill, minmax(300px, 1fr)` card grid becomes
  a ruled list in the style `/work` already uses: company, role and dates, one
  line of outcome. No border box, no hover lift, no shadow. The `acquired` and
  `0→1` badges become words in the meta line.
- **`/work` recent engagements.** Same treatment for its three-up card grid.
- **Contact and the post sidebar.** The three contact cards become ruled
  sections; the two boxes in the post's right sidebar lose their border and fill.
- **Hover.** Remove `translateY` hover lifts and hover shadows from
  `WorkCard`, `.hub-card`, `.training-track`, `.quiz-option` and `.cohort-cta`. Hover changes
  color or underline only.
- **Entrance motion.** Remove `[data-rise]` staggers, `[data-reveal]` scroll
  reveals, and the unused `.text-shimmer`. `SpotTheMistake` uses the attribute
  `data-reveal` for an answer panel; rename the CSS hook, not that attribute.
- **Gradients.** Remove the radial wash on the `ai-training` hero, the gradient
  card fill at `ai.css:127` and the CTA glow at `ai.css:109`.

Tests to update: `tests/motion.spec.ts` "case-study reveals" (three tests assert
the reveal exists; they become one test asserting sections are visible on
load), `tests/ai-ux.spec.ts` if it reads the track-card hover.

Guard: no `[data-rise]` and no scroll-reveal `[data-reveal]` in the built
pages; the built CSS has no `reveal-up` or `shimmer`; hovering a work row or a
guide card leaves `transform`, `translate` and `box-shadow` at `none`; the home
work entries sit in one column with no box border.

## PR 5: the demo page

Branch `feat/deslop-demo`. Touches only `src/pages/ai-demo/index.astro` and
`tests/ai-demo.spec.ts`, so it can run alongside any of PRs 1–4.

- Replace its palette and fonts with the site's tokens and self-hosted fonts.
  This also removes the two Google Fonts requests. The page has no theme
  toggle, so it is light by default and dark by `prefers-color-scheme`. The
  mock email in the result view keeps its fixed light colors: it is a picture
  of an email.
- Title and description say what the page is, in place of "See it in action".
- Delete the pulsing `Interactive demo` pill, the `Automation demo` eyebrow,
  the blurred sticky nav and the glow shadows.
- Replace the four emoji with nothing: the labels ("Dental Practice") carry
  the meaning. Replace 🚨 and ✉ with words.
- The four option cards become a plain list of buttons.

Guard, in `tests/ai-demo.spec.ts`: the built page requests nothing from
`fonts.googleapis.com` or `fonts.gstatic.com`, and its text contains no
character in the emoji ranges.

## How each PR is checked

- `bun run verify` passes, with the Playwright passed and skipped counts
  reported; a skipped browser test counts as a failure.
- Each new guard is shown failing on `origin/main` before the change and
  passing after.
- Before and after screenshots of every touched page at 375px and 1280px, light
  and dark, as one contact sheet per PR.

## Out of scope

- A new palette or new typefaces.
- Rewriting post, guide or case-study prose.
- The terminal widget and terminal mode, beyond moving the toggle button.
- The historical plans in `docs/plans/`, which still describe the old chrome.
