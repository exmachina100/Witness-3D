// Bundles the MCP server (web/mcp/server.mjs and everything it imports) into one file beside the
// kernel's wasm, in src-tauri/resources/mcp/, which the installer ships. An MCP client then runs
//   node "<install folder>/resources/mcp/witness-mcp.mjs"
// with no checkout of the repository and no npm install (Node 22 or later is still needed).
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { rolldown } from 'rolldown';

const at = p => fileURLToPath(new URL(p, import.meta.url));
const out = at('../src-tauri/resources/mcp/');
for (const f of ['witness-mcp.mjs', 'replicad_single.wasm']) await rm(join(out, f), { force: true });
await mkdir(out, { recursive: true });

// The server's imports (the kernel, three) come from web/'s own dependencies.
if (!existsSync(at('../../../web/node_modules/replicad-opencascadejs'))) execSync('npm install --no-audit --no-fund', { cwd: at('../../../web/'), stdio: 'inherit' });

const bundle = await rolldown({ input: at('../../../web/mcp/server.mjs'), platform: 'node', logLevel: 'warn' });
await bundle.write({ file: join(out, 'witness-mcp.mjs'), format: 'esm', codeSplitting: false });
await bundle.close();

// The kernel loads its wasm from beside its script.
const kernel = dirname(createRequire(at('../../../web/mcp/server.mjs')).resolve('replicad-opencascadejs'));
await cp(join(kernel, 'replicad_single.wasm'), join(out, 'replicad_single.wasm'));
console.log('Bundled the MCP server into src-tauri/resources/mcp');
