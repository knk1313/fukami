import { stageLayout } from "../src/features/stageLayout";

const metrics = { inset: 12, statusHeight: 28, controlsHeight: 264, sideWidth: 208 };

describe("写真の枠", () => {
  it("縦の画面では、幅いっぱいの 3:4", () => {
    const { landscape, slot } = stageLayout({ width: 402, height: 874, insets: { top: 62, right: 0, bottom: 34, left: 0 }, metrics });
    expect(landscape).toBe(false);
    expect(slot).toEqual({ width: 378, height: 504 });
  });

  it("高さの足りない画面でも、比を変えずに小さくする", () => {
    const { slot } = stageLayout({ width: 620, height: 760, insets: { top: 30, right: 0, bottom: 20, left: 0 }, metrics });
    expect(slot.height).toBe(760 - 30 - 28 - 264);
    expect(slot.width / slot.height).toBeCloseTo(3 / 4, 6);
  });

  it("横の画面では 4:3 で、操作の幅を右に残す", () => {
    for (const [width, height] of [[874, 402], [667, 375], [900, 640]]) {
      const { landscape, slot } = stageLayout({ width, height, insets: { top: 0, right: 0, bottom: 21, left: 0 }, metrics });
      expect(landscape).toBe(true);
      expect(slot.width / slot.height).toBeCloseTo(4 / 3, 6);
      expect(width - slot.width - 12 * 3).toBeGreaterThanOrEqual(208 - 1e-6);
      expect(slot.height).toBeLessThanOrEqual(height - 12 - 21 + 1e-6);
    }
  });

  it("半開きの横の画面では、写真は折り目の左、操作は右", () => {
    const fold = { x: 460, y: 0, width: 31, height: 669 };
    const { slot, before, after } = stageLayout({ width: 951, height: 669, insets: { top: 0, right: 0, bottom: 21, left: 0 }, metrics, fold });
    expect(12 + before + slot.width).toBeLessThanOrEqual(460 + 1e-6);
    expect(12 + before + slot.width + after).toBeCloseTo(491, 6);
    expect(slot.width / slot.height).toBeCloseTo(4 / 3, 6);
  });

  it("半開きの縦の画面では、写真は折り目の上、操作は下", () => {
    const fold = { x: 0, y: 460, width: 669, height: 31 };
    const { slot, before, after } = stageLayout({ width: 669, height: 951, insets: { top: 30, right: 0, bottom: 21, left: 0 }, metrics, fold });
    expect(58 + before + slot.height).toBeLessThanOrEqual(460 + 1e-6);
    expect(58 + before + slot.height + after).toBeCloseTo(491, 6);
    expect(slot.width / slot.height).toBeCloseTo(3 / 4, 6);
  });
});
