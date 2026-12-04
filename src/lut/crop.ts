/** 写真の切り出し。null は切らない。"3:2" は35mm判の比 */
export type CropKind = "square" | "3:2" | null;

/** 切り出した後の、長い辺 ÷ 短い辺。切らないとき（null）は決まらないので null */
export function cropRatio(crop: CropKind): number | null {
  return crop === "square" ? 1 : crop === "3:2" ? 3 / 2 : null;
}
