# Log analysis with AI: a checklist for IT

Someone on your team wants to use the company's Microsoft Copilot to read
application logs and find errors. This kit shows one safe way to do it:
**scrub first, then analyze.** The AI only ever sees a copy of the log with
private values replaced by placeholders.

Everything in this folder is synthetic. `sample-logs/app.log` is an invented
web shop; its emails use the reserved `example.com` domains, its IPs are the
documentation ranges, and its card numbers are public test numbers.

## What is in the kit

| File | What it is |
| --- | --- |
| `sample-logs/app.log` | About 200 lines of fake log, with fake private values in it |
| `sample-logs/app.scrubbed.log` | The same log after the scrub script ran |
| `scrub/scrub.ps1` | The scrub script for Windows PowerShell 5.1 or PowerShell 7 |
| `scrub/scrub.py` | The same rules in Python 3, for non-Windows machines |
| `prompts.md` | Three Copilot prompts for the scrubbed log |

Both scripts are short plain text, make no network calls, and install
nothing. Please read them before anyone runs them.

## How it runs

1. The log stays where it is. Export it to a work machine as usual.
2. Run the scrub on that machine:
   `powershell -ExecutionPolicy Bypass -File .\scrub\scrub.ps1 -InputPath .\app.log -OutputPath .\app.scrubbed.log`
3. A person reads a sample of the scrubbed file before it goes anywhere.
4. Only the scrubbed file goes into Copilot, signed in with a work account.
5. The raw log is never emailed, uploaded or pasted.

## The checklist

- [ ] The scrub runs on a company machine, before any AI step.
- [ ] Only the company's licensed Copilot is used, signed in with a work
      account. No personal Copilot, ChatGPT or other consumer accounts.
- [ ] Someone reads a sample of every scrubbed file before it is shared.
- [ ] The scrub rules cover the private values your logs actually hold
      (see "What the scrub does not catch" below). Add rules to both scripts.
- [ ] Your AI policy says whether scrubbed logs are allowed, and who decides.

## Questions to ask about your Copilot and Microsoft 365 setup

- Does enterprise data protection apply to Copilot Chat for our users, and
  how can a user tell that it is on?
- Are prompts, responses and uploaded files kept? Where, and for how long?
  Which retention policies apply to them?
- Who can see a user's prompts and responses (for example through audit logs
  or eDiscovery), and is that acceptable for log content?
- Is web search (web grounding) on for Copilot? If so, can parts of a prompt
  be sent to a search service outside our tenant?
- Which data classification do application logs fall under, and does our
  policy allow that class in Copilot once scrubbed?

## What the scrub does not catch

The rules replace tokens that follow the word `Bearer`, JWTs, `api_key=` and
`api-key=` values, email addresses, card-like numbers of 13 to 19 digits
(plain, in groups of four, or in American Express 4-6-5 groups), IPv4
addresses and user IDs in the `usr_...` format. They do **not** catch:

- names or addresses in free text, phone numbers, IPv6 addresses or session
  cookies;
- a 19-digit card number written in groups (`4-4-4-4-3`): the last three
  digits are left behind;
- a token that does not follow the word `Bearer`, or a key under any other
  name (`apikey=`, `X-Api-Key:`, a `"api_key": "..."` JSON field);
- IDs in any other format.

Numbers that only look like cards, such as a 13-digit timestamp, are replaced
too. Regexes are a first pass, not a guarantee: look at your own logs, add the
rules they need to both scripts, and keep reading samples.

The scripts stop without writing anything when the output file is the same as
the input file.

Every user ID becomes the same `<USER_ID>`, so the AI cannot tell users apart.
If you need to count distinct users, that is a change to make on purpose (for
example numbered placeholders), not by putting raw IDs back.

## If the AI is connected to the log service

Scrub-and-paste is the place to start. A later step is to connect the approved
AI tool to the log service, so it runs the queries itself. That is the third
level of making a task repeatable: a saved prompt, then a saved assistant,
then a connection. It changes what protects you, because no person reads the
text before the model does.

| | Paste (the rest of this checklist) | Connected log service |
| --- | --- | --- |
| Who chooses what the model sees | The person, line by line | The query. A broad one returns thousands of lines |
| Where scrubbing can happen | On the person's machine | Only at the source (when logs are written or ingested) or in the connector |
| What limits exposure | Judgment | The credential: which logs and what time range it can read |
| How long it lasts | One chat | Until someone removes it |

### The five rules

1. **Scrub at the source.** Do not log secrets or personal data. Where the log
   platform supports redaction at ingestion, turn it on.
2. **Use a read-only credential** scoped to the narrowest set of logs that does
   the job.
3. **Connect only from the AI tool the company has approved**, under its
   business terms.
4. **Keep tools that can write or send out of the same session**, or have a
   person approve each action.
5. **Keep queries narrow:** one service, one time window.

### Two risks only the connected path has

- **Instructions hidden in log text.** Logs hold text written by outsiders:
  user agents, form fields, error messages. That text can carry instructions
  aimed at the model. It matters most when the same session can change or send
  things.
- **The credential is the real boundary.** It decides what the AI can read, and
  the person asking usually did not choose it.

### Questions to ask for the connected path

- Who issues the credential the AI tool would use, and who can revoke it?
- What exactly can that credential read: which logs, and how far back?
- Is it read-only? Can the same session write, send or delete anything?
- Is redaction at ingestion turned on in our log platform?
- May our approved AI tool connect to internal services at all, and who
  decides?

The general rules for any connection (what it can reach, who approves what it
does, how to switch it off) are in the guide
[Before you connect anything](https://bustamam.tech/ai-guides/which-tool/#before-you-connect-anything).
