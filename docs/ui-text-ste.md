# App text: Simplified Technical English

Rule from the user (2026-12-11): all text in the app follows ASD-STE100 Simplified Technical
English (STE), buttons are icons, and the screen shows less text. This page is the short
version for everyone who adds or changes text. It applies to Classic and Focus.

The base rules and the first word list are in `docs/ui-language.md`. The check is
`web/src/app/ste.js` (`steProblems`). This page adds the limits for each place in the app and a
longer word list. If the two pages disagree, `docs/ui-language.md` wins.

This is a project word list that follows the STE writing rules. It is not a copy of the
ASD-STE100 dictionary. If you have the specification, the specification wins.

## 1. Where text goes

| Place | What it holds | Limit |
| --- | --- | --- |
| Button | An icon only. No visible words. | none |
| Tooltip | Name, key, and one sentence if the name is not enough. | 12 words after the name |
| Label | A noun or a noun group. | 3 words |
| Step line and hint | One instruction. | 8 words |
| Toast | What happened, or what to do next. | 12 words |
| Error | What is wrong. Then what to do. | 2 sentences, 20 words each |
| (i) help | The explanation. Full sentences. | 20 words for each sentence |

Text stays visible on a control only in these cases:

- Plasticity's dialog shows the same words (option names such as `G0`, `Conic`, `Trim to hole`).
- A labelled switch in a dialog (name, key, switch).
- A menu row or a tab name.
- A value that is a word or a number (`XY`, `STL`, `mm`).
- No icon can show the meaning without doubt. Say so in the pull request.

Put an explanation in the tooltip or in the (i) help. Do not put it on the screen.

## 2. Names that do not change

Keep Plasticity's tool names and option names as they are, because parity needs them:
Fillet, Loft, Sweep, Patch, Bridge, Match Face, Offset Face, Untrim, Isoparam, G0 to G3, Conic,
Chordal, Natural, Reflective, and the others. Do not translate them to simpler words.
Write a tool name with a capital letter in a sentence: "Start Fillet."

## 3. Writing rules

1. Write short sentences. Instructions: 20 words maximum. Descriptions: 25 words maximum.
2. Give one instruction in each sentence.
3. Use the imperative for instructions: "Select two edges."
4. Use the active voice: "The tool joins the curves", not "The curves are joined".
5. Use the simple present, the simple past, or the simple future. Do not use "-ing" verb forms.
6. Use one word for one meaning. Use the word list below.
7. Use the articles ("the", "a") and "this". Do not write telegram style in sentences.
8. Put no more than three nouns together.
9. Put the condition first: "If the curve is open, close it."
10. Do not use brackets for a second sentence, a semicolon, or "and/or".
11. Write numbers as digits with the unit: "0.01 mm", "2 edges".
12. Do not use slang, jokes, or words such as "just", "simply", "please".
13. State the key in brackets after the name: "Trim (T)".

Shapes to copy:

- Tooltip: `Trim (T). Delete the part of the curve that you click.`
- Step: `Select 2 edges.`
- Toast, result: `3 faces deleted.`
- Toast, next step: `Select a curve first.`
- Error: `The fillet is too large for this edge. Decrease the radius.`

## 4. Word list

Use the word on the left. Do not use the words on the right for that meaning.

| Use | Meaning | Do not use |
| --- | --- | --- |
| select | choose an object in the view | pick, choose, grab, mark |
| click | press and release the mouse button | hit, tap, press (for the mouse) |
| press | push a key | hit, strike |
| drag | move with the button held | pull, slide (for the mouse) |
| type | enter text or a number | key in, input (verb) |
| start | begin a tool | launch, fire, invoke, run (for tools) |
| stop | end without a result | abort, kill, quit |
| cancel | end a command and discard its changes | back out, dismiss |
| accept | end a command and keep its result | commit, confirm, apply, finish |
| make | produce a new object | create, generate, build, produce |
| delete | take an item out of the model or a list | remove, erase, kill, drop, clear |
| keep | not delete | retain, preserve, hold |
| show / hide | make visible / not visible | display, reveal / conceal |
| open / close | a file, a panel, a curve | load (for files) / shut |
| save | write the file | store, persist, write out |
| change | make different | modify, alter, edit |
| adjust | change a value by a small quantity | tweak, fine-tune |
| set | give a value | assign, define, specify |
| increase / decrease | make larger / smaller | bump, raise, grow / lower, shrink, reduce |
| move | change position | shift, translate, displace |
| turn | change angle | rotate (except the tool name Rotate), spin |
| join | make one object from 2 or more | merge, unite, combine, fuse |
| cut | divide with a tool | split, slice, sever (except tool names) |
| connect | make two ends touch | link up, hook, attach |
| align | put in line or in the same direction | line up, match up |
| measure | get a value from the model | probe, check out, gauge |
| do | perform | carry out, execute, perform |
| use | | utilize, employ, leverage |
| get | | obtain, fetch, retrieve |
| need | | require |
| check | look that something is correct | make sure, ensure, verify |
| again | one more time | once more, anew, re- (in new words) |
| first / then / last | order of steps | initially, afterwards, finally |
| before / after | | prior to / following, subsequent to |
| if | condition | in case, should, provided that |
| because | reason | since, as, due to |
| can | is able or is permitted | may, is able to, is capable of |
| must | is necessary | should, has to, needs to |
| cannot | | can't, is unable to, fails to |
| too large / too small | | excessive, oversized, bigger / insufficient, tiny |
| correct / incorrect | | valid, right / invalid, wrong, bad |
| object | a solid, sheet, curve or point | item, entity, thing, element |
| solid | closed body | volume, mass |
| sheet | open surface body | surface body, skin, shell (not the tool) |
| face | one surface of an object | side (of a solid), patch (not the tool) |
| edge | boundary line of a face | border, rim |
| curve | drawn line object | line (if it is not straight), path, wire |
| point | | dot, node |
| control point | | CV, pole, handle (in text) |
| view | the 3D area | viewport, canvas, scene (for the area) |
| panel | a side area with controls | sidebar, pane, drawer (in text) |
| dialog | the options of the tool | popup, card, box |
| key | a keyboard key | hotkey, shortcut key, button (for keys) |
| file | | document, project (for the .w3d file) |
| value | a number in a field | amount, figure, parameter (in text) |
| default | the value at the start | standard, factory, initial |
| preview | the result before you accept it | ghost, draft result |
| live link | a result that updates when its source changes | associative link, dependency |

Words to leave out: just, simply, easily, quickly, please, basically, actually, note that,
yet, for now, in order to (use "to"), as well as (use "and"), via (use "through"), etc.

## 5. How to check a string

1. Can the control be an icon? If yes, the string is a tooltip.
2. Is there one idea in each sentence, and is each sentence in the limit?
3. Is each verb in the word list, or a simple verb with one meaning?
4. Does the same object have the same name as in the other strings?
5. Did you keep Plasticity's names?

## 6. In the code

- `iconOnlyButtons(root)` in `web/src/app/App.js` makes action buttons icon-only. It moves the
  words into a hidden span for screen readers and sets the tooltip. Add a selector to
  `ICON_ONLY` for a new group of action buttons. Give each new button an icon from
  `web/src/app/icons.js`.
- Text is written in source in upper case or sentence case. `i18n.js` sets the case on screen.
  Do not add words for style.
