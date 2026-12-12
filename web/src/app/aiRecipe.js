// An AI job as one recipe: the model proposes the whole job as a list of registered tool calls.
// The app shows the list, and runs it only when the user says so; each step is an ordinary
// command and one step in History. Nothing here is code from the model: a step is a tool name from
// the registry (tools.js) and arguments that are checked there like typed values.

import { check, tool } from './tools.js';

export const RECIPE_MAX = 12;

export const RECIPE_DESCRIPTION = `Propose a job that needs two or more modelling steps as one recipe. The user sees the steps and runs them. Each step is one modelling tool, or organize or export, with its arguments, in order. A later step can name a body that step n makes as "$n" (for example "body": "$1"); it cannot name the faces or edges of a new body. Use at most ${RECIPE_MAX} steps. For one step, call that tool and not recipe.`;

export const RECIPE_SCHEMA = {
    type: 'object',
    properties: {
        name: { type: 'string', description: 'a short name for the job' },
        steps: {
            type: 'array',
            minItems: 2,
            maxItems: RECIPE_MAX,
            items: {
                type: 'object',
                properties: {
                    tool: { type: 'string', description: 'the name of a modelling tool' },
                    args: { type: 'object', description: 'the arguments of that tool' },
                },
                required: ['tool'],
            },
        },
    },
    required: ['steps'],
};

// Selection arguments are checked when the step starts (the app knows the model then).
const SELECTION = ['edges', 'body', 'bodies', 'face', 'faces', 'region', 'regions', 'path', 'target', 'tools', 'curves', 'with'];
const known = id => !!tool(id);
const REF = /^\$(\d+)$/;

/**
 * The recipe as the app runs it: { name, steps: [{ tool, args }] }. Throws with the reasons when a
 * step names no registered tool, has wrong values, or names a step that is not before it.
 * `extra` names the actions that are not in the registry and that the caller runs itself.
 */
export function readRecipe(input, extra = []) {
    const steps = Array.isArray(input?.steps) ? input.steps : [];
    if (steps.length < 1) throw new Error('the recipe has no steps');
    if (steps.length > RECIPE_MAX) throw new Error(`the recipe has ${steps.length} steps; the limit is ${RECIPE_MAX}`);
    const errors = [];
    const out = steps.map((s, i) => {
        const tool = String(s?.tool ?? ''), args = s?.args && typeof s.args === 'object' && !Array.isArray(s.args) ? s.args : {};
        // An action of the Ask box (organize, export): its own code checks the arguments when it runs.
        if (extra.includes(tool)) { for (const n of refs(args)) if (n < 1 || n > i) errors.push(`step ${i + 1} (${tool}): "$${n}" must name a step before this one`); return { tool, args }; }
        if (!known(tool)) { errors.push(`step ${i + 1}: there is no tool "${tool}"`); return { tool, args }; }
        const values = Object.fromEntries(Object.entries(args).filter(([k]) => !SELECTION.includes(k)));
        for (const e of check(tool, values)) errors.push(`step ${i + 1} (${tool}): ${e}`);
        for (const n of refs(args)) if (n < 1 || n > i) errors.push(`step ${i + 1} (${tool}): "$${n}" must name a step before this one`);
        return { tool, args };
    });
    if (errors.length) throw new Error(errors.join('; '));
    const name = String(input?.name ?? '').trim().slice(0, 60);
    return { name: name || 'JOB', steps: out };
}

/** The step numbers that `args` names as "$n". */
export function refs(args) {
    const out = [];
    const walk = v => { if (typeof v === 'string') { const m = REF.exec(v); if (m) out.push(Number(m[1])); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(args);
    return out;
}

/**
 * `args` with each "$n" changed to the body that step n made. `made` is, for each step that ran,
 * the ids of its new bodies. Throws when that step made no body.
 */
export function resolveArgs(args, made) {
    const walk = v => {
        if (typeof v === 'string') {
            const m = REF.exec(v);
            if (!m) return v;
            const id = made[Number(m[1]) - 1]?.[0];
            if (id === undefined) throw new Error(`step ${m[1]} made no body`);
            return id;
        }
        if (Array.isArray(v)) return v.map(walk);
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
        return v;
    };
    return walk(args);
}

/** One step as a line for the list: the tool's label and its values. */
export function stepLine(step) {
    const label = tool(step.tool)?.label ?? step.tool.toUpperCase();
    const show = v => (Array.isArray(v) ? `[${v.map(show).join(', ')}]` : v && typeof v === 'object' ? '{…}' : String(v));
    const values = Object.entries(step.args ?? {}).map(([k, v]) => `${k.toUpperCase()} ${show(v).toUpperCase()}`).join(' · ');
    return values ? `${label} · ${values}` : label;
}
