import type { SkImage } from "@shopify/react-native-skia";
import { useEffect, useMemo, useState } from "react";

import type { LoadedPhoto } from "../../modules/fukami-depth";
import { loadImage, makeProxy, makeSoft, readDepthAt, type LookImages } from "../render/look";
import { depthScaleFor, depthUnit } from "../render/lookShader";

export type LookImagesState =
  | { status: "loading" }
  /** centerDepth は写真の真ん中の深度（depthUnit で直した単位）。最初のピントに使う。深度が無ければ null */
  | { status: "ready"; images: LookImages; centerDepth: number | null }
  | { status: "error"; message: string };

type BaseState =
  | { uri: string; status: "ready"; photo: SkImage; proxy: SkImage; soft: SkImage }
  | { uri: string; status: "error"; message: string };

/**
 * 写真と深度を Skia の画像にし、少しぼかした写真も作る。
 * 写真本体（photo・proxy・soft）と深度（depth）を別々に管理し、後から深度を推定したときに
 * 写真を作り直したり解放済みの画像を参照したりしないようにする。
 * photo が null の間（RAWの現像などが、まだ終わっていない間）は、読み込み中として返す
 */
export function useLookImages(photo: LoadedPhoto | null): LookImagesState {
  const [base, setBase] = useState<BaseState | null>(null);
  const [depthState, setDepthState] = useState<{ uri: string; image: SkImage | null } | null>(null);
  const uri = photo?.uri ?? null;
  const depthMap = photo?.depth;
  const depthUri = depthMap?.uri ?? null;
  const highlight = photo?.highlight ?? null;

  useEffect(() => {
    if (uri === null) return;
    let cancelled = false;
    // この写真のために作った画像。GPUのメモリを早く返すため、写真が変わったら捨てる
    const made: SkImage[] = [];
    const release = () => {
      for (const image of made.splice(0)) image.dispose();
    };
    const finish = (next: BaseState) => {
      if (cancelled) release();
      else setBase(next);
    };
    (async () => {
      const image = await loadImage(uri);
      made.push(image);
      const proxy = makeProxy(image);
      if (proxy !== image) made.push(proxy);
      const soft = makeSoft(image);
      made.push(soft);
      finish({ uri, status: "ready", photo: image, proxy, soft });
    })().catch((error: unknown) => {
      finish({ uri, status: "error", message: error instanceof Error ? error.message : String(error) });
    });
    return () => {
      cancelled = true;
      release();
    };
  }, [uri]);

  useEffect(() => {
    if (depthUri === null) return;
    let cancelled = false;
    let loaded: SkImage | null = null;
    const release = () => {
      loaded?.dispose();
      loaded = null;
    };
    // 深度だけ読めなくても、色の変換は当てられるようにする
    loadImage(depthUri)
      .catch(() => null)
      .then((image) => {
        if (cancelled) {
          image?.dispose();
          return;
        }
        loaded = image;
        setDepthState({ uri: depthUri, image });
      });
    return () => {
      cancelled = true;
      release();
    };
  }, [depthUri]);

  // 深度なしで一度見せた写真。後から深度を推定したときに、深度を読み終えるまで、写真を消さずに見せ続ける
  const [shownPlain, setShownPlain] = useState<string | null>(null);
  if (uri !== null && depthUri === null && base?.uri === uri && shownPlain !== uri) setShownPlain(uri);

  const depthScale = useMemo(() => depthScaleFor(depthMap), [depthMap]);

  return useMemo<LookImagesState>(() => {
    if (uri === null || !base || base.uri !== uri) return { status: "loading" };
    if (base.status === "error") return { status: "error", message: base.message };
    // 深度の読み込みが今の depthUri とそろうまで待つ（解放済みの深度画像や、ぼけなしの一瞬のちらつきを防ぐ）
    const depthReady = depthUri !== null && depthState?.uri === depthUri;
    if (depthUri !== null && !depthReady && shownPlain !== uri) return { status: "loading" };
    const depth = depthReady ? (depthState?.image ?? null) : null;
    const center = depth ? readDepthAt(depth, base.photo, base.photo.width() / 2, base.photo.height() / 2) : null;
    const centerDepth = center === null ? null : depthUnit(center, depthScale);
    return { status: "ready", images: { photo: base.photo, proxy: base.proxy, soft: base.soft, depth, depthScale, highlight }, centerDepth };
  }, [uri, base, depthState, depthUri, depthScale, shownPlain, highlight]);
}
