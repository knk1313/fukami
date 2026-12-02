import type { SkImage } from "@shopify/react-native-skia";
import { useEffect, useState } from "react";

import type { LoadedPhoto } from "../../modules/fukami-depth";
import { loadImage, makeBlurred, readDepthAt, type LookImages } from "../render/look";

export type LookImagesState =
  | { status: "loading" }
  /** centerDepth は写真の真ん中の深度。最初のピントに使う。深度が無ければ null */
  | { status: "ready"; images: LookImages; centerDepth: number | null }
  | { status: "error"; message: string };

/** 写真と深度を Skia の画像にし、ぼかした写真も作る。写真が変わるたびに作り直す */
export function useLookImages(photo: LoadedPhoto): LookImagesState {
  // どの写真の結果かを一緒に持ち、写真が変わったら、作り直すまでは読み込み中として返す
  const [result, setResult] = useState<{ uri: string; state: LookImagesState } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const finish = (state: LookImagesState) => {
      if (!cancelled) setResult({ uri: photo.uri, state });
    };
    (async () => {
      const image = await loadImage(photo.uri);
      let depth: SkImage | null = null;
      if (photo.depth) {
        // 深度だけ読めなくても、色の変換は当てられるようにする
        depth = await loadImage(photo.depth.uri).catch(() => null);
      }
      const blurred = makeBlurred(image);
      const centerDepth = depth ? readDepthAt(depth, image, image.width() / 2, image.height() / 2) : null;
      finish({ status: "ready", images: { photo: image, blurred, depth }, centerDepth });
    })().catch((error: unknown) => {
      finish({ status: "error", message: error instanceof Error ? error.message : String(error) });
    });
    return () => {
      cancelled = true;
    };
  }, [photo.uri, photo.depth]);

  return result && result.uri === photo.uri ? result.state : { status: "loading" };
}
