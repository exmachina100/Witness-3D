// LABS: the AI surfacing tools (docs/ai-roadmap.md), kept apart from the Plasticity tools. They get
// their own family at the end of the tool rail and their own options in the command dialog; App.js
// only hands them what they need (createLabs) and sends their ids here (labs.start).
//
// Seam Check: the selected edges (or ones clicked while it runs) measured against the Class-A
// targets. An edge two faces of a body share is one seam; an edge with one face is paired with the
// nearest such edge of another body. Each seam's samples are drawn as dots along it, green where
// every target is met, orange where only G2/G3 miss and red where the gap or angle does.

import * as THREE from 'three';
import { CLASS_A, HIGHLIGHT_KINK, checkSeam, seamSummary } from '../seamCheck.js';
import { SOLVER_CONTINUITY, seamSolveRequest } from '../seamSolver.js';
import { g3Blend, nearestEdge } from '../g3Blend.js';
import { FIT_TOLERANCE, classAFitFace, classAFitPoints } from '../classAFit.js';
import { scanPoints } from '../scanPoints.js';
import { planFaceLayout } from '../layoutPlanner.js';
import { checkSurface, HIGHLIGHT_JUMP, ZONES } from '../surfaceCheck.js';
import { SLIVER_WIDTH, findSlivers, healSlivers } from '../slivers.js';
import { GATE_RULES, facets, runGate } from '../qualityGate.js';
import { PART_RULES, bossSize, ribSize } from '../partFeatures.js';
import { labsSession } from '../labsTools.js';
import { runAgent } from '../labsAgent.js';

/** The LABS commands, by id: their dialog titles. */
export const LABS_NAMES = { 'seam-check': 'SEAM CHECK', 'seam-solver': 'SEAM SOLVER', 'g3-blend': 'G3 BLEND', 'surface-check': 'SURFACE CHECK', 'heal-slivers': 'HEAL SLIVERS', 'quality-gate': 'QUALITY GATE', rib: 'RIB', boss: 'BOSS', 'class-a-fit': 'CLASS-A FIT', 'patch-layout': 'PATCH LAYOUT', 'labs-agent': 'SURFACING AGENT' };

/** The LABS commands' keys, as KEYS lists them for the key strip. */
export const LABS_KEYS = {
    'seam-check': [['CLICK', 'ADD AN EDGE'], ['ENTER', 'DONE'], ['ESC', 'DONE']],
    'surface-check': [['CLICK', 'A FACE, OR A BODY TO MEASURE AGAINST'], ['ENTER', 'DONE'], ['ESC', 'DONE']],
    'heal-slivers': [['ENTER', 'REMOVE THE SLIVERS'], ['ESC', 'CANCEL']],
    rib: [['CLICK', '2 POINTS'], ['ENTER', 'KEEP'], ['ESC', 'CANCEL']],
    boss: [['CLICK', 'A POINT'], ['ENTER', 'KEEP'], ['ESC', 'CANCEL']],
    'quality-gate': [['X', 'PULL X'], ['Y', 'PULL Y'], ['Z', 'PULL Z'], ['ENTER', 'DONE'], ['ESC', 'DONE']],
    'seam-solver': [['TAB', 'CONTINUITY'], ['ENTER', 'KEEP AND MEASURE'], ['ESC', 'CANCEL']],
    'g3-blend': [['TAB', 'CONTINUITY'], ['ENTER', 'KEEP AND MEASURE'], ['ESC', 'CANCEL']],
    'class-a-fit': [['ENTER', 'KEEP THE PATCH'], ['ESC', 'CANCEL']],
    'patch-layout': [['ENTER', 'KEEP THE PATCHES'], ['ESC', 'CANCEL']],
    'labs-agent': [['CTRL+ENTER', 'RUN'], ['ENTER', 'KEEP ALL CHANGES'], ['ESC', 'DISCARD ALL CHANGES']],
};

/** Their options in the command dialog. */
export const LABS_PANELS = `
    <div class="sec" data-panel="seam-check" hidden>
      <span class="hint" data-id="sc-hint">SELECT SEAM EDGES</span>
      <span class="label">TARGETS</span>
      <span class="hint" data-id="sc-targets" title="Class-A targets: gap, angle between the faces, curvature difference (G2) and its rate of change (G3) across the seam; how much highlight lines bend crossing it (6 studio lights)">GAP ${CLASS_A.g0} mm · ${CLASS_A.g1}° · G2 ${CLASS_A.g2}% · G3 ${CLASS_A.g3}% · HIGHLIGHT ${HIGHLIGHT_KINK}°</span>
      <ol class="sc-list" data-id="sc-list"></ol>
    </div>
    <div class="sec" data-panel="seam-solver" hidden>
      <span class="hint" data-id="ss-hint">SELECT THE SHEET EDGE TO MOVE, THEN THE EDGE TO MEET</span>
      <span class="label">CONTINUITY</span>
      <div class="seg" role="group" aria-label="Continuity">${SOLVER_CONTINUITY.map(c => `<button data-sscont="${c}" aria-pressed="${c === 'G3'}" title="Meet the other face in ${c} (Tab cycles)">${c}</button>`).join('')}</div>
      <span class="hint" data-id="ss-result" title="Seam Check's numbers after the last solve was kept">—</span>
    </div>
    <div class="sec" data-panel="g3-blend" hidden>
      <span class="hint" data-id="gb-hint">SELECT TWO EDGES TO BLEND BETWEEN</span>
      <span class="label">CONTINUITY</span>
      <div class="seg" role="group" aria-label="Continuity">${SOLVER_CONTINUITY.map(c => `<button data-gbcont="${c}" aria-pressed="${c === 'G3'}" title="Meet both faces in ${c} (Tab cycles)">${c}</button>`).join('')}</div>
      <div class="field" title="How far the blend runs along the first face before it turns"><label for="w3d-gb-t1">TENSION 1</label><input id="w3d-gb-t1" data-id="gb-t1" type="number" step="0.1" min="0.1" value="1"></div>
      <div class="field" title="How far the blend runs along the second face before it turns"><label for="w3d-gb-t2">TENSION 2</label><input id="w3d-gb-t2" data-id="gb-t2" type="number" step="0.1" min="0.1" value="1"></div>
    </div>
    <div class="sec" data-panel="surface-check" hidden>
      <span class="hint" data-id="sf-hint">SELECT A FACE TO MEASURE</span>
      <div class="sf-rows" data-id="sf-rows" role="list" aria-label="Surface measurements"></div>
      <span class="hint" data-id="sf-ref" title="Select the face together with another body to measure how far the face stands from it">NO REFERENCE</span>
    </div>
    <div class="sec" data-panel="heal-slivers" hidden>
      <span class="hint" data-id="hs-hint">SELECT A SOLID OR SHEET TO HEAL</span>
      <div class="field" title="Faces narrower than this are slivers"><label for="w3d-hs-w">WIDTH</label><input id="w3d-hs-w" data-id="hs-w" type="number" step="0.01" min="0.001" value="${SLIVER_WIDTH}"></div>
      <div class="sf-rows" data-id="hs-rows" role="list" aria-label="Slivers found"></div>
    </div>
    <div class="sec" data-panel="quality-gate" hidden>
      <span class="hint" data-id="qg-hint">SELECT BODIES, OR CHECK ALL</span>
      <div class="seg" role="group" aria-label="Pull direction"><button data-qgpull="x" aria-pressed="false" title="Pull direction X (X)">X</button><button data-qgpull="y" aria-pressed="false" title="Pull direction Y (Y)">Y</button><button data-qgpull="z" aria-pressed="true" title="Pull direction Z (Z)">Z</button></div>
      <div class="sf-rows" data-id="qg-rows" role="list" aria-label="Checks"></div>
      <details class="advanced"><summary title="The limit for each check">RULES</summary>
        <div class="field" title="Minimum draft angle"><label for="w3d-qg-draft">MIN DRAFT °</label><input id="w3d-qg-draft" data-id="qg-draft" type="number" step="0.5" min="0" value="${GATE_RULES.min_draft_deg}"></div>
        <div class="field" title="Minimum wall thickness (mm)"><label for="w3d-qg-wall">MIN WALL</label><input id="w3d-qg-wall" data-id="qg-wall" type="number" step="0.1" min="0" value="${GATE_RULES.min_wall_mm}"></div>
        <div class="field" title="Minimum radius (mm)"><label for="w3d-qg-radius">MIN RADIUS</label><input id="w3d-qg-radius" data-id="qg-radius" type="number" step="0.1" min="0" value="${GATE_RULES.min_radius_mm}"></div>
        <div class="field" title="Nominal gap between two panels (mm)"><label for="w3d-qg-gap">GAP</label><input id="w3d-qg-gap" data-id="qg-gap" type="number" step="0.1" min="0" value="${GATE_RULES.gap_mm}"></div>
        <div class="field" title="Gap tolerance (mm)"><label for="w3d-qg-gaptol">GAP ±</label><input id="w3d-qg-gaptol" data-id="qg-gaptol" type="number" step="0.1" min="0" value="${GATE_RULES.gap_tolerance_mm}"></div>
        <div class="field" title="Flush tolerance (mm)"><label for="w3d-qg-flush">FLUSH ±</label><input id="w3d-qg-flush" data-id="qg-flush" type="number" step="0.1" min="0" value="${GATE_RULES.flush_tolerance_mm}"></div>
        <div class="field" title="Minimum distance between two bodies (mm)"><label for="w3d-qg-clear">CLEARANCE</label><input id="w3d-qg-clear" data-id="qg-clear" type="number" step="0.5" min="0" value="${GATE_RULES.min_clearance_mm}"></div>
      </details>
    </div>
    <div class="sec" data-panel="rib" hidden>
      <span class="hint" data-id="pfr-hint">CLICK 2 POINTS ON THE INSIDE WALL</span>
      <div class="field" title="Nominal wall of the part (mm). The rib root is ${PART_RULES.rib_ratio} × wall."><label for="w3d-pfr-wall">WALL</label><input id="w3d-pfr-wall" data-id="pfr-wall" type="number" step="0.1" min="0" value="2"></div>
      <div class="field" title="Rib height above the first point (mm)"><label for="w3d-pfr-height">HEIGHT</label><input id="w3d-pfr-height" data-id="pfr-height" type="number" step="0.5" min="0" value="6"></div>
      <div class="field" title="Draft angle on each side"><label for="w3d-pfr-draft">DRAFT °</label><input id="w3d-pfr-draft" data-id="pfr-draft" type="number" step="0.5" min="0" value="${PART_RULES.draft_deg}"></div>
    </div>
    <div class="sec" data-panel="boss" hidden>
      <span class="hint" data-id="pfb-hint">CLICK A POINT ON THE INSIDE WALL</span>
      <div class="field" title="Hole diameter (mm)"><label for="w3d-pfb-hole">HOLE</label><input id="w3d-pfb-hole" data-id="pfb-hole" type="number" step="0.1" min="0" value="3"></div>
      <div class="field" title="Nominal wall of the part (mm). The boss wall is ${PART_RULES.boss_wall_ratio} × wall."><label for="w3d-pfb-wall">WALL</label><input id="w3d-pfb-wall" data-id="pfb-wall" type="number" step="0.1" min="0" value="2"></div>
      <div class="field" title="Boss height above the point (mm)"><label for="w3d-pfb-height">HEIGHT</label><input id="w3d-pfb-height" data-id="pfb-height" type="number" step="0.5" min="0" value="8"></div>
      <div class="field" title="Draft angle"><label for="w3d-pfb-draft">DRAFT °</label><input id="w3d-pfb-draft" data-id="pfb-draft" type="number" step="0.5" min="0" value="${PART_RULES.draft_deg}"></div>
    </div>
    <div class="sec" data-panel="class-a-fit" hidden>
      <span class="hint" data-id="cf-hint">SELECT A FACE TO REBUILD AS ONE CLASS-A PATCH</span>
      <div class="field" title="The furthest the patch may stand off the face"><label for="w3d-cf-tol">TOLERANCE</label><input id="w3d-cf-tol" data-id="cf-tol" type="number" step="0.01" min="0.001" value="${FIT_TOLERANCE}"></div>
      <div class="seg" role="group" aria-label="Fairing"><button data-cffair="on" aria-pressed="true" title="Fair the patch as far as the tolerance allows (irons out ripples and inflections)">FAIR</button><button data-cffair="off" aria-pressed="false" title="The closest fit, no fairing">CLOSEST</button></div>
      <button data-id="cf-load" title="Fit one patch to the points of a mesh or scan (OBJ or STL) instead of a face">LOAD SCAN…</button>
      <input data-id="cf-scan" type="file" accept=".obj,.stl" hidden>
      <span class="hint" data-id="cf-result" title="Degree, furthest distance from the face, inflections before and after">—</span>
    </div>
    <div class="sec" data-panel="patch-layout" hidden>
      <span class="hint" data-id="pl-hint">SELECT A FACE TO LAY OUT IN PATCHES</span>
      <div class="field" title="The furthest any patch may stand off the face"><label for="w3d-pl-tol">TOLERANCE</label><input id="w3d-pl-tol" data-id="pl-tol" type="number" step="0.01" min="0.001" value="0.05"></div>
      <div class="field" title="Cuts across the face's first direction, in % of the way along it (edit to move, add or remove cuts)"><label for="w3d-pl-s">CUTS U %</label><input id="w3d-pl-s" data-id="pl-s" type="text" value=""></div>
      <div class="field" title="Cuts across the face's second direction, in % of the way along it"><label for="w3d-pl-t">CUTS V %</label><input id="w3d-pl-t" data-id="pl-t" type="text" value=""></div>
      <button data-id="pl-auto" title="Plan the cuts again from the face's feature lines">PROPOSE AGAIN</button>
      <span class="hint" data-id="pl-result" title="Each patch: furthest distance from the face, inflections">—</span>
    </div>
    <div class="sec" data-panel="labs-agent" hidden>
      <span class="hint" data-id="ag-hint">SAY WHAT TO DO WITH THE SURFACES</span>
      <div class="ag-key" data-id="ag-keyrow" hidden>
        <span class="hint" data-id="ag-keynote">YOUR ANTHROPIC API KEY</span>
        <input data-id="ag-key" type="password" autocomplete="off" spellcheck="false" placeholder="PASTE YOUR ANTHROPIC API KEY" title="Your own key: kept on this computer (desktop) or in this tab only (browser), never in the file">
        <button data-id="ag-savekey" title="Keep the key and go on">SAVE KEY</button>
      </div>
      <textarea data-id="ag-prompt" rows="3" spellcheck="false" placeholder="E.G. MAKE THE SEAM BETWEEN THE TWO SHEETS G3 AND REPORT THE NUMBERS" title="What the agent should do; it measures with Seam Check before and after (Ctrl+Enter runs)"></textarea>
      <div class="seg" role="group" aria-label="Agent">
        <button data-id="ag-run" title="Run the agent on this request (Ctrl+Enter)">RUN</button>
        <button data-id="ag-stop" title="Stop after the step it is on" disabled>STOP</button>
        <button data-id="ag-keep" title="Keep every change the agent made (Enter)">KEEP</button>
        <button data-id="ag-discard" title="Undo every change the agent made (Escape)">DISCARD</button>
      </div>
      <div class="ag-sum" data-id="ag-sum" hidden></div>
      <details data-id="ag-logbox"><summary title="Every step the agent took and what it measured">STEP LOG</summary><ol class="ag-log" data-id="ag-log"></ol></details>
      <span class="hint" data-id="ag-steps" title="Changes the agent made in this session; each is one undo step">0 CHANGES</span>
    </div>`;

const COLOURS = { ok: new THREE.Color(0x2ec46b), soft: new THREE.Color(0xff8a1c), bad: new THREE.Color(0xe5484d) };

/**
 * `ctx`: { backend, sel, bodyOf, label, $, previewGroup, clearPreview, begin(c) (makes c the running
 * command and shows its dialog), current() (the running command), endCmd, setHud, setState, toast,
 * say, pickAt, livePreview, showPreviewBody, record, showScene }.
 */
export function createLabs(ctx) {
    const { $ } = ctx;
    /** The middle of a body's edge in the viewport's mesh. */
    const middle = (body, n) => {
        const e = ctx.bodyOf(body)?.edges[n] ?? [];
        const i = Math.floor(e.length / 6) * 3;
        return e.length >= 3 ? [e[i], e[i + 1], e[i + 2]] : null;
    };
    const near = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : Infinity);

    /** Measure the edges: shared ones on their own, single-face ones paired across bodies. */
    async function measureEdges(edges) {
        const results = [], lone = [];
        for (const e of edges) {
            try { results.push({ edges: [e], r: await checkSeam(ctx.backend, { body: e.body, edge: e.n }) }); }
            catch (err) {
                if (/one face only/.test(err.message)) lone.push(e);
                else results.push({ edges: [e], error: err.message });
            }
        }
        // Each lone edge with the nearest lone edge of another body.
        const used = new Set();
        lone.forEach((e, i) => {
            if (used.has(i)) return;
            let best = -1, d = Infinity;
            lone.forEach((f, j) => {
                if (j === i || used.has(j)) return;
                const dd = near(middle(e.body, e.n), middle(f.body, f.n));
                if (dd < d) { d = dd; best = j; }
            });
            used.add(i);
            if (best < 0) { results.push({ edges: [e], error: 'one face only: select the matching edge of the other sheet too' }); return; }
            used.add(best);
            results.push({ edges: [e, lone[best]], pending: true });
        });
        for (const it of results.filter(x => x.pending)) {
            const [e, f] = it.edges;
            try { it.r = await checkSeam(ctx.backend, { body: e.body, edge: e.n, other: { body: f.body, edge: f.n } }); }
            catch (err) { it.error = err.message; }
            delete it.pending;
        }
        return results;
    }

    function draw(results) {
        ctx.clearPreview();
        const pts = [], cols = [];
        for (const { r } of results) {
            if (!r) continue;
            for (const s of r.samples) {
                const hard = !(s.gap <= CLASS_A.g0 && s.angle <= CLASS_A.g1);
                const soft = !hard && ((s.g2 !== null && s.g2 > CLASS_A.g2) || (s.g3 !== null && s.g3 > CLASS_A.g3));
                pts.push(new THREE.Vector3(...s.at));
                cols.push(hard ? COLOURS.bad : soft ? COLOURS.soft : COLOURS.ok);
            }
        }
        if (!pts.length) return;
        const g = new THREE.BufferGeometry().setFromPoints(pts);
        g.setAttribute('color', new THREE.Float32BufferAttribute(cols.flatMap(c => [c.r, c.g, c.b]), 3));
        const dots = new THREE.Points(g, new THREE.PointsMaterial({ size: 7, sizeAttenuation: false, vertexColors: true, depthTest: false }));
        dots.renderOrder = 12;
        ctx.previewGroup.add(dots);
    }

    function list(results) {
        const ol = $('sc-list');
        ol.innerHTML = '';
        results.forEach((it, i) => {
            const li = document.createElement('li');
            const which = it.edges.map(e => `${ctx.label(e.body)} E${e.n}`).join(' + ');
            li.textContent = `SEAM ${i + 1} (${which}) · ${it.r ? seamSummary(it.r) : String(it.error).toUpperCase()}`;
            li.dataset.level = it.r?.level ?? 'error';
            ol.append(li);
        });
    }

    async function startSeamCheck(picked) {
        const c = { id: 'seam-check', edges: picked.map(e => ({ body: e.body, n: e.n })), results: [] };
        ctx.begin(c);
        ctx.setState('none');
        c.run = async () => {
            if (!c.edges.length) {
                $('sc-hint').textContent = 'SELECT OR CLICK THE EDGES OF THE SEAMS';
                ctx.setHud('CLICK A SEAM EDGE');
                list([]);
                return;
            }
            ctx.setState('updating');
            $('sc-hint').textContent = 'MEASURING…';
            try {
                c.results = await measureEdges(c.edges);
                list(c.results);
                draw(c.results);
                const ok = c.results.filter(x => x.r?.level === 'G3' || x.r?.level === 'G2').length;
                $('sc-hint').textContent = `${c.results.length} SEAM${c.results.length === 1 ? '' : 'S'} · ${ok} AT G2 OR BETTER`;
                ctx.setHud(c.results.length === 1 && c.results[0].r ? seamSummary(c.results[0].r) : $('sc-hint').textContent);
                ctx.setState('updated');
            } catch (err) { ctx.setHud(ctx.say(err)); ctx.setState('failed'); }
        };
        c.click = e => {
            const hit = ctx.pickAt(e);
            if (hit?.kind !== 'edge') { ctx.toast('CLICK AN EDGE OF A SEAM'); return true; }
            const at = c.edges.findIndex(x => x.body === hit.body && x.n === hit.n);
            if (at >= 0) c.edges.splice(at, 1); else c.edges.push({ body: hit.body, n: hit.n });
            c.run();
            return true;
        };
        c.finish = () => ctx.endCmd(null);
        c.abort = () => ctx.endCmd(null);
        c.cleanup = () => ctx.clearPreview();
        await c.run();
    }

    /**
     * Seam Solver: the first selected edge (along a side of a B-spline sheet) moved to meet the
     * second's face in G0 to G3 (seamSolver.js), shown live; Enter keeps it as one undo step and
     * measures the seam with Seam Check.
     */
    function startSeamSolver(edges) {
        if (edges.length !== 2) return ctx.toast('SELECT THE SHEET EDGE TO MOVE, THEN THE EDGE TO MEET');
        const [target, reference] = edges.map(e => ({ body: e.body, edge: e.n }));
        const c = { id: 'seam-solver', continuity: 'G3', req: null, sent: 0, shown: 0 };
        ctx.begin(c);
        ctx.setState('none');
        const buttons = () => { for (const b of document.querySelectorAll('[data-sscont]')) b.setAttribute('aria-pressed', String(b.dataset.sscont === c.continuity)); };
        c.preview = () => {
            buttons();
            $('ss-hint').textContent = `SOLVING ${c.continuity}…`;
            ctx.livePreview(c, async () => {
                const req = await seamSolveRequest(ctx.backend, { target, reference, continuity: c.continuity });
                if (ctx.current() !== c) return null;
                c.req = req;
                const g3 = req.g3 ? ` · G3 RATE ${Math.max(...req.g3.after.map((v, j) => Math.abs(v - req.g3.want[j]))).toExponential(1)} OFF` : '';
                $('ss-hint').textContent = `${c.continuity} PREVIEW · ${req.moves.length} CONTROL POINTS${g3} · ENTER KEEPS AND MEASURES`;
                return ctx.backend.previewMoveFacePoles({ body: req.body, moves: req.moves });
            }, b => ctx.showPreviewBody(b), 'ss-hint');
        };
        c.setContinuity = v => { c.continuity = v; c.preview(); };
        c.key = action => {
            if (action !== 'continuity' && action !== 'tab') return false;
            c.setContinuity(SOLVER_CONTINUITY[(SOLVER_CONTINUITY.indexOf(c.continuity) + 1) % SOLVER_CONTINUITY.length]);
            return true;
        };
        c.finish = async () => {
            if (!c.req) return ctx.toast($('ss-hint').textContent);
            try {
                const { id, scene } = await ctx.backend.commitMoveFacePoles({ body: c.req.body, moves: c.req.moves });
                ctx.endCmd('committed');
                ctx.record(`SEAM SOLVER ${c.continuity}`, id, `${c.req.moves.length} CONTROL POINTS`);
                await ctx.showScene(scene);
                const r = await checkSeam(ctx.backend, { ...target, other: reference });
                lastSolve = r;
                ctx.setHud(seamSummary(r));
                ctx.toast(`SEAM ${r.level}`);
            } catch (e) { ctx.setState('failed'); ctx.toast(ctx.say(e)); }
        };
        c.abort = () => ctx.endCmd('cancelled');
        c.cleanup = () => ctx.clearPreview();
        for (const b of document.querySelectorAll('[data-sscont]')) b.onclick = () => ctx.current() === c && c.setContinuity(b.dataset.sscont);
        c.preview();
    }
    /**
     * G3 Blend: a sheet from the first selected edge to the second, meeting both faces in G0 to G3
     * with a tension at each end (g3Blend.js), shown live; Enter keeps it and measures both seams.
     */
    function startG3Blend(edges) {
        if (edges.length !== 2) return ctx.toast('SELECT TWO EDGES TO BLEND BETWEEN');
        const [a, b] = edges.map(e => ({ body: e.body, edge: e.n }));
        const mids = edges.map(e => middle(e.body, e.n));
        const c = { id: 'g3-blend', continuity: 'G3', data: null, sent: 0, shown: 0 };
        ctx.begin(c);
        ctx.setState('none');
        const tension = () => ['gb-t1', 'gb-t2'].map(id => +$(id).value || 1);
        const buttons = () => { for (const btn of document.querySelectorAll('[data-gbcont]')) btn.setAttribute('aria-pressed', String(btn.dataset.gbcont === c.continuity)); };
        c.preview = () => {
            buttons();
            $('gb-hint').textContent = `BLENDING IN ${c.continuity}…`;
            ctx.livePreview(c, async () => {
                const r = await g3Blend(ctx.backend, a, b, { continuity: [c.continuity, c.continuity], tension: tension() });
                if (ctx.current() !== c) return null;
                c.data = r.data;
                $('gb-hint').textContent = `${c.continuity} PREVIEW · ENTER KEEPS AND MEASURES BOTH SEAMS`;
                return ctx.backend.previewSplineSheet({ data: r.data });
            }, sheet => ctx.showPreviewBody(sheet), 'gb-hint');
        };
        c.key = action => {
            if (action !== 'continuity' && action !== 'tab') return false;
            c.continuity = SOLVER_CONTINUITY[(SOLVER_CONTINUITY.indexOf(c.continuity) + 1) % SOLVER_CONTINUITY.length];
            c.preview();
            return true;
        };
        c.finish = async () => {
            if (!c.data) return ctx.toast($('gb-hint').textContent);
            try {
                const { ids: [id], scene } = await ctx.backend.commitSplineSheet({ data: c.data });
                ctx.endCmd('committed');
                ctx.record(`G3 BLEND ${c.continuity}`, id, 'BLEND SHEET');
                await ctx.showScene(scene);
                const seams = [];
                for (const [k, ref] of [a, b].entries()) {
                    const edge = nearestEdge(scene, id, mids[k]);
                    seams.push(await checkSeam(ctx.backend, { body: id, edge, other: ref }));
                }
                lastBlend = seams;
                ctx.setHud(seams.map((r, k) => `${k + 1}: ${seamSummary(r)}`).join('  |  '));
                ctx.toast(`BLEND ${seams.map(r => r.level).join(' / ')}`);
            } catch (e) { ctx.setState('failed'); ctx.toast(ctx.say(e)); }
        };
        c.abort = () => ctx.endCmd('cancelled');
        c.cleanup = () => ctx.clearPreview();
        for (const btn of document.querySelectorAll('[data-gbcont]')) btn.onclick = () => { if (ctx.current() === c) { c.continuity = btn.dataset.gbcont; c.preview(); } };
        for (const id of ['gb-t1', 'gb-t2']) $(id).oninput = () => ctx.current() === c && c.preview();
        c.preview();
    }
    /**
     * Surface Check: one face's curvature zones, tightest radius, highlight smoothness and
     * inflections, and its distance from a reference body when one is selected with it. It only
     * measures; clicking another face measures that one, a body of another kind sets the reference.
     */
    function startSurfaceCheck(faces) {
        const solids = ctx.sel.list('solid');
        const c = { id: 'surface-check', target: faces.length ? { body: faces[0].body, face: faces[0].n } : null, reference: null, sent: 0 };
        c.reference = solids.find(x => x.body !== c.target?.body)?.body ?? faces.find(f => f.body !== c.target?.body)?.body ?? null;
        ctx.begin(c);
        ctx.setState('none');
        const row = (label, value, ok = null, title = '') => `<div class="sf-row" role="listitem" title="${title}"><span>${label}</span><b${ok === false ? ' class="bad"' : ''}>${value}${ok === null ? '' : ok ? ' ✓' : ' ✗'}</b></div>`;
        c.measure = async () => {
            if (!c.target) { $('sf-hint').textContent = 'CLICK A FACE TO MEASURE'; $('sf-rows').innerHTML = ''; return; }
            const mine = ++c.sent;
            $('sf-hint').textContent = 'MEASURING…';
            try {
                const reference = c.reference == null ? null : ctx.scene().find(b => b.id === c.reference) ?? null;
                const r = await checkSurface(ctx.backend, c.target, { reference });
                if (ctx.current() !== c || mine !== c.sent) return;
                c.result = r;
                const zones = ZONES.filter(z => r.zones[z] > 0).map(z => `${z.toUpperCase()} ${r.zones[z]}%`).join(' · ');
                $('sf-rows').innerHTML = row('ZONES', zones, null, 'Share of the face that is flat, convex, concave, saddle-shaped or bent one way only')
                    + row('MIN RADIUS', r.min_radius === null ? '—' : `${r.min_radius.toFixed(2)} mm`, null, 'The tightest bend on the face')
                    + row('HIGHLIGHT', `${r.highlight.worst.toFixed(2)}°`, r.highlight.ok, `The biggest change in how fast the face turns from one sample to the next (a crease or flat spot in a reflection); target ${HIGHLIGHT_JUMP}° or less`)
                    + row('RIPPLES', String(r.highlight.ripples), r.highlight.ripples === 0 ? true : null, 'How often the rate of turn swings up and down along the face')
                    + row('INFLECTIONS', String(r.inflections), null, 'How often the bend changes sign along the face')
                    + (r.deviation ? row('OFF REFERENCE', `${r.deviation.max.toFixed(4)} mm`, null, `Furthest distance to the reference body; mean ${r.deviation.mean.toFixed(4)} mm`) : '');
                $('sf-ref').textContent = reference ? `REFERENCE: ${ctx.label(c.reference)}` : 'NO REFERENCE · CLICK ANOTHER BODY TO MEASURE AGAINST';
                $('sf-hint').textContent = 'CLICK ANOTHER FACE TO MEASURE IT · ENTER WHEN DONE';
                ctx.setState('updated');
                ctx.setHud(`SURFACE CHECK · HIGHLIGHT ${r.highlight.worst.toFixed(2)}° · INFLECTIONS ${r.inflections}`);
            } catch (e) { if (ctx.current() === c) { $('sf-rows').innerHTML = ''; ctx.setState('failed'); ctx.toast(ctx.say(e)); } }
        };
        c.click = e => {
            const hit = ctx.pickAt(e);
            if (!hit || hit.body == null) return false;
            if (c.target && hit.body !== c.target.body) c.reference = hit.body;
            else if (hit.kind === 'face') c.target = { body: hit.body, face: hit.n };
            else return false;
            c.measure();
            return true;
        };
        c.finish = () => ctx.endCmd(null);
        c.abort = () => ctx.endCmd(null);
        c.cleanup = () => {};
        c.measure();
    }
    /**
     * Heal Slivers: the faces of the selected body narrower than WIDTH are found and selected (so
     * they show); Enter removes them (Remove Face: the neighbours close over), as undo steps of
     * their own, and says which could not go.
     */
    /** Quality Gate: draft, wall and radius on the selected bodies (or all), gap, flush and clearance on a selected pair. */
    function startQualityGate(faces) {
        const picked = [...new Set([...ctx.sel.list('solid').map(x => x.body), ...faces.map(f => f.body)])];
        const c = { id: 'quality-gate', bodies: picked, pull: 'z', sent: 0 };
        // The user's axes in the model, which is y up.
        const PULL = { x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] };
        const FIELDS = { 'qg-draft': 'min_draft_deg', 'qg-wall': 'min_wall_mm', 'qg-radius': 'min_radius_mm', 'qg-gap': 'gap_mm', 'qg-gaptol': 'gap_tolerance_mm', 'qg-flush': 'flush_tolerance_mm', 'qg-clear': 'min_clearance_mm' };
        const NAME = { draft: 'DRAFT', wall: 'WALL', radius: 'RADIUS', gap: 'GAP', flush: 'FLUSH', clearance: 'CLEARANCE' };
        try {
            const kept = JSON.parse(localStorage.getItem('w3d-gate-rules') ?? '{}');
            for (const [id, k] of Object.entries(FIELDS)) if (Number.isFinite(kept[k])) $(id).value = kept[k];
            if (PULL[kept.pull_axis]) c.pull = kept.pull_axis;
        } catch { /* the defaults */ }
        ctx.begin(c);
        ctx.setState('none');
        const buttons = () => { for (const btn of document.querySelectorAll('[data-qgpull]')) btn.setAttribute('aria-pressed', String(btn.dataset.qgpull === c.pull)); };
        c.run = async () => {
            const mine = ++c.sent, rules = { pull: PULL[c.pull] };
            for (const [id, k] of Object.entries(FIELDS)) { const v = +$(id).value; if (!(v >= 0)) { $('qg-hint').textContent = 'TYPE 0 OR MORE'; return; } rules[k] = v; }
            try { localStorage.setItem('w3d-gate-rules', JSON.stringify({ ...rules, pull: undefined, pull_axis: c.pull })); } catch { /* not kept */ }
            buttons();
            $('qg-hint').textContent = 'CHECKING…';
            try {
                const scene = ctx.scene(), ids = c.bodies.filter(id => scene.some(b => b.id === id));
                const pair = ids.length === 2 ? [[ids[0], ids[1]]] : [];
                const r = await runGate(ctx.backend, scene, rules, { bodies: ids.length ? ids : null, pairs: pair });
                if (ctx.current() !== c || mine !== c.sent) return;
                c.result = r;
                ctx.sel.clear();
                for (const k of r.checks) if (k.ok === false && k.face !== null && k.check !== 'clearance') ctx.sel.add({ kind: 'face', body: k.body, n: k.face });
                ctx.selectionChanged?.({ quiet: true });
                // Short values in the rows; the full sentence is the tooltip.
                const short = k => k.value === null ? '—'
                    : k.check === 'draft' ? (k.undercut ? `${k.undercut} UNDERCUT` : k.low ? `${k.low} < ${k.limit}°` : `≥ ${k.limit}°`)
                    : `${k.value} mm`;
                $('qg-rows').innerHTML = r.checks.map(k => `<div class="sf-row" role="listitem" title="${k.text[0].toUpperCase()}${k.text.slice(1).replace(/face (\d+)/g, (_, n) => `face ${+n + 1}`)}."><span>${NAME[k.check]} · ${ctx.label(k.body)}${k.other !== undefined ? ` + ${ctx.label(k.other)}` : ''}</span><b${k.ok === false ? ' class="bad"' : ''}>${short(k)}${k.ok === null ? '' : k.ok ? ' ✓' : ' ✗'}</b></div>`).join('');
                $('qg-hint').textContent = r.ok ? 'PASSED' : `${r.failed} FAILED`;
                ctx.setState('updated');
                ctx.setHud(`QUALITY GATE · ${r.ok ? 'PASSED' : `${r.failed} FAILED`}`);
            } catch (e) { if (ctx.current() === c) { $('qg-rows').innerHTML = ''; ctx.setState('failed'); ctx.toast(ctx.say(e)); } }
        };
        c.key = action => {
            if (!PULL[action]) return false;
            c.pull = action;
            c.run();
            return true;
        };
        c.finish = () => ctx.endCmd(null);
        c.abort = () => ctx.endCmd(null);
        c.cleanup = () => {};
        for (const btn of document.querySelectorAll('[data-qgpull]')) btn.onclick = () => { if (ctx.current() === c) { c.pull = btn.dataset.qgpull; c.run(); } };
        for (const id of Object.keys(FIELDS)) $(id).onchange = () => ctx.current() === c && c.run();
        c.run();
    }

    /**
     * Rib (two clicks) and Boss (one click) on the inside wall of a solid. The feature stands along
     * the wall's normal at the first click, HEIGHT above it.
     */
    function startPartFeature(kind) {
        const p = kind === 'rib' ? 'pfr' : 'pfb', need = kind === 'rib' ? 2 : 1;
        const c = { id: kind, body: null, points: [], up: null, sent: 0, shown: 0 };
        ctx.begin(c);
        ctx.sel.clear();
        ctx.selectionChanged?.({ quiet: true });
        ctx.setState('none');
        // The wall's outward direction at a click: the nearest facet of the clicked face.
        const normalAt = (body, face, at) => {
            let best = null, d = Infinity;
            for (const f of facets(body)) { if (f.face !== face) continue; const q = Math.hypot(f.mid[0] - at[0], f.mid[1] - at[1], f.mid[2] - at[2]); if (q < d) { d = q; best = f.n; } }
            return best;
        };
        const request = () => {
            const up = c.up, h = +$(`${p}-height`).value, wall = +$(`${p}-wall`).value, draft = +$(`${p}-draft`).value;
            if (!(h > 0) || !(wall > 0) || !(draft >= 0)) throw new Error('TYPE NUMBERS ABOVE 0');
            const lift = q => [q[0] + up[0] * h, q[1] + up[1] * h, q[2] + up[2] * h], toward = up.map(v => 0 - v);
            if (kind === 'rib') return { body: c.body, kind, a: lift(c.points[0]), b: lift(c.points[1]), toward, thickness: ribSize(wall).thickness, draft };
            const hole = +$('pfb-hole').value;
            return { body: c.body, kind, at: lift(c.points[0]), toward, hole, outer: bossSize(hole, wall).outer, draft };
        };
        c.preview = () => {
            if (c.points.length < need) { $(`${p}-hint`).textContent = kind === 'rib' && c.points.length ? 'CLICK THE SECOND POINT' : kind === 'rib' ? 'CLICK 2 POINTS ON THE INSIDE WALL' : 'CLICK A POINT ON THE INSIDE WALL'; return; }
            ctx.livePreview(c, async () => {
                const r = await ctx.backend.previewPartFeature(request());
                c.made = r;
                $(`${p}-hint`).textContent = kind === 'rib' ? `ROOT ${ribSize(+$('pfr-wall').value).thickness.toFixed(2)} MM · TOP ${r.tip.toFixed(2)} MM` : `OUTER ${bossSize(+$('pfb-hole').value, +$('pfb-wall').value).outer.toFixed(2)} MM · TOP ${r.tip.toFixed(2)} MM`;
                return r.body;
            }, b => ctx.showPreviewBody(b), `${p}-hint`);
        };
        c.click = e => {
            const hit = ctx.pickAt(e);
            if (!hit?.point || hit.body == null) return false;
            if (c.points.length >= need) c.points = [];
            // The first point sets the wall, so it must be on a face; the second may be on an edge.
            if (!c.points.length && hit.kind !== 'face') return false;
            if (c.points.length && hit.body !== c.body) return false;
            const body = ctx.scene().find(b => b.id === hit.body);
            if (!body || body.sheet) { ctx.toast('A RIB OR BOSS NEEDS A SOLID. THICKEN THE SHEET FIRST'); return true; }
            const at = [hit.point.x, hit.point.y, hit.point.z];
            if (!c.points.length) { c.body = hit.body; c.up = normalAt(body, hit.n, at); if (!c.up) return false; ctx.clearPreview(); }
            c.points.push(at);
            c.preview();
            return true;
        };
        c.finish = async () => {
            if (c.points.length < need) return ctx.endCmd(null);
            try {
                const r = await ctx.backend.commitPartFeature(request());
                ctx.endCmd('committed');
                ctx.record(kind === 'rib' ? `RIB ${r.height.toFixed(1)}` : `BOSS ⌀${$('pfb-hole').value}`, c.body, ctx.label(c.body));
                await ctx.showScene(r.scene);
            } catch (e) { ctx.setState('failed'); ctx.toast(ctx.say(e)); }
        };
        c.abort = () => ctx.endCmd('cancelled');
        c.cleanup = () => ctx.clearPreview();
        for (const id of [`${p}-wall`, `${p}-height`, `${p}-draft`, ...(kind === 'boss' ? ['pfb-hole'] : [])]) $(id).oninput = () => ctx.current() === c && c.preview();
        c.preview();
    }

    function startHealSlivers(faces) {
        const id = ctx.sel.list('solid')[0]?.body ?? faces[0]?.body ?? null;
        if (id == null) return ctx.toast('SELECT A SOLID OR SHEET TO HEAL');
        const c = { id: 'heal-slivers', body: id, found: [] };
        ctx.begin(c);
        ctx.setState('none');
        c.find = () => {
            const body = ctx.scene().find(b => b.id === id), width = +$('hs-w').value;
            if (!body || !(width > 0)) { $('hs-hint').textContent = 'TYPE A WIDTH ABOVE 0'; c.found = []; $('hs-rows').innerHTML = ''; return; }
            c.found = findSlivers(body, width);
            ctx.sel.clear();
            for (const f of c.found) ctx.sel.add({ kind: 'face', body: id, n: f.face });
            ctx.selectionChanged?.({ quiet: true });
            $('hs-rows').innerHTML = c.found.slice(0, 12).map(f => `<div class="sf-row" role="listitem"><span>FACE ${f.face + 1}</span><b>${f.width.toFixed(4)} mm WIDE · ${f.area.toFixed(3)} mm²</b></div>`).join('')
                + (c.found.length > 12 ? `<div class="sf-row" role="listitem"><span>AND ${c.found.length - 12} MORE</span><b></b></div>` : '');
            $('hs-hint').textContent = c.found.length ? `${c.found.length} SLIVER${c.found.length === 1 ? '' : 'S'} UNDER ${width} mm · ENTER REMOVES ${c.found.length === 1 ? 'IT' : 'THEM'}` : `NO FACE OF ${ctx.label(id)} IS NARROWER THAN ${width} mm`;
            ctx.setState('updated');
        };
        c.finish = async () => {
            if (!c.found.length) return ctx.endCmd(null);
            try {
                const r = await healSlivers(ctx.backend, ctx.scene(), id, +$('hs-w').value);
                if (!r.steps) { ctx.setState('failed'); return ctx.toast(`NO SLIVER COULD BE REMOVED: ${ctx.say(r.failed[0]?.reason ?? 'THE GAPS CANNOT BE CLOSED')}`); }
                ctx.endCmd('committed');
                ctx.sel.clear();
                for (let i = 0; i < r.steps; i++) ctx.record(`HEAL SLIVERS ×${r.removed.length}`, id, ctx.label(id));
                await ctx.showScene(r.scene);
                ctx.setHud(`HEAL SLIVERS · ${r.removed.length} REMOVED${r.failed.length ? ` · ${r.failed.length} LEFT: ${ctx.say(r.failed[0].reason)}` : ''}`);
            } catch (e) { ctx.setState('failed'); ctx.toast(ctx.say(e)); }
        };
        c.abort = () => { ctx.sel.clear(); ctx.selectionChanged?.({ quiet: true }); ctx.endCmd('cancelled'); };
        c.cleanup = () => {};
        $('hs-w').oninput = () => ctx.current() === c && c.find();
        c.find();
    }
    /**
     * Class-A Fit: the selected face rebuilt as one single-span patch of degree 5 to 7 within the
     * tolerance, faired (classAFit.js), shown live; Enter keeps it as a new sheet beside the face.
     */
    function startClassAFit(faces) {
        if (faces.length > 1) return ctx.toast('SELECT ONE FACE TO FIT');
        const target = faces.length ? { body: faces[0].body, face: faces[0].n } : null;
        const c = { id: 'class-a-fit', fair: true, fit: null, scan: null, sent: 0, shown: 0 };
        ctx.begin(c);
        ctx.setState('none');
        const buttons = () => { for (const btn of document.querySelectorAll('[data-cffair]')) btn.setAttribute('aria-pressed', String((btn.dataset.cffair === 'on') === c.fair)); };
        c.preview = () => {
            buttons();
            if (!target && !c.scan) { $('cf-hint').textContent = 'SELECT ONE FACE, OR LOAD A SCAN (OBJ OR STL)'; return; }
            $('cf-hint').textContent = 'FITTING…';
            ctx.livePreview(c, async () => {
                const options = { tolerance: +$('cf-tol').value || FIT_TOLERANCE, fair: c.fair };
                const r = c.scan ? classAFitPoints(c.scan.points, options) : await classAFitFace(ctx.backend, target, options);
                if (ctx.current() !== c) return null;
                c.fit = r;
                const what = c.scan ? `OFF ${r.points} SCAN POINTS` : 'OFF THE FACE';
                const text = `DEGREE ${r.degree} · ${r.deviation.toFixed(4)} mm ${what} · INFLECTIONS ${r.before ?? '—'} → ${r.inflections}`;
                $('cf-result').textContent = text;
                $('cf-hint').textContent = `${text} · ENTER KEEPS IT`;
                return ctx.backend.previewSplineSheet({ data: r.data });
            }, sheet => ctx.showPreviewBody(sheet), 'cf-hint');
        };
        c.finish = async () => {
            if (!c.fit) return ctx.toast($('cf-hint').textContent);
            try {
                const { ids: [id], scene } = await ctx.backend.commitSplineSheet({ data: c.fit.data });
                ctx.endCmd('committed');
                ctx.record(`CLASS-A FIT DEGREE ${c.fit.degree}`, id, `${c.fit.deviation.toFixed(4)} mm`);
                await ctx.showScene(scene);
                lastFit = { body: id, degree: c.fit.degree, deviation: c.fit.deviation, inflections: c.fit.inflections, before: c.fit.before };
                ctx.setHud(`CLASS-A FIT · DEGREE ${c.fit.degree} · ${c.fit.deviation.toFixed(4)} mm · INFLECTIONS ${c.fit.inflections}`);
            } catch (e) { ctx.setState('failed'); ctx.toast(ctx.say(e)); }
        };
        c.abort = () => ctx.endCmd('cancelled');
        c.cleanup = () => ctx.clearPreview();
        for (const btn of document.querySelectorAll('[data-cffair]')) btn.onclick = () => { if (ctx.current() === c) { c.fair = btn.dataset.cffair === 'on'; c.preview(); } };
        $('cf-tol').oninput = () => ctx.current() === c && c.preview();
        $('cf-load').onclick = () => ctx.current() === c && $('cf-scan').click();
        $('cf-scan').onchange = async e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file || ctx.current() !== c) return;
            try {
                c.scan = { name: file.name, points: scanPoints(new Uint8Array(await file.arrayBuffer()), file.name) };
                c.preview();
            } catch (err) { ctx.toast(ctx.say(err)); }
        };
        c.preview();
    }
    /**
     * Patch Layout: cuts proposed along the selected face's feature lines until every patch fits one
     * Class-A patch (layoutPlanner.js); the cuts are editable as percentages. Enter keeps the
     * patches as one sheet and measures the seams between them.
     */
    function startPatchLayout(faces) {
        if (faces.length !== 1) return ctx.toast('SELECT ONE FACE TO LAY OUT');
        const target = { body: faces[0].body, face: faces[0].n };
        const c = { id: 'patch-layout', cuts: null, made: null, sent: 0, shown: 0 };
        ctx.begin(c);
        ctx.setState('none');
        const pct = list => list.map(f => +(f * 100).toFixed(1)).join(', ');
        const parse = text => text.split(/[,\s]+/).filter(Boolean).map(Number).filter(v => v > 0 && v < 100).map(v => v / 100);
        c.preview = () => {
            $('pl-hint').textContent = c.cuts ? 'FITTING YOUR CUTS…' : 'PROPOSING CUTS ALONG THE FEATURE LINES…';
            ctx.livePreview(c, async () => {
                const r = await planFaceLayout(ctx.backend, target, { tolerance: +$('pl-tol').value || 0.05, ...(c.cuts ? { cuts: c.cuts } : {}) });
                if (ctx.current() !== c) return null;
                c.made = r;
                if (!c.cuts) { $('pl-s').value = pct(r.fractions[0]); $('pl-t').value = pct(r.fractions[1]); }
                const worst = Math.max(...r.patches.map(p => p.deviation));
                $('pl-result').textContent = r.patches.map((p, i) => `${i + 1}: ${p.deviation.toFixed(3)} mm${p.inflections ? ` · ${p.inflections} INFL` : ''}`).join(' · ');
                $('pl-hint').textContent = `${r.patches.length} PATCH${r.patches.length > 1 ? 'ES' : ''} · WORST ${worst.toFixed(4)} mm ${r.plan.ok ? '✓' : '✗ (ADD A CUT OR RAISE THE TOLERANCE)'} · ENTER KEEPS THEM`;
                const [first, ...more] = r.data;
                return ctx.backend.previewSplineSheet({ data: first, more });
            }, sheet => ctx.showPreviewBody(sheet), 'pl-hint');
        };
        c.finish = async () => {
            if (!c.made) return ctx.toast($('pl-hint').textContent);
            try {
                const [first, ...more] = c.made.data;
                const { ids: [id], scene } = await ctx.backend.commitSplineSheet({ data: first, more });
                ctx.endCmd('committed');
                ctx.record(`PATCH LAYOUT ${c.made.patches.length} PATCHES`, id, `WORST ${Math.max(...c.made.patches.map(p => p.deviation)).toFixed(4)} mm`);
                await ctx.showScene(scene);
                // The seams between the patches: the body's edges two of its faces share.
                const seams = [];
                const edges = scene.find(b => b.id === id)?.edges ?? [];
                for (let n = 0; n < edges.length; n++) {
                    try { seams.push(await checkSeam(ctx.backend, { body: id, edge: n }, { g3: false })); } catch { /* a free edge */ }
                }
                const worstAngle = seams.reduce((w, r) => Math.max(w, r.worst.angle), 0), worstGap = seams.reduce((w, r) => Math.max(w, r.worst.gap), 0);
                lastLayout = { body: id, patches: c.made.patches.map(p => ({ deviation: p.deviation, inflections: p.inflections })), seams: seams.map(r => r.worst) };
                ctx.setHud(`PATCH LAYOUT · ${c.made.patches.length} PATCHES · ${seams.length} SEAMS · WORST GAP ${worstGap.toFixed(4)} mm · WORST ANGLE ${worstAngle.toFixed(3)}°`);
            } catch (e) { ctx.setState('failed'); ctx.toast(ctx.say(e)); }
        };
        c.abort = () => ctx.endCmd('cancelled');
        c.cleanup = () => ctx.clearPreview();
        const edited = () => { if (ctx.current() !== c) return; c.cuts = [parse($('pl-s').value), parse($('pl-t').value)]; c.preview(); };
        $('pl-s').onchange = edited;
        $('pl-t').onchange = edited;
        $('pl-tol').onchange = () => ctx.current() === c && c.preview();
        $('pl-auto').onclick = () => { if (ctx.current() === c) { c.cuts = null; c.preview(); } };
        $('pl-s').value = '';
        $('pl-t').value = '';
        c.preview();
    }
    /**
     * The surfacing agent (labsAgent.js): Claude works through a request with the LABS tools on this
     * model, with the user's own key. Every change is an undo step of its session: KEEP leaves them,
     * DISCARD (or Escape) undoes all of them.
     */
    /** A tool's result in one short line for the transcript (the model gets the whole JSON). */
    const brief = r => {
        if (typeof r === 'string') return r;
        if (r?.error) return `ERROR · ${r.error}`;
        const seam = x => `${x.level} · GAP ${x.gap_mm} mm · ${x.angle_deg}° · G2 ${x.g2_pct ?? '—'}% · G3 ${x.g3_pct ?? '—'}%`;
        if (r?.bodies) return `${r.bodies.length} BOD${r.bodies.length === 1 ? 'Y' : 'IES'}`;
        if (r?.level) return seam(r);
        if (r?.seams) return `BODY ${r.body} · ${r.seams.map(seam).join(' | ')}`;
        if (r?.after) return `MOVED ${r.moved_points} POINTS · BEFORE ${seam(r.before)} → AFTER ${seam(r.after)}`;
        if (r?.degree) return `BODY ${r.body} · DEGREE ${r.degree} · ${r.deviation_mm} mm · INFLECTIONS ${r.inflections_before ?? '—'} → ${r.inflections_after}`;
        if (r?.patches) return `BODY ${r.body} · ${r.patches.length} PATCHES · WORST ${Math.max(...r.patches.map(x => x.deviation_mm))} mm`;
        const t = JSON.stringify(r);
        return t.length > 160 ? `${t.slice(0, 160)}…` : t;
    };
    /** Tool names as the user knows the commands. */
    const TOOL_LABEL = { describe_model: 'LOOKING AT THE MODEL', seam_check: 'SEAM CHECK', seam_solve: 'SEAM SOLVER', g3_blend: 'G3 BLEND', class_a_fit: 'CLASS-A FIT', patch_layout: 'PATCH LAYOUT', undo_last: 'UNDOING ITS LAST STEP', capture_view: 'LOOKING AT THE VIEW' };
    const TARGET_CHIPS = [['g0', 'GAP'], ['g1', 'ANGLE'], ['g2', 'G2'], ['g3', 'G3'], ['highlight', 'HIGHLIGHT']];
    /** Seam results inside a tool result, with the edges they belong to (for the viewport and the summary). */
    function seamsOf(name, args, r) {
        if (!r || r.error) return [];
        if (name === 'seam_check' && r.level) return [{ label: `B${args.body} E${args.edge}`, edges: [[args.body, args.edge], ...(args.other_body !== undefined ? [[args.other_body, args.other_edge]] : [])], after: r }];
        if (name === 'seam_solve' && r.after) return [{ label: `B${args.target_body} E${args.target_edge}`, edges: [[args.target_body, args.target_edge], [args.reference_body, args.reference_edge]], before: r.before, after: r.after }];
        if (name === 'g3_blend' && r.seams) return r.seams.map((x, k) => { const e = k ? [args.b_body, args.b_edge] : [args.a_body, args.a_edge]; return { label: `${k ? 'END B' : 'END A'} B${e[0]} E${e[1]}`, edges: [e], after: x }; });
        return [];
    }
    /** The seams' edges lit on the model: green when every target is met, orange G2/G3 misses, red gap or angle. */
    function lightSeams(seams) {
        ctx.clearPreview();
        for (const sm of seams) {
            const ok = sm.after.ok ?? {}, colour = ok.g0 && ok.g1 ? (ok.g2 && ok.g3 !== false ? COLOURS.ok : COLOURS.soft) : COLOURS.bad;
            for (const [body, n] of sm.edges) {
                const e = ctx.bodyOf(body)?.edges[n];
                if (!e || e.length < 6) continue;
                // Dots along the edge, as Seam Check draws its samples: they read at any line width.
                const pts = [];
                const step = Math.max(3, Math.floor(e.length / 3 / 80) * 3);
                for (let i = 0; i < e.length; i += step) pts.push(e[i], e[i + 1], e[i + 2]);
                const g = new THREE.BufferGeometry();
                g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
                const dots = new THREE.Points(g, new THREE.PointsMaterial({ color: colour, size: 6, sizeAttenuation: false, depthTest: false }));
                dots.renderOrder = 12;
                ctx.previewGroup.add(dots);
            }
        }
    }
    /** The status strip over the viewport: the step it is on, a bar, and the last seam's targets. */
    function strip({ now = '', progress = 0, busy = false, seam = null } = {}) {
        const el = $('ag-strip');
        if (!el) return;
        if (now === null) { el.hidden = true; return; }
        el.hidden = false;
        el.toggleAttribute('data-busy', busy);
        const chips = TARGET_CHIPS.map(([k, l]) => `<span class="ag-chip" data-ok="${seam ? String(seam.ok?.[k] ?? 'none') : 'none'}">${l}</span>`).join('');
        el.innerHTML = `<div class="row"><span>AGENT</span><span class="now"></span>${chips}</div><div class="bar"><i style="width:${Math.round(progress * 100)}%"></i></div>`;
        el.querySelector('.now').textContent = now;
    }
    /** The card at the end: each seam before and after, against every target, and one verdict. */
    function summary(seams, fits) {
        const el = $('ag-sum');
        const last = new Map();
        for (const sm of seams) { const was = last.get(sm.label); last.set(sm.label, { ...sm, before: sm.before ?? was?.before ?? was?.after ?? null }); }
        const rows = [...last.values()];
        if (!rows.length && !fits.length) { el.hidden = true; return; }
        const cell = (v, ok, unit) => `<td data-ok="${ok}">${v ?? '—'}${v === null || v === undefined ? '' : unit}</td>`;
        const all = rows.every(r => Object.values(r.after.ok ?? {}).every(Boolean)) && fits.every(f => f.ok);
        el.hidden = false;
        el.innerHTML = `<div class="verdict" data-ok="${all}">${all ? 'EVERY TARGET MET' : 'SOME TARGETS MISSED'}</div>
          ${rows.length ? `<table><tr><th>SEAM</th><th>GAP mm</th><th>ANGLE °</th><th>G2 %</th><th>G3 %</th><th>BEFORE</th></tr>${rows.map(r => `<tr><td></td>${cell(r.after.gap_mm, r.after.ok?.g0, '')}${cell(r.after.angle_deg, r.after.ok?.g1, '')}${cell(r.after.g2_pct, r.after.ok?.g2, '')}${cell(r.after.g3_pct, r.after.ok?.g3, '')}<td>${r.before ? `${r.before.level} ${r.before.gap_mm}/${r.before.angle_deg}°` : 'NEW'}</td></tr>`).join('')}</table>` : ''}
          ${fits.map(f => `<div data-ok="${f.ok}">${f.text}</div>`).join('')}`;
        el.querySelectorAll('tr td:first-child').forEach((td, i) => { td.textContent = rows[i].label; });
    }
    async function startAgent() {
        const c = { id: 'labs-agent', running: false, stop: false, session: null, seams: [], fits: [], calls: 0 };
        ctx.begin(c);
        ctx.setState('none');
        const log = (kind, text) => {
            const li = document.createElement('li');
            li.dataset.kind = kind;
            li.textContent = text;
            $('ag-log').append(li);
            li.scrollIntoView?.({ block: 'nearest' });
        };
        const steps = () => {
            const n = c.session?.steps ?? 0;
            $('ag-steps').textContent = `${n} CHANGE${n === 1 ? '' : 'S'}${n ? ' · ' + c.session.log.join(' · ').toUpperCase() : ''}`;
        };
        const buttons = () => {
            $('ag-run').disabled = c.running;
            $('ag-stop').disabled = !c.running;
            $('ag-keep').disabled = $('ag-discard').disabled = c.running;
        };
        const keyRow = async () => {
            const has = await ctx.ai.hasKey();
            $('ag-keyrow').hidden = has;
            $('ag-keynote').textContent = ctx.ai.keyNote();
            return has;
        };
        c.session = labsSession(ctx.backend, {
            scene: ctx.scene(),
            onScene: list => ctx.showScene(list),
            onCommit: (what, id) => { ctx.record(`AGENT · ${what.toUpperCase().replace(/_/g, ' ')}`, id ?? undefined); steps(); },
            onUndo: () => { ctx.dropStep(); steps(); },
        });
        c.run = async () => {
            const prompt = $('ag-prompt').value.trim();
            if (c.running || !prompt) return;
            let done;
            c.finished = new Promise(r => { done = r; });
            if (!(await keyRow())) { $('ag-hint').textContent = 'ADD YOUR API KEY FIRST'; return $('ag-key').focus(); }
            c.running = true; c.stop = false; buttons();
            ctx.setState('updating');
            $('ag-hint').textContent = 'WORKING…';
            log('you', prompt);
            c.seams = []; c.fits = []; c.calls = 0;
            $('ag-sum').hidden = true;
            strip({ now: 'THINKING…', busy: true, progress: 0.05 });
            let lastSeam = null, pending = null;
            try {
                const send = await ctx.ai.sender();
                const stoppable = body => { if (c.stop) throw new Error('stopped'); return send(body); };
                c.session.scene = ctx.scene();
                const r = await runAgent({
                    send: stoppable, session: c.session, prompt, capture: ctx.capture,
                    onEvent: ev => {
                        if (ctx.current() !== c) return;
                        if (ev.kind === 'tool') {
                            log('tool', `${ev.name.toUpperCase().replace(/_/g, ' ')} ${JSON.stringify(ev.args ?? {})}`);
                            pending = ev;
                            c.calls++;
                            strip({ now: `STEP ${c.calls} · ${TOOL_LABEL[ev.name] ?? ev.name.toUpperCase()}…`, busy: true, progress: Math.min(0.95, 0.1 + c.calls / 10), seam: lastSeam });
                        } else if (ev.kind === 'result') {
                            log('result', brief(ev.result));
                            const found = seamsOf(ev.name, pending?.args ?? {}, ev.result);
                            if (found.length) { c.seams.push(...found); lastSeam = found[found.length - 1].after; lightSeams(found); }
                            if (ev.name === 'class_a_fit' && ev.result?.degree) c.fits.push({ ok: ev.result.deviation_mm <= FIT_TOLERANCE, text: `CLASS-A FIT · BODY ${ev.result.body} · DEGREE ${ev.result.degree} · ${ev.result.deviation_mm} mm · INFLECTIONS ${ev.result.inflections_before ?? '—'} → ${ev.result.inflections_after}` });
                            if (ev.name === 'patch_layout' && ev.result?.patches) c.fits.push({ ok: !!ev.result.ok, text: `PATCH LAYOUT · BODY ${ev.result.body} · ${ev.result.patches.length} PATCHES · WORST ${Math.max(...ev.result.patches.map(x => x.deviation_mm))} mm` });
                            if ((ev.name === 'class_a_fit' || ev.name === 'patch_layout') && ev.result?.body !== undefined) {
                                const edges = ctx.bodyOf(ev.result.body)?.edges ?? [];
                                lightSeams([{ edges: edges.map((_, n) => [ev.result.body, n]), after: { ok: { g0: c.fits.at(-1)?.ok, g1: c.fits.at(-1)?.ok, g2: true } } }]);
                            }
                            if (ev.name === 'undo_last') { c.seams.pop(); ctx.clearPreview(); }
                            strip({ now: `STEP ${c.calls} · ${brief(ev.result)}`, busy: true, progress: Math.min(0.95, 0.1 + c.calls / 10), seam: lastSeam });
                        }
                        else if (ev.kind === 'text' || ev.kind === 'error') log(ev.kind, ev.text ?? ev.error);
                    },
                });
                $('ag-hint').textContent = `DONE IN ${r.turns} TURN${r.turns === 1 ? '' : 'S'} · ENTER KEEPS, ESC DISCARDS`;
                summary(c.seams, c.fits);
                strip({ now: `DONE · ${c.session.steps} CHANGE${c.session.steps === 1 ? '' : 'S'} · ${c.calls} STEPS · ENTER KEEPS, ESC DISCARDS`, progress: 1, seam: lastSeam });
                ctx.setState('updated');
            } catch (e) {
                if (e?.status === 401) { await ctx.ai.forgetKey(); await keyRow(); $('ag-hint').textContent = 'THAT KEY WAS NOT ACCEPTED'; }
                else $('ag-hint').textContent = e?.message === 'stopped' ? 'STOPPED · ENTER KEEPS, ESC DISCARDS' : ctx.say(e);
                ctx.setState(e?.message === 'stopped' ? 'updated' : 'failed');
                if (e?.message !== 'stopped') log('error', $('ag-hint').textContent);
                summary(c.seams, c.fits);
                strip({ now: $('ag-hint').textContent, progress: 1, seam: lastSeam });
            } finally { c.running = false; done(); if (ctx.current() === c) { buttons(); steps(); } }
        };
        c.finish = () => {
            if (c.running) return ctx.toast('THE AGENT IS STILL WORKING; STOP IT FIRST');
            c.session.keep();
            ctx.endCmd(null);
        };
        c.abort = async () => {
            c.stop = true;
            // A step in flight goes in first, so the rollback takes it back too.
            if (c.running) await c.finished;
            const undo = c.session.steps;
            await c.session.rollback();
            ctx.endCmd(null);
            if (undo) ctx.toast(`DISCARDED ${undo} AGENT CHANGE${undo === 1 ? '' : 'S'}`);
        };
        c.cleanup = () => { ctx.clearPreview(); strip({ now: null }); };
        $('ag-log').innerHTML = '';
        $('ag-sum').hidden = true;
        $('ag-run').onclick = () => ctx.current() === c && c.run();
        $('ag-stop').onclick = () => { if (ctx.current() === c) { c.stop = true; $('ag-hint').textContent = 'STOPPING AFTER THIS STEP…'; } };
        $('ag-keep').onclick = () => ctx.current() === c && c.finish();
        $('ag-discard').onclick = () => ctx.current() === c && c.abort();
        $('ag-prompt').onkeydown = e => {
            e.stopPropagation();
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); c.run(); }
            else if (e.key === 'Escape') { e.preventDefault(); $('ag-prompt').blur(); }
        };
        const save = async () => {
            const k = $('ag-key').value.trim();
            if (!k) return;
            await ctx.ai.saveKey(k);
            $('ag-key').value = '';
            await keyRow();
            $('ag-hint').textContent = 'KEY SAVED · SAY WHAT TO DO';
            $('ag-prompt').focus();
        };
        $('ag-savekey').onclick = () => ctx.current() === c && save();
        $('ag-key').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); save(); } };
        buttons(); steps();
        await keyRow();
        $('ag-prompt').focus();
    }
    let lastSolve = null, lastBlend = null, lastFit = null, lastLayout = null;

    return {
        has: id => id in LABS_NAMES,
        /** The last Seam Solver result's Seam Check, for the agent. */
        lastSolve: () => lastSolve,
        /** The last G3 Blend's two Seam Checks, for the agent. */
        lastBlend: () => lastBlend,
        /** The last Class-A Fit kept, for the agent. */
        lastFit: () => lastFit,
        /** The last Patch Layout kept: patches and the seams between them, for the agent. */
        lastLayout: () => lastLayout,
        /** Start command `id` on `edges` (the edges selected when it was asked for). */
        start(id, edges = ctx.sel.list('edge'), faces = ctx.sel.list('face')) {
            if (id === 'seam-check') {
                if (!ctx.backend.edgeFaces || !ctx.backend.edgeCurvature) return ctx.toast('SEAM CHECK IS NOT IN THIS BUILD YET');
                return startSeamCheck(edges);
            }
            if (id === 'seam-solver') {
                if (!ctx.backend.edgeFaces || !ctx.backend.previewMoveFacePoles) return ctx.toast('SEAM SOLVER IS NOT IN THIS BUILD YET');
                return startSeamSolver(edges);
            }
            if (id === 'g3-blend') {
                if (!ctx.backend.edgeFaces || !ctx.backend.previewSplineSheet || !ctx.backend.undo) return ctx.toast('G3 BLEND IS NOT IN THIS BUILD YET');
                return startG3Blend(edges);
            }
            if (id === 'surface-check') {
                if (!ctx.backend.faceUvn) return ctx.toast('SURFACE CHECK IS NOT IN THIS BUILD YET');
                return startSurfaceCheck(faces);
            }
            if (id === 'heal-slivers') {
                if (!ctx.backend.commitRemoveFaces) return ctx.toast('HEAL SLIVERS IS NOT IN THIS BUILD YET');
                return startHealSlivers(faces);
            }
            if (id === 'quality-gate') return startQualityGate(faces);
            if (id === 'rib' || id === 'boss') {
                if (!ctx.backend.previewPartFeature) return ctx.toast(`${LABS_NAMES[id]} IS NOT IN THIS BUILD YET`);
                return startPartFeature(id);
            }
            if (id === 'class-a-fit') {
                if (!ctx.backend.faceUvn || !ctx.backend.previewSplineSheet) return ctx.toast('CLASS-A FIT IS NOT IN THIS BUILD YET');
                return startClassAFit(faces);
            }
            if (id === 'patch-layout') {
                if (!ctx.backend.faceUvn || !ctx.backend.previewSplineSheet) return ctx.toast('PATCH LAYOUT IS NOT IN THIS BUILD YET');
                return startPatchLayout(faces);
            }
            if (id === 'labs-agent') {
                if (!ctx.ai || !ctx.backend.undo) return ctx.toast('THE AGENT IS NOT IN THIS BUILD YET');
                return startAgent();
            }
        },
        /** Seam numbers for the agent and MCP tools (no viewport). */
        measureEdges,
    };
}
