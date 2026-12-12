# AI models in the Ask box

The Ask box (Ctrl+K) and the LABS agent work with any of three connections. Pick one in the Ask
box (the plug button) or in Preferences › AI.

| Connection | What it talks to | Key |
| --- | --- | --- |
| CLAUDE | The Claude API (official SDK) | Your Anthropic key |
| OPENAI API | Any API with the OpenAI chat-completions shape: OpenAI, OpenRouter, Gemini (`https://generativelanguage.googleapis.com/v1beta/openai`), Mistral, Groq, DeepSeek, xAI | Your key for that API |
| LOCAL | A model on this computer: Ollama (`:11434`), LM Studio (`:1234`), llama.cpp (`:8080`), vLLM (`:8000`), Jan (`:1337`) | None |

- **Find the models** (the search button beside MODEL): for LOCAL it tries the five default ports
  and lists each model that answers; one click takes its URL and name. For OPENAI API it reads
  `<url>/models`.
- **Stop** (the square button, or Escape while a request runs) ends the request at once. Steps that
  are complete stay; Undo removes them.
- A step the Ask box starts is named `AI · …` in History. A step from an MCP client is `MCP · …`.
- Keys never go into the repository or a document. Browser build: kept in the tab
  (`sessionStorage`). Desktop: a file in the app's config folder that only this user can read, or
  `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`.
- The model must support tool calls. A small model that writes the call as JSON text
  (`{"name": "fillet", "arguments": {…}}`) still works.
- Browser build and Ollama: allow the page's origin first (`OLLAMA_ORIGINS=*`), or the browser
  blocks the request. LM Studio: turn on CORS in its server settings.
- Desktop: the app can reach the hosts in the table and `127.0.0.1` / `localhost`. A different
  remote URL is blocked by the app's content security policy.

Code: `web/src/app/aiProviders.js` (connections, the request and answer conversion, Discover),
`web/src/app/ai.js` (the request), the Ask block in `App.js`. Tests: `web/test/aiProviders.test.js`.
Live runs against real APIs are not part of the tests; the tests use mocked answers.

Any other AI program can also drive Witness 3D through the MCP server: see `docs/mcp.md`.

## Ask while a command waits

Open the Ask box (Ctrl+K) while a command shows its preview. The command stays. Ask a question
("how thick is this wall?") and the command does not change. Tell the AI to change the command
("make it 25 high") and only that value changes.

## A job as one recipe

For a job that needs two or more steps, the model calls `recipe` with a list of steps. Each step is
one registered tool with its arguments; a later step names a body that step n made as `"$n"`. The
app checks each step, shows the list, and runs it only when you select Run. Then select Keep, or
Discard to undo all the steps. The model cannot send code. The limit is 12 steps.
History shows the job as one group: its name with Run, Keep and Discard, then its steps.

## Organize and export

The Ask box can group, rename, hide, show and lock bodies and curves (`organize`), and give you a
file of bodies (`export`: STEP, IGES, STL, OBJ, 3MF, GLB). Each action is one `AI · …` step in
History. For two or more actions in one request ("group the screws, hide the cover, export the
base as STEP") the model sends them as one job.

## Blueprint

With a sheet loaded in the Blueprint panel, the model sees the blueprint in the model description
and can call `blueprint_views`, `blueprint_scale` and `blueprint_place`. The app measures the
drawing, so a model that cannot read pictures can still set the scale from a size that the user
says. See [blueprint.md](blueprint.md).
