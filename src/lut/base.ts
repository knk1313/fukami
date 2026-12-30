import { data, size } from "./data/portra400";
import type { Lut3D } from "./types";

/** フィルムの色の元になる表の名前 */
export type BaseLutId = "portra400";

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** base64 をバイト列にする（atob も Buffer もない環境があるので、自分で読む） */
function decodeBase64(text: string): Uint8Array {
  const values = new Uint8Array(128);
  for (let i = 0; i < BASE64.length; i++) values[BASE64.charCodeAt(i)] = i;
  let length = text.length;
  while (length > 0 && text[length - 1] === "=") length--;
  const bytes = new Uint8Array(Math.floor((length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < length; i++) {
    buffer = ((buffer << 6) | values[text.charCodeAt(i)]) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[o++] = (buffer >> bits) & 0xff;
    }
  }
  return bytes;
}

const sources: Record<BaseLutId, { title: string; size: number; data: string }> = {
  portra400: { title: "Portra 400", size, data },
};

const cache = new Map<BaseLutId, Lut3D>();

/** フィルムの色の表（src/lut/data/）を読む。1回作ったら覚えておく。返した表は書き換えない前提 */
export function baseLut(id: BaseLutId): Lut3D {
  const hit = cache.get(id);
  if (hit) return hit;
  const source = sources[id];
  // 符号なし16ビット（リトルエンディアン）を、0〜1にする
  const bytes = decodeBase64(source.data);
  const values = new Float32Array(bytes.length / 2);
  for (let i = 0; i < values.length; i++) values[i] = (bytes[i * 2] | (bytes[i * 2 + 1] << 8)) / 65535;
  const made: Lut3D = { title: source.title, size: source.size, domainMin: [0, 0, 0], domainMax: [1, 1, 1], data: values };
  cache.set(id, made);
  return made;
}
