// Local demo server: serves the three browser windows (EHR, agent trace,
// protocol library), hosts both MCP servers in-process for the agent, and
// exposes the protocol MCP server over HTTP for any other MCP client.

import path from "node:path";
import fs from "node:fs";
import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ProtocolStore, REPO_ROOT } from "../core/store.js";
import { parseProtocol } from "../core/protocol.js";

const envFile = path.join(REPO_ROOT, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

// Imported after the .env file is loaded, because these read process.env at import time.
const { EhrState } = await import("../ehr/state.js");
const { createProtocolServer } = await import("../mcp/protocol-server.js");
const { createEhrServer } = await import("../mcp/ehr-server.js");
const { ReferralAgent, AGENT_CONFIG } = await import("../agent/agent.js");

const PORT = Number(process.env.PORT || 4747);
const HOST = "127.0.0.1"; // local only: there is no authentication

const store = new ProtocolStore();
await store.init();
const ehr = new EhrState();

// ---- live events (server-sent events) ----
const clients = new Set();
let trace = []; // agent events since the last reset, replayed to a trace window that opens late
const activeRuns = new Set();
function broadcast(channel, data) {
  const frame = `event: ${channel}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(frame);
}
ehr.on("change", (e) => broadcast("ehr", e));
store.onChange(() => broadcast("protocols", {}));

const agent = new ReferralAgent({
  ehrServer: createEhrServer(ehr),
  protocolServer: createProtocolServer(store),
  ehr,
  emit: (event) => {
    if (event.type === "run_started") activeRuns.add(event.referral_id);
    if (event.type === "run_finished") activeRuns.delete(event.referral_id);
    trace.push(event);
    if (trace.length > 5000) trace = trace.slice(-4000);
    broadcast("agent", event);
  },
});
await agent.init();

const app = express();
app.use(express.json({ limit: "2mb" }));
const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req, res)); } catch (e) { res.status(400).json({ error: e.message }); }
};

// ---- pages ----
const PUBLIC = path.join(REPO_ROOT, "public");
app.use(express.static(PUBLIC, { extensions: ["html"] }));
app.get("/vendor/marked.js", (req, res) => res.sendFile(path.join(REPO_ROOT, "node_modules/marked/lib/marked.umd.js")));

app.get("/api/events", (req, res) => {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.write("retry: 1500\n\n");
  clients.add(res);
  const ping = setInterval(() => res.write(": ping\n\n"), 20000);
  req.on("close", () => { clearInterval(ping); clients.delete(res); });
});

app.get("/api/status", wrap(async () => ({
  clinic: ehr.clinic(),
  model: AGENT_CONFIG.stub ? "test stub (no model)" : AGENT_CONFIG.model,
  effort: AGENT_CONFIG.effort,
  stub: AGENT_CONFIG.stub,
  credentials_configured: Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  library_commit: await store.head(),
  active_runs: [...activeRuns],
})));

app.get("/api/trace", wrap(async () => ({ events: trace })));

// ---- EHR ----
// Feedback clinicians send to a pathway's sponsor. Kept in memory for the demo.
let feedback = [];

/** Attach each cited protocol's current sponsor, read from the library and not from the model's reply. */
const chart = async (id) => {
  const p = ehr.patient(id);
  const sponsors = new Map((await store.all()).filter((x) => !x.invalid).map((x) => [x.id, x.sponsor ?? null]));
  const referrals = ehr.referralsFor(id).map((r) => ({
    ...r,
    thread: r.thread.map((m) => m.protocols_used
      ? { ...m, protocols_used: m.protocols_used.map((u) => ({ ...u, sponsor: sponsors.get(u.id) ?? null })) }
      : m),
  }));
  return { ...p, referrals, referral_defaults: ehr.referralDefaults(id), active_runs: [...activeRuns] };
};
app.get("/api/patients", wrap(async () => ({ patients: ehr.listPatients() })));
app.get("/api/patients/:id", wrap(async (req) => chart(req.params.id)));

app.post("/api/patients/:id/referrals", wrap(async (req) => {
  const { specialty, priority, icd10, reason, message } = req.body ?? {};
  if (!reason?.trim() || !message?.trim()) throw new Error("A referral needs a reason and a message to the specialist.");
  const ref = ehr.createReferral(req.params.id, { specialty, priority, icd10, reason: reason.trim(), message: message.trim() });
  agent.reviewReferral(ref.id); // runs in the background; progress arrives over /api/events
  return ref;
}));

app.post("/api/referrals/:id/reply", wrap(async (req) => {
  const text = req.body?.text?.trim();
  if (!text) throw new Error("The reply is empty.");
  ehr.addMessage(req.params.id, { from: { kind: "provider", name: ehr.clinic().provider.name }, text });
  agent.clinicianReplied(req.params.id, text);
  return { ok: true };
}));

app.post("/api/referrals/:id/orders", wrap(async (req) =>
  ({ placed: ehr.placeOrders(req.params.id, req.body?.message_id, req.body?.catalog_ids) })));

app.post("/api/referrals/:id/decision", wrap(async (req) => ehr.decide(req.params.id, req.body?.decision)));

app.post("/api/reset", wrap(async (req) => {
  if (activeRuns.size) throw new Error("An AI review is still running. Wait for it to finish, then reset.");
  ehr.reset();
  agent.reset();
  trace = [];
  feedback = [];
  if (req.body?.protocols) await store.resetToSeed();
  broadcast("agent", { type: "reset" });
  return { ok: true, library_commit: await store.head() };
}));

// ---- protocol library ----
app.get("/api/protocols", wrap(async () => ({
  library_commit: await store.head(),
  protocols: (await store.all()).map((p) => p.invalid ? p : {
    id: p.id, title: p.title, specialty: p.specialty, version: p.version, status: p.status, summary: p.summary, revision: p.revision,
    sponsor: p.sponsor ?? null, feedback_count: feedback.filter((f) => f.protocol_id === p.id).length,
  }),
})));

app.get("/api/protocols/:id", wrap(async (req) => {
  const commit = req.query.commit || undefined;
  const raw = await store.readRaw(req.params.id, commit);
  const parsed = parseProtocol(raw);
  return {
    id: req.params.id, raw,
    revision: await store.lastCommit(req.params.id, commit || "HEAD"),
    viewing_commit: commit ?? null,
    ...(parsed.ok ? { protocol: { ...parsed.protocol, raw: undefined } } : { errors: parsed.errors }),
  };
}));

app.get("/api/protocols/:id/history", wrap(async (req) => ({ versions: await store.history(req.params.id) })));

app.get("/api/protocols/:id/diff", wrap(async (req) => ({
  diff: await store.diff(req.params.id, String(req.query.from), req.query.to ? String(req.query.to) : undefined),
})));

app.get("/api/protocols/:id/feedback", wrap(async (req) => ({
  feedback: feedback.filter((f) => f.protocol_id === req.params.id).reverse(),
})));

app.post("/api/protocols/:id/feedback", wrap(async (req) => {
  const text = req.body?.text?.trim();
  if (!text) throw new Error("The feedback is empty.");
  const p = await store.get(req.params.id);
  if (!p.sponsor) throw new Error("This pathway has no named sponsor to send feedback to.");
  const entry = {
    id: `fb-${feedback.length + 1}`, protocol_id: p.id, protocol_version: p.version, protocol_commit: p.revision.commit,
    to: p.sponsor.name, from: ehr.clinic().provider.name, clinic: ehr.clinic().clinic,
    referral_id: req.body?.referral_id ?? null, text, at: new Date().toISOString(),
  };
  feedback.push(entry);
  if (entry.referral_id) {
    ehr.addMessage(entry.referral_id, { from: { kind: "system", name: "ChartView" }, text: `Feedback on the ${p.title} sent to ${p.sponsor.name}.` });
  }
  broadcast("protocols", {});
  return entry;
}));

app.post("/api/protocols/:id/validate", wrap(async (req) => {
  const r = parseProtocol(req.body?.content ?? "");
  return r.ok ? { valid: true } : { valid: false, errors: r.errors };
}));

app.put("/api/protocols/:id", wrap(async (req) => {
  const { content, message, author } = req.body ?? {};
  if (!message?.trim()) throw new Error("Add a short note describing the change; it becomes the version history entry.");
  return store.save(req.params.id, content ?? "", { message, author });
}));

app.post("/api/protocols/:id/restore", wrap(async (req) =>
  store.restore(req.params.id, req.body?.commit, { author: req.body?.author })));

// ---- protocol MCP server over HTTP (stateless), for other MCP clients ----
app.post("/mcp", async (req, res) => {
  const server = createProtocolServer(store);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: e.message }, id: null });
  }
});
app.all("/mcp", (req, res) => res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Use POST." }, id: null }));

app.listen(PORT, HOST, () => {
  const base = `http://localhost:${PORT}`;
  console.log(`\nPocket Specialist demo running.\n`);
  console.log(`  Start here        ${base}/`);
  console.log(`  EHR window        ${base}/ehr`);
  console.log(`  Agent trace       ${base}/agent`);
  console.log(`  Protocol library  ${base}/protocols`);
  console.log(`  Protocol MCP      ${base}/mcp  (or: npm run mcp:protocols for stdio)\n`);
  console.log(`  Model: ${AGENT_CONFIG.stub ? "TEST STUB (no model calls)" : `${AGENT_CONFIG.model}, effort ${AGENT_CONFIG.effort}`}`);
  if (!AGENT_CONFIG.stub && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.log(`  No ANTHROPIC_API_KEY found. Add one to ${envFile} and restart, or the AI review will fail.`);
  }
});
