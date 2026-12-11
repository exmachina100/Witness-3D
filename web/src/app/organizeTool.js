// `organize` for AI (the MCP server attached to the app): group, ungroup, rename, hide, show, lock
// and unlock bodies and curves, on the outliner's own state (Organise.js). App.js wraps a call in
// one undo step. Pure, so it is tested without the app.

import { curveKey } from './Organise.js';

export const ORGANIZE_ACTIONS = ['group', 'ungroup', 'rename', 'hide', 'show', 'lock', 'unlock'];
export const ORGANIZE_SCHEMA = {
    type: 'object',
    properties: {
        action: { type: 'string', enum: ORGANIZE_ACTIONS, description: 'group: a new group round the items. ungroup: the items leave their group, or the group given is dissolved. rename: one body, one curve or one group. hide, show, lock, unlock: the items, and all in the group given.' },
        bodies: { type: 'array', items: { type: 'integer' }, description: 'body ids' },
        curves: { type: 'array', items: { type: 'integer' }, description: 'curve ids' },
        group: { type: 'integer', description: 'a group id (describe_model lists the groups)' },
        name: { type: 'string', description: 'the new name (rename), or the name of the new group' },
    },
    required: ['action'],
};
export const ORGANIZE_DESCRIPTION = 'Organise the outliner as one undo step: group, ungroup, rename, hide, show, lock or unlock bodies and curves. describe_model lists each name, group, and the hidden and locked items.';

/**
 * Do `args` on `org`. `known` is { bodies: [ids], curves: [ids] } as they are in the document.
 * Returns what changed; throws with a reason the AI can read.
 */
export function organize(org, args = {}, known = { bodies: [], curves: [] }) {
    const { action, name } = args;
    if (!ORGANIZE_ACTIONS.includes(action)) throw new Error(`action must be one of ${ORGANIZE_ACTIONS.join(', ')}`);
    const bodies = args.bodies ?? [], curves = args.curves ?? [];
    for (const id of bodies) if (!known.bodies.includes(id)) throw new Error(`there is no body ${id}`);
    for (const id of curves) if (!known.curves.includes(id)) throw new Error(`there is no curve ${id}`);
    const gid = args.group;
    if (gid !== undefined && !org.group(gid)) throw new Error(`there is no group ${gid}`);
    const keys = [...bodies, ...curves.map(curveKey)];
    const everything = [...known.bodies, ...known.curves.map(curveKey)];
    const inGroup = gid !== undefined ? org.allMembers(gid, everything) : [];
    const count = { bodies: bodies.length, curves: curves.length };
    if (action === 'group') {
        const g = org.makeGroup(keys, typeof name === 'string' ? name.trim() : undefined, gid !== undefined ? [gid] : []);
        if (!g) throw new Error('give bodies, curves or a group to put in the new group');
        return { action, group: g.id, name: g.name, ...count };
    }
    if (action === 'ungroup') {
        if (gid !== undefined && !keys.length) { const was = org.group(gid).name; org.dissolve(gid); return { action, dissolved: gid, name: was }; }
        const moved = org.removeFromGroup(keys);
        if (!moved) throw new Error('none of those items is in a group');
        return { action, moved };
    }
    if (action === 'rename') {
        if (typeof name !== 'string' || !name.trim()) throw new Error('rename needs a name');
        if (gid !== undefined && !keys.length) { org.rename(gid, name); return { action, group: gid, name: name.trim() }; }
        if (keys.length !== 1) throw new Error('rename takes one body, one curve or one group');
        org.renameObject(keys[0], name);
        return { action, ...(bodies.length ? { body: bodies[0] } : { curve: curves[0] }), name: name.trim() };
    }
    const all = [...new Set([...keys, ...inGroup])];
    if (!all.length) throw new Error(`give bodies, curves or a group to ${action}`);
    if (action === 'hide' || action === 'show') org.setHidden(all, action === 'hide');
    else org.setLocked(all, action === 'lock');
    return { action, items: all.length };
}

/** The outliner state the AI sees in describe_model: groups, and each named, grouped, hidden or locked item. */
export function organisation(org, known) {
    const row = (key, id) => {
        const out = { id };
        if (org.names.has(key)) out.name = org.names.get(key);
        if (org.groupOf.has(key)) out.group = org.groupOf.get(key);
        if (org.hidden.has(key)) out.hidden = true;
        if (org.locked.has(key)) out.locked = true;
        return out;
    };
    return {
        groups: org.groups.map(g => ({ id: g.id, name: g.name, ...(g.parent !== null && { parent: g.parent }) })),
        bodies: known.bodies.map(id => row(id, id)).filter(r => Object.keys(r).length > 1),
        curves: known.curves.map(id => row(curveKey(id), id)).filter(r => Object.keys(r).length > 1),
    };
}
