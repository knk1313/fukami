import { clampZoom, MAX_ZOOM, noZoom, pinchZoom, relativeTransform, unzoomPoint } from "../src/features/zoomMath";

const W = 400;
const H = 800;

describe("zoomMath", () => {
  it("倍率は1〜上限に収まり、1倍では動かせない", () => {
    expect(clampZoom({ k: 0.5, tx: 30, ty: 30 }, W, H)).toEqual(noZoom);
    expect(clampZoom({ k: 100, tx: 0, ty: 0 }, W, H).k).toBe(MAX_ZOOM);
  });

  it("拡大した分だけ、動かせる", () => {
    const z = clampZoom({ k: 2, tx: 999, ty: -999 }, W, H);
    expect(z).toEqual({ k: 2, tx: 200, ty: -400 });
  });

  it("ピンチで、指の真ん中の下の点が動かない", () => {
    const p = { x: 300, y: 500 };
    const z = pinchZoom(noZoom, 2, p, p, W, H);
    expect(z.k).toBe(2);
    // 拡大後の画面の点 p が指す、拡大前の位置は、元の p
    const back = unzoomPoint(z, p.x, p.y, W, H);
    expect(back.x).toBeCloseTo(p.x, 6);
    expect(back.y).toBeCloseTo(p.y, 6);
  });

  it("指の真ん中が動くと、写真もついてくる", () => {
    const from = { x: 200, y: 400 };
    const z = pinchZoom({ k: 2, tx: 0, ty: 0 }, 1, from, { x: 150, y: 400 }, W, H);
    expect(z.tx).toBeCloseTo(-50, 6);
  });

  it("描き直す前の画像に重ねる変形は、同じ拡大なら何もしない", () => {
    const z = { k: 3, tx: 10, ty: -20 };
    expect(relativeTransform(z, z)).toEqual({ scale: 1, translateX: 0, translateY: 0 });
  });

  it("画面の点を、拡大の前に戻せる", () => {
    const z = { k: 2, tx: 40, ty: 0 };
    expect(unzoomPoint(z, 240, 400, W, H)).toEqual({ x: 200, y: 400 });
  });
});
