// Parsing and validation of a protocol file: YAML frontmatter (the parts the
// engine checks) followed by a Markdown body (the parts people read).

import YAML from "yaml";
import { z } from "zod";
import { parseRule, ruleFacts } from "./rules.js";

const Rule = z.union([z.string().min(1), z.boolean()]);
const Id = z.string().regex(/^[a-z][a-z0-9_]*$/, "use lower_snake_case");

const Fact = z.object({
  label: z.string(),
  type: z.enum(["boolean", "number", "enum", "text"]),
  values: z.array(z.string()).optional(),
  unit: z.string().optional(),
  kind: z.enum(["demographic", "history", "exam", "lab", "medication", "treatment"]),
  how: z.string().optional(), // how a clinician or agent establishes this fact
  loinc: z.string().optional(),
  max_age_days: z.number().int().positive().optional(),
  order: z.string().optional(), // EHR order-catalog id that would produce this fact
}).strict();

const Step = z.object({
  id: Id,
  phase: z.number().int().positive(),
  title: z.string(),
  applies: Rule.default(true),
  complete: Rule,
  instruction: z.string(),
  options: z.array(z.object({ when: Rule, label: z.string(), detail: z.string(), order: z.string().optional() }).strict()).optional(),
  orders: z.array(z.string()).optional(),
  see_protocol: z.string().optional(),
}).strict();

export const Frontmatter = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/, "use lower-kebab-case"),
  title: z.string(),
  specialty: z.string(),
  version: z.string(),
  status: z.enum(["draft", "active", "retired"]),
  summary: z.string(),
  source: z.object({ name: z.string(), url: z.string().optional(), note: z.string().optional() }).strict().optional(),
  owner: z.string().optional(),
  // The named specialist who stands behind this pathway and maintains it from peer feedback.
  sponsor: z.object({
    name: z.string(),
    role: z.string(),
    organization: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    reviewed: z.string().optional(), // date the sponsor last reviewed the pathway
  }).strict().optional(),
  parameters: z.record(Id, z.object({
    value: z.union([z.number(), z.string(), z.boolean()]),
    label: z.string(),
    unit: z.string().optional(),
  }).strict()).default({}),
  triggers: z.object({
    icd10: z.array(z.string()).default([]),
    keywords: z.array(z.string()).default([]),
  }).strict(),
  facts: z.record(Id, Fact),
  entry: z.object({ label: z.string(), rule: Rule }).strict().optional(),
  redirects: z.array(z.object({ id: Id, label: z.string(), rule: Rule, to: z.string() }).strict()).default([]),
  red_flags: z.array(z.object({ id: Id, label: z.string(), rule: Rule, referral_note: z.string().optional() }).strict()),
  required_data: z.array(Id).default([]),
  steps: z.array(Step).default([]),
  resolution: z.object({ label: z.string(), rule: Rule, instruction: z.string() }).strict().optional(),
  referral: z.object({
    when: z.string(),
    requirements: z.array(z.object({ id: Id, label: z.string(), rule: Rule }).strict()),
    advice_option: z.string().optional(),
  }).strict(),
}).strict();

const FM = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

/** Split a protocol file into raw frontmatter text and body. */
export function splitProtocol(text) {
  const m = FM.exec(text);
  if (!m) throw new Error("A protocol file must start with a YAML block between --- lines.");
  return { yamlText: m[1], body: m[2] };
}

/** Replace {{param}} placeholders with parameter values. */
export function fill(text, params) {
  return String(text).replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (whole, key) =>
    key in params ? String(params[key]) : whole);
}

function fillDeep(node, params) {
  if (typeof node === "string") return fill(node, params);
  if (Array.isArray(node)) return node.map((n) => fillDeep(n, params));
  if (node && typeof node === "object") {
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fillDeep(v, params)]));
  }
  return node;
}

/**
 * Parse and validate a protocol file.
 * @returns {{ ok: true, protocol: object } | { ok: false, errors: string[] }}
 */
export function parseProtocol(text) {
  const errors = [];
  let yamlText, body, raw;
  try {
    ({ yamlText, body } = splitProtocol(text));
    raw = YAML.parse(yamlText);
  } catch (e) {
    return { ok: false, errors: [e.message] };
  }
  const parsed = Frontmatter.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(top level)"}: ${i.message}`),
    };
  }
  const fm = parsed.data;
  const params = Object.fromEntries(Object.entries(fm.parameters).map(([k, v]) => [k, v.value]));

  // Every rule must parse, and may only mention declared facts and parameters.
  const checkRule = (rule, where) => {
    if (typeof rule === "boolean") return;
    try {
      parseRule(rule);
      for (const f of ruleFacts(rule)) {
        if (!(f in fm.facts)) errors.push(`${where}: rule mentions "${f}", which is not listed under facts`);
      }
      for (const m of rule.matchAll(/params\.([a-z0-9_]+)/g)) {
        if (!(m[1] in params)) errors.push(`${where}: rule mentions params.${m[1]}, which is not listed under parameters`);
      }
    } catch (e) {
      errors.push(`${where}: ${e.message}`);
    }
  };
  if (fm.entry) checkRule(fm.entry.rule, "entry");
  fm.redirects.forEach((r) => checkRule(r.rule, `redirects.${r.id}`));
  fm.red_flags.forEach((r) => checkRule(r.rule, `red_flags.${r.id}`));
  fm.steps.forEach((s) => {
    checkRule(s.applies, `steps.${s.id}.applies`);
    checkRule(s.complete, `steps.${s.id}.complete`);
    (s.options ?? []).forEach((o, i) => checkRule(o.when, `steps.${s.id}.options[${i}]`));
  });
  if (fm.resolution) checkRule(fm.resolution.rule, "resolution");
  fm.referral.requirements.forEach((r) => checkRule(r.rule, `referral.requirements.${r.id}`));
  fm.required_data.forEach((f) => {
    if (!(f in fm.facts)) errors.push(`required_data: "${f}" is not listed under facts`);
  });
  for (const [id, f] of Object.entries(fm.facts)) {
    if (f.type === "enum" && !f.values?.length) errors.push(`facts.${id}: an enum fact needs a values list`);
  }
  const dup = (list, what) => {
    const seen = new Set();
    for (const x of list) { if (seen.has(x.id)) errors.push(`${what}: duplicate id "${x.id}"`); seen.add(x.id); }
  };
  dup(fm.red_flags, "red_flags"); dup(fm.steps, "steps"); dup(fm.referral.requirements, "referral.requirements");
  for (const m of text.matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/g)) {
    if (!(m[1] in params)) errors.push(`{{${m[1]}}} is used in the text but not listed under parameters`);
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };

  // Rules keep their params.* references; display text gets {{param}} filled in.
  const display = fillDeep(fm, params);
  const keepRules = (shown, orig) => ({ ...shown, rule: orig.rule });
  const protocol = {
    ...display,
    params,
    entry: fm.entry ? keepRules(display.entry, fm.entry) : undefined,
    redirects: display.redirects.map((r, i) => keepRules(r, fm.redirects[i])),
    red_flags: display.red_flags.map((r, i) => keepRules(r, fm.red_flags[i])),
    steps: display.steps.map((s, i) => ({
      ...s,
      applies: fm.steps[i].applies,
      complete: fm.steps[i].complete,
      options: s.options?.map((o, j) => ({ ...o, when: fm.steps[i].options[j].when })),
    })),
    resolution: fm.resolution ? keepRules(display.resolution, fm.resolution) : undefined,
    referral: {
      ...display.referral,
      requirements: display.referral.requirements.map((r, i) => keepRules(r, fm.referral.requirements[i])),
    },
    body: fill(body, params),
    raw: text,
  };
  return { ok: true, protocol };
}
