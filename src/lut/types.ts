/** RGBの3つの値。どれも0〜1を基本にする */
export type Rgb = readonly [number, number, number];

/**
 * 3次元のLUT（色の変換表）。
 * data には、各格子点の変換後の色を r, g, b の順に並べる。並びは .cube と同じで、赤が最も速く変わる。
 * 格子点 (ri, gi, bi) の位置は ((bi * size + gi) * size + ri) * 3。
 */
export interface Lut3D {
  title: string;
  size: number;
  domainMin: Rgb;
  domainMax: Rgb;
  data: Float32Array;
}
