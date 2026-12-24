# Traction evidence — AgentTill Ledger × Terminal 3

> Source: `evidence/run-log.jsonl` (live run 2026-12-24). Small real numbers,
> labelled internal build usage. No external users claimed.

## Honest baseline

- Revenue: USD 0. External users: 0.
- All usage below is our own internal build usage, labelled as such.

## Terminal 3 live run (2026-12-24 05:22–05:23 UTC / 13:22–13:23 Asia/Shanghai)

| Fact | Value |
|---|---|
| Environment | sandbox (testnet), node https://cn-api.sg.testnet.t3n.terminal3.io |
| `@terminal3/t3n-sdk` version | 5.50.0 (pinned in package.json) |
| Contract registered | `z:13d0346c2583268164e79226d931456536549c80:vault` v0.1.0, contract_id 1406, wasm 228,522 bytes |
| Private KV map | `z:13d0346c2583268164e79226d931456536549c80:vault` (map created, private) |
| Vault self-call store | stored: true (fictional example record only) |
| Tenant DID | `did:t3n:13d0346c2583268164e79226d931456536549c80` |
| Organisation DID | `did:t3n:5b5740363ab954eb20bbcb93d12349cda9c2537e` |
| Agent DID | `did:t3n:927fe79ae8cb7f0a95cd0404ec004297f2b3d57a` |
| Unique DIDs total | 3 (tenant + organisation + agent, all internal) |
| Credits funded to agent | 5 (agent_funded in run log) |
| Credits consumed by invoke | Agent-paid invoke succeeded; exact credits-used figure was not captured in run-log.jsonl — to be read from Terminal 3 dashboard/call logs for the agent DID above (not estimated here) |
| Delegation granted | one read-only function (`check`) on the vault contract, no egress hosts, 1-hour expiry window; policy read back and logged |
| Invoke result | all six yes/no checks true (min_age, residency_in, kyc_verified, id_not_expired, min_monthly_income_cents, account_open_min_months); no raw private fields returned |
| Invoke result hash (sha256) | `63e81fc40142da6e50b536176f9d76cff1357975c1b8e8d882298022505b0ac6` |
| Post-revoke same call | denied — `invoke request failed: server returned HTTP 403` (denialStatus 403), grant no longer present |

Full timestamped DID call log: `evidence/run-log.jsonl`
(authenticated → contract_registered → map_created → vault_store_self_call →
organisation_created → agent_created → agent_funded → delegation_granted →
delegation_policy_readback → invoke_succeeded → delegation_revoked →
invoke_after_revoke denied → run_complete).

## Anti-gaming note

One internal run, three DIDs we created ourselves, one invoke, one revoke.
No farmed DIDs, no bought engagement, no repeated calls to inflate credits
used. External traction is honestly 0 today; the evidence above proves the
grant → invoke → revoke → denied loop works live on Terminal 3, nothing more.

## Visibility

Pending at packaging time (filled in the submission form with live URLs):
demo video, X posts. No impressions claimed here.

## What we do NOT claim

No external users, no revenue, no adoption beyond the internal run above.
