// 見本の写真。preview/sample.jpg は、空と人の形を描いただけの作った画像（900×1200）
import samplePhoto from "./sample.jpg";

export { samplePhoto };
export const sampleSize = { width: 900, height: 1200 };
export const sampleLoadedPhoto = { uri: samplePhoto, width: 900, height: 1200, depth: { accuracy: "absolute" } };
