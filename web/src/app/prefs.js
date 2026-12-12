// Preferences (Plasticity: P-Menu › Preferences, Ctrl+,), kept per browser or app. Plasticity's
// window has Navigation, Appearance and Network sections among others; these are the settings this
// app has. The pure part lives here so it can be tested: defaults, reading a stored copy safely and
// what the viewport needs from them.

import { LANGUAGES } from './i18n.js';

const HEX = /^#[0-9a-f]{6}$/i;

/** Every setting with its default, by section, in the order the window shows them. */
export const PREF_FIELDS = {
    navigation: [
        // Navigation Presets: the same mouse controls as other 3D programs (navPresets.js).
        { key: 'preset', label: 'NAVIGATION PRESET', type: 'choice', value: 'plasticity', options: ['plasticity', 'blender', 'maya', 'rhino', 'fusion', 'solidworks'] },
        { key: 'zoomToCursor', label: 'ZOOM TO CURSOR', type: 'bool', value: true },
        { key: 'rotateAroundCursor', label: 'ROTATE AROUND CURSOR', type: 'bool', value: true },
        { key: 'arcball', label: 'ARCBALL ROTATION', type: 'bool', value: false },
        { key: 'zoomVertical', label: 'ZOOM VERTICAL (CTRL + MIDDLE-DRAG)', type: 'bool', value: true },
        { key: 'invertZoom', label: 'INVERT ZOOM', type: 'bool', value: false },
        { key: 'invertWheel', label: 'INVERT WHEEL DIRECTION', type: 'bool', value: false },
        { key: 'zoomSpeed', label: 'ZOOM SPEED', type: 'number', value: 1, min: 0.1, max: 5 },
        { key: 'rotateSpeed', label: 'ROTATE SPEED', type: 'number', value: 1, min: 0.1, max: 5 },
        { key: 'panSpeed', label: 'PAN SPEED', type: 'number', value: 1, min: 0.1, max: 5 },
        // Plasticity's Camera page: "The default is 35 in perspective mode" (50 until 2025.2).
        { key: 'fov', label: 'CAMERA FIELD OF VIEW (°)', type: 'number', value: 35, min: 10, max: 120, step: 1 },
        // Plasticity's Camera Settings: "Squish: Controls optical distortion by compressing the camera view. The default value is 1.0."
        { key: 'squish', label: 'CAMERA SQUISH', type: 'number', value: 1, min: 0.25, max: 4, step: 0.05 },
    ],
    appearance: [
        // Plasticity's Language: the app's words laid over in that language (i18n.js).
        { key: 'language', label: 'LANGUAGE', type: 'choice', value: 'en', options: LANGUAGES },
        // The look (theme.css): Soft Graphite by default, the first Witness mockup look, or the
        // Technical pair (light and dark: warm grey ground, hairlines, small monospace labels; the
        // sun/moon button in the top bar flips between them). Picking one also takes its viewport and
        // accent colours (THEME_COLORS); they can still be changed after. Only the look changes.
        { key: 'theme', label: 'THEME', type: 'choice', value: 'soft', options: ['soft', 'classic', 'tech-light', 'tech-dark'] },
        // The window's layout: Classic (Plasticity's places: panels left and right, rail, command bar) or
        // Focus (the model in front: one floating top bar, the panels as drawers on demand; focus.css).
        // Only where controls sit changes; every command, key and option is the same in both.
        { key: 'layout', label: 'LAYOUT', type: 'choice', value: 'classic', options: ['classic', 'focus'] },
        // Plasticity's Appearance colour groups: Accent, Supporting (the active collection and connected points),
        // Neutral (menus and toolbars), Viewport (with preset swatches), Grid, edges, Measurement.
        { key: 'accent', label: 'ACCENT', type: 'color', value: '#ff5c1f' },
        { key: 'supporting', label: 'SUPPORTING (ACTIVE GROUP, CONNECTED POINTS)', type: 'color', value: '#2ec4b6' },
        { key: 'neutral', label: 'NEUTRAL (MENUS AND TOOLBARS)', type: 'color', value: '#141417' },
        { key: 'background', label: 'VIEWPORT BACKGROUND', type: 'color', value: '#1d1d21', presets: ['#1d1d21', '#0f0f11', '#1b1c20', '#2a2c31', '#3c3f45', '#5a5e66', '#c9c6bd', '#e8e7e2'] },
        { key: 'grid', label: 'GRID', type: 'color', value: '#25252a' },
        { key: 'gridMajor', label: 'GRID MAJOR LINES', type: 'color', value: '#303036' },
        { key: 'edge', label: 'REGULAR EDGE', type: 'color', value: '#d3d6dc' },
        { key: 'instanceEdge', label: 'INSTANCE EDGE', type: 'color', value: '#8d939e' },
        { key: 'measurement', label: 'MEASUREMENT', type: 'color', value: '#6cbf5f' },
        // Edge and curve thickness in pixels (drawn as smooth screen-space quads past 1; 1 is the
        // plain GL line). Defaults are Plasticity's (open-source 0.6: edges 1.4, curves 1.5).
        { key: 'edgeThickness', label: 'EDGE THICKNESS', type: 'number', value: 1.4, min: 1, max: 8, step: 0.1 },
        { key: 'curveThickness', label: 'CURVE THICKNESS', type: 'number', value: 1.5, min: 1, max: 8, step: 0.1 },
        // Point sizes in screen (CSS) pixels, round with a dark rim; hovered and picked ones a little larger.
        { key: 'pointSize', label: 'CONTROL POINT SIZE', type: 'number', value: 6, min: 2, max: 20 },
        { key: 'vertexSize', label: 'VERTEX SIZE', type: 'number', value: 6, min: 2, max: 20 },
        { key: 'cubeSize', label: 'VIEWPORT GIZMO SIZE', type: 'number', value: 1, min: 0.5, max: 2 },
        { key: 'uiScale', label: 'ZOOM FACTOR', type: 'number', value: 1, min: 0.5, max: 2 },
        // Plasticity's UI standard spacing (inferred: the manual names it only): how much room the
        // outliner rows, panel sections and option buttons leave round themselves, 1 as drawn.
        { key: 'spacing', label: 'UI STANDARD SPACING', type: 'number', value: 1, min: 0.5, max: 1.5, step: 0.25 },
        // Plasticity shows suggested commands only in the Shift+F window; the strip of them in the
        // top bar is ours, off unless asked for.
        { key: 'ctxStrip', label: 'SUGGESTED COMMANDS IN THE TOP BAR', type: 'bool', value: false },
        // Plasticity 2026.2: constraints shown all the time, or only on the highlighted (hovered or
        // selected) curve or sheet that holds them.
        { key: 'constraintDisplay', label: 'SHOW CONSTRAINTS', type: 'choice', value: 'always', options: ['always', 'highlighted'] },
    ],
    commands: [
        { key: 'autoInvoke', label: 'AUTO-INVOKE COMMANDS', type: 'bool', value: true },
        { key: 'autoExtrude', label: 'EXTRUDE', type: 'bool', value: true },
        { key: 'autoOffset', label: 'PUSH FACE', type: 'bool', value: true },
        { key: 'autoExtendSheet', label: 'EXTEND SHEET', type: 'bool', value: true },
        { key: 'autoFillet', label: 'FILLET', type: 'bool', value: true },
        // Off by default: in Plasticity as our user runs it, selecting a solid or curve shows no Move
        // handles until G is pressed (the manual lists Move as on; the user's Plasticity says off).
        { key: 'autoMove', label: 'MOVE', type: 'bool', value: false },
        // Ours, beyond Plasticity (no history there): results made with LIVE on follow their inputs.
        // Off by default so commands behave as Plasticity's; each command's LIVE chip starts from it.
        { key: 'liveLinks', label: 'LIVE LINKS (RESULTS FOLLOW THEIR INPUTS)', type: 'bool', value: false },
        // Ours, beyond Plasticity (its commands start from their defaults): a command's number fields
        // start with the values typed the last time, for this session. Off by default for parity.
        { key: 'lastValues', label: 'START WITH THE LAST VALUES', type: 'bool', value: false },
    ],
    // Plasticity's SpaceMouse section (its fields inferred: the manual names the section only).
    spaceMouse: [
        { key: 'enabled', label: 'USE A SPACEMOUSE', type: 'bool', value: true },
        { key: 'panSpeed', label: 'PAN AND ZOOM SPEED', type: 'number', value: 1, min: 0.1, max: 5 },
        { key: 'rotateSpeed', label: 'ROTATE SPEED', type: 'number', value: 1, min: 0.1, max: 5 },
        { key: 'invertPan', label: 'INVERT PAN', type: 'bool', value: false },
        { key: 'invertZoom', label: 'INVERT ZOOM', type: 'bool', value: false },
        { key: 'invertRotate', label: 'INVERT ROTATION', type: 'bool', value: false },
    ],
    // Plasticity's Grid and Units › Length, and the mass shown for the selection.
    units: [
        { key: 'length', label: 'LENGTH', type: 'choice', value: 'mm', options: ['mm', 'cm', 'm', 'in', 'ft'] },
        { key: 'mass', label: 'MASS', type: 'choice', value: 'g', options: ['g', 'kg', 'oz', 'lb'] },
        // Plasticity's Grid and Units: the snap step (typed, not only stepped) and how many steps
        // apart the major lines are drawn.
        { key: 'gridSize', label: 'SNAP TO GRID SIZE (MM)', type: 'number', value: 2.5, min: 0.001, max: 1000, step: 0.5 },
        // Plasticity's Grid size: how far the grid reaches across.
        { key: 'gridExtent', label: 'GRID SIZE (MM)', type: 'number', value: 400, min: 10, max: 100000, step: 10 },
        { key: 'lineEvery', label: 'LINE EVERY', type: 'number', value: 10, min: 1, max: 100, step: 1 },
    ],
    performance: [
        { key: 'renderQuality', label: 'GPU RENDERING QUALITY (PIXEL RATIO)', type: 'number', value: 2, min: 0.5, max: 2 },
        { key: 'facetQuality', label: 'CPU FACET QUALITY', type: 'number', value: 1, min: 0.25, max: 4 },
        { key: 'zoomFacets', label: 'FINER FACETS WHEN ZOOMED IN', type: 'bool', value: true },
        { key: 'aoShader', label: 'AMBIENT OCCLUSION IN SHADER MODE', type: 'bool', value: false },
        // Path traced is loaded and compiled while Rendered is still, so its first picture comes sooner.
        { key: 'prepareTraced', label: 'PREPARE PATH TRACED IN RENDERED', type: 'bool', value: true },
        // Rendered mode on WebGPU (a test): three.js's WebGPU renderer with screen-space bounce light. WebGL stays the default.
        { key: 'renderer', label: 'RENDERED WITH (WEBGPU IS A TEST)', type: 'choice', value: 'webgl', options: ['webgl', 'webgpu'] },
    ],
    // Plasticity's Backup: open documents are copied for emergencies and offered back after a crash.
    backup: [
        { key: 'enabled', label: 'BACK UP OPEN DOCUMENTS', type: 'bool', value: true, desktop: true },
        { key: 'minutes', label: 'EVERY (MINUTES)', type: 'number', value: 2, min: 1, max: 60, step: 1, desktop: true },
    ],
    network: [
        { key: 'bridge', label: 'BRIDGE ENABLE', type: 'bool', value: true, restart: true, desktop: true },
        { key: 'bridgePort', label: 'BRIDGE PORT', type: 'number', value: 8981, min: 1024, max: 65535, step: 1, restart: true, desktop: true },
    ],
    // AI: the model the Ask box (Ctrl+K) and the LABS agent use (aiProviders.js). Claude, any
    // OpenAI-compatible API, or a model on this computer. Keys are not preferences: see App.js.
    ai: [
        { key: 'provider', label: 'CONNECTION', type: 'choice', value: 'claude', options: ['claude', 'openai', 'local'] },
        { key: 'claudeModel', label: 'CLAUDE MODEL', type: 'text', value: 'claude-opus-5-5', max: 120 },
        { key: 'openaiUrl', label: 'OPENAI API URL', type: 'text', value: 'https://api.openai.com/v1', max: 300 },
        { key: 'openaiModel', label: 'OPENAI API MODEL', type: 'text', value: '', max: 120 },
        { key: 'localUrl', label: 'LOCAL MODEL URL', type: 'text', value: 'http://127.0.0.1:11434/v1', max: 300 },
        { key: 'localModel', label: 'LOCAL MODEL', type: 'text', value: '', max: 120 },
    ],
    // MCP: AI clients (Claude, GPT and others) work in the open document through the Witness 3D MCP
    // server on this computer (web/mcp/server.mjs, docs/mcp.md). Ours: Plasticity has no MCP.
    mcp: [
        { key: 'enabled', label: 'CONNECT TO THE MCP SERVER', type: 'bool', value: false },
        { key: 'port', label: 'PORT', type: 'number', value: 8982, min: 1024, max: 65535, step: 1 },
        { key: 'confirm', label: 'CHANGES FROM AI', type: 'choice', value: 'keep', options: ['keep', 'ask'] },
        { key: 'model', label: 'MODELLING TOOLS', type: 'bool', value: true },
        { key: 'labs', label: 'LABS SURFACING TOOLS', type: 'bool', value: true },
        { key: 'view', label: 'VIEW, SELECTION AND SCREENSHOTS', type: 'bool', value: true },
        { key: 'commands', label: 'COMMAND PALETTE', type: 'bool', value: true },
        { key: 'blueprint', label: 'BLUEPRINT TOOLS', type: 'bool', value: true },
        // Where web/mcp/server.mjs is on this computer, for the client config below (only text: no key).
        { key: 'server', label: 'SERVER SCRIPT PATH', type: 'text', value: '', placeholder: '/path/to/Witness-3D/web/mcp/server.mjs' },
    ],
};

/** Each theme's own colours, taken when the theme is picked (Preferences › Appearance › Theme). */
export const THEME_COLORS = {
    // Soft: neutral greys with no warm cast (the classic bone #efebe0 reads yellow on grey faces).
    soft: { accent: '#ff5c1f', neutral: '#141417', background: '#1d1d21', grid: '#25252a', gridMajor: '#303036', edge: '#d3d6dc', instanceEdge: '#8d939e' },
    // Technical: warm grey light ground with dark hairline edges, and its dark twin.
    'tech-light': { accent: '#ff5a1f', neutral: '#f3f2ee', background: '#e8e7e2', grid: '#dddcd5', gridMajor: '#cfcdc5', edge: '#1c1c1a', instanceEdge: '#76746d' },
    'tech-dark': { accent: '#ff5a1f', neutral: '#171716', background: '#1a1a19', grid: '#232321', gridMajor: '#2e2e2b', edge: '#e4e2da', instanceEdge: '#8c8a83' },
    classic: { accent: '#ff4d00', neutral: '#141416', background: '#0f0f11', grid: '#19191c', gridMajor: '#232327', edge: '#efebe0', instanceEdge: '#b4b0a6' },
};

/** The Technical theme's light/dark twin of `theme` (the top bar's sun/moon button); from any other theme, light. */
export const toggledTheme = theme => (theme === 'tech-light' ? 'tech-dark' : 'tech-light');

/** How a theme is put on the page: its base rules (data-theme) and its tone (data-tone, Technical only). */
export function themeAttrs(theme) {
    if (theme === 'tech-light') return { theme: 'soft', tone: 'light' };
    if (theme === 'tech-dark') return { theme: 'soft', tone: 'dark' };
    return { theme, tone: '' };
}

/** The other layout (the layout switch in the top bar, and the palette's Toggle Focus layout). */
export const toggledLayout = layout => (layout === 'focus' ? 'classic' : 'focus');

/** The prefs in `theme` with that theme's colours. */
export function withTheme(prefs, theme) {
    let p = setPref(prefs, 'appearance', 'theme', theme);
    for (const [k, v] of Object.entries(THEME_COLORS[p.appearance.theme])) p = setPref(p, 'appearance', k, v);
    return p;
}

/** The defaults as { section: { key: value } }. */
export function defaultPrefs() {
    return Object.fromEntries(Object.entries(PREF_FIELDS).map(([s, fs]) => [s, Object.fromEntries(fs.map(f => [f.key, f.value]))]));
}

/** One value checked against its field: the right type and in range, else the default. */
export function checkPref(field, v) {
    if (field.type === 'bool') return typeof v === 'boolean' ? v : field.value;
    if (field.type === 'choice') return field.options.includes(v) ? v : field.value;
    if (field.type === 'text') return typeof v === 'string' && v.length <= (field.max ?? 1024) ? v.trim() : field.value;
    if (field.type === 'color') return typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : field.value;
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n)) return field.value;
    const c = Math.min(field.max, Math.max(field.min, n));
    return field.step === 1 ? Math.round(c) : c;
}

/** A stored copy (any shape, possibly from an older build) read over the defaults. */
export function readPrefs(stored) {
    const out = defaultPrefs();
    if (!stored || typeof stored !== 'object') return out;
    for (const [s, fs] of Object.entries(PREF_FIELDS)) {
        const have = stored[s];
        if (!have || typeof have !== 'object') continue;
        for (const f of fs) if (f.key in have) out[s][f.key] = checkPref(f, have[f.key]);
    }
    return out;
}

/** The prefs with one setting changed. */
export function setPref(prefs, section, key, v) {
    const f = PREF_FIELDS[section]?.find(x => x.key === key);
    if (!f) return prefs;
    return { ...prefs, [section]: { ...prefs[section], [key]: checkPref(f, v) } };
}

/** The settings that differ from their defaults, for storing. */
export function changedPrefs(prefs) {
    const d = defaultPrefs(), out = {};
    for (const [s, fs] of Object.entries(PREF_FIELDS)) {
        for (const f of fs) if (prefs[s][f.key] !== d[s][f.key]) (out[s] ??= {})[f.key] = prefs[s][f.key];
    }
    return out;
}

/**
 * The orbit controls' settings: an inverted zoom is a negative zoom speed. This is the drag's;
 * `wheel` gives the wheel's, which App.js swaps in as each wheel turn arrives.
 */
export const wheelSpeed = nav => nav.zoomSpeed * (nav.invertWheel ? -1 : 1);
export function controlSettings(nav) {
    return {
        zoomToCursor: nav.zoomToCursor,
        zoomSpeed: nav.zoomSpeed * (nav.invertZoom ? -1 : 1),
        rotateSpeed: nav.rotateSpeed,
        panSpeed: nav.panSpeed,
    };
}

/** The viewport colours as numbers, for three.js. */
export function viewColors(look) {
    const n = h => parseInt(h.slice(1), 16);
    return { accent: n(look.accent), ground: n(look.background), grid: n(look.grid), gridMajor: n(look.gridMajor) };
}
