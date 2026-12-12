// The blueprint job (beyond Plasticity): an AI model builds the outer body from a blueprint in
// stages. The app holds the list of stages. Each stage gives the model a short task and only the
// tools of that stage; the model calls them in turns and reads each answer. A stage ends when the
// model calls stage_done. Then the app stops and the user reads the result: the next stage runs
// only when the user says so. The last stage has no model: the app measures the model against the
// drawing and gives the numbers. Every change is an ordinary step in History (AI · …).
// This file has no drawing code: the stages, the texts for the model and the report.

/** The most model turns in one stage. */
export const JOB_TURNS = 40;

export const STAGE_DONE = {
    name: 'stage_done',
    description: 'End this stage. summary: one or two short sentences for the user on what is done and what is not. state: the ids and numbers that the next stages need (for example curve ids by name).',
    input_schema: { type: 'object', properties: { summary: { type: 'string' }, state: { type: 'object' } }, required: ['summary'] },
};

const RULES = `You build the outer body of an object from its blueprint in Witness 3D. You work in stages; this message gives one stage. Call one tool at a time and read its answer before the next call. The app measures: do not guess a size or a pixel position. Use only numbers that a tool gave you or that the user wrote. x is along the length, y is across, z is up, in mm. Build one half of the body (y at or above 0); a later stage mirrors it. When the stage is done, or when it cannot be done, call stage_done and say plainly what is done and what is not.`;

/**
 * The stages in order: id, the name the user sees, the tools the model has, and its task.
 * A stage with `app: true` is done by the app alone.
 */
export const JOB_STAGES = [
    { id: 'sheet', name: 'Views and scale', tools: ['blueprint_views', 'blueprint_scale', 'blueprint_place'],
        task: 'Read the blueprint with blueprint_views. If a view is wrong or missing, set its rectangle. Set the scale with blueprint_scale from the real size that the user gave; if the user gave no size and no scale is set, do not guess: end the stage and ask for the size. If the views agree within 1 percent, call blueprint_place. Give the scale, the size of the object and how well the views agree in the summary.' },
    { id: 'trace', name: 'Trace the lines', tools: ['blueprint_views', 'trace_assist', 'trace_curve'],
        task: 'Trace the main lines of one half of the outer body: the centre line of the top surfaces in the side view, the edge lines in the side view and in the top view. Look at one view with blueprint_views (view). For each line call trace_assist with rough points, then trace_curve with the points it returns. Lines that meet must end on the same sheet pixel. Put the curve ids by name in state.' },
    { id: 'curves', name: '3D curves and sections', tools: ['describe_model', 'curve_from_views', 'sections', 'measure'],
        task: 'Make each 3D curve from the same line in two views with curve_from_views. Then make the curves across with sections (draw: true): one at each end of each surface, and more where the shape changes. Two surfaces that meet must use the same section curve. Put the 3D curve ids and the section curve ids by surface in state.' },
    { id: 'sheets', name: 'Sheets', tools: ['describe_model', 'network_surface', 'outline_deviation', 'overlay_shot'],
        task: 'Make one sheet for each surface with network_surface: the 3D curves along as u, the section curves as v. Then call outline_deviation for the side view and the top view and give the largest values in the summary. Put the body ids by surface in state.' },
    { id: 'seams', name: 'Seams', tools: ['describe_model', 'seam_check', 'seam_solve'],
        task: 'For each two sheets that meet, find the two edges on the shared curve with describe_model and call seam_check. Where the drawing shows a smooth surface and the angle is above the target, call seam_solve with continuity G1 and check again. Where the drawing shows a corner, leave the seam as it is. Give the gap and the angle of each seam in the summary.' },
    { id: 'mirror', name: 'Mirror', tools: ['describe_model', 'mirror'],
        task: 'Mirror the sheets of the half body to the other side: axis y, position at the centre plane of the object (the y of the centre line curves), with cut false and join false. Give the number of bodies in the summary.' },
    { id: 'report', name: 'Check against the drawing', app: true },
];

/** A new job: the user's words (`goal`) and each stage as todo. */
export function newJob(goal = '') {
    return { kind: 'guide', name: 'BLUEPRINT JOB', goal: String(goal).trim().slice(0, 400), stages: JOB_STAGES.map(s => ({ id: s.id, name: s.name, state: 'todo', summary: '' })), at: 0, state: 'ready', from: 0 };
}

/** The first messages of a stage for the model: { system, text }. `notes` is what the user wrote for this stage. */
export function stageRequest(job, { described = {}, saved = null, notes = '' } = {}) {
    const stage = JOB_STAGES[job.at];
    const before = job.stages.slice(0, job.at).filter(s => s.summary).map(s => `${s.name}: ${s.summary}`);
    const text = [
        `<model>${JSON.stringify(described)}</model>`,
        saved ? `<job_state>${JSON.stringify(saved)}</job_state>` : '',
        job.goal ? `The user wrote: ${job.goal}` : '',
        before.length ? `Stages done:\n${before.join('\n')}` : '',
        notes ? `For this stage the user wrote: ${notes}` : '',
        `Stage ${job.at + 1} of ${JOB_STAGES.length}: ${stage.name}. ${stage.task}`,
    ].filter(Boolean).join('\n\n');
    return { system: RULES, text };
}

/** A message list with the pictures of all but the last `keep` tool results removed, so a long stage stays small. */
export function trimPictures(messages, keep = 2) {
    let seen = 0;
    const out = messages.slice();
    for (let i = out.length - 1; i >= 0; i--) {
        const m = out[i];
        if (m.role !== 'user' || !Array.isArray(m.content)) continue;
        out[i] = { ...m, content: m.content.map(b => {
            if (b.type !== 'tool_result' || !Array.isArray(b.content) || !b.content.some(c => c.type === 'image')) return b;
            return ++seen > keep ? { ...b, content: b.content.filter(c => c.type !== 'image') } : b;
        }) };
    }
    return out;
}

/** The lines of the last stage: for each view, how far the bodies are from the drawing. `rows` are answers of outline_deviation, or { view, error }. Model to drawing: the largest distance from the model outline to the drawing. Drawing to model: the largest part of the drawing with no model near it (large while the body is not complete). */
export function deviationReport(rows) {
    return rows.map(r => {
        const v = String(r.view).toUpperCase();
        if (r.error) return `${v}: NOT MEASURED. ${String(r.error).toUpperCase()}.`;
        if (!r.bodies) return `${v}: NO BODY TO MEASURE.`;
        return `${v}: MODEL TO DRAWING ${r.bodies.model_to_drawing_mm} MM · DRAWING TO MODEL ${r.bodies.drawing_to_model_mm} MM · MEAN ${r.bodies.mean_mm} MM · ${r.bodies.within_tolerance_percent} % WITHIN ${r.tolerance_mm} MM.`;
    });
}

/** The line under the stage list for the state of the job. */
export function jobLine(job) {
    const n = job.stages.length, s = job.stages[Math.min(job.at, n - 1)];
    if (job.state === 'running') return `STAGE ${job.at + 1} OF ${n}: ${s.name.toUpperCase()}`;
    if (job.state === 'done') return 'ALL STAGES ARE DONE. KEEP THE RESULT, OR DISCARD IT.';
    if (job.state === 'failed') return job.error;
    if (job.at === 0) return 'WRITE THE REAL LENGTH OF THE OBJECT IN MM. THEN RUN THE STAGE.';
    return `READ THE RESULT. THEN RUN STAGE ${job.at + 1}: ${s.name.toUpperCase()}. YOU CAN WRITE A NOTE FOR IT.`;
}
