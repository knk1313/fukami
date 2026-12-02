import {
  AlphaType,
  ColorType,
  FilterMode,
  ImageFormat,
  MipmapMode,
  Skia,
  TileMode,
  type SkCanvas,
  type SkImage,
  type SkPicture,
  type SkRuntimeEffect,
} from "@shopify/react-native-skia";

import type { LutTexture } from "../lut/texture";
import { lookShaderSource, lookUniforms, type LookUniforms } from "./lookShader";

/** ぼかしは、写真を縮めてから作る（速さとメモリのため）。引き伸ばして使っても、ぼけなので目立たない */
const BLUR_SCALE = 0.25;
/** ぼけの大きさ。写真の長い辺に対する割合 */
const BLUR_SIGMA_RATIO = 0.012;

let effect: SkRuntimeEffect | null = null;

function lookEffect(): SkRuntimeEffect {
  if (!effect) {
    effect = Skia.RuntimeEffect.Make(lookShaderSource);
    if (!effect) throw new Error("写りのシェーダーを作れませんでした");
  }
  return effect;
}

/** 写真を描くのに要る画像の組。写真を読み込んだときに1回だけ作る */
export interface LookImages {
  photo: SkImage;
  /** BLUR_SCALE で縮めた、ぼかした写真 */
  blurred: SkImage;
  /** 深度。取れなかった写真では null */
  depth: SkImage | null;
}

export async function loadImage(uri: string): Promise<SkImage> {
  const data = await Skia.Data.fromURI(uri);
  const image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) throw new Error("画像を読めませんでした");
  return image;
}

/** 写真をぼかした画像を作る。GPUの画面外の面で描く */
export function makeBlurred(photo: SkImage): SkImage {
  const w = Math.max(1, Math.round(photo.width() * BLUR_SCALE));
  const h = Math.max(1, Math.round(photo.height() * BLUR_SCALE));
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error("ぼかし用の面を作れませんでした");
  // ぼかしの強さは、写真の座標で決める。下の canvas.scale が、縮めた面の大きさに合わせて縮める
  const sigma = Math.max(photo.width(), photo.height()) * BLUR_SIGMA_RATIO;
  const paint = Skia.Paint();
  paint.setImageFilter(Skia.ImageFilter.MakeBlur(sigma, sigma, TileMode.Clamp, null));
  const canvas = surface.getCanvas();
  canvas.scale(BLUR_SCALE, BLUR_SCALE);
  canvas.drawImage(photo, 0, 0, paint);
  surface.flush();
  return surface.makeImageSnapshot();
}

/** LUTの画素の並びから、GPUで読む画像を作る */
export function makeLutImage(texture: LutTexture): SkImage {
  const data = Skia.Data.fromBytes(texture.pixels);
  const image = Skia.Image.MakeImage(
    { width: texture.width, height: texture.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
    data,
    texture.width * 4,
  );
  if (!image) throw new Error("LUTの画像を作れませんでした");
  return image;
}

/** 深度の画像で、写真の画素 (x, y) の値（0〜1、白いほど近い）を読む */
export function readDepthAt(depth: SkImage, photo: SkImage, x: number, y: number): number | null {
  const dx = Math.min(depth.width() - 1, Math.max(0, Math.floor((x / photo.width()) * depth.width())));
  const dy = Math.min(depth.height() - 1, Math.max(0, Math.floor((y / photo.height()) * depth.height())));
  const pixels = depth.readPixels(dx, dy, {
    width: 1,
    height: 1,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!pixels) return null;
  return pixels[0] / 255;
}

/**
 * 写真の画素の座標系（0,0 から photo の幅・高さ）に、写りを当てた写真を描く。
 * 画面に出すときは、呼ぶ側で canvas を縮めてから呼ぶ。
 */
export function drawLook(canvas: SkCanvas, images: LookImages, lut: SkImage, uniforms: LookUniforms): void {
  const { photo, blurred, depth } = images;
  const w = photo.width();
  const h = photo.height();
  const clamp = TileMode.Clamp;
  const linear = FilterMode.Linear;
  const noMip = MipmapMode.None;

  const photoShader = photo.makeShaderOptions(clamp, clamp, linear, noMip);
  const blurredShader = blurred.makeShaderOptions(
    clamp,
    clamp,
    linear,
    noMip,
    Skia.Matrix().scale(w / blurred.width(), h / blurred.height()),
  );
  // 深度がない写真でも、子のシェーダーの数はそろえる（hasDepth が0なら読まない）
  const depthImage = depth ?? blurred;
  const depthShader = depthImage.makeShaderOptions(
    clamp,
    clamp,
    linear,
    noMip,
    Skia.Matrix().scale(w / depthImage.width(), h / depthImage.height()),
  );
  // LUTは、補間で隣の層が混ざらないように、画素の座標のまま線形で読む
  const lutShader = lut.makeShaderOptions(clamp, clamp, linear, noMip);

  const shader = lookEffect().makeShaderWithChildren(
    lookUniforms({ ...uniforms, hasDepth: uniforms.hasDepth && depth !== null }),
    [photoShader, blurredShader, depthShader, lutShader],
  );
  const paint = Skia.Paint();
  paint.setShader(shader);
  canvas.drawRect(Skia.XYWHRect(0, 0, w, h), paint);
}

/** 画面に出す大きさ（view の幅・高さ）に収めた絵を作る */
export function makePreviewPicture(
  images: LookImages,
  lut: SkImage,
  uniforms: LookUniforms,
  viewWidth: number,
  viewHeight: number,
): { picture: SkPicture; scale: number; offsetX: number; offsetY: number } {
  const w = images.photo.width();
  const h = images.photo.height();
  const scale = Math.min(viewWidth / w, viewHeight / h);
  const offsetX = (viewWidth - w * scale) / 2;
  const offsetY = (viewHeight - h * scale) / 2;

  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, viewWidth, viewHeight));
  canvas.translate(offsetX, offsetY);
  canvas.scale(scale, scale);
  drawLook(canvas, images, lut, uniforms);
  return { picture: recorder.finishRecordingAsPicture(), scale, offsetX, offsetY };
}

/** 元の大きさで写りを当て、JPEGのバイト列にする */
export function renderToJpeg(images: LookImages, lut: SkImage, uniforms: LookUniforms, quality = 95): Uint8Array {
  const w = images.photo.width();
  const h = images.photo.height();
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error("書き出し用の面を作れませんでした");
  drawLook(surface.getCanvas(), images, lut, uniforms);
  surface.flush();
  return surface.makeImageSnapshot().encodeToBytes(ImageFormat.JPEG, quality);
}
