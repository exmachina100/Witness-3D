// Variables (beyond Plasticity; Rhino/Grasshopper-class parameters made simple): named numbers kept
// in the file, used in any number field by typing = and an expression ("=wall*2", "=height/3 + 1").
// A field set from an expression stays bound to it: changing a variable redoes every bound field
// of the open command, so its live preview follows.
//
// Expressions: numbers (with an optional unit: 25mm, 2.5cm, 1in, 90deg, 1.2rad), + - * / ^ %, brackets, unary minus, variable names and the functions below.
// No JavaScript is ever run; this is a small parser of its own.

const FUNCS = {
    sin: x => Math.sin(x * Math.PI / 180), cos: x => Math.cos(x * Math.PI / 180), tan: x => Math.tan(x * Math.PI / 180),
    asin: x => Math.asin(x) * 180 / Math.PI, acos: x => Math.acos(x) * 180 / Math.PI, atan: x => Math.atan(x) * 180 / Math.PI,
    sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, min: Math.min, max: Math.max,
};
const CONSTS = { pi: Math.PI, e: Math.E };
/** Units a number may carry, as factors to the model's mm and degrees. */
export const UNITS = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8, deg: 1, rad: 180 / Math.PI };
const UNIT_RE = /(mm|cm|m|in|ft|deg|rad)(?![A-Za-z0-9_])/y;

/** Names a variable may have: a letter or _, then letters, digits or _ (not a function or constant). */
export function checkName(name) {
    if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return 'a name starts with a letter and has only letters, digits and _';
    if (name.toLowerCase() in FUNCS || name.toLowerCase() in CONSTS) return `${name} is a built-in name`;
    return null;
}

function tokens(text) {
    const out = [];
    const re = /\s*(?:(\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\*\*|[-+*/^%(),]))/y;
    let i = 0;
    text = String(text).replace(/\s+$/, '');
    while (i < text.length) {
        re.lastIndex = i;
        const m = re.exec(text);
        if (!m) throw new Error(`can't read "${text.slice(i).trim()}"`);
        i = re.lastIndex;
        if (m[1] !== undefined) {
            // A unit written right after a number ("25mm", "1in", "90deg") turns it into mm or degrees.
            UNIT_RE.lastIndex = i;
            const u = UNIT_RE.exec(text);
            if (u) i = UNIT_RE.lastIndex;
            out.push({ t: 'num', v: parseFloat(m[1]) * (u ? UNITS[u[1]] : 1) });
        }
        else if (m[2] !== undefined) out.push({ t: 'name', v: m[2] });
        else out.push({ t: m[3] === '**' ? '^' : m[3] });
    }
    return out;
}

/** The parsed expression as a tree (throws with a plain reason). */
export function parse(text) {
    const ts = tokens(String(text).replace(/^\s*=/, ''));
    if (!ts.length) throw new Error('the expression is empty');
    let i = 0;
    const peek = () => ts[i]?.t, take = t => { if (ts[i]?.t !== t) throw new Error(`expected ${t}`); return ts[i++]; };
    const sum = () => {
        let a = product();
        while (peek() === '+' || peek() === '-') { const op = ts[i++].t; a = { op, a, b: product() }; }
        return a;
    };
    const product = () => {
        let a = unary();
        while (peek() === '*' || peek() === '/' || peek() === '%') { const op = ts[i++].t; a = { op, a, b: unary() }; }
        return a;
    };
    const unary = () => {
        if (peek() === '-') { i++; return { op: 'neg', a: unary() }; }
        if (peek() === '+') { i++; return unary(); }
        return power();
    };
    const power = () => {
        const a = atom();
        if (peek() === '^') { i++; return { op: '^', a, b: unary() }; }
        return a;
    };
    const atom = () => {
        const tk = ts[i];
        if (!tk) throw new Error('the expression ends too soon');
        if (tk.t === 'num') { i++; return { num: tk.v }; }
        if (tk.t === '(') { i++; const a = sum(); take(')'); return a; }
        if (tk.t === 'name') {
            i++;
            if (peek() === '(') {
                const f = tk.v.toLowerCase();
                if (!(f in FUNCS)) throw new Error(`no function ${tk.v}`);
                i++;
                const args = [sum()];
                while (peek() === ',') { i++; args.push(sum()); }
                take(')');
                return { fn: f, args };
            }
            return { name: tk.v };
        }
        throw new Error(`unexpected ${tk.t}`);
    };
    const tree = sum();
    if (i < ts.length) throw new Error(`unexpected ${ts[i].t === 'name' ? ts[i].v : ts[i].t === 'num' ? ts[i].v : ts[i].t}`);
    return tree;
}

/** The variable names an expression uses. */
export function dependencies(text) {
    const out = new Set();
    const walk = n => { if (!n) return; if (n.name !== undefined && !(n.name.toLowerCase() in CONSTS)) out.add(n.name); walk(n.a); walk(n.b); n.args?.forEach(walk); };
    walk(parse(text));
    return [...out];
}

function run(n, values) {
    if (n.num !== undefined) return n.num;
    if (n.name !== undefined) {
        if (Object.hasOwn(values, n.name)) return values[n.name];
        const k = n.name.toLowerCase();
        if (k in CONSTS) return CONSTS[k];
        throw new Error(`no variable ${n.name}`);
    }
    if (n.fn) return FUNCS[n.fn](...n.args.map(a => run(a, values)));
    const a = run(n.a, values);
    if (n.op === 'neg') return -a;
    const b = run(n.b, values);
    switch (n.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': if (b === 0) throw new Error('division by zero'); return a / b;
        case '%': return a % b;
        case '^': return a ** b;
    }
    throw new Error(`unknown ${n.op}`);
}

/** The value of `text` ("=wall*2" or "wall*2" or "12") with `values` ({ name: number }). */
export function evaluate(text, values = {}) {
    const v = run(parse(text), values);
    if (!Number.isFinite(v)) throw new Error('the result is not a finite number');
    return v;
}

/** Does a field's text ask for an expression rather than a plain number? */
export const isExpression = text => /^\s*=/.test(String(text));

/**
 * Every variable's value: `vars` is [{ name, expr }], each expr may use the others. Returns
 * { values: { name: number }, errors: { name: reason } }; a cycle is an error on each name in it.
 */
export function resolve(vars) {
    const byName = new Map(vars.map(v => [v.name, v]));
    const values = {}, errors = {}, state = {};
    const visit = (name, path) => {
        if (state[name] === 'done') return;
        if (state[name] === 'busy') throw new Error(`goes round in a circle: ${[...path, name].join(' → ')}`);
        state[name] = 'busy';
        const v = byName.get(name);
        try {
            for (const d of dependencies(v.expr)) {
                if (!byName.has(d)) continue;
                visit(d, [...path, name]);
                if (errors[d]) throw new Error(`uses ${d}, which has a problem`);
            }
            values[name] = evaluate(v.expr, values);
        } catch (err) {
            errors[name] = err.message;
        }
        state[name] = 'done';
    };
    for (const v of vars) {
        const bad = checkName(v.name);
        if (bad) { errors[v.name] = bad; state[v.name] = 'done'; }
    }
    for (const v of vars) if (state[v.name] !== 'done') visit(v.name, []);
    return { values, errors };
}

/** Plain-data check of a file's variables list; returns the usable ones. */
export function cleanVariables(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).filter(v => typeof v?.name === 'string' && typeof v?.expr === 'string' && !checkName(v.name) && !seen.has(v.name) && seen.add(v.name))
        .map(v => ({
            name: v.name, expr: v.expr,
            ...(typeof v.note === 'string' && v.note ? { note: v.note.slice(0, 200) } : {}),
            ...(Number.isFinite(v.min) && Number.isFinite(v.max) && v.max > v.min ? { min: v.min, max: v.max } : {}),
        }));
}

/**
 * Named sets of variable values (configurations, as Onshape's and SolidWorks' design tables):
 * [{ name, values: { varName: expr } }]. Returns the usable ones.
 */
export function cleanSets(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).filter(c => typeof c?.name === 'string' && c.name.trim() && !seen.has(c.name) && seen.add(c.name) && c.values && typeof c.values === 'object')
        .map(c => ({ name: c.name.slice(0, 60), values: Object.fromEntries(Object.entries(c.values).filter(([k, v]) => !checkName(k) && typeof v === 'string')) }));
}

/** A set's values put onto the variables: returns the new list (variables the set doesn't name keep theirs). */
export function applySet(vars, set) {
    return vars.map(v => set.values[v.name] !== undefined ? { ...v, expr: set.values[v.name] } : v);
}

/** The variables' expressions now, as a set's values. */
export const snapshotSet = (vars, name) => ({ name, values: Object.fromEntries(vars.map(v => [v.name, v.expr])) });
