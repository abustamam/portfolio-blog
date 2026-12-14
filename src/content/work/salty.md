---
company: Salty
projectName: CDK Global
role: Staff Software Engineer
type: employment
startDate: 2021-09-01
endDate: 2023-07-01
period: "Sep 2021 – Jul 2023"
location: Remote
skills: [TypeScript, React, Puppeteer, Stripe, PCI Compliance, Team Leadership]
logo: ../../assets/work/logos/salty-logo.jpeg
badges: [acquired]
flagship: true
problem: "Automated insurance quotes at CDK Global were succeeding about 60% of the time."
outcome: "Quote success went from 60% to 90% in two months, and I was promoted to Staff Software Engineer. CDK Global bought Salty for about $150M soon after I joined."
metrics:
  - label: "CDK Global's acquisition of Salty"
    value: "~$150M"
    source: "https://www.marketscreener.com/quote/stock/CDK-GLOBAL-INC-18052701/news/CDK-Global-Inc-completed-the-acquisition-of-Salty-Dot-Inc-for-approximately-150-million-37150175/"
    sourceLabel: "S&P Capital IQ via MarketScreener"
  - label: "Automation engineers I led"
    value: "3"
featured: true
order: 3
---

I joined Salty in September 2021. CDK Global bought the company soon after, and I stayed.

After the acquisition I led three automation engineers. We built a platform that quotes insurance by filling out forms with Puppeteer, and takes payment through Stripe. Taking card payments meant it had to be PCI compliant.

I set up a daily process we called auto-fix. Every day we tallied that day's errors by class. A dashboard showed the most frequent classes, the exact page each one happened on, and what was supposed to happen there. The three of us split the list, working closely with the quoting team.

Quote success went from 60% to 90% in two months. That process is what I was promoted to Staff Software Engineer for.

I made telemetry and observability first-class. Each step of an automated quote ran in its own trace span, so the team could see exactly where a run failed and fix it quickly.

I worked with product and technical program managers to reduce friction in user-facing flows. I mentored engineers and ran learning sessions on secure web automation.

The team later re-formed as a new company. It was called Embedded Insurance then, and is now [Salty](/work/salty-ai/), where I work full time.
