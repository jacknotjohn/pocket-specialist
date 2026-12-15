// MCP server in front of the mock EHR. This is how the agent reads the chart
// and sends its reply. In a real deployment this would be the EHR's FHIR API.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DISPOSITIONS } from "../ehr/state.js";

const json = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] });
const guard = (fn) => async (args) => { try { return json(await fn(args)); } catch (e) { return fail(e); } };

/** @param {import("../ehr/state.js").EhrState} ehr */
export function createEhrServer(ehr) {
  const server = new McpServer(
    { name: "ehr", version: "0.1.0" },
    { instructions: "Read access to the patient chart, plus one write action: sending a reply on a referral thread." },
  );

  server.registerTool("get_referral", {
    title: "Read a referral",
    description: "Return a referral order: patient, specialty, reason, diagnosis code, and the full message thread so far.",
    inputSchema: { referral_id: z.string() },
    annotations: { readOnlyHint: true },
  }, guard(async ({ referral_id }) => {
    const r = ehr.referral(referral_id);
    return {
      ...r,
      thread: r.thread.map(({ at, from, text, disposition }) => ({ at, from, text, disposition })),
    };
  }));

  server.registerTool("get_patient_summary", {
    title: "Patient summary",
    description:
      "Demographics, allergies, problem list, medications (prescribed and over the counter), vitals including recorded " +
      "weights, family history and social history.",
    inputSchema: { patient_id: z.string() },
    annotations: { readOnlyHint: true },
  }, guard(async ({ patient_id }) => {
    const { id, name, age, sex, mrn, allergies, problems, medications, vitals, family_history, social_history, orders } = ehr.patient(patient_id);
    return { id, name, age, sex, mrn, allergies, problems, medications, vitals, family_history, social_history, open_orders: orders };
  }));

  server.registerTool("get_lab_results", {
    title: "Lab results",
    description: "Lab results with dates, units and reference ranges, newest first. Optionally filter by test name.",
    inputSchema: {
      patient_id: z.string(),
      search: z.string().optional().describe("Only results whose name contains this text, e.g. 'ferritin'"),
    },
    annotations: { readOnlyHint: true },
  }, guard(async ({ patient_id, search }) => {
    const labs = ehr.patient(patient_id).labs
      .filter((l) => !search || l.name.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => b.date.localeCompare(a.date));
    return { today: new Date().toISOString().slice(0, 10), count: labs.length, results: labs };
  }));

  server.registerTool("get_clinical_notes", {
    title: "Clinical notes",
    description: "Visit notes, newest first. History, review of systems and exam findings live here.",
    inputSchema: {
      patient_id: z.string(),
      limit: z.number().int().positive().optional().describe("How many notes to return (default 5)"),
    },
    annotations: { readOnlyHint: true },
  }, guard(async ({ patient_id, limit = 5 }) => ({
    notes: [...ehr.patient(patient_id).notes].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit),
  })));

  server.registerTool("search_order_catalog", {
    title: "Search the order catalog",
    description: "Find orderable labs, medications and follow-ups. Use the returned ids when proposing orders.",
    inputSchema: { query: z.string().optional().describe("Text to search for; omit to list everything") },
    annotations: { readOnlyHint: true },
  }, guard(async ({ query }) => ({
    items: ehr.catalog().filter((c) => !query || `${c.id} ${c.label} ${c.type}`.toLowerCase().includes(query.toLowerCase())),
  })));

  server.registerTool("send_referral_response", {
    title: "Reply to the referring clinician",
    description:
      "Post your reply on the referral thread. The clinician sees it in their inbox, labelled as AI-generated. " +
      "Proposed orders appear as one-click suggestions; nothing is ordered until the clinician accepts.",
    inputSchema: {
      referral_id: z.string(),
      message_markdown: z.string().describe("The reply, in Markdown, written to the referring clinician"),
      disposition: z.enum(Object.keys(DISPOSITIONS)).describe(
        Object.entries(DISPOSITIONS).map(([k, v]) => `${k}: ${v}`).join(". ")),
      proposed_orders: z.array(z.object({
        catalog_id: z.string().describe("An id from search_order_catalog"),
        note: z.string().optional().describe("Short instruction shown with the order"),
      })).optional(),
      protocols_used: z.array(z.object({
        id: z.string(), title: z.string(), version: z.string(), commit: z.string(),
        outcome: z.string().optional().describe("The outcome evaluate_protocol returned"),
      })).describe("Each protocol the reply relies on, with the version and commit that evaluate_protocol reported"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, guard(async ({ referral_id, ...rest }) => {
    const entry = ehr.postAiResponse(referral_id, rest);
    return { sent: true, message_id: entry.id, referral_status: ehr.referral(referral_id).status };
  }));

  return server;
}
