// 見本では写真を読み込まず、読み込みが済んだことにする
import { sampleSize } from "../sample";

export function useLookImages() {
  return {
    status: "ready" as const,
    centerDepth: 0.5,
    images: { photo: { width: () => sampleSize.width, height: () => sampleSize.height }, depth: {} },
  };
}
