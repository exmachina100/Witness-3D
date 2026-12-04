import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
const here=p=>fileURLToPath(new URL(p,import.meta.url));
export default defineConfig({base:'./',resolve:{dedupe:['three']},server:{fs:{allow:[here('../')]}},build:{rollupOptions:{input:{studio:here('./index.html'),render:here('./pathtrace/index.html')}}}});
