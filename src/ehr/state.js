// In-memory mock EHR. Nothing is persisted; restarting or pressing Reset
// returns every chart to its seed state.

import { EventEmitter } from "node:events";
import { seedPatients, ORDER_CATALOG, CLINIC, REFERRAL_DEFAULTS } from "../../data/patients.js";

export const DISPOSITIONS = {
  manage_in_primary_care: "Manage in primary care; referral not needed now",
  hold_pending_workup: "Hold referral until more information is available",
  send_referral: "Referral appropriate; send to specialist",
  send_referral_urgent: "Alarm feature; send referral as urgent",
  information_only: "Information only",
};

export class EhrState extends EventEmitter {
  constructor() {
    super();
    this.reset();
  }

  reset() {
    this.patients = seedPatients();
    this.referrals = [];
    this.seq = 1;
    this.emit("change", { type: "reset" });
  }

  clinic() { return CLINIC; }
  catalog() { return ORDER_CATALOG; }
  referralDefaults(patientId) { return REFERRAL_DEFAULTS[patientId] ?? null; }

  listPatients() {
    return this.patients.map(({ id, name, age, sex, mrn, scenario }) => ({ id, name, age, sex, mrn, scenario }));
  }

  patient(id) {
    const p = this.patients.find((x) => x.id === id);
    if (!p) throw new Error(`No patient with id "${id}". Known ids: ${this.patients.map((x) => x.id).join(", ")}`);
    return p;
  }

  referral(id) {
    const r = this.referrals.find((x) => x.id === id);
    if (!r) throw new Error(`No referral with id "${id}"`);
    return r;
  }

  referralsFor(patientId) {
    return this.referrals.filter((r) => r.patient_id === patientId);
  }

  createReferral(patientId, { specialty, priority, icd10, reason, message }) {
    const p = this.patient(patientId);
    const ref = {
      id: `ref-${String(this.seq++).padStart(4, "0")}`,
      patient_id: p.id,
      specialty, priority, icd10, reason,
      status: "Under AI review",
      ordered_by: CLINIC.provider.name,
      created_at: new Date().toISOString(),
      thread: [],
    };
    this.referrals.push(ref);
    this.addMessage(ref.id, { from: { kind: "provider", name: CLINIC.provider.name }, text: message });
    return ref;
  }

  addMessage(referralId, msg) {
    const ref = this.referral(referralId);
    const entry = { id: `msg-${ref.id}-${ref.thread.length + 1}`, at: new Date().toISOString(), ...msg };
    ref.thread.push(entry);
    this.emit("change", { type: "message", referral_id: ref.id, patient_id: ref.patient_id });
    return entry;
  }

  /** Called by the agent (through the EHR MCP server) to answer a referral. */
  postAiResponse(referralId, { message_markdown, disposition, proposed_orders = [], protocols_used = [] }) {
    const ref = this.referral(referralId);
    if (!(disposition in DISPOSITIONS)) {
      throw new Error(`Unknown disposition "${disposition}". Use one of: ${Object.keys(DISPOSITIONS).join(", ")}`);
    }
    const orders = proposed_orders.map((o) => {
      const item = ORDER_CATALOG.find((c) => c.id === o.catalog_id);
      if (!item) throw new Error(`"${o.catalog_id}" is not in the order catalog. Call search_order_catalog for valid ids.`);
      return { catalog_id: item.id, type: item.type, label: item.label, detail: item.detail, prep: item.prep, note: o.note ?? "", status: "proposed" };
    });
    const entry = this.addMessage(referralId, {
      from: { kind: "ai", name: `AI specialist assistant, ${ref.specialty}` },
      text: message_markdown,
      disposition,
      disposition_label: DISPOSITIONS[disposition],
      proposed_orders: orders,
      protocols_used,
    });
    ref.status = {
      manage_in_primary_care: "AI reply: manage in primary care",
      hold_pending_workup: "AI reply: more information needed",
      send_referral: "AI reply: referral appropriate",
      send_referral_urgent: "AI reply: urgent referral advised",
      information_only: ref.status,
    }[disposition];
    this.emit("change", { type: "referral", referral_id: ref.id, patient_id: ref.patient_id });
    return entry;
  }

  /** Provider accepts the proposed orders on one AI message. */
  placeOrders(referralId, messageId, catalogIds) {
    const ref = this.referral(referralId);
    const p = this.patient(ref.patient_id);
    const msg = ref.thread.find((m) => m.id === messageId);
    if (!msg) throw new Error("Message not found");
    const placed = [];
    for (const o of msg.proposed_orders ?? []) {
      if (o.status !== "proposed" || (catalogIds && !catalogIds.includes(o.catalog_id))) continue;
      o.status = "placed";
      const order = {
        id: `ord-${String(this.seq++).padStart(4, "0")}`, catalog_id: o.catalog_id, type: o.type, label: o.label,
        detail: o.detail, prep: o.prep, note: o.note, status: "Pending", ordered_at: new Date().toISOString(),
        ordered_by: CLINIC.provider.name, origin: `Suggested in ${ref.id}`,
      };
      p.orders.push(order);
      placed.push(order);
    }
    this.emit("change", { type: "orders", referral_id: ref.id, patient_id: p.id });
    return placed;
  }

  /** Provider decides what happens to the referral. */
  decide(referralId, decision) {
    const ref = this.referral(referralId);
    const map = {
      hold: "On hold: managing in primary care",
      send: "Sent to specialist",
      send_urgent: "Sent to specialist (urgent)",
      cancel: "Cancelled by ordering provider",
    };
    if (!map[decision]) throw new Error(`Unknown decision "${decision}"`);
    ref.status = map[decision];
    if (decision === "send_urgent") ref.priority = "Urgent";
    this.addMessage(referralId, { from: { kind: "system", name: "ChartView" }, text: `Referral status changed to "${ref.status}" by ${CLINIC.provider.name}.` });
    this.emit("change", { type: "referral", referral_id: ref.id, patient_id: ref.patient_id });
    return ref;
  }
}
