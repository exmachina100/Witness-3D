#!/usr/bin/env node
// The Quality Gate from the command line, for a release script or GitHub Actions: opens a STEP file
// on the browser build's kernel, runs the checks (web/src/qualityGate.js) and exits 1 when any
// fails, naming the face and the number.
//
//   node web/mcp/gate.mjs part.step [--rules rules.json] [--json]
//
// rules.json holds any of the rules (pull, min_draft_deg, min_wall_mm, min_radius_mm, gap_mm,
// gap_tolerance_mm, flush_tolerance_mm, min_clearance_mm) and, optionally, which checks to run:
//   { "min_wall_mm": 1.5, "checks": ["draft", "wall"], "bodies": [1], "shutlines": [[1, 2]], "keep_outs": [[1, 3]] }
// Bodies are numbered in the order the file's separate pieces open (1, 2, …). pull is in the
// user's axes (z up); the default is [0, 0, 1]. Exit codes: 0 passed, 1 failed, 2 could not run.

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const say = process.stdout.write.bind(process.stdout);
// The kernel prints while it loads: keep stdout for the report.
console.log = console.info = console.warn = console.debug = (...a) => process.stderr.write(a.join(' ') + '\n');

const argv = process.argv.slice(2);
const option = name => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : null; };
const file = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--rules');
if (!file) { process.stderr.write('usage: node web/mcp/gate.mjs part.step [--rules rules.json] [--json]\n'); process.exit(2); }

try {
    const given = option('rules') ? JSON.parse(await readFile(resolve(option('rules')), 'utf8')) : {};
    const { bodies = null, checks = ['draft', 'wall', 'radius'], shutlines = [], keep_outs = [], ...rules } = given;
    // The user's z-up axes into the model's y-up.
    if (rules.pull) rules.pull = [rules.pull[0], rules.pull[2], 0 - rules.pull[1]];
    const { runGate, gateReport } = await import('../src/qualityGate.js');
    const { loadKernel } = await import('../src/Kernel.js');
    const { LocalBackend } = await import('../src/app/LocalBackend.js');
    await loadKernel();
    const backend = new LocalBackend({ seed: 'empty' });
    let { id, scene } = await backend.importStepData(new Uint8Array(await readFile(resolve(file))), { whole: true });
    try { ({ scene } = await backend.commitUnjoin({ body: id, faces: false })); } catch { /* one piece */ }
    if (!scene?.length) scene = backend.bodies();
    // Number the pieces 1, 2, … in the order they opened, whatever ids the kernel gave them.
    const number = new Map(scene.map((b, i) => [i + 1, b.id])), back = new Map(scene.map((b, i) => [b.id, i + 1]));
    const real = n => { if (!number.has(n)) throw new Error(`the file has no body ${n} (it has ${scene.length})`); return number.get(n); };
    const r = await runGate(backend, scene, rules, { bodies: bodies?.map(real) ?? null, checks, shutlines: shutlines.map(p => p.map(real)), keep_outs: keep_outs.map(p => p.map(real)) });
    for (const c of r.checks) { c.body = back.get(c.body); if (c.other !== undefined) c.other = back.get(c.other); }
    say(argv.includes('--json') ? JSON.stringify({ file, ok: r.ok, failed: r.failed, checks: r.checks }, null, 2) + '\n' : `${gateReport(r)}\n${r.ok ? 'PASSED' : `FAILED: ${r.failed} check${r.failed === 1 ? '' : 's'}`}\n`);
    process.exit(r.ok ? 0 : 1);
} catch (e) {
    process.stderr.write(`quality gate: ${e?.message ?? e}\n`);
    process.exit(2);
}
