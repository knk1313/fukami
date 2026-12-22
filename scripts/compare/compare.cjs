#!/usr/bin/env node
/**
 * 写りの見比べの画像を作る（CI の look-compare ワークフローで使う）。
 *
 * アプリは動かさず、アプリと同じコード（src/lut の LUT と src/render/lookShader.ts のシェーダー）を
 * Node で動かす。シェーダーは、アプリの Skia と同じ SkSL を CanvasKit（Skia の WebAssembly 版）で描く。
 *
 * 使い方：
 *   node compare.cjs prepare <photos.json> <写真のフォルダ>
 *     写真のフォルダにない写真を、photos.json の image から取ってきて、長い辺 PREPARED_LONG_SIDE に縮めて置く
 *   node compare.cjs render <tsc で書き出した src のフォルダ> <写真のフォルダ> <photos.json> <出力のフォルダ>
 *     写真ごとに、None と、src/lut/presets.ts の写り（lookPresets の順）を描いて JPEG で書き出す。
 *     見本の写真には深度がないので、ぼけは作り物の深度（makeSyntheticDepth）で付ける
 *
 * CanvasKit は、環境変数 CANVASKIT_DIR の node_modules から読む（なければ、ふつうに require する）。
 */
const fs = require("node:fs");
const path = require("node:path");

/** リポジトリに置く写真の長い辺（画素） */
const PREPARED_LONG_SIDE = 2400;
/**
 * 見比べに描く大きさ（長い辺の画素）。PR で並べて見るのに十分な大きさ。
 * ぼけは CPU で描くと重く、1600 では1枚に100秒ほどかかったので、ここまで小さくする
 */
const RENDER_LONG_SIDE = 800;
/** アプリの仕上げる画面と同じ LUT の格子の数（src/screens/EditScreen.tsx の LUT_SIZE） */
const LUT_SIZE = 33;
/** カメラで撮った写真の縦横比（iPhone の 4:3）。写真を、撮った写真と同じ形に切ってから写りを当てる */
const CAPTURE_RATIO = 4 / 3;
/**
 * 見本の写真には深度がないので、ぼけを見るための作り物の深度を当てる。
 * 上ほど遠く（0）、下ほど近く（1）なる縦のグラデーション。風景の写真なら、空や山が奥、手前の水面や地面が近くになる。
 * ピントは下から4分の1の高さに合わせる。上はピントより奥のぼけ、いちばん下は手前のぼけになる
 */
const SYNTHETIC_FOCUS = 0.75;
/** 作り物の深度で、ぼけずに残すピントの幅（アプリのピントの範囲のスライダーと同じ単位） */
const SYNTHETIC_FOCUS_RANGE = 0.05;
/** 作り物の深度の画像の大きさ（長い辺の画素）。なめらかなグラデーションなので小さくてよい */
const SYNTHETIC_DEPTH_LONG_SIDE = 256;

function loadCanvasKit() {
  const dir = process.env.CANVASKIT_DIR;
  const pkg = require.resolve("canvaskit-wasm/package.json", dir ? { paths: [dir] } : undefined);
  // JPEG を書き出せるのは full の版だけ
  const bin = path.join(path.dirname(pkg), "bin", "full");
  return require(path.join(bin, "canvaskit.js"))({ locateFile: (file) => path.join(bin, file) });
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** 画像を、長い辺が longSide になるように縮めた面に描く。ratio を渡したら、真ん中からその縦横比に切る */
function drawScaled(CK, image, longSide, ratio) {
  let sx = 0;
  let sy = 0;
  let sw = image.width();
  let sh = image.height();
  if (ratio) {
    const landscape = sw >= sh;
    const long = landscape ? sw : sh;
    const short = landscape ? sh : sw;
    const cropShort = Math.min(short, Math.round(long / ratio));
    const cropLong = Math.min(long, Math.round(cropShort * ratio));
    const w = landscape ? cropLong : cropShort;
    const h = landscape ? cropShort : cropLong;
    sx = Math.round((sw - w) / 2);
    sy = Math.round((sh - h) / 2);
    sw = w;
    sh = h;
  }
  const scale = Math.min(1, longSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const surface = CK.MakeSurface(w, h);
  if (!surface) throw new Error("面を作れませんでした");
  const paint = new CK.Paint();
  surface
    .getCanvas()
    .drawImageRectOptions(image, CK.XYWHRect(sx, sy, sw, sh), CK.XYWHRect(0, 0, w, h), CK.FilterMode.Linear, CK.MipmapMode.Linear, paint);
  surface.flush();
  const out = surface.makeImageSnapshot();
  paint.delete();
  return { surface, image: out };
}

async function prepare(photosJson, photosDir) {
  const CK = await loadCanvasKit();
  fs.mkdirSync(photosDir, { recursive: true });
  for (const photo of readJson(photosJson)) {
    const file = path.join(photosDir, `${photo.id}.jpg`);
    if (fs.existsSync(file)) continue;
    const res = await fetch(photo.image);
    if (!res.ok) throw new Error(`${photo.image} を取れませんでした（${res.status}）`);
    const image = CK.MakeImageFromEncoded(new Uint8Array(await res.arrayBuffer()));
    if (!image) throw new Error(`${photo.image} を読めませんでした`);
    const { surface, image: scaled } = drawScaled(CK, image, PREPARED_LONG_SIDE, null);
    fs.writeFileSync(file, scaled.encodeToBytes(CK.ImageFormat.JPEG, 90));
    console.log(`${file}: ${scaled.width()}x${scaled.height()}`);
    surface.delete();
  }
}

/** src/render/look.ts の makeSoft と同じ：半分に縮めて、写真の長い辺に比べた強さでぼかす */
function makeSoft(CK, photo, softSigmaRatio) {
  const softScale = 0.5;
  const w = Math.max(1, Math.round(photo.width() * softScale));
  const h = Math.max(1, Math.round(photo.height() * softScale));
  const surface = CK.MakeSurface(w, h);
  const sigma = Math.max(photo.width(), photo.height()) * softSigmaRatio;
  const paint = new CK.Paint();
  paint.setImageFilter(CK.ImageFilter.MakeBlur(sigma, sigma, CK.TileMode.Clamp, null));
  const canvas = surface.getCanvas();
  canvas.scale(softScale, softScale);
  canvas.drawImage(photo, 0, 0, paint);
  surface.flush();
  return surface.makeImageSnapshot();
}

/** src/render/look.ts の makeLutImage と同じ */
function makeLutImage(CK, texture) {
  const image = CK.MakeImage(
    { width: texture.width, height: texture.height, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB },
    texture.pixels,
    texture.width * 4,
  );
  if (!image) throw new Error("LUTの画像を作れませんでした");
  return image;
}

/** SYNTHETIC_FOCUS の説明にある、作り物の深度の画像（白いほど近い） */
function makeSyntheticDepth(CK, photo) {
  const scale = SYNTHETIC_DEPTH_LONG_SIDE / Math.max(photo.width(), photo.height());
  const w = Math.max(1, Math.round(photo.width() * scale));
  const h = Math.max(1, Math.round(photo.height() * scale));
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = Math.round((y / (h - 1)) * 255);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      pixels[i] = v;
      pixels[i + 1] = v;
      pixels[i + 2] = v;
      pixels[i + 3] = 255;
    }
  }
  const image = CK.MakeImage(
    { width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB },
    pixels,
    w * 4,
  );
  if (!image) throw new Error("作り物の深度の画像を作れませんでした");
  return image;
}

/**
 * src/render/look.ts の drawLook と renderToJpeg を合わせたもの。深度は makeSyntheticDepth の作り物を使う。
 * look.preset がない「None」は、アプリと同じく、色も効果も当てずに、ぼけだけを付ける
 */
function renderLook(CK, effect, modules, photo, soft, depth, look) {
  const { buildLut, neutralLook } = modules.builder;
  const { lutToTexture } = modules.texture;
  const { lookUniforms, effectUniforms, cropRect } = modules.lookShader;
  const { lookPresets, neutralEffects } = modules.presets;
  const preset = look.preset;
  // None のぼかしの強さは、アプリの仕上げる画面が最初に入れる値（先頭の写りの値）と同じにする
  const blurFrom = preset ?? lookPresets[0];
  const uniforms = {
    lutSize: LUT_SIZE,
    lutStrength: 1,
    hasDepth: true,
    focusDepth: SYNTHETIC_FOCUS,
    focusRange: SYNTHETIC_FOCUS_RANGE,
    // 変える前の版が、レンズの数字から決めていた頃のものでも描けるようにする
    blurAmount: blurFrom.blurAmount ?? modules.presets.blurAmountFor(blurFrom.lens),
    ...effectUniforms(preset ? preset.effects : neutralEffects, 1),
  };
  const lut = makeLutImage(CK, lutToTexture(buildLut(preset ? preset.params : neutralLook, LUT_SIZE)));
  const w = photo.width();
  const h = photo.height();
  const clamp = CK.TileMode.Clamp;
  const linear = CK.FilterMode.Linear;
  const noMip = CK.MipmapMode.None;
  const softMatrix = CK.Matrix.scaled(w / soft.width(), h / soft.height());
  const children = [
    photo.makeShaderOptions(clamp, clamp, linear, noMip),
    soft.makeShaderOptions(clamp, clamp, linear, noMip, softMatrix),
    depth.makeShaderOptions(clamp, clamp, linear, noMip, CK.Matrix.scaled(w / depth.width(), h / depth.height())),
    lut.makeShaderOptions(clamp, clamp, linear, noMip),
  ];
  const frame = { width: w, height: h, longSide: Math.max(w, h), depthScale: { scale: 1, offset: 0 } };
  const shader = effect.makeShaderWithChildren(lookUniforms(uniforms, frame), children);
  const rect = cropRect(w, h, uniforms.crop ?? null);
  const surface = CK.MakeSurface(rect.width, rect.height);
  const canvas = surface.getCanvas();
  canvas.translate(-rect.x, -rect.y);
  const paint = new CK.Paint();
  paint.setShader(shader);
  canvas.drawRect(CK.XYWHRect(0, 0, w, h), paint);
  surface.flush();
  const bytes = surface.makeImageSnapshot().encodeToBytes(CK.ImageFormat.JPEG, 88);
  paint.delete();
  shader.delete();
  for (const c of children) c.delete();
  lut.delete();
  surface.delete();
  return bytes;
}

async function render(srcDir, photosDir, photosJson, outDir) {
  const CK = await loadCanvasKit();
  const load = (rel) => require(path.resolve(srcDir, rel));
  const modules = {
    builder: load("lut/builder.js"),
    texture: load("lut/texture.js"),
    presets: load("lut/presets.js"),
    lookShader: load("render/lookShader.js"),
  };
  const effect = CK.RuntimeEffect.Make(modules.lookShader.lookShaderSource, (err) => console.error(err));
  if (!effect) throw new Error("写りのシェーダーを作れませんでした");
  fs.mkdirSync(outDir, { recursive: true });
  const looks = [{ id: "none", name: "None" }, ...modules.presets.lookPresets.map((p) => ({ id: p.id, name: p.name, preset: p }))];
  const manifest = { looks: looks.map(({ id, name }) => ({ id, name })), photos: [] };
  for (const photo of readJson(photosJson)) {
    const source = CK.MakeImageFromEncoded(fs.readFileSync(path.join(photosDir, `${photo.id}.jpg`)));
    if (!source) throw new Error(`${photo.id}.jpg を読めませんでした`);
    const { surface, image } = drawScaled(CK, source, RENDER_LONG_SIDE, CAPTURE_RATIO);
    const soft = makeSoft(CK, image, modules.lookShader.SOFT_SIGMA_RATIO);
    const depth = makeSyntheticDepth(CK, image);
    for (const look of looks) {
      const started = Date.now();
      fs.writeFileSync(path.join(outDir, `${photo.id}-${look.id}.jpg`), renderLook(CK, effect, modules, image, soft, depth, look));
      console.log(`${photo.id}-${look.id}: ${Date.now() - started}ms`);
    }
    manifest.photos.push({ id: photo.id, title: photo.title });
    depth.delete();
    soft.delete();
    surface.delete();
    source.delete();
  }
  fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`${outDir}: ${manifest.photos.length} 枚 × ${looks.length} 種類`);
}

const [command, ...args] = process.argv.slice(2);
const run = command === "prepare" ? prepare(...args) : command === "render" ? render(...args) : Promise.reject(new Error("使い方は scripts/compare/compare.cjs の先頭を見てください"));
run.catch((err) => {
  console.error(err);
  process.exit(1);
});
