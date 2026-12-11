# UI language and buttons

Rules for every text and control in the app, after ASD-STE100 Simplified Technical English (STE). The user set them on 2026-12-11. `web/src/app/ste.js` checks a text; `web/test/ste.test.js` runs the check on the panels that follow the rules.

## Text

1. Write short sentences. An instruction has 20 words or fewer. A tooltip has one or two sentences.
2. Use the active voice and the imperative: "Select a flat face." Not: "A flat face should be picked."
3. One word has one meaning. One meaning has one word (see the list).
4. Write one instruction in each sentence.
5. Do not use contractions, "…" or "!".
6. Say what the user does, then the result: "Skip the step. The later steps run again without it."
7. An error says the cause and the correction: "No cell fits. Decrease the size, the gap or the margin."

## Words

| Use | Do not use |
| --- | --- |
| select | pick, choose, grab |
| adjust | tweak |
| make | create, generate, build |
| delete | remove, drop (for an item of a list) |
| skip / use again (a step) | suppress, park, bring back |
| run again (a step) | redo, replay, rebuild |
| update (the model) | sync, refresh |
| increase / decrease | make bigger / make smaller |
| center | centre, middle point |
| seed | arrangement, shuffle |
| curve (result of Pattern) | outline |
| out of date | stale |

## Controls

1. A button is an icon from `web/src/app/icons.js`. A tooltip gives its name and its effect. `aria-label` gives its name.
2. Use a text only for a field label, a state ("1 step out of date") and the name of the current step.
3. Show the controls that most tasks use. Put the other controls behind the "more" button (three dots).
4. One row has one "more" button. The actions of the row are behind it.
5. Classic and Focus have the same controls. Each layout has its own style.

## Where the rules apply now

Pattern, Variables, History and the Recipes view (branch `claude/project-thread-3r99da`). The other panels do not follow them yet. The check does not replace the STE dictionary: it finds long sentences, contractions and the words in the list.
