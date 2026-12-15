// The referral agent: a Claude model in a tool loop whose only tools come from
// two MCP servers (the EHR and the protocol library). Every step is emitted as
// an event so the trace window can show the work as it happens.

import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { SYSTEM_PROMPT } from "./prompt.js";

export const AGENT_CONFIG = {
  model: process.env.AGENT_MODEL || "claude-opus-5-5",
  effort: process.env.AGENT_EFFORT || "medium",
  // On a policy decline the API re-runs the request on a fallback model. Set AGENT_FALLBACKS=off to disable.
  fallbacks: process.env.AGENT_FALLBACKS !== "off",
  stub: process.env.AGENT_MODE === "stub",
  maxTurns: 24,
};

// Protocol-server tools that are not offered to the referral agent.
const WITHHELD = new Set(["save_protocol", "validate_protocol"]);

/** Connect an in-process MCP client to a server over a linked transport pair. */
async function connect(name, server) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "referral-agent", version: "0.1.0" });
  await client.connect(clientSide);
  return { name, client };
}

export class ReferralAgent {
  /**
   * @param {{ ehrServer: object, protocolServer: object, ehr: import("../ehr/state.js").EhrState, emit: (event: object) => void }} deps
   */
  constructor({ ehrServer, protocolServer, ehr, emit }) {
    this.deps = { ehrServer, protocolServer };
    this.ehr = ehr;
    this.emit = emit;
    this.conversations = new Map(); // referral id -> Anthropic message history
    this.queue = Promise.resolve();
    this.anthropic = null;
  }

  async init() {
    this.servers = [
      await connect("ehr", this.deps.ehrServer),
      await connect("protocols", this.deps.protocolServer),
    ];
    this.tools = [];
    this.route = new Map();
    for (const s of this.servers) {
      const { tools } = await s.client.listTools();
      for (const t of tools) {
        // The referral agent applies protocols; it must never be able to change one.
        if (s.name === "protocols" && WITHHELD.has(t.name)) continue;
        const name = `${s.name}__${t.name}`;
        this.route.set(name, { server: s, tool: t.name, title: t.title ?? t.annotations?.title ?? t.name });
        // Tool inputs are left on the API's default (buffered and validated) rather than
        // eagerly streamed: a clinical reply must never run on a partially parsed input.
        this.tools.push({ name, description: `[${s.name}] ${t.description ?? ""}`, input_schema: t.inputSchema });
      }
    }
  }

  reset() { this.conversations.clear(); }

  /** A referral was submitted. Runs are queued so traces never interleave. */
  reviewReferral(referralId) {
    return this.enqueue(referralId, `A referral has just been submitted. Its id is ${referralId}. Review it and reply to the referring clinician.`, "New referral");
  }

  /** The referring clinician replied on the thread. */
  clinicianReplied(referralId, text) {
    return this.enqueue(referralId,
      `The referring clinician replied on referral ${referralId}:\n\n<clinician_message>\n${text}\n</clinician_message>\n\nTake any new facts into account, re-evaluate the protocol if they change the picture, and reply.`,
      "Clinician reply");
  }

  enqueue(referralId, userText, trigger) {
    const job = this.queue.then(() => this.run(referralId, userText, trigger));
    this.queue = job.catch(() => {});
    return job;
  }

  async run(referralId, userText, trigger) {
    const runId = `run-${Date.now().toString(36)}`;
    const started = Date.now();
    const referral = this.ehr.referral(referralId);
    const patient = this.ehr.patient(referral.patient_id);
    const emit = (e) => this.emit({ run_id: runId, referral_id: referralId, at: new Date().toISOString(), ...e });
    emit({
      type: "run_started", trigger, model: AGENT_CONFIG.stub ? "test stub (no model)" : AGENT_CONFIG.model,
      patient: { id: patient.id, name: patient.name, age: patient.age, sex: patient.sex },
      referral: { specialty: referral.specialty, reason: referral.reason },
    });

    const messages = this.conversations.get(referralId) ?? [];
    const historyBefore = messages.length;
    messages.push({ role: "user", content: userText });
    this.conversations.set(referralId, messages);

    let replied = false;
    let lastText = "";
    const usage = { input_tokens: 0, output_tokens: 0 };
    try {
      for (let turn = 0; turn < AGENT_CONFIG.maxTurns; turn++) {
        const message = await this.nextMessage(messages, emit, { referralId });
        usage.input_tokens += message.usage?.input_tokens ?? 0;
        usage.output_tokens += message.usage?.output_tokens ?? 0;
        if (message.stop_reason === "refusal") {
          throw new Error("The model declined this request (safety classifier). No reply was sent.");
        }
        if (message.stop_reason === "max_tokens") {
          throw new Error("The model's reply was cut off at the output limit. No tools were run on the partial turn.");
        }
        messages.push({ role: "assistant", content: message.content });
        const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
        if (text) lastText = text;
        if (message.stop_reason === "pause_turn") continue;

        const calls = message.content.filter((b) => b.type === "tool_use");
        if (!calls.length) break;

        const results = [];
        for (const call of calls) {
          const r = await this.callTool(call, emit);
          if (r.sentReply) replied = true;
          results.push(r.block);
        }
        messages.push({ role: "user", content: results }); // all results in one message
      }

      if (!replied) {
        // The model stopped without using the reply tool. Deliver what it wrote, still labelled as AI.
        this.ehr.postAiResponse(referralId, {
          message_markdown: lastText || "I was not able to complete a review of this referral. Please proceed using your own judgment.",
          disposition: "information_only",
        });
        emit({ type: "note", text: "The model ended without calling the reply tool; its last text was posted as an information-only message." });
      }
      emit({ type: "run_finished", ms: Date.now() - started, usage });
    } catch (err) {
      const hint = err instanceof Anthropic.AuthenticationError
        ? "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY in the .env file and restart."
        : err instanceof Anthropic.RateLimitError ? "Rate limited by the Anthropic API. Wait a moment and try again."
        : err instanceof Anthropic.APIConnectionError ? "Could not reach the Anthropic API. Check the network connection."
        : err instanceof Anthropic.APIError ? `Anthropic API error ${err.status}: ${err.message}`
        : err.message;
      emit({ type: "error", message: hint });
      this.ehr.addMessage(referralId, {
        from: { kind: "system", name: "ChartView" },
        text: `The AI review could not be completed (${hint}) The referral has not been changed.`,
      });
      messages.length = historyBefore; // drop the failed turn so a retry starts from a valid history
      emit({ type: "run_finished", ms: Date.now() - started, usage, failed: true });
    }
  }

  async callTool(call, emit) {
    const route = this.route.get(call.name);
    const base = { call_id: call.id, server: route?.server.name ?? "?", tool: route?.tool ?? call.name, title: route?.title ?? call.name };
    emit({ type: "tool_call", ...base, input: call.input });
    const t0 = Date.now();
    if (!route) {
      emit({ type: "tool_result", ...base, ok: false, ms: 0, output: "Unknown tool" });
      return { block: { type: "tool_result", tool_use_id: call.id, is_error: true, content: `Unknown tool ${call.name}` } };
    }
    let text, ok;
    try {
      const res = await route.server.client.callTool({ name: route.tool, arguments: call.input });
      text = (res.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
      ok = !res.isError;
    } catch (e) {
      text = e.message; ok = false;
    }
    let output = text;
    try { output = JSON.parse(text); } catch { /* plain text result */ }
    emit({ type: "tool_result", ...base, ok, ms: Date.now() - t0, output });
    return {
      sentReply: ok && route.tool === "send_referral_response",
      block: { type: "tool_result", tool_use_id: call.id, content: text, ...(ok ? {} : { is_error: true }) },
    };
  }

  /** One model turn. Streams thinking summaries and text to the trace as they arrive. */
  async nextMessage(messages, emit, ctx) {
    if (AGENT_CONFIG.stub) {
      const { stubTurn } = await import("../../test/stub-model.js");
      return stubTurn(messages, ctx, this.ehr);
    }
    this.anthropic ??= new Anthropic();
    const params = {
      model: AGENT_CONFIG.model,
      max_tokens: 32000,
      system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      thinking: { type: "adaptive", display: "summarized" },
      output_config: { effort: AGENT_CONFIG.effort },
      tools: this.tools,
      messages,
    };
    const stream = AGENT_CONFIG.fallbacks
      ? this.anthropic.beta.messages.stream({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
      : this.anthropic.messages.stream(params);
    stream.on("streamEvent", (event) => {
      if (event.type !== "content_block_delta") return;
      if (event.delta.type === "thinking_delta" && event.delta.thinking) emit({ type: "thinking_delta", text: event.delta.thinking });
      if (event.delta.type === "text_delta" && event.delta.text) emit({ type: "text_delta", text: event.delta.text });
    });
    const message = await stream.finalMessage();
    emit({ type: "turn_end" });
    return message;
  }
}
