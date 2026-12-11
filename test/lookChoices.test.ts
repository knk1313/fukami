import { editLookChips, kindOfLook, lookChips } from "../src/features/lookChoices";
import { NO_LOOK_ID } from "../src/features/viewfinderLook";
import { lookPresets } from "../src/lut";

describe("lookChips", () => {
  it("makes one chip for every preset, in the same order", () => {
    expect(lookChips.map((c) => c.id)).toEqual(lookPresets.map((p) => p.id));
  });

  it("shows a single uppercase English letter inside each chip", () => {
    for (const c of editLookChips) expect(c.short).toMatch(/^[A-Z]$/);
  });

  it("files black-and-white presets under mono and the rest under color", () => {
    for (const p of lookPresets) {
      expect(lookChips.find((c) => c.id === p.id)?.kind).toBe(p.params.monochrome > 0 ? "mono" : "color");
    }
  });

  it("puts None first on the edit screen only", () => {
    expect(editLookChips[0]).toMatchObject({ id: NO_LOOK_ID, name: "None", kind: "none" });
    expect(lookChips.some((c) => c.id === NO_LOOK_ID)).toBe(false);
  });
});

describe("kindOfLook", () => {
  it("treats None and unknown ids as color", () => {
    expect(kindOfLook(NO_LOOK_ID)).toBe("color");
    expect(kindOfLook(null)).toBe("color");
    expect(kindOfLook("no-such-look")).toBe("color");
  });
});
