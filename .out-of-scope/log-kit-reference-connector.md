# A reference connector in the log-analysis kit

The log-analysis kit (`kits/log-analysis/`) does not ship a working connector:
no MCP server or anything else that lets an AI tool query the sample logs
directly, scrubbed or not.

## Why this is out of scope

The kit is written for someone with no approved AI setup. They export a log,
scrub it on their own machine, check the output, and paste the scrubbed copy
into the tool their employer has approved. Everything in the zip is a short
plain-text script that IT can read in a few minutes. `README-for-IT.md`
promises those scripts make no network calls and install nothing.

The connected path (an AI tool querying the log service itself) is already
covered as guidance: the kit page and the IT checklist give its five rules and
its questions to ask (#158, landed in #304). A connector is something else: it
is software. If the kit shipped one:

- IT would have to vet a server, not just read a handout, and that is a bigger
  thing to ask of the person who receives the zip.
- The teaching would point the wrong way. A real connector belongs with
  whoever runs the log service and issues the credential. Scrubbing there
  happens at the source or at ingestion, not in a sample server built over
  synthetic logs.
- Regex scrubbing in a connector does nothing about instructions hidden in
  log text. A demo that looks finished makes that gap easier to miss.

## What would change this

A session or cohort that teaches the connected path hands-on, with real
readers who will run the example. If that happens, the shape proposed during
triage of #308 is the place to start. It is a stdio server using only the
Python standard library, kept beside `scrub/`. It imports `RULES` from
`scrub.py`, so the rules have one source, and the "installs nothing" promise
holds.

## Prior requests

- #308: "log kit: a read-only reference connector that scrubs the sample logs (#158 part 2)"
