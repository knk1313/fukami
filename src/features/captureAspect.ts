import type { FlashMode } from "../../modules/fukami-depth";

/** 撮る画面で選ぶ縦横比（docs/capture.md）。4:3 はセンサーのまま、ほかは撮った後で真ん中から切る */
export const CAPTURE_ASPECTS = ["4:3", "16:9", "2:1", "1:1"] as const;
export type CaptureAspect = (typeof CAPTURE_ASPECTS)[number];

/** 撮る画面で選ぶタイマー */
export const TIMER_OPTIONS = ["off", "3", "10"] as const;
export type TimerOption = (typeof TIMER_OPTIONS)[number];

/** 長い辺 ÷ 短い辺 */
export function aspectRatio(aspect: CaptureAspect): number {
  switch (aspect) {
    case "4:3":
      return 4 / 3;
    case "16:9":
      return 16 / 9;
    case "2:1":
      return 2;
    case "1:1":
      return 1;
  }
}

/** 撮った写真を切るか。4:3 はセンサーの比なので切らない */
export function needsCrop(aspect: CaptureAspect): boolean {
  return aspect !== "4:3";
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * rect の中に、長い辺 ÷ 短い辺が ratio の縦長の四角を、真ん中に最大の大きさで置く。
 * 写真の切り方（src/render/lookShader.ts の cropRect）と同じく、比より細長ければ縦を、そうでなければ横を切り縮める。
 * ratio が null なら rect のまま
 */
export function fitPortrait(rect: Rect, ratio: number | null): Rect {
  if (ratio === null || rect.width <= 0 || rect.height <= 0) return rect;
  if (rect.height / rect.width > ratio) {
    const height = rect.width * ratio;
    return { left: rect.left, top: rect.top + (rect.height - height) / 2, width: rect.width, height };
  }
  const width = rect.height / ratio;
  return { left: rect.left + (rect.width - width) / 2, top: rect.top, width, height: rect.height };
}

/** 映している枠（rect）の左上から測った点を、ファインダーの箱の左上から測った点に直す。枠を縮めても映像は動かないので、箱で持てば同じ被写体を指し続ける */
export function pointInBox(rect: Rect, x: number, y: number): { x: number; y: number } {
  return { x: rect.left + x, y: rect.top + y };
}

/** 箱の左上から測った点が、映している枠（rect）の中にあるか */
export function isInRect(rect: Rect, p: { x: number; y: number }): boolean {
  return p.x >= rect.left && p.y >= rect.top && p.x <= rect.left + rect.width && p.y <= rect.top + rect.height;
}

/** タイマーの秒数。off は 0 */
export function timerSeconds(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** ズームの次の倍率。options の並び（1、2、0.5 の順）で回す。今の倍率が options になければ先頭 */
export function nextZoom(current: number, options: readonly number[]): number {
  if (options.length === 0) return 1;
  const i = options.indexOf(current);
  return options[(i + 1) % options.length];
}

/** ズームのボタンの文字（「1×」「0.5×」） */
export function zoomLabel(zoom: number): string {
  return `${zoom}×`;
}

/**
 * 実際に使うフラッシュ。iPhoneのカメラと同じく、背面と前面で選んだ設定を引き継ぎつつ、
 * いまのカメラが受け付けない設定（フラッシュのないカメラなど）のあいだは off として扱う
 */
export function resolveFlash(preferred: FlashMode, supported: readonly FlashMode[]): FlashMode {
  return supported.includes(preferred) ? preferred : "off";
}
