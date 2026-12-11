import { fanOffsets } from "../src/features/fanLayout";

const distance = (a: { dx: number; dy: number }, b: { dx: number; dy: number }) => Math.hypot(a.dx - b.dx, a.dy - b.dy);

describe("fanOffsets", () => {
  it("starts straight above the button and ends straight to its right", () => {
    const offsets = fanOffsets(5, 44, 16, 96);
    expect(offsets[0].dx).toBe(0);
    expect(offsets[0].dy).toBeLessThan(0);
    expect(offsets[4].dy).toBe(0);
    expect(offsets[4].dx).toBeGreaterThan(0);
  });

  it("keeps at least the gap between neighboring buttons", () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const offsets = fanOffsets(n, 44, 16, 96);
      for (let i = 1; i < offsets.length; i++) expect(distance(offsets[i - 1], offsets[i])).toBeGreaterThanOrEqual(44 + 16 - 1);
    }
  });

  it("never opens below or to the left of the button", () => {
    for (const { dx, dy } of fanOffsets(5, 44, 16, 96)) {
      expect(dx).toBeGreaterThanOrEqual(0);
      expect(dy).toBeLessThanOrEqual(0);
    }
  });

  it("does not shrink below the minimum radius when there are few options", () => {
    const [only] = fanOffsets(1, 44, 16, 96);
    expect(only).toEqual({ dx: 0, dy: -96 });
    expect(fanOffsets(0, 44, 16, 96)).toEqual([]);
  });
});
