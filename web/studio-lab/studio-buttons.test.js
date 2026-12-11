import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STUDIO_ACTIONS } from './studio-buttons.js';
import { iconNames } from '../src/app/icons.js';

test('every Studio action has an icon from the shared set and a short tooltip', () => {
    const names = new Set(iconNames());
    for (const [key, a] of Object.entries(STUDIO_ACTIONS)) {
        assert.ok(names.has(a.icon), `${key}: icon ${a.icon}`);
        assert.ok(a.title.endsWith('.') && a.title.split(' ').length <= 10, `${key}: ${a.title}`);
        assert.ok(a.label.length > 0);
    }
});
