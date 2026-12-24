#!/usr/bin/env node
/**
 * AgentTill Ledger × Terminal 3 — grant → invoke → revoke → denied.
 *
 * Grounded in @terminal3/t3n-sdk@5.50.0 type definitions (read locally
 * 2026-12-24) + docs.terminal3.io Member Delegation walkthrough:
 * T3nClient + handshake() + authenticate() -> did.value,
 * createOrganisation / createAgent / fundAgent(agentDid, toBaseUnits(5)),
 * updateMemberDelegation(grant) / getMemberDelegation() /
 * revokeMemberDelegationForOrg(orgTid) / removeMemberDelegationGrants,
 * stateless invoke({ baseUrl, apiKey, request }) and
 * discoverWhoami({ baseUrl, apiKey }). baseUrl is REQUIRED by both
 * stateless calls; the script injects getNodeUrl() (sandbox = testnet).
 *
 * Grant shape (BoundGrant, snake_case, ONE function per row):
 *   {"grantee":"did:t3n:<agent>","contract_id":"z:<tid>:vault",
 *    "function":"check","scopes":[],"allowed_hosts":[],
 *    "window":{"valid_from_secs":0,"valid_until_secs":0}}
 * contract_id "*" does NOT cover own contracts — use the exact name
 * returned by contracts.register (see t3/register-vault-contract.mjs).
 * Invoke shape: T3_INVOKE_JSON is the request object only:
 *   {"contract_id":"z:<tid>:vault","contract_version":"0.1.0",
 *    "function_name":"check","pii_did":"did:t3n:<tenant>","input":{...}}
 * (a {"request":{...}} wrapper is also accepted; pii_did defaults to the
 * tenant DID; contract_version must be real semver, never "latest").
 *
 * Env:
 *   T3N_API_KEY      (required, live) claim-page key; shown once; never logged
 *   T3_ENV           sandbox | testnet | production   (default: sandbox)
 *   T3_BASE_URL      optional node URL override (default: getNodeUrl())
 *   ORG_DID          reuse an existing organisation (creation is NOT idempotent)
 *   AGENT_DID        reuse an existing agent (with AGENT_API_KEY)
 *   AGENT_API_KEY    agent key shown once at creation; never logged
 *   T3_GRANT_JSON    BoundGrant as above (grantee/window/scopes/hosts
 *                    defaulted by the script when omitted)
 *   T3_INVOKE_JSON   invoke request as above (apiKey/baseUrl injected)
 *
 * Usage:
 *   node t3/run-delegation-demo.mjs --dry-run   # local checks only, no network
 *   node t3/run-delegation-demo.mjs             # full live run
 *
 * Every live step appends one JSON line (DIDs + results, NEVER keys) to
 * evidence/run-log.jsonl — that file is the traction proof.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
// Load repo/.env (Node >=20.12 built-in, no dependency; shell exports win).
// Without this, keys filled into .env per .env.example are silently ignored
// and --dry-run reports hasKey=false right after a successful claim.
try { process.loadEnvFile(join(repo, ".env")); } catch { /* no .env: shell env applies */ }
const evidenceDir = join(repo, "evidence");
const dryRun = process.argv.includes("--dry-run");

const log = (step, data = {}) => {
  const row = { ts: new Date().toISOString(), step, ...data };
  console.log(JSON.stringify(row));
  if (!dryRun && step !== "config") { // config is local state, not traction proof
    mkdirSync(evidenceDir, { recursive: true });
    appendFileSync(join(evidenceDir, "run-log.jsonl"), JSON.stringify(row) + "\n");
  }
  return row;
};
const die = (msg, code = 1) => { console.error(`\nSTOP: ${msg}`); process.exit(code); };
const parseJsonEnv = (name) => {
  if (!process.env[name]) return null;
  try { return JSON.parse(process.env[name]); }
  catch { die(`${name} is set but is not valid JSON.`); }
};

// ---- local validation (also the whole of --dry-run) ----
const env = process.env.T3_ENV || "sandbox";
if (!["sandbox", "testnet", "production"].includes(env)) die(`T3_ENV must be sandbox|testnet|production, got "${env}".`);
const grant = parseJsonEnv("T3_GRANT_JSON");
const invokeRaw = parseJsonEnv("T3_INVOKE_JSON");
const invokeReq = invokeRaw?.request ?? invokeRaw; // accept flat or wrapped
// BoundGrant checks that need no key/network (SDK 5.50.0 .d.ts).
if (grant) {
  if (grant.functions) die("T3_GRANT_JSON.functions[] is the retired shape; use single \"function\" (one grant per function).", 4);
  if (!grant.contract_id || grant.contract_id === "*") die("T3_GRANT_JSON.contract_id must be the exact registered name (z:<tid>:<tail>); \"*\" does not cover own contracts.", 4);
  if (!grant.function || typeof grant.function !== "string") die("T3_GRANT_JSON.function (single read-only function name) is required.", 4);
  grant.scopes ??= [];           // walkthrough example: scopes []
  grant.allowed_hosts ??= [];    // no egress
  if (!Array.isArray(grant.scopes) || !Array.isArray(grant.allowed_hosts)) die("T3_GRANT_JSON.scopes / allowed_hosts must be arrays.", 4);
}
if (invokeReq) {
  for (const f of ["contract_id", "contract_version", "function_name"])
    if (!invokeReq[f]) die(`T3_INVOKE_JSON.${f} is required.`, 4);
  if (!/^\d+\.\d+\.\d+$/.test(invokeReq.contract_version)) die(`T3_INVOKE_JSON.contract_version must be real semver (got "${invokeReq.contract_version}"); "latest" is not parseable.`, 4);
  if (grant && invokeReq.contract_id !== grant.contract_id) die("T3_INVOKE_JSON.contract_id != T3_GRANT_JSON.contract_id — grant and invoke must target the same contract.", 4);
  if (grant && invokeReq.function_name !== grant.function) die("T3_INVOKE_JSON.function_name != T3_GRANT_JSON.function — the demo must invoke exactly the granted function.", 4);
}
log("config", {
  dryRun, env,
  hasKey: Boolean(process.env.T3N_API_KEY),
  reuseOrg: Boolean(process.env.ORG_DID),
  reuseAgent: Boolean(process.env.AGENT_DID && process.env.AGENT_API_KEY),
  hasGrant: Boolean(grant), hasInvoke: Boolean(invokeReq),
  grantContract: grant?.contract_id ?? null, grantFunction: grant?.function ?? null,
});
if (dryRun) {
  console.log("\nDry run OK: config shape valid, no network touched, nothing claimed.");
  console.log("Live run additionally needs: T3N_API_KEY, @terminal3/t3n-sdk@5.50.0 installed,");
  console.log("a registered vault contract (t3/register-vault-contract.mjs), and");
  console.log("T3_GRANT_JSON / T3_INVOKE_JSON for its check function.");
  process.exit(0);
}
if (!process.env.T3N_API_KEY) die("T3N_API_KEY not set. Claim it at https://www.terminal3.io/claim-page (shown once) and export it; never commit it.", 2);

let sdk;
try { sdk = await import("@terminal3/t3n-sdk"); }
catch { die("@terminal3/t3n-sdk not installed. Run: npm install @terminal3/t3n-sdk@5.50.0", 2); }
const {
  T3nClient, setEnvironment, loadWasmComponent, resolveTrustAnchor,
  eth_get_address, metamask_sign, createEthAuthInput, toBaseUnits,
  invoke, discoverWhoami, getNodeUrl,
} = sdk;
if (typeof invoke !== "function" || typeof getNodeUrl !== "function") die("SDK exports invoke/getNodeUrl missing — version drift; pin @terminal3/t3n-sdk@5.50.0.", 3);
for (const [name, fn] of Object.entries({ T3nClient, loadWasmComponent, resolveTrustAnchor, eth_get_address, metamask_sign, createEthAuthInput }))
  if (typeof fn !== "function" && typeof fn !== "object") die(`SDK export ${name} missing — SDK version drift; check docs.terminal3.io/developers/adk/reference.`, 3);

// ---- 1. authenticate: tenant DID comes from the session, never constructed ----
setEnvironment?.(env);
const baseUrl = process.env.T3_BASE_URL || getNodeUrl(); // required by invoke/discover*
log("node_url", { baseUrl, env });
const key = process.env.T3N_API_KEY;
const address = eth_get_address(key);
const client = new T3nClient({
  trustAnchor: await resolveTrustAnchor(env),
  wasmComponent: await loadWasmComponent(),
  handlers: { EthSign: metamask_sign(address, undefined, key) },
});
await client.handshake();
const tenantDid = (await client.authenticate(createEthAuthInput(address))).value;
log("authenticated", { tenantDid });

// ---- 2. organisation (NOT idempotent: reuse ORG_DID on re-runs) ----
let orgDid = process.env.ORG_DID;
if (!orgDid) {
  orgDid = (await client.createOrganisation("AgentTill Ledger")).value;
  log("organisation_created", { orgDid, note: "save as ORG_DID; re-running without it creates another org" });
} else log("organisation_reused", { orgDid });

// ---- 3. org-owned agent: own DID, own key, own credits ----
let agentDid = process.env.AGENT_DID;
let agentApiKey = process.env.AGENT_API_KEY;
if (!agentDid || !agentApiKey) {
  const agent = await client.createAgent(orgDid, "agenttill-ledger-agent");
  agentDid = agent.agentDid.value;
  agentApiKey = agent.apiKey; // shown once — held in memory only, never logged
  log("agent_created", { agentDid, note: "agent apiKey shown once; store it securely as AGENT_API_KEY for re-runs" });
  await client.fundAgent(agentDid, toBaseUnits(5)); // 5 credits from own balance
  log("agent_funded", { agentDid, credits: 5 });
} else log("agent_reused", { agentDid });

if (typeof discoverWhoami === "function") {
  const who = await discoverWhoami({ baseUrl, apiKey: agentApiKey });
  log("agent_whoami", { did: who?.did ?? null, organisations: who?.organisations ?? null });
}

// ---- 4. scoped delegation: exactly one read-only function ----
if (!grant) die("T3_GRANT_JSON not set (BoundGrant: contract_id + single function; grantee/scopes/hosts/window defaulted). Auth/org/agent above are real and logged; nothing beyond this point is claimed.", 4);
if (grant.grantee && grant.grantee !== agentDid) die(`T3_GRANT_JSON.grantee (${grant.grantee}) != agent DID (${agentDid}). Fix before granting.`, 4);
if (!grant.window) { // 1-hour expiry window, set at grant time
  const now = Math.floor(Date.now() / 1000);
  grant.window = { valid_from_secs: now, valid_until_secs: now + 3600 };
}
const grantRow = { ...grant, grantee: agentDid };
await client.updateMemberDelegation(grantRow);
log("delegation_granted", { agentDid, grant: grantRow });
const policy = await client.getMemberDelegation();
log("delegation_policy_readback", { policy });

// ---- 5. agent invokes the granted function, paying from its own balance ----
if (!invokeReq) die("T3_INVOKE_JSON not set (request: contract_id/contract_version/function_name/pii_did/input). Grant above is real; invoke/revoke not yet run.", 4);
const request = { ...invokeReq, pii_did: invokeReq.pii_did ?? tenantDid }; // delegated call: data owner = tenant
const result = await invoke({ baseUrl, apiKey: agentApiKey, request });
const resultHash = createHash("sha256").update(JSON.stringify(result ?? null)).digest("hex");
log("invoke_succeeded", { agentDid, request, resultHash, result });

// ---- 6. revoke, then the SAME call must be denied. This is the product. ----
// revokeMemberDelegationForOrg(orgTid) only drops grants targeting
// z:<orgTid>:* contracts (SDK 5.50.0 .d.ts) — so pass the TID parsed from
// the granted contract_id, NOT blindly the org DID (a tenant-registered
// vault contract lives under z:<tenantTid>:). Verify by policy read-back;
// if the row survives, fall back to the surgical
// removeMemberDelegationGrants([{grantee, contract_id}]).
const tidFromContract = grantRow.contract_id.match(/^z:([^:]+):/)?.[1] ?? null;
const grantPresent = (doc) => (doc?.grants ?? []).some(
  (g) => g.grantee === agentDid && g.contract_id === grantRow.contract_id && g.function === grantRow.function);
await client.revokeMemberDelegationForOrg(tidFromContract ?? tenantDid);
let after = await client.getMemberDelegation();
log("delegation_revoked", { via: "revokeMemberDelegationForOrg", tid: tidFromContract ?? tenantDid, grantStillPresent: grantPresent(after) });
if (grantPresent(after) && typeof client.removeMemberDelegationGrants === "function") {
  await client.removeMemberDelegationGrants([{ grantee: agentDid, contract_id: grantRow.contract_id }]);
  after = await client.getMemberDelegation();
  log("delegation_revoked", { via: "removeMemberDelegationGrants", grantStillPresent: grantPresent(after) });
}
if (grantPresent(after)) die("Grant row still present after both revoke paths — do NOT submit claiming revocation works. Investigate first.", 5);
let denied = false, denial = null, denialStatus = null;
try { await invoke({ baseUrl, apiKey: agentApiKey, request }); }
catch (e) { denied = true; denial = String(e?.message ?? e); denialStatus = e?.status ?? null; }
log("invoke_after_revoke", { denied, denial, denialStatus });
if (!denied) die("Call still succeeded after revoke — do NOT submit claiming revocation works. Investigate first.", 5);

log("run_complete", {
  tenantDid, orgDid, agentDid, resultHash,
  summary: "grant -> invoke (agent-paid) -> revoke -> same call denied; see evidence/run-log.jsonl",
});
console.log("\nDone. Fill evidence/traction-evidence.md from evidence/run-log.jsonl (real numbers only).");
