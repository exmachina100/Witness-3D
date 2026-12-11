import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wheelSpeed, defaultPrefs, readPrefs, setPref, changedPrefs, controlSettings, viewColors, withTheme, PREF_FIELDS } from '../src/app/prefs.js';

test('defaults cover every field', () => {
    const d = defaultPrefs();
    for (const [s, fs] of Object.entries(PREF_FIELDS)) for (const f of fs) assert.equal(d[s][f.key], f.value);
    assert.equal(d.navigation.zoomToCursor, true);
    assert.equal(d.network.bridgePort, 8981);
});

test('a stored copy is read safely over the defaults', () => {
    const p = readPrefs({ navigation: { invertZoom: true, zoomSpeed: 99, panSpeed: 'x' }, appearance: { accent: '#00FF00', grid: 'red' }, network: { bridgePort: '5000.4' }, junk: 1 });
    assert.equal(p.navigation.invertZoom, true);
    assert.equal(p.navigation.zoomSpeed, 5);
    assert.equal(p.navigation.panSpeed, 1);
    assert.equal(p.appearance.accent, '#00ff00');
    assert.equal(p.appearance.grid, '#25252a');
    assert.equal(p.network.bridgePort, 5000);
    assert.deepEqual(readPrefs(null), defaultPrefs());
    assert.deepEqual(readPrefs('nope'), defaultPrefs());
});

test('only changed settings are stored', () => {
    let p = setPref(defaultPrefs(), 'appearance', 'pointSize', 8);
    p = setPref(p, 'navigation', 'invertZoom', true);
    p = setPref(p, 'nope', 'x', 1);
    assert.deepEqual(changedPrefs(p), { appearance: { pointSize: 8 }, navigation: { invertZoom: true } });
    assert.deepEqual(readPrefs(changedPrefs(p)), p);
});

test('inverted zoom is a negative zoom speed; colours are numbers', () => {
    const c = controlSettings({ zoomToCursor: false, invertZoom: true, zoomSpeed: 2, rotateSpeed: 1, panSpeed: 1 });
    assert.equal(c.zoomSpeed, -2);
    assert.equal(c.zoomToCursor, false);
    // The wheel turns by its own switch, whatever the drag does.
    assert.equal(wheelSpeed({ zoomSpeed: 2, invertZoom: true, invertWheel: false }), 2);
    assert.equal(wheelSpeed({ zoomSpeed: 2, invertZoom: false, invertWheel: true }), -2);
    assert.deepEqual(viewColors(defaultPrefs().appearance), { accent: 0xff5c1f, ground: 0x1d1d21, grid: 0x25252a, gridMajor: 0x303036 });
});

test('picking a theme takes its colours', () => {
    const c = withTheme(defaultPrefs(), 'classic');
    assert.equal(c.appearance.theme, 'classic');
    assert.deepEqual(viewColors(c.appearance), { accent: 0xff4d00, ground: 0x0f0f11, grid: 0x19191c, gridMajor: 0x232327 });
    assert.equal(c.appearance.edge, '#efebe0');
    const s = withTheme(c, 'soft');
    assert.deepEqual(s.appearance, defaultPrefs().appearance);
    assert.equal(withTheme(c, 'neon').appearance.theme, 'soft');
});

test('text settings keep a trimmed string and refuse anything else', () => {
    const f = PREF_FIELDS.mcp.find(x => x.key === 'server');
    assert.equal(f.type, 'text');
    assert.equal(setPref(defaultPrefs(), 'mcp', 'server', '  /a/b/server.mjs ').mcp.server, '/a/b/server.mjs');
    assert.equal(setPref(defaultPrefs(), 'mcp', 'server', 42).mcp.server, '');
    assert.equal(readPrefs({ mcp: { enabled: true, port: 99999 } }).mcp.port, 65535);
});

test('the Technical theme flips light and dark, and goes on the page as Soft with a tone', async () => {
    const { toggledTheme, themeAttrs, withTheme, THEME_COLORS } = await import('../src/app/prefs.js');
    assert.equal(toggledTheme('tech-light'), 'tech-dark');
    assert.equal(toggledTheme('tech-dark'), 'tech-light');
    assert.equal(toggledTheme('soft'), 'tech-light');
    assert.deepEqual(themeAttrs('tech-light'), { theme: 'soft', tone: 'light' });
    assert.deepEqual(themeAttrs('tech-dark'), { theme: 'soft', tone: 'dark' });
    assert.deepEqual(themeAttrs('classic'), { theme: 'classic', tone: '' });
    const p = withTheme(defaultPrefs(), 'tech-light');
    assert.equal(p.appearance.background, THEME_COLORS['tech-light'].background);
    assert.equal(p.appearance.edge, '#1c1c1a');
});

test('the layout is Classic unless Focus is chosen, and the switch flips between the two', async () => {
    const { toggledLayout } = await import('../src/app/prefs.js');
    assert.equal(defaultPrefs().appearance.layout, 'classic');
    assert.equal(readPrefs({ appearance: { layout: 'focus' } }).appearance.layout, 'focus');
    assert.equal(readPrefs({ appearance: { layout: 'sideways' } }).appearance.layout, 'classic');
    assert.deepEqual(changedPrefs(setPref(defaultPrefs(), 'appearance', 'layout', 'focus')), { appearance: { layout: 'focus' } });
    assert.equal(toggledLayout('classic'), 'focus');
    assert.equal(toggledLayout('focus'), 'classic');
});
