// 見本では描かず、写真を画面に収めたときの位置と倍率だけを返す
import { sampleSize } from "../sample";

export const makeLutImage = () => ({ dispose: () => {} });

export function makePreviewPicture(_images: unknown, _lut: unknown, _uniforms: unknown, width: number, height: number) {
  const scale = Math.min(width / sampleSize.width, height / sampleSize.height);
  return {
    picture: {},
    scale,
    offsetX: (width - sampleSize.width * scale) / 2,
    offsetY: (height - sampleSize.height * scale) / 2,
  };
}

export const readDepthAt = () => 0.4;
export const renderToJpeg = () => new Uint8Array();
