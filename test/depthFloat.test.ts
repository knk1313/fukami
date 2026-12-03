import { disparityToMeters, parseDepthFloats } from "../src/render/depthFloat";

function littleEndianBytes(values: number[]): ArrayBuffer {
  const buffer = new ArrayBuffer(values.length * 4);
  const view = new DataView(buffer);
  values.forEach((v, i) => view.setFloat32(i * 4, v, true));
  return buffer;
}

describe("parseDepthFloats", () => {
  it("リトルエンディアンの Float32 を、並びのまま読む", () => {
    const values = [0.5, 1.25, 2, 4];
    expect(Array.from(parseDepthFloats(littleEndianBytes(values), 2, 2))).toEqual(values);
  });

  it("大きさが合わなければ例外にする", () => {
    expect(() => parseDepthFloats(littleEndianBytes([1, 2, 3]), 2, 2)).toThrow();
    expect(() => parseDepthFloats(new ArrayBuffer(0), 0, 0)).toThrow();
  });

  it("読んだ並びは、元のバッファーと別のもの", () => {
    const buffer = littleEndianBytes([1]);
    const values = parseDepthFloats(buffer, 1, 1);
    new DataView(buffer).setFloat32(0, 9, true);
    expect(values[0]).toBe(1);
  });
});

describe("disparityToMeters", () => {
  it("視差の逆数を距離にする", () => {
    expect(disparityToMeters(0.5)).toBe(2);
    expect(disparityToMeters(0)).toBe(Infinity);
  });
});
