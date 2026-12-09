---
company: Salty.ai
role: Senior Software Engineer
type: employment
startDate: 2023-08-01
period: "Aug 2023 – Present"
location: Remote
skills: [TypeScript, React, TanStack Start, Remix, Node.js, PostgreSQL, Temporal, GCP]
logo: ../../assets/work/logos/ei-logo.svg
badges: []
flagship: true
problem: "Fulfillment specialists at Salty worked their leads out of a third-party CRM, and about 3% of leads were failing to submit to carrier sites because of duplicate drivers."
outcome: "Salty Studio replaced the third-party CRM within a few months. In a replay of a week of production calls, duplicate driver pairs fell from 81 to zero."
featured: true
order: 1
---

I built Salty Studio, an internal CRM on TanStack Start. It shows fulfillment specialists which leads to reach out to now, and it replaced the company's third-party CRM within a few months.

Studio has Cmd-K search over about 10,000 warm leads. It uses FlexSearch with a database lookup behind it and prefetches on hover, so opening a lead is close to instant.

I set the guardrails on a customer-facing AI assistant. Its answers are limited to the customer's own policy, and sensitive fields are kept out of the prompt. Its write tools were retired once usage showed that read-only was enough.

I added guardrails to an LLM-assisted step that removes duplicate drivers, after about 3% of leads failed to submit to carrier sites because of them. In a replay of a week of production calls, duplicate pairs fell from 81 to zero, and both wrong AI merges were caught.

I led the delivery workflow for an internal sales outreach tool: specs before code, agents in isolated worktrees, a second model as reviewer, and model routing to control cost. I wrote its agent rules and skills.

Day to day I ship full-stack features across quoting and agent tooling, from Node APIs to React UIs, on PostgreSQL and GCP.

Salty.ai was called Embedded Insurance when the team re-formed in 2023. Before that it was [Salty, inside CDK Global](/work/salty/).
