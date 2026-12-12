import test from 'node:test';
import assert from 'node:assert/strict';
import { JOB_STAGES, deviationReport, jobLine, newJob, stageRequest, trimPictures } from '../src/app/blueprintJob.js';

test('a new job has every stage as todo and waits for the user', () => {
    const job = newJob('  The length is 4500 mm ');
    assert.equal(job.state, 'ready');
    assert.equal(job.goal, 'The length is 4500 mm');
    assert.deepEqual(job.stages.map(s => s.id), JOB_STAGES.map(s => s.id));
    assert.ok(job.stages.every(s => s.state === 'todo'));
    assert.match(jobLine(job), /LENGTH/);
});

test('the last stage is the app alone; each other stage has tools and a task', () => {
    assert.equal(JOB_STAGES.at(-1).app, true);
    for (const s of JOB_STAGES.slice(0, -1)) { assert.ok(s.tools.length > 0, s.id); assert.ok(s.task.length > 40, s.id); }
    // A stage that changes the model does not also have the tools of a later stage.
    assert.ok(!JOB_STAGES.find(s => s.id === 'trace').tools.includes('network_surface'));
});

test('a stage request has the model, the saved state, the words of the user and the stages done', () => {
    const job = newJob('Length 4500 mm');
    job.stages[0].summary = 'Scale 4 mm for each pixel.';
    job.stages[0].state = 'done';
    job.at = 1;
    const r = stageRequest(job, { described: { bodies: [] }, saved: { sheet: { scale: 4 } }, notes: 'Only the roof' });
    assert.match(r.system, /do not guess/);
    assert.match(r.text, /<model>\{"bodies":\[\]\}<\/model>/);
    assert.match(r.text, /<job_state>/);
    assert.match(r.text, /The user wrote: Length 4500 mm/);
    assert.match(r.text, /Views and scale: Scale 4 mm/);
    assert.match(r.text, /For this stage the user wrote: Only the roof/);
    assert.match(r.text, /Stage 2 of 7: Trace the lines/);
});

test('old pictures are taken out of a long stage, the last two stay', () => {
    const pic = n => ({ role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${n}`, content: [{ type: 'text', text: 'ok' }, { type: 'image', source: {} }] }] });
    const msgs = [{ role: 'user', content: 'start' }, pic(1), { role: 'assistant', content: [] }, pic(2), pic(3)];
    const out = trimPictures(msgs, 2);
    const count = m => (Array.isArray(m.content) ? m.content[0]?.content?.filter(c => c.type === "image").length ?? 0 : 0);
    assert.deepEqual(out.map(count), [0, 0, 0, 1, 1]);
    assert.equal(count(msgs[1]), 1);   // the list given is not changed
});

test('the report has one line for each view', () => {
    const lines = deviationReport([{ view: 'side', tolerance_mm: 8, bodies: { model_to_drawing_mm: 3.2, drawing_to_model_mm: 410, mean_mm: 1, within_tolerance_percent: 61 } }, { view: 'top', error: 'the scale is not set' }, { view: 'front' }]);
    assert.equal(lines[0], 'SIDE: MODEL TO DRAWING 3.2 MM · DRAWING TO MODEL 410 MM · MEAN 1 MM · 61 % WITHIN 8 MM.');
    assert.equal(lines[1], 'TOP: NOT MEASURED. THE SCALE IS NOT SET.');
    assert.equal(lines[2], 'FRONT: NO BODY TO MEASURE.');
});

test('the line of the job says what the user can do', () => {
    const job = newJob();
    Object.assign(job, { at: 2, state: 'waiting' });
    assert.match(jobLine(job), /RUN STAGE 3: 3D CURVES AND SECTIONS/);
    job.state = 'running';
    assert.equal(jobLine(job), 'STAGE 3 OF 7: 3D CURVES AND SECTIONS');
    Object.assign(job, { at: 7, state: 'done' });
    assert.match(jobLine(job), /ALL STAGES ARE DONE/);
});
