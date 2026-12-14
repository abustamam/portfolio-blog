# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root, or
- **`CONTEXT-MAP.md`** at the repo root if it exists — it points at one `CONTEXT.md` per context. Read each one relevant to the topic.
- **`docs/adr/`** — read ADRs that touch the area you're about to work in. In multi-context repos, also check `src/<context>/docs/adr/` for context-scoped decisions.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

This repo has neither file yet (2026-12-09). The decisions that exist are recorded in
`docs/ai-quiz-setup.md`, `docs/n8n-intake-setup.md`, `docs/url-shortener-series-decision.md` and
`plans/README.md`; read the one for the area you are in.

## The quality bar

The site serves two audiences on two hosts, and each has its own bar. Both are targets, not
descriptions of today. Judge every design, copy and motion choice against the reader's bar, not
against what the business is now.

- **Portfolio** (Rasheed Bustamam): the site of a senior software engineer whom a top-tier tech
  company would pay seven figures a year to hire. A hiring manager at that level should find
  nothing careless: no layout shift, no flash of the wrong state, no template defaults.
- **Bustamam Technology** (the AI host): an AI-forward consulting agency that sells $10k
  engagements to funded startups improving their AI practice, and runs AI training.

The two sides keep separate identities. A visual idea from one (the BT logo's outline draw, for
example) is not reused on the other just because it exists.

## File structure

This is a **single-context repo**:

```
/
├── CONTEXT.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   └── 0002-postgres-for-write-model.md
└── src/
```

For reference, a multi-context repo (presence of `CONTEXT-MAP.md` at the root) looks like:

```
/
├── CONTEXT-MAP.md
├── docs/adr/                          ← system-wide decisions
└── src/
    ├── ordering/
    │   ├── CONTEXT.md
    │   └── docs/adr/                  ← context-specific decisions
    └── billing/
        ├── CONTEXT.md
        └── docs/adr/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal — either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders) — but worth reopening because…_
