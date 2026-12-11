import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { steProblems } from '../src/app/ste.js';

// The app-wide writing rules (docs/ui-language.md, docs/ui-text-ste.md): every tooltip, label,
// placeholder and message in the shared UI passes the check. A string that holds a nested
// template (`${a ? `b` : `c`}`) is cut short by the search and is not checked.
test('the text of the shared UI follows the writing rules', () => {
    const dir = new URL('../src/app/', import.meta.url);
    const bad = [];
    let count = 0;
    for (const f of readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'ste.js')) {
        const src = readFileSync(new URL(f, dir), 'utf8'), found = [];
        for (const m of src.matchAll(/(?:title|aria-label|placeholder)="([^"]*)"/g)) found.push(m[1]);
        for (const m of src.matchAll(/(?:toast\(|textContent = |title = )[`']([^`']*)[`']/g)) found.push(m[1]);
        for (const t of found) {
            if ((t.match(/\$\{/g) ?? []).length !== (t.match(/\}/g) ?? []).length) continue;
            count++;
            const p = steProblems(t);
            if (p.length) bad.push([f, t, p]);
        }
    }
    assert.ok(count > 1200, `only ${count} strings found`);
    assert.deepEqual(bad, []);
});
