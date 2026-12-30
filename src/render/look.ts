import { noZoom, type Zoom } from "../features/zoomMath";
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
  type SkRuntimeEffect,
} from "@shopify/react-native-skia";

import type { LutTexture } from "../lut/texture";
import {
  cropRect,
  lookShaderSource,
  lookUniforms,
  SOFT_SIGMA_RATIO,
  type CropRect,
  type DepthScale,
  type HighlightRange,
  type LookUniforms,
} from "./lookShader";

/** soft の写真は、縮めてから作る（速さとメモリのため）。大きくぼかす所でしか使わないので、引き伸ばしても目立たない */
const SOFT_SCALE = 0.5;
/** soft と proxy の長い辺の上限（画素）。4800万画素の写真で、GPUのメモリを使い切らないようにする */
const WORK_LONG_SIDE = 2048;

let effect: SkRuntimeEffect | null = null;

function lookEffect(): SkRuntimeEffect {
  if (!effect) {
    effect = Skia.RuntimeEffect.Make(lookShaderSource);
    if (!effect) throw new Error("Couldn’t build the look shader");
  }
  return effect;
}

/** 写真を描くのに要る画像の組。写真を読み込んだときに1回だけ作る */
export interface LookImages {
  photo: SkImage;
  /**
   * 画面に出す大きさまで縮めた写真。拡大していないプレビューは、これから描く。
   * 元の写真から描くと、値を変えるたびに大きな画像をGPUに載せ直すことがあり、重いため。小さい写真では photo と同じもの
   */
  proxy: SkImage;
  /** SOFT_SCALE で縮めて、少しぼかした写真 */
  soft: SkImage;
  /** 深度。取れなかった写真では null */
  depth: SkImage | null;
  /** 深度の画像の値を、ピントの計算に使う単位に直す式 */
  depthScale: DepthScale;
  /** RAWの現像で、白より明るい光を収めたときの値。収めていない写真では null */
  highlight: HighlightRange | null;
}

function disposeAll(...items: ({ dispose(): void } | null | undefined)[]): void {
  for (const item of items) item?.dispose();
}

export async function loadImage(uri: string): Promise<SkImage> {
  const data = await Skia.Data.fromURI(uri);
  try {
    const image = Skia.Image.MakeImageFromEncoded(data);
    if (!image) throw new Error("Couldn’t read the image");
    return image;
  } finally {
    data.dispose();
  }
}

/** 写真を、画面に出す大きさまで縮めた画像（proxy）を作る。縮める必要がなければ、写真をそのまま返す */
export function makeProxy(photo: SkImage): SkImage {
  const scale = WORK_LONG_SIDE / Math.max(photo.width(), photo.height());
  if (scale >= 1) return photo;
  const w = Math.max(1, Math.round(photo.width() * scale));
  const h = Math.max(1, Math.round(photo.height() * scale));
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error("Couldn’t create the preview surface");
  try {
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color("transparent"));
    canvas.scale(w / photo.width(), h / photo.height());
    canvas.drawImageOptions(photo, 0, 0, FilterMode.Linear, MipmapMode.Linear);
    surface.flush();
    return surface.makeImageSnapshot();
  } finally {
    surface.dispose();
  }
}

/** 写真を縮めて少しぼかした画像（soft）を作る。GPUの画面外の面で描く */
export function makeSoft(photo: SkImage): SkImage {
  const softScale = Math.min(SOFT_SCALE, WORK_LONG_SIDE / Math.max(photo.width(), photo.height()));
  const w = Math.max(1, Math.round(photo.width() * softScale));
  const h = Math.max(1, Math.round(photo.height() * softScale));
  const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
  if (!surface) throw new Error("Couldn’t create the blur surface");
  // ぼかしの強さは、写真の座標で決める。下の canvas.scale が、縮めた面の大きさに合わせて縮める
  const sigma = Math.max(photo.width(), photo.height()) * SOFT_SIGMA_RATIO;
  const blur = Skia.ImageFilter.MakeBlur(sigma, sigma, TileMode.Clamp, null);
  const paint = Skia.Paint();
  try {
    paint.setImageFilter(blur);
    const canvas = surface.getCanvas();
    // 使い回されるGPUの面に前の絵が残らないよう、描く前に透明で消す
    canvas.clear(Skia.Color("transparent"));
    canvas.scale(softScale, softScale);
    canvas.drawImage(photo, 0, 0, paint);
    surface.flush();
    return surface.makeImageSnapshot();
  } finally {
    disposeAll(paint, blur, surface);
  }
}

/** LUTの画素の並びから、GPUで読む画像を作る */
export function makeLutImage(texture: LutTexture): SkImage {
  const data = Skia.Data.fromBytes(texture.pixels);
  try {
    const image = Skia.Image.MakeImage(
      { width: texture.width, height: texture.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
      data,
      texture.width * 4,
    );
    if (!image) throw new Error("Couldn’t create the LUT image");
    return image;
  } finally {
    data.dispose();
  }
}

/** 深度の画像で、写真の画素 (x, y) の値（0〜1、白いほど近い）を読む。ピントに使うときは depthUnit で直す */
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
 * screenScale は、写真の1画素を、面の何画素で描くか（プレビュー用）。渡すと、proxy で足りるときは proxy から描き、
 * 足りないときは元の写真を、縮小のモアレやギラつきを抑えて描く。等倍の書き出しでは渡さない
 */
export function drawLook(
  canvas: SkCanvas,
  images: LookImages,
  lut: SkImage,
  uniforms: LookUniforms,
  options?: { screenScale?: number; rect?: CropRect; samples?: number },
): void {
  const { photo, soft, depth, depthScale, highlight } = images;
  const w = photo.width();
  const h = photo.height();
  const clamp = TileMode.Clamp;
  const linear = FilterMode.Linear;
  const noMip = MipmapMode.None;
  const screenScale = options?.screenScale;
  const useProxy = screenScale !== undefined && images.proxy !== photo && screenScale <= images.proxy.width() / w;
  const photoImage = useProxy ? images.proxy : photo;
  // 読む画像を半分より小さく描くときは、細かい模様がギラつかないように、縮小用の画像（ミップマップ）を使う。
  // 止まっているプレビューでは、proxy は画面とほぼ同じ細かさなので使わない
  const shrink = screenScale === undefined ? 1 : (screenScale * w) / photoImage.width();
  const photoMip = screenScale !== undefined && (!useProxy || shrink < 0.5) ? MipmapMode.Linear : noMip;

  const photoMatrix = Skia.Matrix().scale(w / photoImage.width(), h / photoImage.height());
  const softMatrix = Skia.Matrix().scale(w / soft.width(), h / soft.height());
  // 深度がない写真でも、子のシェーダーの数はそろえる（hasDepth が0なら読まない）
  const depthImage = depth ?? soft;
  const depthMatrix = Skia.Matrix().scale(w / depthImage.width(), h / depthImage.height());

  const photoShader = photoImage.makeShaderOptions(clamp, clamp, linear, photoMip, photoMatrix);
  const softShader = soft.makeShaderOptions(clamp, clamp, linear, noMip, softMatrix);
  const depthShader = depthImage.makeShaderOptions(clamp, clamp, linear, noMip, depthMatrix);
  // LUTは、補間で隣の層が混ざらないように、画素の座標のまま線形で読む
  const lutShader = lut.makeShaderOptions(clamp, clamp, linear, noMip);

  const shader = lookEffect().makeShaderWithChildren(
    lookUniforms({ ...uniforms, hasDepth: uniforms.hasDepth && depth !== null }, { width: w, height: h, longSide: Math.max(w, h), depthScale, samples: options?.samples, highlight }),
    [photoShader, softShader, depthShader, lutShader],
  );
  const paint = Skia.Paint();
  const area = options?.rect ?? { x: 0, y: 0, width: w, height: h };
  try {
    paint.setShader(shader);
    canvas.drawRect(Skia.XYWHRect(area.x, area.y, area.width, area.height), paint);
  } finally {
    disposeAll(paint, shader, photoShader, softShader, depthShader, lutShader, photoMatrix, softMatrix, depthMatrix);
  }
}

/**
 * 画面に出す大きさ（view の幅・高さ）に収めた画像を作る。
 * 絵を記録して画面に再生する方法（SkPicture）では、実機で何も描かれなかったので、保存と同じ、画面の外の面に描いて画像にする。
 * 面の大きさは、画面の画素の数（pixelRatio 倍）にして、くっきり出す
 */
export function makePreviewImage(
  images: LookImages,
  lut: SkImage,
  uniforms: LookUniforms,
  viewWidth: number,
  viewHeight: number,
  pixelRatio: number,
  zoom: Zoom = noZoom,
  samples?: number,
): { image: SkImage; scale: number; offsetX: number; offsetY: number; rect: CropRect } {
  // 切り出すフィルターでは、切り出した後の四角を画面に収める
  const rect = cropRect(images.photo.width(), images.photo.height(), uniforms.crop);
  const scale = Math.min(viewWidth / rect.width, viewHeight / rect.height);
  const offsetX = (viewWidth - rect.width * scale) / 2;
  const offsetY = (viewHeight - rect.height * scale) / 2;

  const surfaceWidth = Math.max(1, Math.round(viewWidth * pixelRatio));
  const surfaceHeight = Math.max(1, Math.round(viewHeight * pixelRatio));
  const surface = Skia.Surface.MakeOffscreen(surfaceWidth, surfaceHeight) ?? Skia.Surface.Make(surfaceWidth, surfaceHeight);
  if (!surface) throw new Error("Couldn’t create the preview surface");
  let snapshot: SkImage | null = null;
  try {
    const canvas = surface.getCanvas();
    // 使い回されるGPUの面に前の写真が残らないよう、描く前に透明で消す
    canvas.clear(Skia.Color("transparent"));
    canvas.scale(pixelRatio, pixelRatio);
    // 拡大：画面の真ん中を中心に k 倍にして、tx・ty だけ動かす。見えている所だけを、画面の細かさで描く
    canvas.translate(viewWidth / 2 + zoom.tx, viewHeight / 2 + zoom.ty);
    canvas.scale(zoom.k, zoom.k);
    canvas.translate(-viewWidth / 2, -viewHeight / 2);
    canvas.translate(offsetX, offsetY);
    canvas.scale(scale, scale);
    canvas.translate(-rect.x, -rect.y);
    drawLook(canvas, images, lut, uniforms, { screenScale: scale * zoom.k * pixelRatio, rect, samples });
    surface.flush();
    // 外の面のGPUの画像のままでは、画面の描画に渡すと黒くなるので、CPUの画像にしてから渡す
    snapshot = surface.makeImageSnapshot();
    const cpu = snapshot.makeNonTextureImage();
    if (cpu && cpu !== snapshot) {
      snapshot.dispose();
      snapshot = null;
      return { image: cpu, scale, offsetX, offsetY, rect };
    }
    const image = snapshot;
    snapshot = null;
    return { image, scale, offsetX, offsetY, rect };
  } finally {
    disposeAll(snapshot, surface);
  }
}

/** 元の大きさで写りを当て、JPEGのバイト列にする。粒子や細かい模様が潰れないよう、既定は高品質（98）にする */
export function renderToJpeg(images: LookImages, lut: SkImage, uniforms: LookUniforms, quality = 98): Uint8Array {
  const rect = cropRect(images.photo.width(), images.photo.height(), uniforms.crop);
  const surface = Skia.Surface.MakeOffscreen(rect.width, rect.height) ?? Skia.Surface.Make(rect.width, rect.height);
  if (!surface) throw new Error("Couldn’t create the export surface");
  let snapshot: SkImage | null = null;
  try {
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color("transparent"));
    canvas.translate(-rect.x, -rect.y);
    drawLook(canvas, images, lut, uniforms, { rect });
    surface.flush();
    snapshot = surface.makeImageSnapshot();
    return snapshot.encodeToBytes(ImageFormat.JPEG, quality);
  } finally {
    disposeAll(snapshot, surface);
  }
}
