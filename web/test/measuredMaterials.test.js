import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATERIAL_LIBRARY, MATERIAL_CATEGORIES, checkMaterial, newMaterial } from '../src/app/shading.js';
import { MEASURED, MEASURED_SOURCE } from '../src/app/materials/measured.js';
import { densityOf, densityRange, linearToHex, measuredOf, measuredParams } from '../src/app/materials/measuredValues.js';

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

test('the measured data is the CC0 Physically Based database, trimmed to CAD materials', () => {
    assert.equal(MEASURED_SOURCE.license, 'CC0 1.0');
    assert.ok(MEASURED.length >= 60);
    assert.equal(new Set(MEASURED.map(m => m.name)).size, MEASURED.length);
    for (const m of MEASURED) {
        assert.ok(!['Liquid', 'Human', 'Organic'].includes(m.category), m.name);
        assert.equal(m.color.length, 3, m.name);
        assert.ok(m.references.length > 0, `${m.name} has a reference`);
    }
});

test('linear colour to sRGB, density in g/cm³', () => {
    assert.equal(linearToHex([0, 1, 0.18]), '#00ff76');
    assert.equal(linearToHex([0.916, 0.923, 0.924]), '#f5f6f6');
    assert.equal(densityOf([2700]), 2.7);
    assert.equal(densityOf([855, 946, 900]), 0.9);
    assert.equal(densityOf([1210, 1430]), 1.32);
    assert.deepEqual(densityRange([855, 946, 900]), [0.855, 0.946]);
    assert.throws(() => measuredParams('Unobtainium'));
    // Metals have no dielectric IOR.
    assert.equal(measuredParams('Gold').ior, undefined);
});

test('every measured preset matches the database for the keys it takes', () => {
    const presets = MATERIAL_LIBRARY.filter(p => p.measured);
    assert.ok(presets.length >= 50);
    for (const p of presets) {
        const m = measuredOf(p.measured);
        assert.ok(m, `${p.name}: ${p.measured} is in the data`);
        const [lo, hi] = densityRange(m.density) ?? [0, Infinity];
        if (m.density) assert.ok(p.density >= lo && p.density <= hi, `${p.name} density ${p.density} within ${lo}-${hi}`);
        if (p.metalness === 1 && p.color !== '#ffffff' && m.metalness === 1 && !/ANODISED (SILVER|GOLD)|SPACE GREY/.test(p.name)) {
            const got = hex(p.color), want = hex(linearToHex(m.color));
            for (let i = 0; i < 3; i++) assert.ok(Math.abs(got[i] - want[i]) <= 2, `${p.name} colour ${p.color} vs ${linearToHex(m.color)}`);
        }
        if (m.metalness < 1 && m.ior != null && p.ior !== undefined) assert.ok(Math.abs(p.ior - m.ior) < 0.005, `${p.name} IOR`);
        assert.deepEqual(checkMaterial(newMaterial(1, { ...p })), [], p.name);
    }
});

test('the metals are as bright as measured, not the old dark estimates', () => {
    const by = n => MATERIAL_LIBRARY.find(p => p.name === n);
    assert.equal(by('ALUMINIUM').color, '#f5f6f6');
    assert.equal(by('GOLD').color, '#ffe496');
    assert.equal(by('COPPER').color, '#f7cfbf');
    assert.equal(by('BRASS').density, 8.6);
    assert.equal(by('CLEAR POLYCARBONATE').ior, 1.5848);
    // Finish stays the preset's own: polished and satin aluminium share the measured colour.
    assert.equal(by('POLISHED ALUMINIUM').color, by('ALUMINIUM').color);
    assert.ok(by('POLISHED ALUMINIUM').roughness < by('ALUMINIUM').roughness);
    for (const c of ['PAPER', 'REFERENCE']) assert.ok(MATERIAL_CATEGORIES.includes(c));
    for (const p of MATERIAL_LIBRARY) assert.ok(MATERIAL_CATEGORIES.includes(p.category), p.name);
});
