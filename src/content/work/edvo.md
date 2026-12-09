---
company: Edvo
role: Founding Engineer
type: consulting
startDate: 2020-08-01
endDate: 2024-07-01
period: "Aug 2020 – Jul 2024 · 4 yrs"
companyMission: "Edvo's mission is to provide people with tools that help them think more critically about all of the content they consume."
skills: [Firestore, React, TypeScript, WebAssembly, Electron, Browser Extensions, Graph Data Models, Playwright]
logo: ../../assets/work/logos/edvo-logo.jpeg
badges: [zeroToOne]
flagship: true
problem: "Edvo had no product yet when I joined as its founding engineer."
outcome: "Four years later Edvo had a web app, a browser extension and a desktop app, all on one real-time data model, and graph traversal on large workspaces took under 100 ms where it had taken over a second."
metrics:
  - label: "Years as founding engineer"
    value: "4"
  - label: "Apps shipped: web, browser extension, Electron"
    value: "3"
featured: true
order: 2
---

I was Edvo's founding engineer from August 2020 to July 2024.

I started with the data model: a graph stored in Firestore, built so people could collaborate in real time. Then I built three apps on top of it: the web app, a browser extension, and an Electron desktop app.

The slowest part was traversing that graph in the browser. I compiled the traversal to WebAssembly and integrated the modules into React. On large workspaces, latency went from over 1,000 ms to under 100 ms at 120 fps.

I built an end-to-end test suite with Playwright that runs inside the app, which cut the number of problems reaching production.

I designed and documented the architecture for an AI chat feature that knows what the user is working on. It connects the graph data model to LLM APIs for semantic search and suggestions inside the app.

As the team grew I mentored the junior developers, and had a lot to do with how the team worked.
