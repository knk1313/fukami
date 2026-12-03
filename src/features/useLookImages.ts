import type { SkImage } from "@shopify/react-native-skia";
import { useEffect, useState } from "react";

import type { LoadedPhoto } from "../../modules/fukami-depth";
import { loadImage, makeSoft, readDepthAt, type LookImages } from "../render/look";
import { depthScaleFor, depthUnit } from "../render/lookShader";

export type LookImagesState =
  | { status: "loading" }
  /** centerDepth は写真の真ん中の深度（depthUnit で直した単位）。最初のピントに使う。深度が無ければ null */
  | { status: "ready"; images: LookImages; centerDepth: number | null }
  | { status: "error"; message: string };

/** 写真と深度を Skia の画像にし、少しぼかした写真も作る。写真が変わるたびに作り直す */
export function useLookImages(photo: LoadedPhoto): LookImagesState {
  // どの写真の結果かを一緒に持ち、写真が変わったら、作り直すまでは読み込み中として返す
  const [result, setResult] = useState<{ uri: string; state: LookImagesState } | null>(null);

  useEffect(() => {
    let cancelled = false;
    // この写真のために作った画像。GPUのメモリを早く返すため、写真が変わったら捨てる
    const made: SkImage[] = [];
    const release = () => {
      for (const image of made.splice(0)) image.dispose();
    };
    const finish = (state: LookImagesState) => {
      // 作っている途中で写真が変わったときは、作り終えた画像も捨てる
      if (cancelled) release();
      else setResult({ uri: photo.uri, state });
    };
    (async () => {
      const image = await loadImage(photo.uri);
      made.push(image);
      let depth: SkImage | null = null;
      if (photo.depth) {
        // 深度だけ読めなくても、色の変換は当てられるようにする
        depth = await loadImage(photo.depth.uri).catch(() => null);
        if (depth) made.push(depth);
      }
      const soft = makeSoft(image);
      made.push(soft);
      const depthScale = depthScaleFor(photo.depth);
      const center = depth ? readDepthAt(depth, image, image.width() / 2, image.height() / 2) : null;
      const centerDepth = center === null ? null : depthUnit(center, depthScale);
      finish({ status: "ready", images: { photo: image, soft, depth, depthScale }, centerDepth });
    })().catch((error: unknown) => {
      finish({ status: "error", message: error instanceof Error ? error.message : String(error) });
    });
    return () => {
      cancelled = true;
      // 写真が変わると、この hook は作り直すまで読み込み中を返すので、古い画像はもう描かれない
      release();
    };
  }, [photo.uri, photo.depth]);

  return result && result.uri === photo.uri ? result.state : { status: "loading" };
}
