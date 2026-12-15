// Matching and evaluation. Everything here is deterministic: the same protocol
// version and the same facts always give the same answer. The calling agent
// gathers facts from the chart; this code decides what they mean.

import { evaluateRule, ruleFacts } from "./rules.js";

export const OUTCOMES = {
  REFER_NOW: "REFER_NOW",
  REDIRECT: "REDIRECT",
  NOT_APPLICABLE: "NOT_APPLICABLE",
  NEED_DATA: "NEED_DATA",
  RESOLVED: "RESOLVED_IN_PRIMARY_CARE",
  MANAGE: "MANAGE_IN_PRIMARY_CARE",
  REFERRAL_APPROPRIATE: "REFERRAL_APPROPRIATE",
};

const DAY = 86_400_000;

function factSpec(protocol, id) {
  const f = protocol.facts[id];
  return {
    fact: id, label: f.label, type: f.type, values: f.values, unit: f.unit, kind: f.kind,
    how: f.how, max_age_days: f.max_age_days, order: f.order, loinc: f.loinc,
  };
}

/**
 * Check supplied facts against the protocol's fact dictionary.
 * A fact is usable only if it has the right type and, where the protocol sets
 * a maximum age, a date inside that window.
 */
export function normalizeFacts(protocol, supplied = {}, now = new Date()) {
  const values = {};
  const used = {};
  const invalid = [];
  const ignored = [];
  for (const [id, entry] of Object.entries(supplied ?? {})) {
    const def = protocol.facts[id];
    if (!def) { ignored.push(id); continue; }
    const rec = entry && typeof entry === "object" && !Array.isArray(entry) ? entry : { value: entry };
    let v = rec.value;
    if (v === undefined || v === null || v === "unknown" || v === "") {
      used[id] = { status: "unknown", source: rec.source, note: rec.note };
      continue;
    }
    if (def.type === "number" && typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) v = Number(v);
    if (def.type === "boolean" && (v === "true" || v === "false")) v = v === "true";
    const okType =
      (def.type === "boolean" && typeof v === "boolean") ||
      (def.type === "number" && typeof v === "number" && Number.isFinite(v)) ||
      (def.type === "enum" && def.values.includes(v)) ||
      (def.type === "text" && typeof v === "string");
    if (!okType) {
      const want = def.type === "enum" ? `one of: ${def.values.join(", ")}` : `a ${def.type}`;
      invalid.push({ fact: id, problem: `expected ${want}, got ${JSON.stringify(rec.value)}` });
      used[id] = { status: "invalid", source: rec.source };
      continue;
    }
    let status = "ok";
    if (def.max_age_days) {
      const when = rec.date ? new Date(rec.date) : null;
      if (!when || Number.isNaN(when.getTime())) status = "undated";
      else if (now - when > def.max_age_days * DAY) status = "stale";
    }
    used[id] = { status, value: v, date: rec.date, source: rec.source, note: rec.note };
    if (status === "ok") values[id] = v;
  }
  return { values, used, invalid, ignored };
}

function evidence(rule, used) {
  if (typeof rule !== "string") return [];
  return ruleFacts(rule)
    .filter((f) => used[f] && used[f].status === "ok")
    .map((f) => ({ fact: f, value: used[f].value, date: used[f].date, source: used[f].source }));
}

function encodeState(obj) {
  return Buffer.from(JSON.stringify(obj)).toString("base64url");
}
export function decodeState(token) {
  try { return JSON.parse(Buffer.from(token, "base64url").toString("utf8")); } catch { return null; }
}

/**
 * Evaluate one protocol against a set of patient facts.
 * @param {object} protocol  parsed protocol (from the store)
 * @param {object} supplied  { fact_id: { value, date?, source?, note? } }
 */
export function evaluate(protocol, supplied = {}, { caseState, now = new Date() } = {}) {
  const { values, used, invalid, ignored } = normalizeFacts(protocol, supplied, now);
  const P = protocol.params;
  const need = new Map(); // fact id -> reasons it is needed
  const want = (factIds, reason) => {
    for (const f of factIds) {
      if (!need.has(f)) need.set(f, new Set());
      need.get(f).add(reason);
    }
  };

  // 1. Red flags
  const redFlags = protocol.red_flags.map((rf) => {
    const r = evaluateRule(rf.rule, values, P);
    const status = r.value === true ? "present" : r.value === false ? "absent" : "unknown";
    if (status === "unknown") want(r.missing, `to check the alarm feature "${rf.label}"`);
    return {
      id: rf.id, label: rf.label, status,
      missing: r.missing, evidence: evidence(rf.rule, used), referral_note: rf.referral_note,
    };
  });
  const present = redFlags.filter((r) => r.status === "present");

  // 2. Entry criteria and redirects to a better-fitting protocol
  let entry = null;
  if (protocol.entry) {
    const r = evaluateRule(protocol.entry.rule, values, P);
    entry = { label: protocol.entry.label, status: r.value === true ? "met" : r.value === false ? "not_met" : "unknown", missing: r.missing };
    if (entry.status === "unknown") want(r.missing, "to confirm this protocol applies");
  }
  const redirects = protocol.redirects.map((rd) => {
    const r = evaluateRule(rd.rule, values, P);
    if (r.value === undefined) want(r.missing, `to decide between this protocol and ${rd.to}`);
    return { id: rd.id, label: rd.label, to: rd.to, status: r.value === true ? "applies" : r.value === false ? "does_not_apply" : "unknown" };
  });

  // 3. Required data
  const requiredData = protocol.required_data.map((f) => {
    const u = used[f];
    const status = !u || u.status === "unknown" || u.status === "invalid" ? "missing" : u.status === "ok" ? "present" : u.status;
    if (status !== "present") want([f], "required before this protocol can be applied");
    return { ...factSpec(protocol, f), status, value: u?.value, date: u?.date, source: u?.source };
  });

  // 4. Resolution and management steps
  let resolution = null;
  if (protocol.resolution) {
    const r = evaluateRule(protocol.resolution.rule, values, P);
    resolution = { label: protocol.resolution.label, instruction: protocol.resolution.instruction, met: r.value === true };
  }
  const steps = protocol.steps.map((s) => {
    const a = evaluateRule(s.applies, values, P);
    const c = evaluateRule(s.complete, values, P);
    const option = (s.options ?? []).find((o) => evaluateRule(o.when, values, P).value === true) ?? null;
    const optionUnknown = !option && (s.options ?? []).flatMap((o) => evaluateRule(o.when, values, P).missing);
    return { def: s, applies: a, complete: c, option, optionMissing: optionUnknown || [] };
  });
  const open = steps.filter((s) => s.applies.value !== false && s.complete.value !== true);
  const currentPhase = open.length ? Math.min(...open.map((s) => s.def.phase)) : null;
  const inPhase = open.filter((s) => s.def.phase === currentPhase);
  const actionable = inPhase.filter((s) => s.applies.value === true);
  const undecided = inPhase.filter((s) => s.applies.value === undefined);

  // 5. Outcome
  let outcome;
  const redirect = redirects.find((r) => r.status === "applies");
  if (present.length) outcome = OUTCOMES.REFER_NOW;
  else if (redirect) outcome = OUTCOMES.REDIRECT;
  else if (entry?.status === "not_met") outcome = OUTCOMES.NOT_APPLICABLE;
  else if (need.size) outcome = OUTCOMES.NEED_DATA;
  else if (resolution?.met) outcome = OUTCOMES.RESOLVED;
  else if (actionable.length) outcome = OUTCOMES.MANAGE;
  else if (undecided.length) {
    undecided.forEach((s) => want(s.applies.missing, `to decide whether the step "${s.def.title}" applies`));
    outcome = OUTCOMES.NEED_DATA;
  } else outcome = OUTCOMES.REFERRAL_APPROPRIATE;

  const actionsNow = outcome === OUTCOMES.MANAGE
    ? actionable.map((s) => {
        if (!s.option && s.optionMissing.length) want(s.optionMissing, `to choose the right option for "${s.def.title}"`);
        return {
          step: s.def.id, title: s.def.title, instruction: s.def.instruction,
          option: s.option ? { label: s.option.label, detail: s.option.detail, order: s.option.order } : null,
          option_needs: !s.option && s.optionMissing.length ? [...new Set(s.optionMissing)] : undefined,
          orders: s.def.orders ?? [], see_protocol: s.def.see_protocol,
          confirm: s.complete.missing.length ? s.complete.missing.map((f) => factSpec(protocol, f)) : undefined,
        };
      })
    : [];

  const needList = [...need.entries()].map(([f, reasons]) => ({ ...factSpec(protocol, f), needed: [...reasons] }));
  const toOrder = needList.filter((n) => n.order);
  const toEstablish = needList.filter((n) => !n.order);

  // 6. What a specialist would need if a referral goes ahead
  const checklist = protocol.referral.requirements.map((req) => {
    const r = evaluateRule(req.rule, values, P);
    return { id: req.id, label: req.label, status: r.value === true ? "met" : "missing", missing: r.missing };
  });

  const stepStatus = steps.map((s) => ({
    id: s.def.id, phase: s.def.phase, title: s.def.title,
    status: s.applies.value === false ? "not_applicable"
      : s.complete.value === true ? "done"
      : s.def.phase === currentPhase && outcome === OUTCOMES.MANAGE && s.applies.value === true ? "current"
      : "upcoming",
  }));

  const headline = {
    [OUTCOMES.REFER_NOW]: `Alarm feature present (${present.map((p) => p.label).join("; ")}). Refer for consultation/endoscopy; do not hold for the pathway.`,
    [OUTCOMES.REDIRECT]: redirect ? `${redirect.label}. Use protocol ${redirect.to} instead.` : "",
    [OUTCOMES.NOT_APPLICABLE]: `Entry criteria not met: ${entry?.label ?? ""}`,
    [OUTCOMES.NEED_DATA]: `Cannot yet determine whether referral is appropriate: ${needList.length} item(s) must be established first.`,
    [OUTCOMES.RESOLVED]: resolution ? `${resolution.label}. ${resolution.instruction}` : "",
    [OUTCOMES.MANAGE]: `No alarm features. Manage in primary care: ${actionsNow.map((a) => a.title).join("; ")}.`,
    [OUTCOMES.REFERRAL_APPROPRIATE]: `Pathway steps exhausted without adequate response. ${protocol.referral.when}`,
  }[outcome];

  const ref = { id: protocol.id, title: protocol.title, version: protocol.version, commit: protocol.revision?.commit, sponsor: protocol.sponsor ?? null };
  let previous;
  if (caseState) {
    const prev = decodeState(caseState);
    if (prev && prev.p === protocol.id) {
      previous = {
        outcome: prev.o, steps: prev.s, evaluated_at: prev.t, protocol_commit: prev.c,
        protocol_changed_since: prev.c !== ref.commit,
      };
    }
  }

  return {
    protocol: ref,
    outcome,
    headline,
    entry,
    redirects,
    red_flags: redFlags,
    required_data: requiredData,
    need: outcome === OUTCOMES.NEED_DATA || needList.length ? { to_establish: toEstablish, to_order: toOrder } : { to_establish: [], to_order: [] },
    actions_now: actionsNow,
    steps: stepStatus,
    referral: {
      appropriate_now: outcome === OUTCOMES.REFER_NOW || outcome === OUTCOMES.REFERRAL_APPROPRIATE ? true
        : outcome === OUTCOMES.NEED_DATA ? null : false,
      when: protocol.referral.when,
      checklist,
      advice_option: protocol.referral.advice_option,
    },
    facts_used: used,
    problems: { invalid_facts: invalid, ignored_facts: ignored },
    previous,
    case_state: encodeState({
      p: protocol.id, c: ref.commit, o: outcome, s: actionsNow.map((a) => a.step), t: now.toISOString(),
    }),
  };
}

/** Assemble what the specialist needs, and say what is still missing. */
export function buildReferralPacket(protocol, supplied = {}, { clinicalQuestion, now = new Date() } = {}) {
  const ev = evaluate(protocol, supplied, { now });
  const fmt = (f) => {
    const u = ev.facts_used[f];
    const def = protocol.facts[f];
    return {
      item: def.label,
      value: u && u.status === "ok" ? `${u.value}${def.unit ? " " + def.unit : ""}` : "not established",
      date: u?.date, source: u?.source,
    };
  };
  const ofKind = (...kinds) => Object.keys(protocol.facts).filter((f) => kinds.includes(protocol.facts[f].kind));
  const missing = ev.referral.checklist.filter((c) => c.status !== "met");
  return {
    protocol: ev.protocol,
    ready: missing.length === 0 && Boolean(clinicalQuestion?.trim()),
    outcome: ev.outcome,
    headline: ev.headline,
    checklist: [
      ...ev.referral.checklist,
      { id: "clinical_question", label: "A specific question for the specialist", status: clinicalQuestion?.trim() ? "met" : "missing" },
    ],
    still_needed: [...ev.need.to_establish, ...ev.need.to_order],
    packet: {
      clinical_question: clinicalQuestion ?? null,
      alarm_features: ev.red_flags.map((r) => ({ feature: r.label, status: r.status, evidence: r.evidence })),
      investigations: ofKind("lab").map(fmt),
      history_and_exam: ofKind("history", "exam", "demographic").map(fmt),
      treatments_tried: ofKind("medication", "treatment").map(fmt),
      pathway_steps: ev.steps,
    },
  };
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

/**
 * Rank protocols against a referral.
 * @param {object[]} protocols  parsed protocols
 * @param {{ text?: string, icd10?: string[], specialty?: string }} query
 */
export function findProtocols(protocols, { text = "", icd10 = [], specialty } = {}) {
  const hay = text.toLowerCase();
  const codes = icd10.map((c) => c.toUpperCase().trim());
  const pool = protocols.filter((p) => !p.invalid && p.status === "active" &&
    (!specialty || p.specialty.toLowerCase().includes(specialty.toLowerCase()) || specialty.toLowerCase().includes(p.specialty.toLowerCase())));
  const scored = pool.map((p) => {
    const why = [];
    let score = 0;
    for (const code of p.triggers.icd10) {
      const hit = codes.find((c) => c === code.toUpperCase() || c.startsWith(code.toUpperCase()));
      if (hit) { score += 5; why.push(`diagnosis code ${hit}`); }
    }
    for (const kw of p.triggers.keywords) {
      if (new RegExp(`\\b${escapeRe(kw.toLowerCase())}`).test(hay)) { score += 2; why.push(`mentions "${kw}"`); }
    }
    return { p, score, why };
  });
  const matches = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  return {
    matches: matches.map(({ p, score, why }) => ({
      id: p.id, title: p.title, specialty: p.specialty, version: p.version, commit: p.revision?.commit,
      score, why, summary: p.summary, sponsor: p.sponsor ?? null,
      facts_to_gather: Object.keys(p.facts).map((f) => factSpec(p, f)),
    })),
    considered_but_not_matched: scored.filter((s) => s.score === 0).map(({ p }) => ({ id: p.id, title: p.title })),
    note: matches.length
      ? "Gather the listed facts from the chart, then call evaluate_protocol for the best match. Report a fact as unknown rather than guessing."
      : "No protocol in the library matches this referral. Do not apply an unrelated protocol.",
  };
}
