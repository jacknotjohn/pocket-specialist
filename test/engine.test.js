import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { evaluateRule } from "../src/core/rules.js";
import { parseProtocol } from "../src/core/protocol.js";
import { evaluate, findProtocols, buildReferralPacket } from "../src/core/engine.js";
import { ProtocolStore, REPO_ROOT } from "../src/core/store.js";

const seed = (id) => fs.readFileSync(path.join(REPO_ROOT, "seed/protocols", `${id}.md`), "utf8");
const load = (id, edit = (s) => s) => {
  const r = parseProtocol(edit(seed(id)));
  assert.ok(r.ok, r.errors?.join("\n"));
  return { ...r.protocol, revision: { commit: "test" } };
};
const today = new Date().toISOString().slice(0, 10);
const F = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, { value: v, date: today }]));

// Patient 1: workup complete, no alarm features, H. pylori positive, age 57.
const complete = F({
  age: 57, sex: "F", predominant_symptom: "epigastric_pain_or_bloating", symptom_duration_months: 4,
  new_onset: true, fhx_upper_gi_cancer: false, hx_peptic_ulcer: false, weight_loss_pct: 0,
  progressive_dysphagia: false, persistent_vomiting: false, gi_bleeding: false,
  hemoglobin: 13.4, ferritin: 58, ttg_iga: "negative", h_pylori_result: "positive",
  h_pylori_eradicated: false, nsaid_use: true, med_lifestyle_review_done: false,
  ppi_daily_weeks: 0, ppi_daily_response: "not_assessed", ppi_bid_weeks: 0, ppi_bid_response: "not_assessed",
});

test("every seed protocol is valid", () => {
  for (const f of fs.readdirSync(path.join(REPO_ROOT, "seed/protocols"))) {
    const r = parseProtocol(fs.readFileSync(path.join(REPO_ROOT, "seed/protocols", f), "utf8"));
    assert.ok(r.ok, `${f}: ${r.errors?.join("; ")}`);
  }
});

test("rules are three-valued and report what is missing", () => {
  assert.deepEqual(evaluateRule("a > 3 and b == true", { a: 5 }), { value: undefined, missing: ["b"] });
  assert.equal(evaluateRule("a > 3 and b == true", { a: 1 }).value, false); // false wins over unknown
  assert.equal(evaluateRule("a > 3 or b == true", { a: 5 }).value, true);
  assert.equal(evaluateRule("x in ['p', 'q']", { x: "q" }).value, true);
  assert.equal(evaluateRule("not known(x)", {}).value, true);
  assert.equal(evaluateRule("age > params.limit", { age: 57 }, { limit: 55 }).value, true);
  assert.throws(() => evaluateRule("a >", {}));
});

test("complete workup, H. pylori positive: manage in primary care", () => {
  const r = evaluate(load("gi-dyspepsia"), complete);
  assert.equal(r.outcome, "MANAGE_IN_PRIMARY_CARE");
  assert.deepEqual(r.actions_now.map((a) => a.step), ["med_lifestyle_review", "hp_treat"]);
  assert.ok(r.red_flags.every((f) => f.status === "absent"));
  assert.equal(r.referral.appropriate_now, false);
});

test("lowering the alarm age from 60 to 55 turns the same patient into a referral", () => {
  const edited = load("gi-dyspepsia", (s) => s.replace("alarm_age:\n    value: 60", "alarm_age:\n    value: 55"));
  const r = evaluate(edited, complete);
  assert.equal(r.outcome, "REFER_NOW");
  assert.equal(r.red_flags.find((f) => f.status === "present").id, "age_new_persistent");
  assert.match(r.headline, /Age > 55/);
});

test("missing tests and history: cannot yet decide on referral", () => {
  const r = evaluate(load("gi-dyspepsia"), F({
    age: 44, sex: "M", predominant_symptom: "epigastric_pain_or_bloating", symptom_duration_months: 3,
    new_onset: true, fhx_upper_gi_cancer: false, hx_peptic_ulcer: false, nsaid_use: false, ppi_daily_weeks: 3,
  }));
  assert.equal(r.outcome, "NEED_DATA");
  assert.equal(r.referral.appropriate_now, null);
  assert.deepEqual(r.need.to_order.map((n) => n.fact).sort(), ["ferritin", "h_pylori_result", "hemoglobin", "ttg_iga"]);
  assert.deepEqual(r.need.to_establish.map((n) => n.fact).sort(),
    ["gi_bleeding", "persistent_vomiting", "progressive_dysphagia", "weight_loss_pct"]);
});

test("a stale lab does not count", () => {
  const facts = { ...complete, hemoglobin: { value: 13.4, date: "2020-01-01" } };
  const r = evaluate(load("gi-dyspepsia"), facts);
  assert.equal(r.outcome, "NEED_DATA");
  assert.equal(r.required_data.find((d) => d.fact === "hemoglobin").status, "stale");
});

test("an alarm feature overrides everything else", () => {
  const r = evaluate(load("gi-dyspepsia"), { ...complete, weight_loss_pct: { value: 6.5 } });
  assert.equal(r.outcome, "REFER_NOW");
});

test("pathway exhausted: referral appropriate and packet complete", () => {
  const facts = { ...complete, ...F({
    h_pylori_result: "negative", nsaid_use: false, med_lifestyle_review_done: true,
    ppi_daily_weeks: 8, ppi_daily_response: "inadequate", ppi_bid_weeks: 8, ppi_bid_response: "inadequate",
  }) };
  const p = load("gi-dyspepsia");
  assert.equal(evaluate(p, facts).outcome, "REFERRAL_APPROPRIATE");
  const packet = buildReferralPacket(p, facts, { clinicalQuestion: "Is endoscopy indicated?" });
  assert.equal(packet.ready, true);
  assert.equal(buildReferralPacket(p, facts).ready, false); // no question for the specialist
});

test("H. pylori regimen follows allergy status", () => {
  const base = F({
    age: 57, h_pylori_result: "positive", pregnant_or_nursing: false, prior_hp_treatment_rounds: 0,
    h_pylori_eradicated: false, new_onset: true, symptom_duration_months: 4, fhx_upper_gi_cancer: false,
    hx_peptic_ulcer: false, weight_loss_pct: 0, progressive_dysphagia: false, persistent_vomiting: false, gi_bleeding: false,
  });
  const p = load("gi-h-pylori");
  const allergic = evaluate(p, { ...base, penicillin_allergy: { value: true } });
  assert.equal(allergic.outcome, "MANAGE_IN_PRIMARY_CARE");
  assert.match(allergic.actions_now[0].option.label, /bismuth quadruple/);
  const notAllergic = evaluate(p, { ...base, penicillin_allergy: { value: false } });
  assert.match(notAllergic.actions_now[0].option.label, /CLAMET/);
});

test("matching ranks dyspepsia first for an epigastric pain referral", () => {
  const all = ["gi-dyspepsia", "gi-gerd", "gi-h-pylori", "gi-ibs"].map((id) => load(id));
  const r = findProtocols(all, { text: "Epigastric pain and bloating for 4 months, H. pylori stool antigen positive", icd10: ["K30"] });
  assert.equal(r.matches[0].id, "gi-dyspepsia");
  assert.ok(r.matches.some((m) => m.id === "gi-h-pylori"));
  assert.ok(r.considered_but_not_matched.some((m) => m.id === "gi-gerd"));
  assert.equal(findProtocols(all, { text: "knee pain" }).matches.length, 0);
});

test("the store versions edits and refuses invalid protocols", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "protocol-library-"));
  const store = new ProtocolStore(dir);
  await store.init();
  const before = await store.get("gi-dyspepsia");
  const bad = await store.save("gi-dyspepsia", before.raw.replace("rule: weight_loss_pct >", "rule: no_such_fact >"));
  assert.equal(bad.ok, false);
  const saved = await store.save("gi-dyspepsia", before.raw.replace("value: 60", "value: 55"), { message: "Lower alarm age", author: "Dr. Test" });
  assert.ok(saved.ok);
  const after = await store.get("gi-dyspepsia");
  assert.equal(after.params.alarm_age, 55);
  assert.notEqual(after.revision.commit, before.revision.commit);
  assert.equal((await store.history("gi-dyspepsia")).length, 2);
  assert.match(await store.diff("gi-dyspepsia", before.revision.commit), /\+    value: 55/);
  assert.equal((await store.get("gi-dyspepsia", before.revision.commit)).params.alarm_age, 60);
  await store.restore("gi-dyspepsia", before.revision.commit, { author: "Dr. Test" });
  assert.equal((await store.get("gi-dyspepsia")).params.alarm_age, 60);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("every result names the pathway sponsor", () => {
  const p = load("gi-dyspepsia");
  assert.equal(p.sponsor.name, "Sam Okonkwo, MD");
  assert.equal(evaluate(p, complete).protocol.sponsor.name, "Sam Okonkwo, MD");
  assert.equal(findProtocols([p], { text: "dyspepsia" }).matches[0].sponsor.name, "Sam Okonkwo, MD");
  const noSponsor = load("gi-dyspepsia", (s) => s.replace(/sponsor:\n(  .*\n)+/, ""));
  assert.equal(evaluate(noSponsor, complete).protocol.sponsor, null);
});
