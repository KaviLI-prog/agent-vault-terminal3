#!/usr/bin/env node
/**
 * Register the agent-vault TEE contract + map, then self-call `store`.
 * This is the missing step before run-delegation-demo.mjs: grant/invoke
 * target an already-deployed contract function, and this repo ships no
 * Rust/WASM contract of its own.
 *
 * Shapes pinned from @terminal3/t3n-sdk@5.50.0 .d.ts (read 2026-12-24):
 *   new TenantClient({ t3n: client, tenantDid, baseUrl, environment })
 *   tenant.contracts.register({ tail, version, wasm, public_functions? })
 *     -> { name: "z:<tid>:<tail>", contract_id: number }
 *   tenant.maps.create({ tail, visibility, readers, writers })
 *     readers/writers: "all" | { only: [contract_id, ...] }  (numeric ids)
 *   tenant.contracts.execute(tail, { version, functionName, input })
 *
 * Prereq (not done by this script): build the starter contract
 *   git clone https://github.com/Terminal-3/agent-vault-starter
 *   rustup target add wasm32-wasip2
 *   cargo build --target wasm32-wasip2 --release
 *
 * Env:
 *   T3N_API_KEY        claim-page key (live only; never logged)
 *   T3_ENV             sandbox | testnet | production (default sandbox)
 *   T3_BASE_URL        optional node URL override (default getNodeUrl())
 *   T3_WASM_PATH       path to built .wasm (required)
 *   T3_CONTRACT_TAIL   contract tail (default "vault")
 *   T3_CONTRACT_VERSION semver to register (default "0.1.0")
 *   T3_MAP_TAIL        map tail (default: same as contract tail)
 *   T3_MAP_VISIBILITY  map visibility string (required live; value per
 *                      walkthrough — not guessed here)
 *   T3_PUBLIC_FUNCTIONS comma list, e.g. "check" (optional)
 *   T3_STORE_INPUT_JSON input for the self-call store (default {})
 *   T3_SKIP_STORE=1    register+map only, no store self-call
 *
 * Usage:
 *   node t3/register-vault-contract.mjs --dry-run   # local checks only
 *   node t3/register-vault-contract.mjs             # live register+map+store
 *
 * On success prints ready-to-paste T3_GRANT_JSON / T3_INVOKE_JSON lines
 * (grantee/pii_did filled by run-delegation-demo.mjs defaults) and logs
 * name + numeric contract_id to evidence/run-log.jsonl. Save both:
 * contract_id is needed for map readers/writers.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
try { process.loadEnvFile(join(repo, ".env")); } catch { /* shell env applies */ }
const dryRun = process.argv.includes("--dry-run");
const die = (msg, code = 1) => { console.error(`\nSTOP: ${msg}`); process.exit(code); };
const log = (step, data = {}) => {
  const row = { ts: new Date().toISOString(), step, ...data };
  console.log(JSON.stringify(row));
  if (!dryRun && step !== "config") {
    mkdirSync(join(repo, "evidence"), { recursive: true });
    appendFileSync(join(repo, "evidence", "run-log.jsonl"), JSON.stringify(row) + "\n");
  }
  return row;
};

// ---- local validation (whole of --dry-run; no key, no network) ----
const env = process.env.T3_ENV || "sandbox";
if (!["sandbox", "testnet", "production"].includes(env)) die(`T3_ENV must be sandbox|testnet|production, got "${env}".`);
const tail = process.env.T3_CONTRACT_TAIL || "vault";
const mapTail = process.env.T3_MAP_TAIL || tail;
const version = process.env.T3_CONTRACT_VERSION || "0.1.0";
if (!/^\d+\.\d+\.\d+$/.test(version)) die(`T3_CONTRACT_VERSION must be semver, got "${version}".`, 4);
if (!/^[a-z0-9][a-z0-9-]*$/.test(tail)) die(`T3_CONTRACT_TAIL "${tail}" looks invalid (lowercase alnum/dash).`, 4);
const wasmPath = process.env.T3_WASM_PATH ? resolve(process.env.T3_WASM_PATH) : null;
const wasmExists = Boolean(wasmPath && existsSync(wasmPath));
const wasmBytes = wasmExists ? statSync(wasmPath).size : 0;
let storeInput = {};
if (process.env.T3_STORE_INPUT_JSON) {
  try { storeInput = JSON.parse(process.env.T3_STORE_INPUT_JSON); }
  catch { die("T3_STORE_INPUT_JSON is not valid JSON.", 4); }
}
log("config", {
  dryRun, env, tail, mapTail, version,
  hasKey: Boolean(process.env.T3N_API_KEY),
  wasmPath, wasmExists, wasmBytes,
  mapVisibility: process.env.T3_MAP_VISIBILITY ?? null,
  publicFunctions: process.env.T3_PUBLIC_FUNCTIONS ?? null,
  skipStore: process.env.T3_SKIP_STORE === "1",
});
if (dryRun) {
  console.log("\nDry run OK: local shape valid, no network touched, nothing registered.");
  if (!wasmExists) console.log("NOTE: T3_WASM_PATH unset/missing — build agent-vault-starter first (see header).");
  if (!process.env.T3_MAP_VISIBILITY) console.log("NOTE: T3_MAP_VISIBILITY unset — set it from the walkthrough before the live run.");
  process.exit(0);
}
if (!process.env.T3N_API_KEY) die("T3N_API_KEY not set. Claim it at https://www.terminal3.io/claim-page (shown once); never commit it.", 2);
if (!wasmExists) die(`T3_WASM_PATH missing/not found (${wasmPath}). Build the starter contract first.`, 2);
if (!process.env.T3_MAP_VISIBILITY) die("T3_MAP_VISIBILITY not set — take the value from the official walkthrough; not guessed here.", 4);

let sdk;
try { sdk = await import("@terminal3/t3n-sdk"); }
catch { die("@terminal3/t3n-sdk not installed. Run: npm install @terminal3/t3n-sdk@5.50.0", 2); }
const { T3nClient, TenantClient, setEnvironment, loadWasmComponent,
  resolveTrustAnchor, eth_get_address, metamask_sign, createEthAuthInput, getNodeUrl } = sdk;
if (typeof TenantClient !== "function" || typeof getNodeUrl !== "function")
  die("SDK exports TenantClient/getNodeUrl missing — version drift; pin @terminal3/t3n-sdk@5.50.0.", 3);

setEnvironment?.(env);
const baseUrl = process.env.T3_BASE_URL || getNodeUrl();
const key = process.env.T3N_API_KEY;
const address = eth_get_address(key);
const client = new T3nClient({
  trustAnchor: await resolveTrustAnchor(env),
  wasmComponent: await loadWasmComponent(),
  handlers: { EthSign: metamask_sign(address, undefined, key) },
});
await client.handshake();
const tenantDid = (await client.authenticate(createEthAuthInput(address))).value;
log("authenticated", { tenantDid, baseUrl, env });

const tenant = new TenantClient({ t3n: client, tenantDid, baseUrl, environment: env });
const wasm = new Uint8Array(readFileSync(wasmPath));
const publicFunctions = process.env.T3_PUBLIC_FUNCTIONS
  ? process.env.T3_PUBLIC_FUNCTIONS.split(",").map((s) => s.trim()).filter(Boolean)
  : undefined;
const reg = await tenant.contracts.register({
  tail, version, wasm,
  ...(publicFunctions ? { public_functions: publicFunctions } : {}),
});
log("contract_registered", { name: reg.name, contract_id: reg.contract_id, version, wasmBytes,
  note: "save name+contract_id; map readers/writers use the numeric id" });

let map;
try {
  map = await tenant.maps.create({
    tail: mapTail,
    visibility: process.env.T3_MAP_VISIBILITY,
    readers: { only: [reg.contract_id] },
    writers: { only: [reg.contract_id] },
  });
  log("map_created", { mapTail, visibility: process.env.T3_MAP_VISIBILITY, result: map ?? null });
} catch (e) {
  if (!/already exists/i.test(String(e?.message ?? e))) throw e;
  // Re-register allocates a new contract_id; move the existing map ACL to it
  // (docs create-kv-maps: catch exists, then maps.update).
  map = await tenant.maps.update(mapTail, {
    readers: { only: [reg.contract_id] },
    writers: { only: [reg.contract_id] },
  });
  log("map_acl_updated", { mapTail, contract_id: reg.contract_id, result: map ?? null });
}

if (process.env.T3_SKIP_STORE !== "1") {
  const stored = await tenant.contracts.execute(tail, { version, functionName: "store", input: storeInput });
  log("vault_store_self_call", { contract: reg.name, version, result: stored ?? null });
}

console.log("\nNext: put these in .env (grantee/pii_did/window defaulted by the demo script):");
console.log(`T3_GRANT_JSON={"contract_id":"${reg.name}","function":"check","scopes":[],"allowed_hosts":[]}`);
console.log(`T3_INVOKE_JSON={"contract_id":"${reg.name}","contract_version":"${version}","function_name":"check","input":{"rules":{"min_age":18,"residency_in":["GB","IE"],"kyc_verified":true,"id_not_expired":true,"min_monthly_income_cents":300000,"account_open_min_months":12}}}`);
console.log("Then: node t3/run-delegation-demo.mjs --dry-run && node t3/run-delegation-demo.mjs");
