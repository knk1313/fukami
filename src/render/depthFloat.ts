/**
 * 浮動小数の深度のファイル（DepthMap の floatUri）を読む計算。形式は docs/depth.md。
 * ファイルを開くのは呼ぶ側（src/features/photo.ts の readDepthFloatsAsync）。
 */

const littleEndianHost = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/**
 * floatUri のバイト列を、行優先・左上からの視差の並びにする。
 * 大きさが width×height に合わなければ例外にする（壊れたファイルで、ずれた深度を使わないため）
 */
export function parseDepthFloats(buffer: ArrayBuffer, width: number, height: number): Float32Array {
  const count = width * height;
  if (!Number.isInteger(count) || count <= 0 || buffer.byteLength !== count * 4) {
    throw new Error(`The depth file has the wrong size (${buffer.byteLength} bytes for ${width}×${height})`);
  }
  if (littleEndianHost) {
    return new Float32Array(buffer.slice(0));
  }
  const view = new DataView(buffer);
  const values = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    values[i] = view.getFloat32(i * 4, true);
  }
  return values;
}

/**
 * 視差を距離（メートル）にする。accuracy が absolute の深度（LiDAR など）だけで意味がある。
 * 視差が0以下（無限に遠い）なら Infinity
 */
export function disparityToMeters(disparity: number): number {
  return disparity > 0 ? 1 / disparity : Infinity;
}
