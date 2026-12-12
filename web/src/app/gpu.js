// GPU choice for every 3D view: ask the browser for the fast (discrete) GPU, and read back which
// GPU it gave, so Preferences can show it and say when the view runs without a GPU.

/** Options for every WebGL and WebGPU renderer: the high-performance GPU on two-GPU computers. */
export const GL_OPTIONS = Object.freeze({ powerPreference: 'high-performance' });

/** Names of renderers that draw on the CPU, not on a GPU. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|lavapipe|basic render|software|mesa offscreen/i;

/** True when `name` is a renderer that draws on the CPU. */
export function softwareGpu(name) {
    return SOFTWARE.test(name ?? '');
}

/**
 * The GPU a WebGL context runs on, as the browser names it ("ANGLE (NVIDIA, GeForce RTX 4070 …)").
 * Some browsers hide the name; then the masked name comes back.
 */
export function gpuName(gl) {
    if (!gl) return '';
    try {
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    } catch { return ''; }
}

/** A short form of the name for a panel: no "ANGLE (" wrapper, no driver details. */
export function shortGpuName(name) {
    let s = String(name ?? '').trim();
    const angle = /^ANGLE \((.*)\)$/.exec(s);
    if (angle) {
        const parts = angle[1].split(',').map(p => p.trim());
        s = parts.length > 1 ? parts[1] : parts[0];
    }
    return s.replace(/\s*\((0x[0-9a-f]+|vendor[^)]*)\)/gi, '').replace(/\s+(Direct3D|D3D|vs_|ps_|OpenGL|Metal).*$/i, '').trim();
}
