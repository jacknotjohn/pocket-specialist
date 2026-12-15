// A deliberately small rule language for protocol frontmatter.
//
//   age > params.alarm_age and new_onset == true and symptom_duration_months > 3
//   h_pylori_result in ['positive', 'negative']
//   not known(ferritin)
//
// Evaluation is three-valued: a rule is true, false, or unknown. A rule is
// unknown when its answer depends on a fact nobody has supplied yet, and the
// evaluator reports which facts those were. "Unknown" is never treated as false.

const KEYWORDS = new Set(["and", "or", "not", "in", "true", "false", "known"]);

function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      tokens.push({ t: "num", v: Number(src.slice(i, j)) });
      i = j; continue;
    }
    if (c === "'" || c === '"') {
      const j = src.indexOf(c, i + 1);
      if (j < 0) throw new Error(`Unclosed string in rule: ${src}`);
      tokens.push({ t: "str", v: src.slice(i + 1, j) });
      i = j + 1; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++;
      const word = src.slice(i, j);
      tokens.push(KEYWORDS.has(word) ? { t: word } : { t: "id", v: word });
      i = j; continue;
    }
    const two = src.slice(i, i + 2);
    if ([">=", "<=", "==", "!="].includes(two)) { tokens.push({ t: "op", v: two }); i += 2; continue; }
    if (c === ">" || c === "<") { tokens.push({ t: "op", v: c }); i++; continue; }
    if ("()[],".includes(c)) { tokens.push({ t: c }); i++; continue; }
    throw new Error(`Unexpected character "${c}" in rule: ${src}`);
  }
  return tokens;
}

export function parseRule(src) {
  if (typeof src === "boolean") return { k: "lit", v: src };
  if (typeof src !== "string" || !src.trim()) throw new Error("Rule must be a non-empty string");
  const tokens = tokenize(src);
  let p = 0;
  const peek = () => tokens[p];
  const eat = (t) => {
    if (!tokens[p] || tokens[p].t !== t) throw new Error(`Expected "${t}" in rule: ${src}`);
    return tokens[p++];
  };

  function primary() {
    const tok = tokens[p++];
    if (!tok) throw new Error(`Rule ended unexpectedly: ${src}`);
    if (tok.t === "num" || tok.t === "str") return { k: "lit", v: tok.v };
    if (tok.t === "true") return { k: "lit", v: true };
    if (tok.t === "false") return { k: "lit", v: false };
    if (tok.t === "id") return { k: "id", v: tok.v };
    if (tok.t === "known") { eat("("); const id = eat("id").v; eat(")"); return { k: "known", v: id }; }
    if (tok.t === "(") { const e = or(); eat(")"); return e; }
    if (tok.t === "[") {
      const items = [];
      while (peek() && peek().t !== "]") {
        items.push(primary());
        if (peek() && peek().t === ",") p++;
      }
      eat("]");
      return { k: "list", v: items };
    }
    throw new Error(`Unexpected "${tok.v ?? tok.t}" in rule: ${src}`);
  }
  function cmp() {
    const left = primary();
    const tok = peek();
    if (tok && tok.t === "op") { p++; return { k: "cmp", op: tok.v, l: left, r: primary() }; }
    if (tok && tok.t === "in") { p++; return { k: "in", l: left, r: primary() }; }
    return left;
  }
  function not() {
    if (peek() && peek().t === "not") { p++; return { k: "not", e: not() }; }
    return cmp();
  }
  function and() {
    let left = not();
    while (peek() && peek().t === "and") { p++; left = { k: "and", l: left, r: not() }; }
    return left;
  }
  function or() {
    let left = and();
    while (peek() && peek().t === "or") { p++; left = { k: "or", l: left, r: and() }; }
    return left;
  }

  const ast = or();
  if (p < tokens.length) throw new Error(`Unexpected "${tokens[p].v ?? tokens[p].t}" in rule: ${src}`);
  return ast;
}

/** Every fact id a rule mentions (params.* excluded). */
export function ruleFacts(src) {
  const out = new Set();
  (function walk(n) {
    if (!n || typeof n !== "object") return;
    if ((n.k === "id" || n.k === "known") && !n.v.startsWith("params.")) out.add(n.v);
    if (n.k === "list") n.v.forEach(walk);
    walk(n.l); walk(n.r); walk(n.e);
  })(parseRule(src));
  return [...out];
}

/**
 * @param {string|boolean} src       rule text
 * @param {Record<string, unknown>} values  fact id -> value (undefined/null = unknown)
 * @param {Record<string, unknown>} params  protocol parameters
 * @returns {{ value: true|false|undefined, missing: string[] }}
 */
export function evaluateRule(src, values, params = {}) {
  const U = (missing) => ({ value: undefined, missing });

  function ev(n) {
    switch (n.k) {
      case "lit": return { value: n.v, missing: [] };
      case "list": return { value: n.v.map((x) => ev(x).value), missing: [] };
      case "known": {
        const v = values[n.v];
        return { value: v !== undefined && v !== null, missing: [] };
      }
      case "id": {
        if (n.v.startsWith("params.")) {
          const key = n.v.slice(7);
          if (!(key in params)) throw new Error(`Rule refers to params.${key}, which is not defined`);
          return { value: params[key], missing: [] };
        }
        const v = values[n.v];
        return v === undefined || v === null ? U([n.v]) : { value: v, missing: [] };
      }
      case "not": {
        const e = ev(n.e);
        return e.value === undefined ? e : { value: !e.value, missing: [] };
      }
      case "and": {
        const l = ev(n.l), r = ev(n.r);
        if (l.value === false || r.value === false) return { value: false, missing: [] };
        if (l.value === undefined || r.value === undefined) return U([...l.missing, ...r.missing]);
        return { value: Boolean(l.value && r.value), missing: [] };
      }
      case "or": {
        const l = ev(n.l), r = ev(n.r);
        if (l.value === true || r.value === true) return { value: true, missing: [] };
        if (l.value === undefined || r.value === undefined) return U([...l.missing, ...r.missing]);
        return { value: Boolean(l.value || r.value), missing: [] };
      }
      case "in": {
        const l = ev(n.l), r = ev(n.r);
        if (l.value === undefined) return l;
        return { value: Array.isArray(r.value) && r.value.includes(l.value), missing: [] };
      }
      case "cmp": {
        const l = ev(n.l), r = ev(n.r);
        if (l.value === undefined || r.value === undefined) return U([...l.missing, ...r.missing]);
        const a = l.value, b = r.value;
        switch (n.op) {
          case "==": return { value: a === b, missing: [] };
          case "!=": return { value: a !== b, missing: [] };
          case ">": return { value: a > b, missing: [] };
          case "<": return { value: a < b, missing: [] };
          case ">=": return { value: a >= b, missing: [] };
          case "<=": return { value: a <= b, missing: [] };
        }
      }
    }
    throw new Error(`Cannot evaluate rule node ${n.k}`);
  }

  const res = ev(parseRule(src));
  return { value: res.value === undefined ? undefined : Boolean(res.value), missing: [...new Set(res.missing)] };
}
