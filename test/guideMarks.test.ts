import { guideMarks } from "../src/features/composition";

describe("guideMarks", () => {
  it("turns the rule of thirds into two vertical and two horizontal positions", () => {
    expect(guideMarks("thirds")).toEqual({ xs: [1 / 3, 2 / 3], ys: [1 / 3, 2 / 3], diagonals: [] });
  });

  it("keeps the golden ratio lines slightly inside the thirds", () => {
    const { xs, ys } = guideMarks("golden");
    expect(xs[0]).toBeGreaterThan(1 / 3);
    expect(xs[1]).toBeLessThan(2 / 3);
    expect(ys).toEqual(xs);
  });

  it("draws the diagonal guide as two crossing lines with no crosshairs", () => {
    const { xs, ys, diagonals } = guideMarks("diagonal");
    expect(xs).toEqual([]);
    expect(ys).toEqual([]);
    expect(diagonals).toHaveLength(2);
  });

  it("puts a single crosshair at the center for the center guide", () => {
    expect(guideMarks("center")).toEqual({ xs: [0.5], ys: [0.5], diagonals: [] });
  });
});
