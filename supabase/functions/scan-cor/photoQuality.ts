import jpeg from 'npm:jpeg-js@0.4.4';

// Samples local detail on a common scale so high-resolution blurry images
// and low-resolution thumbnails do not pass merely because they decode.
export function readClearPhoto(image: unknown): Uint8Array | null {
  if (typeof image !== 'string' || !image.length || image.length > 1_400_000) return null;
  try {
    const bytes = Uint8Array.from(atob(image), (character) => character.charCodeAt(0));
    const { data, width, height } = jpeg.decode(bytes, {
      useTArray: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 48,
    });
    if (Math.min(width, height) < 240) return null;

    const step = Math.max(1, Math.round(Math.max(width, height) / 480));
    const gray = (x: number, y: number) => {
      const offset = (y * width + x) * 4;
      return 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2];
    };
    let samples = 0;
    let sum = 0;
    let squared = 0;
    for (let y = step; y < height - step; y += step) {
      for (let x = step; x < width - step; x += step) {
        const edge = 4 * gray(x, y) - gray(x - step, y) - gray(x + step, y)
          - gray(x, y - step) - gray(x, y + step);
        samples++;
        sum += edge;
        squared += edge * edge;
      }
    }
    const variance = squared / samples - (sum / samples) ** 2;
    return variance >= 60 ? bytes : null;
  } catch {
    return null;
  }
}
