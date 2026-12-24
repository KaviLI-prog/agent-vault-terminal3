#!/usr/bin/env node
// Decision Ledger MCP server (stdio, JSON-RPC 2.0, MCP protocol subset)
// Tools: list_decisions, get_decision, search_decisions, add_decision
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const DB = join(dir, "decisions.json");
const load = () => (existsSync(DB) ? JSON.parse(readFileSync(DB, "utf8")) : []);
const save = (rows) => writeFileSync(DB, JSON.stringify(rows, null, 2));

const tools = [
  { name: "list_decisions", description: "List decisions, optionally filtered by status (proposed|accepted|superseded) or decider.",
    inputSchema: { type: "object", properties: { status: { type: "string" }, decider: { type: "string" } } } },
  { name: "get_decision", description: "Get one decision by id, including what it supersedes and what superseded it.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "search_decisions", description: "Full-text search over title, decision, rationale and evidence.",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "add_decision", description: "Add a decision to the ledger. Set supersedes to the id of the decision it replaces; that entry is marked superseded.",
    inputSchema: { type: "object", properties: {
      title: { type: "string" }, decision: { type: "string" }, rationale: { type: "string" },
      evidence: { type: "string" }, decider: { type: "string" }, date: { type: "string" },
      status: { type: "string", enum: ["proposed", "accepted", "superseded"] }, supersedes: { type: "string" } },
      required: ["title", "decision", "decider"] } },
];

function callTool(name, args = {}) {
  const rows = load();
  if (name === "list_decisions")
    return rows.filter(r => (!args.status || r.status === args.status) && (!args.decider || r.decider === args.decider));
  if (name === "get_decision") {
    const r = rows.find(x => x.id === args.id);
    if (!r) throw new Error(`decision not found: ${args.id}`);
    return { ...r, superseded_by: rows.find(x => x.supersedes === r.id)?.id ?? null };
  }
  if (name === "search_decisions") {
    const q = String(args.query).toLowerCase();
    return rows.filter(r => JSON.stringify(r).toLowerCase().includes(q));
  }
  if (name === "add_decision") {
    if (!args.title || !args.decision || !args.decider)
      throw new Error("title, decision and decider are required");
    if (args.status && !["proposed", "accepted", "superseded"].includes(args.status))
      throw new Error(`invalid status: ${args.status}`);
    const { id: _ignored, ...fields } = args; // caller must not forge ledger ids
    const row = { id: `d-${Date.now().toString(36)}`,
      date: new Date().toLocaleDateString("en-CA"), // local YYYY-MM-DD, not UTC
      status: "accepted", rationale: "", evidence: "", supersedes: null, ...fields };
    if (row.supersedes) {
      const old = rows.find(x => x.id === row.supersedes);
      if (!old) throw new Error(`supersedes target not found: ${row.supersedes}`);
      old.status = "superseded";
    }
    rows.push(row); save(rows); return row;
  }
  throw new Error(`unknown tool: ${name}`);
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\n");
    const fail = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message } }) + "\n");
    try {
      if (msg.method === "initialize")
        reply({ protocolVersion: "2024-11-05", capabilities: { tools: {} },
          serverInfo: { name: "decision-ledger", version: "0.1.0" } });
      else if (msg.method === "tools/list") reply({ tools });
      else if (msg.method === "tools/call") {
        const out = callTool(msg.params.name, msg.params.arguments);
        reply({ content: [{ type: "text", text: JSON.stringify(out, null, 2) }] });
      } else if (msg.id !== undefined) fail(`method not found: ${msg.method}`);
    } catch (e) { fail(e.message); }
  }
});
