// One way to read an environment image, for Model's Load HDR and Studio's Custom HDRI alike: the
// same file types offered in the file browser and the same loaders. Three's loader classes are
// passed in, so Studio's bundle uses its own copy of three.

/** The file types the environment pickers offer. */
export const HDR_ACCEPT = '.hdr,.exr';

/** True for an OpenEXR file, read with EXRLoader; anything else is read as Radiance HDR. */
export const isExr = name => /\.exr$/i.test(name);

/** The equirectangular texture in `file` (.hdr or .exr), or an error that names the file. */
export async function loadEnvironmentImage(file, { HDRLoader, EXRLoader }) {
  const exr = isExr(file.name);
  const url = URL.createObjectURL(file);
  try { return await (exr ? new EXRLoader() : new HDRLoader()).loadAsync(url); }
  catch { throw new Error(`${file.name} could not be read as an ${exr ? 'EXR' : 'HDR'} image`); }
  finally { URL.revokeObjectURL(url); }
}
