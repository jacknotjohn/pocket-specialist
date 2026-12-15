# Pocket Specialist

A prototype of AI-assisted specialist referral review. A primary care clinician files a
specialist referral in a mock EHR. A Claude agent reads the chart, applies protocols written
by the specialty, and answers in the clinician's inbox: treat this in primary care (with the
exact regimen), finish this workup first, or send the referral.

**This is a demo, not a medical product.** The patients, clinicians and clinic are
fictional, the chart data is synthetic, and nothing here is clinical guidance. It runs
entirely on your machine.

| The clinician's EHR, with the AI reply | What the agent did, step by step |
|---|---|
| ![EHR window showing a referral and the AI-generated reply](docs/screenshots/ehr.png) | ![Agent trace showing chart lookups and protocol checks](docs/screenshots/agent-trace.png) |

## What it demonstrates

- **Protocols as readable, versioned files.** Each protocol is a Markdown file a clinician
  can read, with checkable rules in its header. Every edit is a git commit, so each AI reply
  cites the exact protocol version it used.
- **Code decides the route, the model does the reading.** A small deterministic engine
  computes the outcome from the protocol's rules. The model gathers facts from the chart,
  says when a fact is unknown instead of guessing, and writes the reply.
- **Two MCP servers with a privacy boundary.** One exposes the chart, the other exposes the
  protocols. The protocol server never sees the chart, and any MCP client can use it.
- **Accountability a clinician can see.** Every reply states that it is AI-generated, shows
  the evidence it checked, and names the specialist who sponsors the pathway.

## Run it

```bash
npm install
cp .env.example .env      # then put your Anthropic API key in .env
npm start                 # http://localhost:4747
npm test                  # engine and versioning tests (no API key needed)
```

Open `http://localhost:4747/` and press "Open EHR and agent trace side by side".

| Window | URL | Shows |
|---|---|---|
| EHR | `/ehr` | The clinician's chart, the referral form, and the inbox thread with the AI reply |
| Agent trace | `/agent` | Each chart lookup and protocol check as it happens, with raw requests and responses |
| Protocol library | `/protocols` | Read, edit and version the protocols |

## Demo script

1. **Elena Marquez** (workup complete, H. pylori positive). Send the prefilled GI referral.
   Expected: no alarm features, manage in primary care, bismuth quadruple therapy because of
   her penicillin allergy, stop the NSAID, test of cure.
2. **Daniel Okafor** (workup incomplete). Send the referral. Expected: the agent cannot yet
   say whether referral is appropriate; it asks for CBC, ferritin, celiac screen, H. pylori
   testing (after a PPI washout), a measured weight and the missing history. Reply in the
   thread with new facts and it re-evaluates.
3. **Change a protocol.** In the protocol library open the Dyspepsia pathway, choose Edit,
   change the alarm age from 60 to 55, add a note, save. File a new referral for Elena
   Marquez (57): the same chart now gives "refer". The History tab shows the diff, and the
   AI reply cites the new version.

"Reset charts" in the EHR clears referrals and orders. "Restore original protocols" in the
library discards every protocol edit.

## Pathway sponsors

Each protocol names a sponsoring specialist (a fictional one in the sample protocols) in its frontmatter (`sponsor:` with name, role,
organization, email, phone and last-reviewed date). Every AI reply in the EHR carries a
sponsor card: who approved the pathway, how to contact them, and a statement that they have
not reviewed this patient. "Send feedback on this pathway" posts a note to the sponsor; it
appears under the Feedback tab of that protocol in the library. The sponsor shown comes from
the protocol file, not from the model's reply. Feedback is held in memory and cleared by
"Reset charts".

## How it fits together

```
EHR window ── files referral ──▶ web server ──▶ ReferralAgent (Claude, tool loop)
                                                  │            │
                                    MCP client ───┘            └─── MCP client
                                        │                              │
                                  EHR MCP server               Protocol MCP server
                                  (reads chart,                (find / evaluate / read,
                                   sends reply)                 never sees the chart)
                                        │                              │
                                  in-memory charts             protocol-library/ (git)
```

- `src/core/` is the engine, with no dependency on MCP or the web server.
  `rules.js` is the small three-valued rule language, `protocol.js` parses and validates a
  protocol file, `engine.js` matches and evaluates, `store.js` is the git-backed library.
- `src/mcp/protocol-server.js` exposes the engine as MCP tools, resources and prompts.
  `src/mcp/ehr-server.js` is the mock EHR's MCP interface.
- `src/agent/` is the Claude tool loop. Its only tools come from the two MCP servers. It is
  not given the protocol-editing tools.
- `seed/protocols/` holds the starting protocols. On first start they are copied into
  `protocol-library/`, which is its own git repository (ignored by this one). Every save in
  the editor is a commit there.

Outcomes are computed by code from the protocol's rules, so the same protocol version and
the same facts always give the same route. The model's job is to read the chart, report
facts (or say a fact is unknown), and write the reply.

## Using the protocol server from another MCP client

```bash
npm run mcp:protocols                 # stdio
# or, while `npm start` is running:   http://localhost:4747/mcp  (Streamable HTTP)
```

Claude Code example: `claude mcp add protocols -- node /path/to/pocket-specialist/src/mcp/stdio-protocols.js`

Tools: `list_protocols`, `find_protocols`, `get_protocol`, `evaluate_protocol`,
`build_referral_packet`, `get_protocol_history`, `compare_protocol_versions`,
`validate_protocol`, `save_protocol`.

## Settings (`.env`)

| Variable | Default | Meaning |
|---|---|---|
| `ANTHROPIC_API_KEY` | none | Required for the live agent |
| `AGENT_MODEL` | `claude-opus-5-5` | Model for the referral agent |
| `AGENT_EFFORT` | `medium` | `low` to `max`; lower is faster |
| `AGENT_FALLBACKS` | on | Set `off` to disable the server-side refusal fallback |
| `PORT` | `4747` | Local port (binds to 127.0.0.1 only) |

`AGENT_MODE=stub npm start` runs the pipeline with a scripted stand-in for the model
(`test/stub-model.js`). It is a test fixture for checking the wiring without an API key,
not a demo mode; both windows show a warning banner while it is on.

## Protocol sources

The dyspepsia and H. pylori protocols are adapted from the Alberta Health Services Digestive
Health Strategic Clinical Network primary care pathways
([dyspepsia](https://www.albertahealthservices.ca/assets/info/aph/if-aph-scn-dh-pathway-dyspepsia.pdf),
July 2023 revision;
[H. pylori](https://www.albertahealthservices.ca/assets/about/scn/ahs-scn-dh-pathway-hpylori.pdf),
October 2021). The original pathways belong to Alberta Health Services, which has no
connection to this project and has not reviewed or endorsed it. The versions here are
restructured and altered for demonstration and must not be used for patient care. Lab units are
converted to US conventional units and the anemia thresholds are demo settings. The GERD and
IBS protocols are abbreviated and were not checked line by line against a published pathway.

## Known limits of this version

- No authentication, and charts live in memory. Local use only.
- One provider, two patients, one specialty.
- Per-user protocol overlays are not built; protocols are edited directly and versioned.
- Simulated lab results coming back are not built; a thread reply is how new facts arrive.
