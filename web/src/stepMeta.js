// The names and colours a STEP file gives its solids and sheets, read from the file's text.
// The browser's OpenCascade build has no STEPCAFControl_Reader, so this small reader finds, for each
// solid or surface model in the file, the name of its product and its colour. Kernel.js then matches
// each one to the bodies made from it (importSTEPParts). Pure: no kernel here.

/** The entity types this reader follows. Others are skipped, which keeps large files quick. */
const WANTED = /^(MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS|FACETED_BREP|SHELL_BASED_SURFACE_MODEL|CLOSED_SHELL|OPEN_SHELL|ORIENTED_CLOSED_SHELL|STYLED_ITEM|OVER_RIDING_STYLED_ITEM|PRESENTATION_STYLE_ASSIGNMENT|PRESENTATION_STYLE_BY_CONTEXT|SURFACE_STYLE_USAGE|SURFACE_SIDE_STYLE|SURFACE_STYLE_FILL_AREA|FILL_AREA_STYLE|FILL_AREA_STYLE_COLOUR|COLOUR_RGB|DRAUGHTING_PRE_DEFINED_COLOUR|[A-Z_]*SHAPE_REPRESENTATION|SHAPE_DEFINITION_REPRESENTATION|SHAPE_REPRESENTATION_RELATIONSHIP|PRODUCT_DEFINITION_SHAPE|PRODUCT_DEFINITION|PRODUCT_DEFINITION_FORMATION|PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE|PRODUCT)$/;
const BODIES = /^(MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS|FACETED_BREP|SHELL_BASED_SURFACE_MODEL)$/;
const NAMED = { red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], yellow: [1, 1, 0], magenta: [1, 0, 1], cyan: [0, 1, 1], black: [0, 0, 0], white: [1, 1, 1] };

/** Where the argument list that opens at `open` (a "(") closes, with strings and inner lists skipped. */
function closeOf(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        const c = text[i];
        if (c === "'") { for (i++; i < text.length; i++) if (text[i] === "'") { if (text[i + 1] === "'") i++; else break; } }
        else if (c === '(') depth++;
        else if (c === ')' && --depth === 0) return i;
    }
    return -1;
}

/** An argument list's text split at its top-level commas. */
function splitArgs(s) {
    const out = [];
    let depth = 0, start = 0;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === "'") { for (i++; i < s.length; i++) if (s[i] === "'") { if (s[i + 1] === "'") i++; else break; } }
        else if (c === '(') depth++;
        else if (c === ')') depth--;
        else if (c === ',' && depth === 0) { out.push(s.slice(start, i).trim()); start = i + 1; }
    }
    out.push(s.slice(start).trim());
    return out;
}

/** A STEP string argument as text ('' is a quote; \X2\…\X0\ and \X\hh are code points). Null when not a string. */
export function stepString(arg) {
    if (!arg || arg[0] !== "'") return null;
    return arg.slice(1, -1).replace(/''/g, "'")
        .replace(/\\X2\\((?:[0-9A-F]{4})+)\\X0\\/g, (_, h) => h.match(/.{4}/g).map(x => String.fromCharCode(parseInt(x, 16))).join(''))
        .replace(/\\X4\\((?:[0-9A-F]{8})+)\\X0\\/g, (_, h) => h.match(/.{8}/g).map(x => String.fromCodePoint(parseInt(x, 16))).join(''))
        .replace(/\\X\\([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/\\\\/g, '\\').trim();
}

const refs = arg => [...(arg ?? '').matchAll(/#(\d+)/g)].map(m => Number(m[1]));

/** The followed entities of a STEP file: Map of entity number -> { type, args }. */
export function stepEntities(text) {
    const out = new Map(), re = /#(\d+)\s*=\s*([A-Z0-9_]+)\s*\(/g;
    for (let m; (m = re.exec(text));) {
        if (!WANTED.test(m[2])) continue;
        const open = re.lastIndex - 1, close = closeOf(text, open);
        if (close < 0) break;
        out.set(Number(m[1]), { type: m[2], args: splitArgs(text.slice(open + 1, close)) });
        re.lastIndex = close;
    }
    return out;
}

/**
 * Each solid and surface model of a STEP file: [{ entity, name, color }]. `entity` is its number in
 * the file, `name` its own name or else its product's ('' when it has none), `color` [r, g, b] in
 * 0..1 or null: its own colour, or else the colour most of its faces have.
 */
export function stepParts(text) {
    const ents = stepEntities(text);
    const of = (type, fn) => { for (const [id, e] of ents) if (type.test(e.type)) fn(id, e); };

    // Product names: representation -> product, through the definition chain.
    const productOf = new Map();        // representation -> product name
    of(/^SHAPE_DEFINITION_REPRESENTATION$/, (_, e) => {
        const [pds] = refs(e.args[0]), [rep] = refs(e.args[1]);
        const pd = ents.get(refs(ents.get(pds)?.args[2])[0]);
        const pdf = pd?.type === 'PRODUCT_DEFINITION' ? ents.get(refs(pd.args[2])[0]) : null;
        const product = pdf ? ents.get(refs(pdf.args[2])[0]) : null;
        if (product?.type !== 'PRODUCT') return;
        // Names a translator puts in when the part has none are not names.
        const real = n => (n && !/^(the product name|open cascade step translator.*|unnamed|none|unknown)$/i.test(n) ? n : '');
        const name = real(stepString(product.args[1])) || real(stepString(product.args[0]));
        if (name && rep !== undefined) productOf.set(rep, name);
    });
    // A product's representation often only points at the one that holds the geometry.
    of(/^SHAPE_REPRESENTATION_RELATIONSHIP$/, (_, e) => {
        const [a] = refs(e.args[2]), [b] = refs(e.args[3]);
        if (productOf.has(a) && !productOf.has(b)) productOf.set(b, productOf.get(a));
        else if (productOf.has(b) && !productOf.has(a)) productOf.set(a, productOf.get(b));
    });
    const repOf = new Map();            // item -> the representation that lists it
    of(/SHAPE_REPRESENTATION$/, (id, e) => { for (const item of refs(e.args[1])) if (!repOf.has(item)) repOf.set(item, id); });

    // Colours: a styled item -> the first colour its styles lead to.
    const colourFrom = (id, depth = 0) => {
        const e = ents.get(id);
        if (!e || depth > 8) return null;
        if (e.type === 'COLOUR_RGB') { const c = e.args.slice(1, 4).map(Number); return c.length === 3 && c.every(Number.isFinite) ? c.map(v => Math.min(1, Math.max(0, v))) : null; }
        if (e.type === 'DRAUGHTING_PRE_DEFINED_COLOUR') return NAMED[stepString(e.args[0])?.toLowerCase()] ?? null;
        for (const arg of e.args) for (const r of refs(arg)) { const c = colourFrom(r, depth + 1); if (c) return c; }
        return null;
    };
    const colourOf = new Map();         // styled entity -> colour
    of(/STYLED_ITEM$/, (_, e) => {
        const [item] = refs(e.args[2]);
        if (item === undefined || colourOf.has(item)) return;
        let c = null;
        for (const r of refs(e.args[1])) if ((c = colourFrom(r))) break;
        if (c) colourOf.set(item, c);
    });

    const parts = [];
    of(BODIES, (id, e) => {
        const own = stepString(e.args[0]);
        const name = own && !/^(none|unnamed|solid|shell)?\d*$/i.test(own) ? own : productOf.get(repOf.get(id)) ?? '';
        let color = colourOf.get(id) ?? null;
        if (!color && colourOf.size) {
            // Faces coloured one by one: the body takes the colour most of them have.
            const tally = new Map();
            for (const shell of refs(e.args.slice(1).join(','))) {
                const s = ents.get(shell), inner = s?.type === 'ORIENTED_CLOSED_SHELL' ? ents.get(refs(s.args[2])[0]) : s;
                for (const f of refs(inner?.args[1])) { const c = colourOf.get(f); if (c) tally.set(c.join(), [c, (tally.get(c.join())?.[1] ?? 0) + 1]); }
            }
            color = [...tally.values()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
        }
        parts.push({ entity: id, name, color });
    });
    return parts;
}

/** [r, g, b] in 0..1 as '#rrggbb'. */
export const hexOf = c => '#' + c.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
