import { defineConfig } from 'vite';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';

export default defineConfig({
  root: 'ui',
  // Tauri serves the built files from disk, so asset URLs must be relative.
  base: './',
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1000 },
  // The shared UI comes from web/; make it use this app's copies of three and the Claude SDK.
  resolve: { dedupe: ['three', '@anthropic-ai/sdk'] },
  server: { port: 5173, strictPort: true, fs: { allow: ['..', '../../../web/src', '../../../web/node_modules/rhino3dm'] } },
  // rhino3dm finds its .wasm beside itself (new URL(..., import.meta.url)); pre-bundling would move it.
  optimizeDeps: { exclude: ['rhino3dm'] },
  plugins:[{name:'serve-built-studio',configureServer(server){const dir=fileURLToPath(new URL('../../web/studio-lab/dist/',import.meta.url));server.middlewares.use('/studio',async(req,res,next)=>{try{const url=new URL(req.url,'http://localhost');const rel=decodeURIComponent(url.pathname).replace(/^\/+/, '');let path=resolve(dir,rel);if(!path.startsWith(resolve(dir)+sep)&&path!==resolve(dir))return next();if(!extname(path))path=join(path,'index.html');const bytes=await readFile(path);const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.png':'image/png'}[extname(path)]??'application/octet-stream';res.setHeader('Content-Type',mime);res.end(bytes);}catch{next();}});}}],
  clearScreen: false,
});
