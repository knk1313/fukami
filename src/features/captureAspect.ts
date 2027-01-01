import type { FlashMode } from "../../modules/fukami-depth";

/** 撮る画面で選ぶ縦横比（docs/capture.md）。縦長か横長かは、画面の向きに合わせる。センサーの比と違うときは、撮った後で真ん中から切る */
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

/**
 * 撮った写真を切る比（幅 ÷ 高さ）。切らなくてよければ null。
 * across は、画面と映像で縦長・横長が食い違っているか（開いた折りたたみの iPhone では、横長の画面に縦長の映像が届く）。
 * そのときは画面の向きに合わせるので、センサーの比の 4:3 でも切る
 */
export function shotCropRatio(photo: { width: number; height: number }, aspect: CaptureAspect, across: boolean): number | null {
  if (aspect === "4:3" && !across) return null;
  const landscape = photo.width >= photo.height !== across;
  return landscape ? aspectRatio(aspect) : 1 / aspectRatio(aspect);
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** rect の真ん中に、幅 ÷ 高さが ratio の四角を、はみ出さない最大の大きさで置く */
export function fitInside(rect: Rect, ratio: number): Rect {
  if (rect.width <= 0 || rect.height <= 0 || !(ratio > 0)) return rect;
  const width = Math.min(rect.width, rect.height * ratio);
  const height = Math.min(rect.height, rect.width / ratio);
  return { left: rect.left + (rect.width - width) / 2, top: rect.top + (rect.height - height) / 2, width, height };
}

/**
 * rect を、長い辺 ÷ 短い辺が ratio になるように真ん中から切る。縦長か横長かは rect のまま。
 * 写真の切り方（src/render/lookShader.ts の cropRect と PhotoCropper.swift）と同じ。ratio が null なら rect のまま
 */
export function cropCentered(rect: Rect, ratio: number | null): Rect {
  if (ratio === null) return rect;
  return fitInside(rect, rect.width >= rect.height ? ratio : 1 / ratio);
}

/**
 * アイコンを端末の向きに合わせて回す角度（右回りの度）を、画面に出す角度へ直す。
 * 270度は -90度にして、近いほうへ回す
 */
export function iconAngle(tilt: number): number {
  const a = ((Math.round(tilt / 90) * 90) % 360 + 360) % 360;
  return a > 180 ? a - 360 : a;
}

/** 映している枠（rect）の左上から測った点を、ファインダーの箱の左上から測った点に直す。枠を縮めても映像は動かないので、箱で持てば同じ被写体を指し続ける */
export function pointInBox(rect: Rect, x: number, y: number): { x: number; y: number } {
  return { x: rect.left + x, y: rect.top + y };
}

/** ズームの倍率を scale 倍に変えたときに、枠（rect）の中の点 p にあった被写体が移る所。映像は枠の真ん中を中心に大きくなる */
export function pointAfterZoom(rect: Rect, p: { x: number; y: number }, scale: number): { x: number; y: number } {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return { x: cx + (p.x - cx) * scale, y: cy + (p.y - cy) * scale };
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
