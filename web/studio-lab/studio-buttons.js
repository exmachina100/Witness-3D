// Studio and Render action buttons are icons from the shared set. The tooltip and the accessible name
// give the words (Simplified Technical English: short, one instruction each).
import { icon } from '../src/app/icons.js';

export const STUDIO_ACTIONS = {
    sample: { icon: 'box3', label: 'Sample model', title: 'Show the sample model.' },
    connect: { icon: 'link', label: 'Connect', title: 'Connect to the desktop app.' },
    disconnect: { icon: 'link', label: 'Disconnect', title: 'Disconnect from the desktop app.', pressed: true },
    home: { icon: 'nav-home', label: 'Home view', title: 'Move the camera to the home view.' },
    save: { icon: 'save-image', label: 'Save picture', title: 'Save the picture as a PNG file.' },
    'send-render': { icon: 'ws-render', label: 'Send to Render', title: 'Send the scene to Render.' },
    'apply-material': { icon: 'apply', label: 'Apply material', title: 'Apply the material to the body.' },
    reset: { icon: 'reset', label: 'Restart', title: 'Start the render again.' },
};

/** Draws `button` as the action `key` (icon, tooltip, name; pressed state for a two-state action). */
export function setAction(button, key) {
    const a = STUDIO_ACTIONS[key];
    if (!button || !a) return;
    button.innerHTML = icon(a.icon);
    button.title = a.title;
    button.setAttribute('aria-label', a.label);
    if (key === 'connect' || key === 'disconnect') button.setAttribute('aria-pressed', String(!!a.pressed));
}

/** Draws every action button found in `doc` (by id). */
export function mountActions(doc = document) {
    for (const key of Object.keys(STUDIO_ACTIONS)) if (key !== 'disconnect') setAction(doc.getElementById(key), key);
}
