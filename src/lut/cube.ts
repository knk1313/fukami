import type { Lut3D, Rgb } from "./types";

/** .cube として読めなかったときのエラー。message は、そのまま画面に出せる文にする */
export class CubeParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CubeParseError";
  }
}

const MIN_SIZE = 2;
const MAX_SIZE = 256;

function parseNumbers(parts: string[], lineNo: number): Rgb {
  if (parts.length !== 3) {
    throw new CubeParseError(`${lineNo}行目：数が3つではありません`);
  }
  const values = parts.map(Number);
  if (values.some((v) => !Number.isFinite(v))) {
    throw new CubeParseError(`${lineNo}行目：数として読めない値があります`);
  }
  return [values[0], values[1], values[2]];
}

/**
 * .cube 形式（Adobe/Resolveの3次元LUT）の文字列を読む。
 * 1次元のLUT（LUT_1D_SIZE）は扱わない。
 */
export function parseCube(text: string): Lut3D {
  let title = "";
  let size = 0;
  let domainMin: Rgb = [0, 0, 0];
  let domainMax: Rgb = [1, 1, 1];
  const values: number[] = [];

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i].trim();
    // 題名は引用符の中に # を含められるので、注釈を消す前に読む
    const titleMatch = /^TITLE\s+"(.*)"\s*(#.*)?$/.exec(raw);
    if (titleMatch) {
      title = titleMatch[1];
      continue;
    }
    const line = raw.replace(/#.*$/, "").trim();
    if (line === "") continue;

    const [keyword, ...rest] = line.split(/\s+/);
    switch (keyword) {
      case "TITLE":
        title = line.slice("TITLE".length).trim().replace(/^"(.*)"$/, "$1");
        break;
      case "LUT_3D_SIZE": {
        const n = Number(rest[0]);
        if (!Number.isInteger(n) || n < MIN_SIZE || n > MAX_SIZE) {
          throw new CubeParseError(`${lineNo}行目：LUT_3D_SIZE は${MIN_SIZE}〜${MAX_SIZE}の整数にしてください`);
        }
        size = n;
        break;
      }
      case "LUT_1D_SIZE":
        throw new CubeParseError("1次元のLUTには対応していません。3次元のLUT（LUT_3D_SIZE）を使ってください");
      case "DOMAIN_MIN":
        domainMin = parseNumbers(rest, lineNo);
        break;
      case "DOMAIN_MAX":
        domainMax = parseNumbers(rest, lineNo);
        break;
      default: {
        // 知らないキーワードの行（LUT_3D_INPUT_RANGE など）は読み飛ばす
        if (/^[A-Za-z_]/.test(keyword)) break;
        const rgb = parseNumbers([keyword, ...rest], lineNo);
        values.push(rgb[0], rgb[1], rgb[2]);
      }
    }
  }

  if (size === 0) {
    throw new CubeParseError("LUT_3D_SIZE が見つかりません");
  }
  for (let c = 0; c < 3; c++) {
    if (!(domainMax[c] > domainMin[c])) {
      throw new CubeParseError("DOMAIN_MAX は DOMAIN_MIN より大きくしてください");
    }
  }
  const expected = size * size * size * 3;
  if (values.length !== expected) {
    throw new CubeParseError(
      `色の行の数が合いません（${size}の3乗＝${size ** 3}行のはずが、${values.length / 3}行）`,
    );
  }

  return { title, size, domainMin, domainMax, data: Float32Array.from(values) };
}

function formatNumber(v: number): string {
  // 6桁で十分（8ビットの色の差は約0.004）。末尾の0は削る
  return Number(v.toFixed(6)).toString();
}

/** LUTを .cube 形式の文字列にする。ほかのアプリでも読めるように、標準の書き方だけを使う */
export function serializeCube(lut: Lut3D): string {
  const lines: string[] = [];
  if (lut.title) lines.push(`TITLE "${lut.title.replace(/"/g, "'")}"`);
  lines.push(`LUT_3D_SIZE ${lut.size}`);
  lines.push(`DOMAIN_MIN ${lut.domainMin.map(formatNumber).join(" ")}`);
  lines.push(`DOMAIN_MAX ${lut.domainMax.map(formatNumber).join(" ")}`);
  for (let i = 0; i < lut.data.length; i += 3) {
    lines.push(`${formatNumber(lut.data[i])} ${formatNumber(lut.data[i + 1])} ${formatNumber(lut.data[i + 2])}`);
  }
  return `${lines.join("\n")}\n`;
}
