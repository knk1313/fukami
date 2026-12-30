/** @jest-environment node */
import type { HighlightRange } from "../modules/fukami-depth";
import { buildLut, lutToTexture, neutralLook } from "../src/lut";
import { cocRadius, lookShaderSource, lookUniforms, type LookUniforms } from "../src/render/lookShader";

/** 描く絵の一辺（画素） */
const SIZE = 96;

type Rgb = [number, number, number];
type PixelAt = (x: number, y: number) => Rgb;

let CK: any;
let effect: any;
let compileError = "";

beforeAll(async () => {
  // scripts/compare/compare.cjs と同じ full の版を読む。wasm は、canvaskit.js が自分の隣から読む
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- wasm の初期化の関数は require で読む
  CK = await require("canvaskit-wasm/bin/full/canvaskit.js")();
  effect = CK.RuntimeEffect.Make(lookShaderSource, (err: string) => (compileError = err));
});

function imageInfo(width: number, height: number) {
  return { width, height, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB };
}

function makeImage(width: number, height: number, pixels: Uint8Array) {
  return CK.MakeImage(imageInfo(width, height), pixels, width * 4);
}

/** SIZE × SIZE の不透明な絵の画素を作る */
function fill(at: PixelAt): Uint8Array {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) pixels.set([...at(x, y), 255], (y * SIZE + x) * 4);
  }
  return pixels;
}

/** 写真と深度にシェーダーを当てて、結果の画素を読む。soft は写真そのもの */
function render(photoAt: PixelAt, depthAt: (x: number, y: number) => number, u: Partial<LookUniforms>, highlight: HighlightRange | null = null): Uint8Array {
  const uniforms: LookUniforms = {
    lutSize: 17,
    lutStrength: 1,
    hasDepth: true,
    focusDepth: 0,
    focusRange: 0,
    blurAmount: 1,
    vignette: 0,
    clarity: 0,
    glow: 0,
    grain: 0,
    catsEye: 0,
    microContrast: 0,
    bokehRim: 0,
    crop: null,
    ...u,
  };
  const texture = lutToTexture(buildLut(neutralLook, 17));
  const images = [
    makeImage(SIZE, SIZE, fill(photoAt)),
    makeImage(SIZE, SIZE, fill(photoAt)),
    makeImage(SIZE, SIZE, fill((x, y) => [depthAt(x, y), depthAt(x, y), depthAt(x, y)])),
    makeImage(texture.width, texture.height, texture.pixels),
  ];
  const children = images.map((image) => image.makeShaderOptions(CK.TileMode.Clamp, CK.TileMode.Clamp, CK.FilterMode.Linear, CK.MipmapMode.None));
  const frame = { width: SIZE, height: SIZE, longSide: SIZE, depthScale: { scale: 1, offset: 0 }, samples: 48, highlight };
  const shader = effect.makeShaderWithChildren(lookUniforms(uniforms, frame), children);
  const surface = CK.MakeSurface(SIZE, SIZE);
  const paint = new CK.Paint();
  paint.setShader(shader);
  surface.getCanvas().drawRect(CK.XYWHRect(0, 0, SIZE, SIZE), paint);
  surface.flush();
  const snapshot = surface.makeImageSnapshot();
  const out = new Uint8Array(snapshot.readPixels(0, 0, imageInfo(SIZE, SIZE)));
  for (const o of [snapshot, paint, shader, ...children, ...images, surface]) o.delete();
  return out;
}

const pixel = (pixels: Uint8Array, x: number, y: number) => Array.from(pixels.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3));

/** 色の違いが分かる模様 */
const pattern: PixelAt = (x, y) => [(x * 255) / (SIZE - 1), (y * 255) / (SIZE - 1), (x ^ y) & 8 ? 230 : 40].map(Math.round) as Rgb;

function maxDifference(out: Uint8Array, at: PixelAt): number {
  const expected = fill(at);
  return out.reduce((max, v, i) => Math.max(max, Math.abs(v - expected[i])), 0);
}

const RED: Rgb = [255, 0, 0];
const GREEN: Rgb = [0, 255, 0];
const redGreen: PixelAt = (x) => (x < SIZE / 2 ? RED : GREEN);
const MID = SIZE / 2;

describe("写りのシェーダーを CanvasKit で描く", () => {
  it("コンパイルできる", () => {
    expect(compileError).toBe("");
    expect(effect).toBeTruthy();
  });

  const focused = { focusDepth: 128 / 255, focusRange: 0.05 };

  it("深度が一様でピントが合っていれば、入力のまま出る", () => {
    expect(maxDifference(render(pattern, () => 128, focused), pattern)).toBeLessThanOrEqual(2);
  });

  it("手前のぼけは、ピントの合った奥の上にも広がる", () => {
    const out = render(redGreen, (x) => (x < MID ? 255 : 0), { focusDepth: 0 });
    // 境目から右へ1画素
    expect(pixel(out, MID, MID)[0]).toBeGreaterThanOrEqual(40);
    expect(pixel(out, SIZE - 6, MID)[0]).toBeLessThanOrEqual(8);
    expect(pixel(out, 5, MID)[1]).toBeLessThanOrEqual(8);
  });

  it("ぼけが上限の半分の手前の物も、途中で切れずに広がる", () => {
    // 深度 128/255 は、ぼけが上限のおよそ半分。境目から、その半径の半分の所まで、赤が残る
    const out = render(redGreen, (x) => (x < MID ? 128 : 0), { focusDepth: 0 });
    const half = cocRadius(128 / 255, { focusDepth: 0, focusRange: 0, blurAmount: 1 }, SIZE);
    expect(half).toBeGreaterThan(1);
    expect(pixel(out, MID + Math.floor(half / 2), MID)[0]).toBeGreaterThanOrEqual(20);
  });

  it("わずかに手前の面は、大きくぼけた手前の物の隣でも、ほぼぼけない", () => {
    // 左は大きくぼける手前、右は錯乱円が1画素に満たないほどの手前で、縦の縞がある
    const stripes: PixelAt = (x, y) => (x < MID ? RED : y % 4 < 2 ? [0, 220, 0] : [0, 40, 0]);
    const out = render(stripes, (x) => (x < MID ? 255 : 6), { focusDepth: 0 });
    // 右端の近く（手前のぼけが届かない所）では、縞の明暗が残る
    const far = [0, 1, 2, 3].map((dy) => pixel(out, SIZE - 4, MID + dy)[1]);
    expect(Math.max(...far) - Math.min(...far)).toBeGreaterThan(120);
    // 境目のすぐ右でも、縞が消えない
    const nearEdge = [0, 1, 2, 3].map((dy) => pixel(out, MID + 2, MID + dy)[1]);
    expect(Math.max(...nearEdge) - Math.min(...nearEdge)).toBeGreaterThan(40);
  });

  it("奥のぼけは、ピントの合った手前の上には広がらない", () => {
    const out = render(redGreen, (x) => (x < MID ? 255 : 0), { focusDepth: 1 });
    // 境目から左へ3画素
    expect(pixel(out, MID - 3, MID)[1]).toBeLessThanOrEqual(8);
  });

  it("RAWの曲線を戻す道でも、ぼけていない所と平らな所は元の色になる", () => {
    const range = { knee: 0.6, headroom: 4 };
    expect(maxDifference(render(pattern, () => 128, focused, range), pattern)).toBeLessThanOrEqual(2);
    // 全体をぼかした平らな色は、戻して集めて収め直しても変わらない
    const flat: PixelAt = () => [250, 220, 120];
    expect(maxDifference(render(flat, () => 0, { focusDepth: 1 }, range), flat)).toBeLessThanOrEqual(2);
  });
});
