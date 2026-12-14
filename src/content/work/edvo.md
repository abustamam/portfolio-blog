---
company: Edvo
role: Founding Engineer
type: consulting
startDate: 2020-08-01
endDate: 2024-07-01
period: "Aug 2020 – Jul 2024 · 4 yrs"
companyMission: "Edvo's mission is to provide people with tools that help them think more critically about all of the content they consume."
skills: [Firestore, React, TypeScript, WebAssembly, Rust, Electron, Browser Extensions, Graph Data Models, Playwright]
logo: ../../assets/work/logos/edvo-logo.jpeg
badges: [zeroToOne]
flagship: true
problem: "Edvo's workspace was a canvas of hundreds of nodes, some of them portals that rendered hundreds more. On large workspaces an interaction took over a second."
outcome: "Four years later Edvo had a web app, a browser extension and a desktop app on one real-time data model, drawn by a rendering engine we wrote in Rust and WebAssembly. Latency on large workspaces had gone from over 1,000 ms to under 100 ms at 120 fps."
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

Before the engine, React drew the workspace in the DOM, and on large workspaces an interaction took over a second. We wrote our own rendering engine in Rust, compiled to WebAssembly and drawing to canvas, so we had direct control over rendering. The engine and the UI layer shared one view model. Latency on large workspaces went from over 1,000 ms to under 100 ms at 120 fps.

Drawing to canvas meant the browser no longer handled stacking for us. A canvas has no z-index, so we wrote our own occlusion computation to decide what sits on top of what. Portals also went wrong: a portal's contents would sometimes draw outside its node.

Preact did not buy us much and caused a lot of trouble. If I did it again I would render everything in the WASM engine instead of splitting rendering between a UI framework and the engine.

With LLMs available now, I would do that migration instead of fighting the rendering engine.

I built an end-to-end test suite with Playwright that runs inside the app, which cut the number of problems reaching production.

I designed and documented the architecture for an AI chat feature that knows what the user is working on. It connects the graph data model to LLM APIs for semantic search and suggestions inside the app.

As the team grew I mentored the junior developers, and had a lot to do with how the team worked.
