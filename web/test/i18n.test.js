import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGES, TERM_COUNT, table, translate } from '../src/app/i18n.js';

test("Plasticity's languages, each with every term", () => {
    assert.deepEqual(LANGUAGES, ['en', 'de', 'es', 'it', 'ja', 'ru', 'zh', 'zh-tw']);
    assert.equal(table('en'), null);
    for (const lang of LANGUAGES.slice(1)) {
        const t = table(lang);
        assert.equal(t.size, TERM_COUNT, lang);
        for (const [en, v] of t) assert.ok(typeof v === 'string' && v.length, `${lang} ${en}`);
    }
});

test('whole terms and parts between dots are translated; the rest stays', () => {
    assert.equal(translate('UNDO', 'de'), 'RÜCKGÄNGIG');
    assert.equal(translate(' CURVES ', 'ja'), ' カーブ ');
    assert.equal(translate('SELECT · F SEARCH', 'es'), 'SELECCIONAR · F BUSCAR');
    assert.equal(translate('B-01 · CURVES', 'zh'), 'B-01 · 曲线');
    assert.equal(translate('12 CURVES · 54.5 WIDE', 'de'), null);
    assert.equal(translate('▾ SOLIDS', 'it'), '▾ SOLIDI');
    assert.equal(translate('UNDO', 'en'), null);
    assert.equal(translate('', 'de'), null);
});

test('the Soft theme shows capitals in sentence case, keeping acronyms, codes and names', async () => {
    const { sentenceCase } = await import('../src/app/i18n.js');
    assert.equal(sentenceCase('FIELD OF VIEW'), 'Field of view');
    assert.equal(sentenceCase('▾ SOLIDS'), '▾ Solids');
    assert.equal(sentenceCase('KERNEL: OPENCASCADE · WASM'), 'Kernel: OpenCascade · WASM');
    assert.equal(sentenceCase('4 EDGES ON B-01'), '4 edges on B-01');
    assert.equal(sentenceCase('PREVIEW 203 MS'), 'Preview 203 ms');
    assert.equal(sentenceCase('SPAN U'), 'Span U');
    assert.equal(sentenceCase('Already mixed'), 'Already mixed');
    assert.equal(sentenceCase('G2'), 'G2');
    assert.equal(sentenceCase('UNTITLED.W3D'), 'Untitled.w3d');
    assert.equal(sentenceCase('CTRL CLICK', true), 'Ctrl Click');
});
