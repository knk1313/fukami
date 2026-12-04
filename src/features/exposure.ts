/**
 * 撮る画面の露出・ホワイトバランス・ピントの札と調整（docs/capture.md）で使う、値の並びと見せ方。
 * スライダーは、写真で使い慣れた刻み（1/3段）の位置を動かす
 */

import type { CameraControlRanges, CameraStatusEvent, ManualExposure } from "../../modules/fukami-depth";

/** 札を触ると開く調整の種類 */
export type ControlKind = "iso" | "shutter" | "whiteBalance" | "bias" | "focus";

/** 撮る前の指定。null は端末に任せる */
export interface CameraControls {
  manualExposure: ManualExposure | null;
  exposureBias: number;
  whiteBalance: number | null;
  lensPosition: number | null;
}

export const autoControls: CameraControls = {
  manualExposure: null,
  exposureBias: 0,
  whiteBalance: null,
  lensPosition: null,
};

/** ISO の1/3段の刻み */
export const ISO_STOPS = [
  25, 32, 40, 50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000,
  5000, 6400, 8000, 10000, 12800,
] as const;

/** シャッター速度（秒）の1/3段の刻み。速い順 */
export const SHUTTER_STOPS = [
  1 / 8000, 1 / 6400, 1 / 5000, 1 / 4000, 1 / 3200, 1 / 2500, 1 / 2000, 1 / 1600, 1 / 1250, 1 / 1000, 1 / 800, 1 / 640,
  1 / 500, 1 / 400, 1 / 320, 1 / 250, 1 / 200, 1 / 160, 1 / 125, 1 / 100, 1 / 80, 1 / 60, 1 / 50, 1 / 40, 1 / 30, 1 / 25,
  1 / 20, 1 / 15, 1 / 13, 1 / 10, 1 / 8, 1 / 6, 1 / 5, 1 / 4, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.3, 1.6, 2,
] as const;

/** ホワイトバランスの色温度（K）の範囲と刻み */
export const WHITE_BALANCE_RANGE = { min: 2500, max: 10000, step: 100 } as const;

/** 露出補正の範囲の上限（段）。端末がもっと広くても、ここまでにする */
export const BIAS_LIMIT = 3;

/**
 * 刻みのうち、端末の範囲 [min, max] に入るものを並べる。両端には端末の端の値を置く
 * （端末の下限が32、上限が3072なら、32, 40, …, 2500, 3072）
 */
export function stopsWithin(stops: readonly number[], min: number, max: number): number[] {
  if (!(max > min)) return [min];
  // 端の値とほとんど同じ刻みは、端の値にまとめる（1/3段の1割ほど）
  const near = (a: number, b: number) => Math.abs(Math.log2(a / b)) < 0.035;
  const inner = stops.filter((s) => s > min && s < max && !near(s, min) && !near(s, max));
  return [min, ...inner, max];
}

/** value に一番近い刻みの位置。比で比べる（1/3段の刻みは等比のため） */
export function nearestIndex(stops: readonly number[], value: number): number {
  let best = 0;
  let bestDistance = Infinity;
  stops.forEach((s, i) => {
    const distance = Math.abs(Math.log(s / value));
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return best;
}

/**
 * シャッター速度を「1/125」「0.5秒」のように書く。
 * 1/3段の刻みとほとんど同じ値（2%以内）は、刻みの値で書く（1/6400 が丸めで 1/6402 にならないように）
 */
export function formatShutter(seconds: number): string {
  if (!(seconds > 0)) return "—";
  const stop = SHUTTER_STOPS[nearestIndex(SHUTTER_STOPS, seconds)];
  if (Math.abs(Math.log(stop / seconds)) < Math.log(1.02)) seconds = stop;
  if (seconds <= 0.25) return `1/${Math.round(1 / seconds)}`;
  const rounded = Math.round(seconds * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}秒`;
}

export function formatIso(iso: number): string {
  return `${Math.round(iso)}`;
}

/** 色温度を50Kの刻みで書く。札の数字が細かく揺れないように */
export function formatKelvin(kelvin: number | undefined): string {
  if (kelvin === undefined || !Number.isFinite(kelvin)) return "—";
  return `${Math.round(kelvin / 50) * 50}K`;
}

/** 段の数を「+0.3」「0.0」「−1.0」のように書く */
export function formatStops(stops: number): string {
  const rounded = Math.round(stops * 10) / 10;
  if (rounded === 0) return "0.0";
  return rounded > 0 ? `+${rounded.toFixed(1)}` : `−${Math.abs(rounded).toFixed(1)}`;
}

/** ピントの位置（0〜1）を、0〜100で書く */
export function formatLens(position: number): string {
  return `${Math.round(position * 100)}`;
}

/** 露出補正の範囲。端末の範囲と ±BIAS_LIMIT の狭いほう */
export function biasRange(ranges: Pick<CameraControlRanges, "minBias" | "maxBias">): { min: number; max: number } {
  return { min: Math.max(-BIAS_LIMIT, ranges.minBias), max: Math.min(BIAS_LIMIT, ranges.maxBias) };
}

/** 札に出す文字。端末に任せている値には「自動」の印を付ける（見た目は札の部品が決める） */
export interface ChipText {
  kind: ControlKind;
  label: string;
  value: string;
  auto: boolean;
}

/** 今の値から、札に出す文字を作る。値がまだ届いていないときは「—」にする */
export function chipTexts(status: CameraStatusEvent | null): ChipText[] {
  const dash = "—";
  return [
    { kind: "iso", label: "ISO", value: status ? formatIso(status.iso) : dash, auto: status?.exposureAuto ?? true },
    {
      kind: "shutter",
      label: "SS",
      value: status ? formatShutter(status.duration) : dash,
      auto: status?.exposureAuto ?? true,
    },
    {
      kind: "whiteBalance",
      label: "WB",
      value: status ? formatKelvin(status.whiteBalance) : dash,
      auto: status?.whiteBalanceAuto ?? true,
    },
    {
      kind: "bias",
      // 手動の露出では露出補正が効かないので、代わりに測った明るさとの差を出す
      label: status && !status.exposureAuto ? "測光" : "EV",
      value: status ? formatStops(status.exposureAuto ? status.exposureBias : status.exposureOffset) : dash,
      auto: false,
    },
    {
      kind: "focus",
      label: status && !status.focusAuto ? "MF" : "AF",
      value: status && !status.focusAuto ? formatLens(status.lensPosition) : "",
      auto: false,
    },
  ];
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/** 手動の露出に切り替えるときの最初の値。端末が今選んでいる値を、端末の範囲に収めて使う */
export function seedExposure(status: CameraStatusEvent | null, ranges: CameraControlRanges): ManualExposure {
  return {
    iso: clamp(status?.iso ?? 100, ranges.minISO, ranges.maxISO),
    duration: clamp(status?.duration ?? 1 / 60, ranges.minDuration, ranges.maxDuration),
  };
}

/** 手動のホワイトバランスに切り替えるときの最初の色温度。今の値を刻みに丸める。読めないときは5500K */
export function seedWhiteBalance(status: CameraStatusEvent | null): number {
  const { min, max, step } = WHITE_BALANCE_RANGE;
  const kelvin = status?.whiteBalance;
  if (kelvin === undefined || !Number.isFinite(kelvin)) return 5500;
  return clamp(Math.round(kelvin / step) * step, min, max);
}

/** 手動のピントに切り替えるときの最初の位置。今の位置を使う */
export function seedLens(status: CameraStatusEvent | null): number {
  return clamp(status?.lensPosition ?? 0.5, 0, 1);
}
