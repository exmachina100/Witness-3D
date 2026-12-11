// A recipe (AI roadmap stage E): the model-changing tool calls of a headless session, in order, as
// JSON that makes the same model again. Faces and edges given by number are written by ref (their
// stable name), so a recipe that is edited upstream still finds them where the names survive.
//
//   { "witness_recipe": 1, "steps": [{ "tool": "box", "args": { … } }, …] }

export const RECIPE_VERSION = 1;

/** `args` with face and edge numbers swapped for refs, from the body as it was before the call. */
export function named(args, scene) {
    const b = scene.find(x => x.id === args?.body);
    if (!b) return args;
    const out = { ...args };
    const swap = (numbers, refs, all) => {
        if (!Array.isArray(out[numbers]) || !all?.length) return;
        const r = out[numbers].map(n => all[n]);
        if (r.some(x => x === undefined || x === null)) return;
        delete out[numbers];
        out[refs] = r;
    };
    swap('edges', 'edge_refs', b.edgeRefs);
    swap('faces', 'face_refs', b.faceRefs);
    return out;
}

/** Keeps the steps of a session. `note(name, args, before, after)` after each call that worked. */
export function createRecorder() {
    const r = {
        steps: [], undone: [],
        /** What to compare after the call: the backend and its revision, and the scene for names. */
        mark(session) { return { backend: session.backend, revision: session.backend?.revision ?? 0, scene: session.scene?.length ? session.scene : session.backend?.bodies?.() ?? [] }; },
        note(name, args, before, session) {
            if (name === 'new_model') { r.steps = []; r.undone = []; return; }
            if (name === 'open_step') { r.steps = [{ tool: name, args }]; r.undone = []; return; }
            if (name === 'undo_last') { if (r.steps.length) r.undone.push(r.steps.pop()); return; }
            if (name === 'redo') { if (r.undone.length) r.steps.push(r.undone.pop()); return; }
            if (session.backend !== before.backend || (session.backend?.revision ?? 0) === before.revision) return;
            r.steps.push({ tool: name, args: named(args, before.scene) });
            r.undone = [];
        },
        recipe() { return { witness_recipe: RECIPE_VERSION, steps: r.steps.map(s => ({ tool: s.tool, args: s.args })) }; },
    };
    return r;
}

/** The steps of a recipe read from JSON text, checked. */
export function readRecipe(text) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('the recipe is not JSON'); }
    if (data?.witness_recipe !== RECIPE_VERSION || !Array.isArray(data.steps)) throw new Error(`not a Witness 3D recipe (witness_recipe ${RECIPE_VERSION} with steps)`);
    data.steps.forEach((s, i) => { if (typeof s?.tool !== 'string') throw new Error(`step ${i + 1} names no tool`); });
    return data.steps.map(s => ({ tool: s.tool, args: s.args ?? {} }));
}
