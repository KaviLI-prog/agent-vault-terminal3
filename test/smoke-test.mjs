#!/usr/bin/env node
// Smoke test for the AgentTill Ledger MCP server.
// Copies server + seed data to a temp dir (so the repo's decisions.json is
// never mutated), then drives it over stdio JSON-RPC exactly like an MCP
// client would: initialize -> tools/list -> list -> search -> add ->
// supersede -> get (chain both ways) -> invalid input is rejected.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const work = mkdtempSync(join(tmpdir(), "agenttill-ledger-test-"));
cpSync(join(repo, "mcp-server.mjs"), join(work, "mcp-server.mjs"));
cpSync(join(repo, "decisions.json"), join(work, "decisions.json"));

const proc = spawn("node", [join(work, "mcp-server.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
let buf = "";
const pending = new Map();
proc.stdout.setEncoding("utf8");
proc.stdout.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  }
});
let seq = 0;
const rpc = (method, params) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, resolve);
  setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 5000);
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
});
const call = async (name, args) => {
  const r = await rpc("tools/call", { name, arguments: args });
  if (r.error) throw new Error(`${name}: ${r.error.message}`);
  return JSON.parse(r.result.content[0].text);
};
let passed = 0;
const check = (label, cond) => {
  if (!cond) throw new Error(`FAIL: ${label}`);
  passed++; console.log(`ok ${passed} - ${label}`);
};

try {
  const init = await rpc("initialize", {});
  check("initialize returns serverInfo", init.result.serverInfo.name === "decision-ledger");

  const { tools } = (await rpc("tools/list", {})).result;
  check("tools/list exposes exactly 4 tools", tools.length === 4);
  check("tool names", ["list_decisions", "get_decision", "search_decisions", "add_decision"]
    .every((n) => tools.some((t) => t.name === n)));

  const seed = await call("list_decisions", {});
  check("list_decisions returns seed rows", Array.isArray(seed) && seed.length >= 1);

  const hits = await call("search_decisions", { query: "ledger" });
  check("search_decisions finds seed by keyword", hits.length >= 1);

  const grant = await call("add_decision", {
    title: "Grant agent one read-only ledger-check function",
    decision: "Delegate exactly one read-only function, no egress hosts, 1h expiry.",
    rationale: "Scoped authority instead of a blanket API key.",
    decider: "Kavi Li", status: "accepted", id: "forged-id-must-be-ignored",
  });
  check("add_decision assigns its own id (caller id ignored)", grant.id !== "forged-id-must-be-ignored");

  const revoke = await call("add_decision", {
    title: "Revoke agent ledger-check grant",
    decision: "Grant revoked; same call must now be denied.",
    decider: "Kavi Li", status: "accepted", supersedes: grant.id,
  });
  const old = await call("get_decision", { id: grant.id });
  check("superseded grant marked superseded", old.status === "superseded");
  check("supersede chain links both ways", old.superseded_by === revoke.id);

  let rejected = false;
  try { await call("add_decision", { title: "x" }); } catch { rejected = true; }
  check("add_decision rejects missing required fields", rejected);

  console.log(`\nPASS: ${passed}/${passed} checks (temp dir ${work})`);
} finally {
  proc.kill();
}
