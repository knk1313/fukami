/**
 * 撮る画面のファインダーに当てる写り（docs/capture.md）。
 * 仕上げる画面と同じ用意した写りから選び、同じ計算（buildLut）でLUTを作ってネイティブに渡す
 */

import type { ViewfinderLut } from "../../modules/fukami-depth";
import { buildLut, lookPresets } from "../lut";

/** 何も当てない写りの id。このときは、いつものファインダーをそのまま見せる */
export const NO_LOOK_ID = "none";

/** ファインダーのLUTの格子の数。仕上げる画面と同じ */
const VIEWFINDER_LUT_SIZE = 33;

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

/** 写りの名前。札に出す */
export function lookName(lookId: string): string {
  return lookPresets.find((p) => p.id === lookId)?.name ?? lookId;
}
