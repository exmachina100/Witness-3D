// Studio and Render tab side panels: the same treatment as the main Render options.
// Section titles open and close their section; every range becomes a drag field (name, value, fill)
// laid out two to a row; long help text moves into the section title's tooltip.
import { dressRange, foldable } from '../src/app/renderPanel.js';

/** Short field names (STE): the panel title already says what the group is. */
export const FIELD_NAMES = {
    'mat-rough': 'Roughness', 'mat-metal': 'Metal', 'mat-coat': 'Coat', 'mat-trans': 'Glass',
    'bg-blur': 'Blur', rotation: 'Rotation', exposure: 'Exposure', intensity: 'Intensity',
    'key-az': 'Key turn', 'key-el': 'Key height', 'key-int': 'Key power', 'key-k': 'Key colour',
    fov: 'Lens',
};

/** The name a range gets on its drag field: the short name, else its aria-label, else the row's text. */
export function fieldName(input, rowText = '') {
    return FIELD_NAMES[input.id] ?? input.getAttribute('aria-label') ?? rowText.trim();
}

function rowText(label) {
    return [...label.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ');
}

/** Dresses the panels under `root` (the page). `store` keeps which sections are open. */
export function dressStudioPanels(root = document, store = globalThis.localStorage ?? null) {
    const shows = [];
    const tab = root.querySelector('.workspace-nav [aria-pressed=true]')?.textContent?.trim().toLowerCase() ?? 'studio';
    for (const sec of root.querySelectorAll('.studio-shell .right .sec, .studio-shell .left .sec')) {
        const head = sec.querySelector(':scope > .group-title');
        // Help text: into the title's tooltip.
        for (const help of sec.querySelectorAll(':scope > small, :scope > p > small')) {
            const box = help.parentElement === sec ? help : help.parentElement;
            if (head) head.title = [head.title, help.textContent.trim()].filter(Boolean).join('\n');
            box.remove();
        }
        // Ranges: one drag field each, in a two-column grid.
        for (const label of [...sec.querySelectorAll('label.studio-field')]) {
            const ranges = [...label.querySelectorAll('input[type=range]')];
            if (!ranges.length) continue;
            const text = rowText(label);
            for (const input of ranges) {
                const host = document.createElement('div');
                host.className = 'studio-scrub scrub-host';
                if (label.dataset.bgFor) { host.dataset.bgFor = label.dataset.bgFor; host.hidden = label.hidden; }
                label.before(host);
                host.append(input);
                shows.push(dressRange(input, host, fieldName(input, text)));
            }
            if (!label.querySelector('input, select, textarea')) label.remove();
        }
        sec.classList.add('studio-sec');
        if (head) foldable(head, [...sec.children].filter(el => el !== head), `${tab}:${head.textContent.trim()}`, store);
    }
    // The page also sets values in code (picked material, light ball): show them.
    if (shows.length) setInterval(() => { if (!document.hidden) for (const show of shows) show(); }, 300);
    return shows.length;
}
