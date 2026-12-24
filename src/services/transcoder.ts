import type { FFmpeg } from '@ffmpeg/ffmpeg';

/**
 * WMA to WAV transcoder using ffmpeg.wasm (lazy-loaded).
 * Only loads the heavy ffmpeg library when a WMA file is actually encountered.
 */

/** Progreso de 0 a 100. */
export type ProgressCallback = (percent: number) => void;

let ffmpegInstance: FFmpeg | null = null;
/** Quién escucha el avance ahora: cambia con cada archivo, la instancia no. */
let currentProgress: ProgressCallback | undefined;
let loadingPromise: Promise<FFmpeg> | null = null;

/** Check if a file is a WMA audio file. */
export function isWmaFile(file: File): boolean {
  return (
    file.name.toLowerCase().endsWith('.wma') ||
    file.type === 'audio/x-ms-wma'
  );
}

/** Lazy-load ffmpeg.wasm. Only loads once and reuses the instance. */
async function loadFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance) return ffmpegInstance;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const { FFmpeg } = await import('@ffmpeg/ffmpeg');
    const { toBlobURL } = await import('@ffmpeg/util');

    const ffmpeg = new FFmpeg();

    ffmpeg.on('progress', ({ progress }: { progress: number }) => {
      currentProgress?.(Math.max(0, Math.min(100, Math.round(progress * 100))));
    });

    // La variante `esm`, no la `umd`: Vite arma el worker como módulo y ahí la
    // umd no se puede importar.
    const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
    await ffmpeg.load({
      coreURL: await toBlobURL(
        `${baseURL}/ffmpeg-core.js`,
        'text/javascript'
      ),
      wasmURL: await toBlobURL(
        `${baseURL}/ffmpeg-core.wasm`,
        'application/wasm'
      ),
    });

    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    // Sin esto, un intento sin conexión dejaba fallando a todos los siguientes.
    loadingPromise = null;
    throw err;
  }
}

/**
 * Cierra ffmpeg al terminar una importación: su worker y su memoria WASM quedaban
 * vivos hasta cerrar la app. La próxima importación con WMA lo vuelve a cargar,
 * desde la caché del service worker.
 */
export function releaseTranscoder(): void {
  ffmpegInstance?.terminate();
  ffmpegInstance = null;
  loadingPromise = null;
  currentProgress = undefined;
}

/** Transcode a WMA file to WAV format. */
export async function transcodeWma(file: File, onProgress?: ProgressCallback): Promise<Blob> {
  const ffmpeg = await loadFFmpeg();
  currentProgress = onProgress;

  const inputData = new Uint8Array(await file.arrayBuffer());
  await ffmpeg.writeFile('input.wma', inputData);

  const exitCode = await ffmpeg.exec([
    '-i',
    'input.wma',
    '-acodec',
    'pcm_s16le',
    '-ar',
    '44100',
    'output.wav',
  ]);
  if (exitCode !== 0) {
    await ffmpeg.deleteFile('input.wma').catch(() => {});
    await ffmpeg.deleteFile('output.wav').catch(() => {});
    throw new Error(`ffmpeg terminó con código ${exitCode}`);
  }

  // readFile devuelve texto o binario segun como se lo llame; acá siempre es
  // binario, y el tipo lo dice para que nadie lo pase como string sin querer.
  //
  // El `<ArrayBuffer>` no es decoración: un Uint8Array puede estar respaldado
  // por un SharedArrayBuffer (ffmpeg.wasm usa hilos cuando puede) y un Blob no
  // acepta memoria compartida. Acá el buffer siempre es propio.
  const outputData = (await ffmpeg.readFile('output.wav')) as Uint8Array<ArrayBuffer>;
  const wavBlob = new Blob([outputData], { type: 'audio/wav' });

  // Clean up virtual filesystem
  await ffmpeg.deleteFile('input.wma');
  await ffmpeg.deleteFile('output.wav');

  return wavBlob;
}
