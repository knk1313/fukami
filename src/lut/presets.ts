import { neutralLook, type LookParams } from "./builder";

/** 最初から入れておく写りの例。自分で作るときの出発点にする */
export interface LookPreset {
  id: string;
  name: string;
  description: string;
  params: LookParams;
}

export const lookPresets: readonly LookPreset[] = [
  {
    id: "none",
    name: "そのまま",
    description: "色を変えない",
    params: neutralLook,
  },
  {
    id: "soft-negative",
    name: "やわらかいネガ",
    description: "黒が浮き、暗部は青緑、明部は暖かい",
    params: {
      ...neutralLook,
      temperature: 0.2,
      contrast: -0.15,
      saturation: -0.1,
      shadows: { hue: 190, amount: 0.5 },
      highlights: { hue: 35, amount: 0.4 },
      fade: 0.5,
    },
  },
  {
    id: "cool-slide",
    name: "冷たいリバーサル",
    description: "硬めで色が濃く、少し青い",
    params: { ...neutralLook, temperature: -0.2, contrast: 0.25, saturation: 0.2 },
  },
  {
    id: "mono",
    name: "白黒",
    description: "色を抜き、コントラストを少し上げる",
    params: { ...neutralLook, saturation: -1, contrast: 0.2, fade: 0.15 },
  },
];
