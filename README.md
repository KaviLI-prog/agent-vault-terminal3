# AgentTill Ledger — Delegated Authority & Audit Trail for AI Agents

An MCP-native authorization ledger that lets a human delegate scoped, expiring,
revocable authority to an AI agent — and proves afterwards exactly what the
agent was allowed to do, what it did, and what it cost — with agent identity
and delegation anchored on Terminal 3 (`did:t3n` + Member Delegation).

Built for the Terminal 3 Build+Scale Agent Micro Grant on DoraHacks.

## The problem

Agents now call paid tools, touch private data, and act for businesses, but
owners have no standard way to grant narrow authority instead of blanket API
keys, revoke it instantly, or audit later who authorized what, under which
scope and budget. Shared keys and chat logs are not an audit trail. This
blocks exactly the sensitive-data agent use cases Terminal 3 exists to unlock.

## What exists today (honest status)

- Working MCP server (`mcp-server.mjs`, stdio JSON-RPC, zero dependencies)
  with four tools: `list_decisions`, `get_decision`, `search_decisions`,
  `add_decision` (supersede chains, input validation, caller-id forgery
  protection). Covered by `test/smoke-test.mjs` — run `npm test`.
- Offline single-file demo UI (`demo/ledger.html`): search, status/decider
  filters, add/supersede, audit JSON export. No server, no network.
- Terminal 3 integration (`t3/run-delegation-demo.mjs`): authenticate →
  tenant `did:t3n` → organisation → org-owned agent (own DID, own credits) →
  scoped Member Delegation grant (one read-only function, no egress hosts,
  short expiry) → agent `invoke()` paying from its own balance → revoke →
  same call denied. Every step appends a timestamped record to
  `evidence/run-log.jsonl`; secrets are never logged.
  **Live run completed 2026-12-24 (sandbox/testnet, SDK 5.50.0):** vault
  contract `z:13d0346c2583268164e79226d931456536549c80:vault` (id 1406) registered, private map created, org
  `did:t3n:5b5740363ab954eb20bbcb93d12349cda9c2537e` and agent `did:t3n:927fe79ae8cb7f0a95cd0404ec004297f2b3d57a` created, scoped delegation granted for the
  `check` function, agent invoke succeeded (result hash `63e81fc40142da6e50b536176f9d76cff1357975c1b8e8d882298022505b0ac6`), delegation
  revoked, identical call then denied HTTP 403. Full log:
  `evidence/run-log.jsonl`; summary: `evidence/traction-evidence.md`.
- Product direction (AgentTill): pay-per-call MCP gateway + creator split +
  trust layer (call log, result hash, dispute record) on top of this ledger.
- **Pre-revenue, pre-launch: USD 0 revenue, 0 external users today.** Every
  DID, credit figure, and log in this repo is from our own build usage,
  labelled as internal. We do not claim adoption we do not have.

## Architecture

    Human owner ──grant(scope, function, egress hosts, expiry)──▶ T3 Member Delegation
         │                                                              │
         ▼                                                              ▼
    AgentTill Ledger (MCP)                                    Agent (did:t3n, own key/credits)
      ├─ authorization records (who/scope/budget/expiry/revoke)        │ invoke()
      ├─ decision/audit ledger (supersede chains, evidence links)      ▼
      └─ call log + result hash + cost per call              T3 contract / function (TEE)

- Ledger layer (ours): authorization + decision records, MCP tools, audit export.
- Identity/delegation layer (Terminal 3): tenant DID, organisation, agent DID,
  scoped delegation grants, agent-paid metered calls.
- Privacy layer (Terminal 3, phase 2): TEE vault contract so the agent asks
  yes/no questions instead of seeing raw private fields.

## Run it

Ledger MCP (no account, no network):

    npm test                    # smoke test: 4 tools, add + supersede chain
    node mcp-server.mjs         # stdio MCP; data in decisions.json
    open demo/ledger.html       # offline demo in any browser

Terminal 3 integration (needs your own claim-page key; never commit it):

    npm install @terminal3/t3n-sdk@5.50.0
    cp .env.example .env   # then fill T3N_API_KEY in .env (gitignored, never commit)
    node t3/run-delegation-demo.mjs --dry-run   # local config check, no network
    node t3/run-delegation-demo.mjs             # full grant → invoke → revoke run

The script prints the tenant/agent DIDs, the delegation policy read back from
Terminal 3, the invoke result with credits consumed, and the denial after
revocation, and appends the same facts (never the key) to
`evidence/run-log.jsonl`.

## Demo

- Video: 85-second demo (grant → invoke → revoke → denied); link in the
  DoraHacks submission form.
- Traction evidence: `evidence/traction-evidence.md` — 3 internal DIDs,
  5 credits funded to the agent, 1 agent-paid invoke, 1 revoke, post-revoke
  HTTP 403. External users: 0, revenue: USD 0 (honest baseline).

## Roadmap

1. TEE vault contract (yes/no checks over private fields).
2. AgentTill pay-per-call gateway: every paid MCP call writes a ledger entry
   and consumes a scoped delegation by design.
3. Multi-agent delegation chains with per-agent budgets and instant revoke.

## License

MIT
