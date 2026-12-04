/**
 * 撮る画面のファインダーに当てる写り（docs/capture.md）。
 * 仕上げる画面と同じ用意した写りから選び、同じ計算（buildLut）でLUTを作ってネイティブに渡す
 */

import type { ViewfinderLut } from "../../modules/fukami-depth";
import { buildLut, lookPresets } from "../lut";

/** 何も当てない写りの id。このときは、いつものファインダーをそのまま見せる */
export const NO_LOOK_ID = "none";

/** ファインダーのLUTの格子の数。仕上げる画面と同じ（画質を落とさない）。切り替えで待たないよう、先に作って覚えておく（warmViewfinderLuts） */
const VIEWFINDER_LUT_SIZE = 33;

/** 起動の後で、すべての写りのLUTを先に作っておく。選んだときに、待たずに切り替えるため */
export function warmViewfinderLuts(): void {
  for (const p of lookPresets) viewfinderLut(p.id);
}

const cache = new Map<string, ViewfinderLut>();

/** 写りの id から、ファインダーに渡すLUTを作る。何も当てない写りと、知らない id では null */
export function viewfinderLut(lookId: string): ViewfinderLut | null {
  if (lookId === NO_LOOK_ID) return null;
  const cached = cache.get(lookId);
  if (cached) return cached;
  const preset = lookPresets.find((p) => p.id === lookId);
  if (!preset) return null;
  const lut = buildLut(preset.params, VIEWFINDER_LUT_SIZE);
  const made: ViewfinderLut = { size: lut.size, data: Array.from(lut.data) };
  cache.set(lookId, made);
  return made;
}

/** 何も当てないときの名前。iPhone の写りのまま、という意味で、カメラの名前にそろえる */
export const NO_LOOK_NAME = "iPhone";

/** フィルターの名前。札に出す。カメラの名前は英語のまま */
export function lookName(lookId: string): string {
  if (lookId === NO_LOOK_ID) return NO_LOOK_NAME;
  return lookPresets.find((p) => p.id === lookId)?.name ?? lookId;
}
