import type { Lut3D, Rgb } from "./types";

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * LUTで1色を変換する（3次元の線形補間）。
 * 画面ではシェーダーが同じ計算をする。これはテストと、端末の外での確認に使う基準の実装。
 */
export function sampleLut(lut: Lut3D, rgb: Rgb): [number, number, number] {
  const { size, data, domainMin, domainMax } = lut;
  const n = size - 1;
  const pos = [0, 1, 2].map((c) => clamp01((rgb[c] - domainMin[c]) / (domainMax[c] - domainMin[c])) * n);
  const i0 = pos.map((p) => Math.min(Math.floor(p), n - 1));
  const t = pos.map((p, c) => p - i0[c]);

  const at = (ri: number, gi: number, bi: number, c: number) => data[((bi * size + gi) * size + ri) * 3 + c];
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let v = 0;
    for (let db = 0; db <= 1; db++) {
      for (let dg = 0; dg <= 1; dg++) {
        for (let dr = 0; dr <= 1; dr++) {
          const w = (dr ? t[0] : 1 - t[0]) * (dg ? t[1] : 1 - t[1]) * (db ? t[2] : 1 - t[2]);
          if (w !== 0) v += w * at(i0[0] + dr, i0[1] + dg, i0[2] + db, c);
        }
      }
    }
    out[c] = v;
  }
  return out;
}
