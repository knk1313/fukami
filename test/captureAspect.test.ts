import { aspectRatio, cropCentered, fitInside, iconAngle, isInRect, nextZoom, pointAfterZoom, pointInBox, resolveFlash, shotCropRatio, timerSeconds, zoomLabel } from "../src/features/captureAspect";
import { cropRect } from "../src/render/lookShader";

describe("撮る縦横比", () => {
  it("4:3 だけは切らない", () => {
    expect(shotCropRatio({ width: 3024, height: 4032 }, "4:3", false)).toBeNull();
    expect(shotCropRatio({ width: 3024, height: 4032 }, "16:9", false)).toBeCloseTo(9 / 16, 6);
    expect(shotCropRatio({ width: 4032, height: 3024 }, "16:9", false)).toBeCloseTo(16 / 9, 6);
    expect(aspectRatio("2:1")).toBe(2);
    expect(aspectRatio("1:1")).toBe(1);
  });

  it("3:4 の箱に 16:9 を置くと、縦はそのままで横を切り、真ん中に置く", () => {
    const r = cropCentered({ left: 0, top: 0, width: 300, height: 400 }, 16 / 9);
    expect(r.height).toBe(400);
    expect(r.width).toBeCloseTo(225, 6);
    expect(r.left).toBeCloseTo(37.5, 6);
  });

  it("細長い枠に 3:2 を置くと、横はそのままで縦を切る", () => {
    const r = cropCentered({ left: 10, top: 0, width: 200, height: 400 }, 3 / 2);
    expect(r).toEqual({ left: 10, top: 50, width: 200, height: 300 });
  });

  it("ファインダーの枠の比が、写真を切る比（cropRect）と同じになる", () => {
    for (const ratio of [1, 3 / 2, 16 / 9, 2]) {
      const box = cropCentered({ left: 0, top: 0, width: 3000, height: 4000 }, ratio);
      const photo = cropRect(3000, 4000, ratio === 1 ? "square" : ratio === 3 / 2 ? "3:2" : null);
      if (ratio === 1 || ratio === 3 / 2) {
        expect(box.width).toBeCloseTo(photo.width, 0);
        expect(box.height).toBeCloseTo(photo.height, 0);
      }
      expect(Math.max(box.width, box.height) / Math.min(box.width, box.height)).toBeCloseTo(ratio, 6);
    }
  });
});

describe("横向きの映像", () => {
  it("横長の画面に縦長の映像が届くとき（開いた折りたたみの iPhone）は、画面に合わせて横長に切る。4:3 でも切る", () => {
    const photo = { width: 3024, height: 4032 };
    expect(shotCropRatio(photo, "16:9", true)).toBeCloseTo(16 / 9, 6);
    expect(shotCropRatio(photo, "4:3", true)).toBeCloseTo(4 / 3, 6);
    // 逆に、縦長の画面に横長の映像なら、縦長に切る
    expect(shotCropRatio({ width: 4032, height: 3024 }, "16:9", true)).toBeCloseTo(9 / 16, 6);
  });

  it("横長の映像は、横長のまま切る。写真の切り方（cropRect）と同じになる", () => {
    const box = cropCentered({ left: 0, top: 0, width: 4000, height: 3000 }, 3 / 2);
    const photo = cropRect(4000, 3000, "3:2");
    expect(box.width).toBeCloseTo(photo.width, 0);
    expect(box.height).toBeCloseTo(photo.height, 0);
    expect(box.top).toBeCloseTo(photo.y, 0);
  });

  it("縦の枠に横の映像を置くと、切らずに収める", () => {
    expect(fitInside({ left: 0, top: 0, width: 300, height: 400 }, 4 / 3)).toEqual({ left: 0, top: 87.5, width: 300, height: 225 });
  });

  it("アイコンは近いほうへ回す", () => {
    expect([0, 90, 180, 270, 360, -90].map(iconAngle)).toEqual([0, 90, 180, -90, 0, -90]);
  });
});

describe("タイマーとズーム", () => {
  it("タイマーの秒数", () => {
    expect(timerSeconds("off")).toBe(0);
    expect(timerSeconds("3")).toBe(3);
    expect(timerSeconds("10")).toBe(10);
  });

  it("ズームは選べる倍率を順に回し、選べない倍率からは先頭に戻る", () => {
    expect(nextZoom(1, [1, 2, 0.5])).toBe(2);
    expect(nextZoom(0.5, [1, 2, 0.5])).toBe(1);
    expect(nextZoom(0.5, [1, 2])).toBe(1);
    expect(nextZoom(1, [])).toBe(1);
    expect(zoomLabel(0.5)).toBe("0.5×");
  });

  it("フラッシュは、カメラが受け付ければそのまま使い、受け付けないカメラの間は off になる", () => {
    expect(resolveFlash("on", ["off", "auto", "on"])).toBe("on");
    expect(resolveFlash("auto", ["off", "auto", "on"])).toBe("auto");
    expect(resolveFlash("on", ["off"])).toBe("off");
    expect(resolveFlash("auto", [])).toBe("off");
    expect(resolveFlash("off", ["off", "auto", "on"])).toBe("off");
  });
});

describe("固定した所の輪", () => {
  // 390px 幅の iPhone のファインダーの箱（左右に12pxの余白、3:4）
  const box = { left: 0, top: 0, width: 366, height: 488 };
  const square = cropCentered(box, aspectRatio("1:1"));

  it("1:1 の枠で触った所を箱の位置に直し、4:3 に戻しても同じ被写体を指す", () => {
    // 1:1 の枠は、箱の上から61px下がる。枠の左上から測ったまま使うと、戻したときに61pxずれる
    expect(square.top).toBe(61);
    expect(pointInBox(square, 100, 50)).toEqual({ x: 100, y: 111 });
    expect(pointInBox(box, 100, 50)).toEqual({ x: 100, y: 50 });
  });

  it("切り落とされた所にある輪は、枠の外と判断する", () => {
    expect(isInRect(square, { x: 100, y: 60 })).toBe(false);
    expect(isInRect(square, { x: 100, y: 61 })).toBe(true);
    expect(isInRect(square, { x: 100, y: 428 })).toBe(false);
    expect(isInRect(box, { x: 100, y: 60 })).toBe(true);
  });

  it("倍率を変えると、同じ被写体が映る所へ移り、戻すと元の所に戻る", () => {
    // 箱の真ん中は (183, 244)。2× では、真ん中からの距離が2倍になる
    expect(pointAfterZoom(box, { x: 183, y: 244 }, 2)).toEqual({ x: 183, y: 244 });
    expect(pointAfterZoom(box, { x: 133, y: 200 }, 2)).toEqual({ x: 83, y: 156 });
    expect(pointAfterZoom(box, { x: 83, y: 156 }, 0.5)).toEqual({ x: 133, y: 200 });
  });

  it("拡大して枠の外に出た被写体は、枠の外と判断する", () => {
    expect(isInRect(box, pointAfterZoom(box, { x: 60, y: 100 }, 2))).toBe(false);
  });
});
