import { lookPresets } from "../lut";
import { NO_LOOK_ID, NO_LOOK_NAME } from "./viewfinderLook";

/** フィルターの種類。札の列を絞り込む */
export type LookKind = "color" | "mono";

/** フィルターの札。丸の中には名前の頭文字だけを出し、読み上げには名前を使う */
export interface LookChip {
  id: string;
  name: string;
  /** 丸の中に出す1文字 */
  short: string;
  kind: LookKind | "none";
}

/** 用意したフィルターを、札にする。白黒にする写りは mono、ほかは color */
export const lookChips: readonly LookChip[] = lookPresets.map((p) => ({
  id: p.id,
  name: p.name,
  short: p.name.charAt(0).toUpperCase(),
  kind: p.params.monochrome > 0 ? "mono" : "color",
}));

/** 撮る画面と仕上げる画面の札。先頭に、フィルターを当てない None を置く */
export const editLookChips: readonly LookChip[] = [{ id: NO_LOOK_ID, name: NO_LOOK_NAME, short: "N", kind: "none" }, ...lookChips];

/** フィルターの種類を決める。分からない id と None は color の側で見せる */
export function kindOfLook(id: string | null): LookKind {
  return lookChips.find((c) => c.id === id)?.kind === "mono" ? "mono" : "color";
}
