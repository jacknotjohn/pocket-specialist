// TEST FIXTURE, not a demo mode. With AGENT_MODE=stub the agent loop runs
// against this scripted stand-in instead of a Claude model, so the MCP wiring,
// trace events and EHR reply can be checked without an API key. The tool
// calls are real; only the "model" choosing them is canned.

const today = () => new Date().toISOString().slice(0, 10);
let n = 0;
const use = (name, input) => ({ type: "tool_use", id: `stub_${++n}`, name, input });
const turn = (content, stop_reason) => ({ role: "assistant", content, stop_reason, usage: { input_tokens: 0, output_tokens: 0 } });
const f = (value, source, date) => ({ value, source, ...(date ? { date } : {}) });

function facts(p) {
  const lab = (name) => p.labs.filter((l) => l.name.startsWith(name)).sort((a, b) => b.date.localeCompare(a.date))[0];
  const hgb = lab("Hemoglobin"), fer = lab("Ferritin"), ttg = lab("tTG"), hp = lab("H. pylori");
  const complete = p.id === "pt-1001";
  return {
    age: f(p.age, "Demographics"), sex: f(p.sex, "Demographics"),
    predominant_symptom: f("epigastric_pain_or_bloating", "Visit note, HPI"),
    symptom_duration_months: f(complete ? 4 : 3, "Visit note, HPI"),
    new_onset: f(true, "Visit note, HPI"),
    fhx_upper_gi_cancer: f(false, "Family history"), hx_peptic_ulcer: f(false, "Visit note, PMH"),
    weight_loss_pct: f(complete ? 0 : null, complete ? "Vitals: 157.0 lb today vs 156.4 lb 8 months ago" : "No measured weight this visit"),
    progressive_dysphagia: f(complete ? false : null, "Visit note, ROS"),
    persistent_vomiting: f(complete ? false : null, "Visit note, ROS"),
    gi_bleeding: f(complete ? false : null, "Visit note, ROS"),
    hemoglobin: f(hgb?.value ?? null, "Lab result", hgb?.date), ferritin: f(fer?.value ?? null, "Lab result", fer?.date),
    ttg_iga: f(ttg ? "negative" : null, "Lab result", ttg?.date),
    h_pylori_result: f(hp ? "positive" : null, "Lab result", hp?.date),
    h_pylori_eradicated: f(false, "No treatment documented"),
    nsaid_use: f(complete, "Medication list"), med_lifestyle_review_done: f(false, "Visit note, A/P"),
    ppi_daily_weeks: f(complete ? 0 : 3, "Medication list"), ppi_daily_response: f("not_assessed", "Visit note"),
    ppi_bid_weeks: f(0, "Medication list"), ppi_bid_response: f("not_assessed", "Visit note"),
  };
}

export function stubTurn(messages, { referralId }, ehr) {
  const ref = ehr.referral(referralId);
  const p = ehr.patient(ref.patient_id);
  let lastAsk = messages.length - 1;
  while (lastAsk >= 0 && !(messages[lastAsk].role === "user" && typeof messages[lastAsk].content === "string")) lastAsk--;
  const step = messages.slice(lastAsk + 1).filter((m) => m.role === "assistant").length;
  const complete = p.id === "pt-1001";
  const lastResult = () => {
    const blocks = messages.at(-1).content;
    try { return JSON.parse(blocks.at(-1).content); } catch { return {}; }
  };
  switch (step) {
    case 0: return turn([{ type: "text", text: "(stub) Reading the referral." }, use("ehr__get_referral", { referral_id: referralId })], "tool_use");
    case 1: return turn([
      use("ehr__get_patient_summary", { patient_id: p.id }),
      use("ehr__get_lab_results", { patient_id: p.id }),
      use("ehr__get_clinical_notes", { patient_id: p.id }),
    ], "tool_use");
    case 2: return turn([use("protocols__find_protocols", { text: `${ref.reason}. ${ref.thread[0].text}`, icd10: [ref.icd10], specialty: ref.specialty })], "tool_use");
    case 3: return turn([use("protocols__evaluate_protocol", { id: "gi-dyspepsia", patient_facts: facts(p) })], "tool_use");
    case 4: {
      const ev = lastResult();
      const orders = ev.outcome === "NEED_DATA"
        ? ev.need.to_order.map((o) => ({ catalog_id: o.order })).concat([{ catalog_id: "nursing.weight" }, { catalog_id: "med.hold_ppi" }])
        : ev.outcome === "MANAGE_IN_PRIMARY_CARE" ? [{ catalog_id: "rx.hp_bmt_quad" }, { catalog_id: "med.stop_nsaid" }, { catalog_id: "lab.hpsat_test_of_cure" }] : [];
      const disposition = { NEED_DATA: "hold_pending_workup", MANAGE_IN_PRIMARY_CARE: "manage_in_primary_care", REFER_NOW: "send_referral_urgent" }[ev.outcome] ?? "send_referral";
      return turn([use("ehr__send_referral_response", {
        referral_id: referralId,
        message_markdown: `**This is an AI-generated review (test stub, no model) based on the ${ev.protocol.title}. It has not been reviewed by a specialist physician.**\n\n${ev.headline}${ev.protocol.sponsor ? `\n\nThis pathway is sponsored by ${ev.protocol.sponsor.name}, who has not reviewed this patient.` : ""}`,
        disposition, proposed_orders: orders,
        protocols_used: [{ id: ev.protocol.id, title: ev.protocol.title, version: ev.protocol.version, commit: ev.protocol.commit, outcome: ev.outcome }],
      })], "tool_use");
    }
    default: return turn([{ type: "text", text: "(stub) Reply sent." }], "end_turn");
  }
}
