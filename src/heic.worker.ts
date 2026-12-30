// Only Safari opens iPhone HEIC photos by itself. Everywhere else this decodes them, off the main thread.
// @ts-ignore: no types for the bundled build
import libheif from 'libheif-js/libheif-wasm/libheif-bundle.mjs';

const ready = (async () => { const m = libheif(); return m?.ready ? await m.ready.then(() => m) : await m; })();

onmessage = async (e: MessageEvent<{ n: number; data: ArrayBuffer }>) => {
  const { n, data } = e.data;
  try {
    const lib = await ready;
    const image = new lib.HeifDecoder().decode(new Uint8Array(data))[0];
    if (!image) throw new Error('No image in file');
    const width = image.get_width(), height = image.get_height();
    const out = new ImageData(width, height);
    await new Promise<void>((ok, no) => image.display(out, (d: unknown) => (d ? ok() : no(new Error('Could not decode')))));
    image.free?.();
    const bitmap = await createImageBitmap(out);
    postMessage({ n, bitmap }, { transfer: [bitmap] });
  } catch (err) {
    postMessage({ n, error: String(err) });
  }
};
