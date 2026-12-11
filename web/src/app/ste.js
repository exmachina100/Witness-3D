// The app's writing rules, after ASD-STE100 Simplified Technical English: short sentences, active
// voice, one word for one meaning. `steProblems` checks one UI string; the test runs it over the
// strings of the panels that follow the rules (docs/ui-language.md has the list of words).

/** One word for one meaning: the word on the left is not used; the word on the right is. */
export const USE_INSTEAD = {
    pick: 'select', picked: 'selected', choose: 'select', chosen: 'selected', grab: 'select', tweak: 'adjust',
    bigger: 'larger', tiny: 'small', huge: 'large', redone: 'run again', utilize: 'use', utilise: 'use',
    via: 'through', shuffle: 'new seed', centred: 'center', centre: 'center', whilst: 'while', 'in order to': 'to',
    'bring back': 'use again', 'left out': 'skipped', 'make sure': 'check', 'a while': 'a long time', 'for now': '(delete)',
    just: '(delete)', simply: '(delete)', basically: '(delete)', yet: '(delete)', please: '(delete)',
};
export const MAX_WORDS = 20;          // STE: 20 words for a procedure sentence
const CONTRACTION = /\b\w+(n't|'ll|'re|'ve|'d)\b/i;

/** What is wrong with `text` as a UI string, as a list of plain reasons (empty when it is fine). */
export function steProblems(text) {
    const out = [], plain = String(text).replace(/\$\{[^}]*\}/g, 'X').replace(/<[^>]+>/g, ' ');
    for (const sentence of plain.split(/[.:;·]\s+|[.]$/)) {
        const words = sentence.trim().split(/\s+/).filter(Boolean);
        if (words.length > MAX_WORDS) out.push(`a sentence has ${words.length} words (the limit is ${MAX_WORDS})`);
    }
    for (const [bad, good] of Object.entries(USE_INSTEAD)) if (new RegExp(`\\b${bad}\\b`, 'i').test(plain)) out.push(`"${bad}": use ${good}`);
    if (CONTRACTION.test(plain)) out.push('a contraction: write the words in full');
    if (/…|\.\.\.|!/.test(plain)) out.push('no "…" and no "!"');
    if (/\([^)]{40,}\)/.test(plain)) out.push('a long text in parentheses: make it a sentence');
    return out;
}
