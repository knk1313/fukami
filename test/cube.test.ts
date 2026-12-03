import { CubeParseError, parseCube, serializeCube } from "../src/lut/cube";
import { buildLut, neutralLook } from "../src/lut/builder";

const identity2 = `# 2x2x2 の何もしないLUT
TITLE "identity"
LUT_3D_SIZE 2
0 0 0
1 0 0
0 1 0
1 1 0
0 0 1
1 0 1
0 1 1
1 1 1
`;

describe("parseCube", () => {
  it("題名、大きさ、値を読む", () => {
    const lut = parseCube(identity2);
    expect(lut.title).toBe("identity");
    expect(lut.size).toBe(2);
    expect(lut.domainMin).toEqual([0, 0, 0]);
    expect(lut.domainMax).toEqual([1, 1, 1]);
    // 赤が一番速く変わる並び
    expect(Array.from(lut.data.slice(3, 6))).toEqual([1, 0, 0]);
    expect(Array.from(lut.data.slice(6, 9))).toEqual([0, 1, 0]);
    expect(Array.from(lut.data.slice(12, 15))).toEqual([0, 0, 1]);
  });

  it("DOMAIN と、知らないキーワードと、Windowsの改行を受け付ける", () => {
    const text = identity2
      .replace("LUT_3D_SIZE 2", "LUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\nLUT_3D_INPUT_RANGE 0 1")
      .replace(/\n/g, "\r\n");
    const lut = parseCube(text);
    expect(lut.domainMax).toEqual([2, 2, 2]);
  });

  it("値の数が足りないと、誤りにする", () => {
    const short = identity2.split("\n").slice(0, -3).join("\n");
    expect(() => parseCube(short)).toThrow(CubeParseError);
  });

  it("1DのLUTは、まだ読めないと伝える", () => {
    expect(() => parseCube("LUT_1D_SIZE 4\n0 0 0\n")).toThrow(CubeParseError);
  });

  it("大きさが無いと、誤りにする", () => {
    expect(() => parseCube("0 0 0\n1 1 1\n")).toThrow(CubeParseError);
  });

  it("数でない値を、誤りにする", () => {
    expect(() => parseCube(identity2.replace("1 1 1", "1 x 1"))).toThrow(CubeParseError);
  });
});

describe("serializeCube", () => {
  it("書き出して読み直すと、同じLUTになる", () => {
    const lut = buildLut({ ...neutralLook, contrast: 0.3, fade: 0.4 }, 9, "テスト");
    const again = parseCube(serializeCube(lut));
    expect(again.title).toBe("テスト");
    expect(again.size).toBe(9);
    expect(again.data.length).toBe(lut.data.length);
    for (let i = 0; i < lut.data.length; i++) {
      expect(again.data[i]).toBeCloseTo(lut.data[i], 5);
    }
  });
});

describe("parseCube の題名", () => {
  it("引用符の中の # を、注釈として消さない", () => {
    const lut = parseCube(identity2.replace('TITLE "identity"', 'TITLE "Film #2" # 注釈'));
    expect(lut.title).toBe("Film #2");
  });
});
