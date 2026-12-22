/**
 * 撮る画面のファインダーに当てる写り（docs/capture.md）。
 * 仕上げる画面と同じ用意した写りから選び、同じ計算（buildLut）でLUTを作ってネイティブに渡す
 */

import type { ViewfinderLut } from "../../modules/fukami-depth";
import { buildLutCached, lookPresets, neutralLook } from "../lut";

/** 何も当てない写りの id。このときは、いつものファインダーをそのまま見せる */
export const NO_LOOK_ID = "none";

/** ファインダーのLUTの格子の数。仕上げる画面と同じ（画質を落とさない）。切り替えで待たないよう、先に作って覚えておく（warmViewfinderLuts） */
const VIEWFINDER_LUT_SIZE = 33;

/** 先に作っておくLUT。1つずつ呼べるように、作る処理を並べる。None（仕上げる画面だけで使う）も含める */
const warmTasks: readonly (() => void)[] = [
  () => void buildLutCached(neutralLook, VIEWFINDER_LUT_SIZE),
  ...lookPresets.map((p) => () => void viewfinderLut(p.id)),
];

/**
 * 起動の後で、すべての写りのLUTを先に作っておく。選んだときに、待たずに切り替えるため。
 * 1つ作るのに実機で数百ミリ秒かかることがあるので、続けて作らず、間を空けて操作を受け付ける。返した関数で、残りをやめる
 */
export function warmViewfinderLuts(delayMs: number, gapMs = 120): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const run = (i: number) => {
    warmTasks[i]();
    if (i + 1 < warmTasks.length) timer = setTimeout(() => run(i + 1), gapMs);
  };
  timer = setTimeout(() => run(0), delayMs);
  return () => clearTimeout(timer);
}

/** LUT の RGB に A（1）を足し、Float32 の並びを base64 にする（ViewfinderLut.data） */
function encodeRgba(rgb: Float32Array): string {
  const count = rgb.length / 3;
  const rgba = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    rgba[i * 4] = rgb[i * 3];
    rgba[i * 4 + 1] = rgb[i * 3 + 1];
    rgba[i * 4 + 2] = rgb[i * 3 + 2];
    rgba[i * 4 + 3] = 1;
  }
  const bytes = new Uint8Array(rgba.buffer);
  // 一度に渡せる引数の数に上限があるので、分けて文字列にする
  const CHUNK = 8192;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

const cache = new Map<string, ViewfinderLut>();

/** 写りの id から、ファインダーに渡すLUTを作る。何も当てない写りと、知らない id では null */
export function viewfinderLut(lookId: string): ViewfinderLut | null {
  if (lookId === NO_LOOK_ID) return null;
  const cached = cache.get(lookId);
  if (cached) return cached;
  const preset = lookPresets.find((p) => p.id === lookId);
  if (!preset) return null;
  // 仕上げる画面と同じものを使い回し、撮った後に作り直さない
  const lut = buildLutCached(preset.params, VIEWFINDER_LUT_SIZE);
  const made: ViewfinderLut = { size: lut.size, data: encodeRgba(lut.data) };
  cache.set(lookId, made);
  return made;
}

/** 何も当てないときの名前。ほかの写りの名前にそろえて、短い英語にする */
export const NO_LOOK_NAME = "None";

/** フィルターの名前。プルダウンに出す */
export function lookName(lookId: string): string {
  if (lookId === NO_LOOK_ID) return NO_LOOK_NAME;
  return lookPresets.find((p) => p.id === lookId)?.name ?? lookId;
}
