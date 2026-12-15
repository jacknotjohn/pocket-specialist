// The protocol MCP server. It never reads a patient chart: the calling agent
// supplies facts, and the server applies the current version of a protocol to them.

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { evaluate, buildReferralPacket, findProtocols } from "../core/engine.js";
import { parseProtocol } from "../core/protocol.js";

const json = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] });
const guard = (fn) => async (args) => { try { return json(await fn(args)); } catch (e) { return fail(e); } };

const PatientFacts = z.record(z.string(), z.object({
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]).describe("The fact's value. Use null when it cannot be established; never guess."),
  date: z.string().optional().describe("ISO date the fact was observed or resulted. Required for lab results."),
  source: z.string().optional().describe("Where in the chart this came from, e.g. 'Office visit note, ROS' or 'Lab result'."),
  note: z.string().optional(),
})).describe("Facts about the patient keyed by the fact ids the protocol defines (see facts_to_gather from find_protocols).");

function describe(p) {
  return {
    id: p.id, title: p.title, specialty: p.specialty, version: p.version, status: p.status,
    summary: p.summary, sponsor: p.sponsor ?? null, last_change: p.revision, source: p.source,
    parameters: Object.fromEntries(Object.entries(p.parameters).map(([k, v]) => [k, `${v.value}${v.unit ? " " + v.unit : ""} (${v.label})`])),
  };
}

/** @param {import("../core/store.js").ProtocolStore} store */
export function createProtocolServer(store) {
  const server = new McpServer(
    { name: "protocol-library", version: "0.1.0" },
    {
      instructions:
        "Specialist-authored care protocols, versioned in git. Typical flow: find_protocols with the referral text, " +
        "gather the facts it lists from the patient's chart, evaluate_protocol, then get_protocol for the wording of any " +
        "step you will recommend. Outcomes are computed deterministically from the protocol's rules; report a fact as null " +
        "when the chart does not establish it. This server holds no patient data.",
    },
  );

  server.registerTool("list_protocols", {
    title: "List protocols",
    description: "List every protocol in the library with its current version.",
    inputSchema: { specialty: z.string().optional().describe("Only protocols for this specialty") },
    annotations: { readOnlyHint: true },
  }, guard(async ({ specialty }) => {
    const all = await store.all();
    return {
      library_commit: await store.head(),
      protocols: all
        .filter((p) => !specialty || p.invalid || p.specialty.toLowerCase().includes(specialty.toLowerCase()))
        .map((p) => (p.invalid ? { id: p.id, invalid: p.invalid } : describe(p))),
    };
  }));

  server.registerTool("find_protocols", {
    title: "Find protocols relevant to a patient",
    description:
      "Rank the protocols that may apply to a referral or presenting problem, explain why each matched, and list the " +
      "patient facts each one needs. Call this first.",
    inputSchema: {
      text: z.string().describe("The referral reason, the message to the specialist and any relevant symptoms, in plain words."),
      icd10: z.array(z.string()).optional().describe("Diagnosis codes on the referral or problem list"),
      specialty: z.string().optional().describe("The specialty the referral is addressed to"),
    },
    annotations: { readOnlyHint: true },
  }, guard(async (q) => ({ library_commit: await store.head(), ...findProtocols(await store.all(), q) })));

  server.registerTool("get_protocol", {
    title: "Read a protocol",
    description:
      "Return a protocol's full readable text and its structured rules, at the current version or at an earlier commit. " +
      "Quote from this text when explaining a recommendation.",
    inputSchema: {
      id: z.string().describe("Protocol id, e.g. gi-dyspepsia"),
      commit: z.string().optional().describe("An earlier version's commit id, from get_protocol_history"),
    },
    annotations: { readOnlyHint: true },
  }, guard(async ({ id, commit }) => {
    const p = await store.get(id, commit);
    return {
      ...describe(p),
      red_flags: p.red_flags.map(({ id, label, rule }) => ({ id, label, rule })),
      required_data: p.required_data,
      steps: p.steps.map(({ id, phase, title, instruction, options }) => ({ id, phase, title, instruction, options })),
      referral: p.referral,
      text: p.body,
    };
  }));

  server.registerTool("evaluate_protocol", {
    title: "Apply a protocol to a patient",
    description:
      "Apply one protocol to the facts you have gathered. Returns the outcome (REFER_NOW, NEED_DATA, " +
      "MANAGE_IN_PRIMARY_CARE, REFERRAL_APPROPRIATE, RESOLVED_IN_PRIMARY_CARE, REDIRECT or NOT_APPLICABLE), the status of " +
      "every alarm feature, what is still missing, the steps to take now, and the referral checklist. " +
      "Call it again whenever you learn a new fact.",
    inputSchema: {
      id: z.string().describe("Protocol id"),
      patient_facts: PatientFacts,
      case_state: z.string().optional().describe("The case_state token from an earlier evaluation of this patient, if any"),
    },
    annotations: { readOnlyHint: true },
  }, guard(async ({ id, patient_facts, case_state }) =>
    evaluate(await store.get(id), patient_facts, { caseState: case_state })));

  server.registerTool("build_referral_packet", {
    title: "Check and assemble a referral",
    description:
      "Check whether a referral holds what the specialist needs to act on it, and assemble the structured packet " +
      "(alarm features, investigations, treatments tried). Lists anything still missing.",
    inputSchema: {
      id: z.string().describe("Protocol id"),
      patient_facts: PatientFacts,
      clinical_question: z.string().optional().describe("The specific question the referring clinician wants answered"),
    },
    annotations: { readOnlyHint: true },
  }, guard(async ({ id, patient_facts, clinical_question }) =>
    buildReferralPacket(await store.get(id), patient_facts, { clinicalQuestion: clinical_question })));

  server.registerTool("get_protocol_history", {
    title: "Version history of a protocol",
    description: "List every saved version of a protocol (commit id, author, date, message), newest first.",
    inputSchema: { id: z.string() },
    annotations: { readOnlyHint: true },
  }, guard(async ({ id }) => ({ id, versions: await store.history(id) })));

  server.registerTool("compare_protocol_versions", {
    title: "Compare two versions of a protocol",
    description: "Show the line-by-line difference between two versions of a protocol.",
    inputSchema: {
      id: z.string(),
      from: z.string().describe("Older commit id"),
      to: z.string().optional().describe("Newer commit id; omit for the current version"),
    },
    annotations: { readOnlyHint: true },
  }, guard(async ({ id, from, to }) => ({ id, from, to: to ?? "current", diff: await store.diff(id, from, to) })));

  server.registerTool("validate_protocol", {
    title: "Check a protocol draft",
    description: "Check a full protocol file (YAML frontmatter plus Markdown) without saving it. Returns any errors.",
    inputSchema: { content: z.string().describe("The complete protocol file text") },
    annotations: { readOnlyHint: true },
  }, guard(async ({ content }) => {
    const r = parseProtocol(content);
    return r.ok ? { valid: true, id: r.protocol.id } : { valid: false, errors: r.errors };
  }));

  server.registerTool("save_protocol", {
    title: "Save a new version of a protocol",
    description:
      "Validate and save a new version of a protocol as a commit. This changes the guidance every later evaluation uses, " +
      "so only call it when the user has asked for the change.",
    inputSchema: {
      id: z.string(),
      content: z.string().describe("The complete protocol file text"),
      message: z.string().describe("What changed and why, for the version history"),
      author: z.string().describe("Who is making the change"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, guard(async ({ id, content, message, author }) => store.save(id, content, { message, author })));

  server.registerResource("protocol",
    new ResourceTemplate("protocol://{id}", {
      list: async () => ({
        resources: (await store.all()).filter((p) => !p.invalid).map((p) => ({
          uri: `protocol://${p.id}`, name: p.title, description: p.summary, mimeType: "text/markdown",
        })),
      }),
    }),
    { title: "Protocol", description: "A protocol file exactly as stored (YAML frontmatter plus Markdown)", mimeType: "text/markdown" },
    async (uri, { id }) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: await store.readRaw(String(id)) }] }),
  );

  server.registerPrompt("screen-referral", {
    title: "Screen an incoming referral",
    description: "Review a referral against the protocol library before it reaches the specialist.",
    argsSchema: { referral_id: z.string().describe("The referral to review") },
  }, ({ referral_id }) => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text: `Review referral ${referral_id}. Read the referral and the patient's chart, call find_protocols, gather the facts the best-matching protocol needs, and call evaluate_protocol. Then tell the referring clinician whether the patient can be managed in primary care under the protocol, what is still needed before that can be decided, or that the referral should go ahead (and what it must contain).`,
      },
    }],
  }));

  server.registerPrompt("pre-referral-check", {
    title: "Check a referral before sending",
    description: "Check whether a planned referral is complete enough for the specialist to act on.",
    argsSchema: {
      protocol_id: z.string().describe("The protocol to check against"),
      clinical_question: z.string().describe("What the clinician wants the specialist to answer"),
    },
  }, ({ protocol_id, clinical_question }) => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text: `I plan to refer this patient with the question: "${clinical_question}". Gather the facts protocol ${protocol_id} needs from the chart, call build_referral_packet, and tell me what is missing before the referral is actionable.`,
      },
    }],
  }));

  return server;
}
