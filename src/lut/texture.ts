import type { Lut3D } from "./types";

/** GPUへ渡すLUTの画像。横に size 枚の「青の層」を並べる（幅 size*size、高さ size） */
export interface LutTexture {
  size: number;
  width: number;
  height: number;
  /** RGBA、1画素4バイト。アルファは常に255 */
  pixels: Uint8Array;
}

function toByte(v: number): number {
  const c = v < 0 ? 0 : v > 1 ? 1 : v;
  return Math.round(c * 255);
}

/**
 * LUTを、シェーダーが読む画像の並びに直す。
 * 格子点 (ri, gi, bi) は、画素 (x = bi*size + ri, y = gi) に置く。
 * シェーダーは、青の層の中を線形補間で読み、隣り合う2つの層を混ぜる（src/render/lookShader.ts）。
 */
export function lutToTexture(lut: Lut3D): LutTexture {
  const { size, data, domainMin, domainMax } = lut;
  const standardDomain = [0, 1, 2].every((c) => domainMin[c] === 0 && domainMax[c] === 1);
  if (!standardDomain) {
    // シェーダーは入力を0〜1として読む。範囲の違うLUTを当てるには、入力の変換を足す必要がある
    throw new Error("DOMAIN が0〜1以外のLUTは、まだ写真に当てられません");
  }
  const width = size * size;
  const height = size;
  const pixels = new Uint8Array(width * height * 4);
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        const src = ((bi * size + gi) * size + ri) * 3;
        const dst = (gi * width + bi * size + ri) * 4;
        pixels[dst] = toByte(data[src]);
        pixels[dst + 1] = toByte(data[src + 1]);
        pixels[dst + 2] = toByte(data[src + 2]);
        pixels[dst + 3] = 255;
      }
    }
  }
  return { size, width, height, pixels };
}
