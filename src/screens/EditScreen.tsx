import { Canvas, Image as SkiaImage, type SkImage } from "@shopify/react-native-skia";
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, Image, type LayoutChangeEvent, PixelRatio, StyleSheet, Text, View } from "react-native";

import type { DepthMap, LoadedPhoto, MonoDepthModelStatus } from "../../modules/fukami-depth";
import { Button } from "../components/Button";
import { ControlButton } from "../components/ControlButton";
import type { IconName } from "../components/Icon";
import { OptionRow } from "../components/OptionRow";
import { Reveal } from "../components/Reveal";
import { Slider } from "../components/Slider";
import { Spinner } from "../components/Spinner";
import { downloadMonoDepthModelAsync, estimateDepthAsync, monoDepthModelStatus, saveJpegToLibrary } from "../features/photo";
import { type ToastMessage, ToastView, useToast } from "../components/Toast";
import { usePreviewGesture } from "../features/usePreviewGesture";
import { relativeTransform, unzoomPoint } from "../features/zoomMath";
import { editLookChips } from "../features/lookChoices";
import { lookName, NO_LOOK_ID } from "../features/viewfinderLook";
import { useLookImages } from "../features/useLookImages";
import { useSettled } from "../features/useSettled";
import { useThrottled } from "../features/useThrottled";
import { buildLutCached, lookPresets, lookRanges, lutToTexture, neutralEffects, neutralLook, type CropKind, type LookEffects, type LookParams } from "../lut";
import { makeLutImage, makePreviewImage, readDepthAt, renderToJpeg } from "../render/look";
import { depthUnit, effectUniforms, FAST_SAMPLES, MAX_SAMPLES, type LookUniforms } from "../render/lookShader";
import { useStageTheme } from "../theme/stage";
import { useStageLayout } from "../theme/useStageLayout";
import { fitInside } from "../features/captureAspect";

const LUT_SIZE = 33;
/** 色のスライダーを動かしている間のLUTの格子の数。作る計算が33の約7分の1で済む。止まったら LUT_SIZE で作り直す */
const FAST_LUT_SIZE = 17;
/** スライダーを動かしている間に、LUTとプレビューを作り直す間隔の下限（ミリ秒） */
const PREVIEW_INTERVAL_MS = 100;
const CUSTOM_ID = "custom";

/** 上の列の切り替え。撮る画面の「フィルターの種類」と同じ、アイコンの丸いボタンの列 */
type Panel = "look" | "lens" | "adjust";
const panels: { value: Panel; accessibilityLabel: string; icon: IconName }[] = [
  { value: "look", accessibilityLabel: "フィルター", icon: "filters" },
  { value: "lens", accessibilityLabel: "レンズ", icon: "aperture" },
  { value: "adjust", accessibilityLabel: "調整", icon: "sliders" },
];

const percent = (v: number) => `${Math.round(v * 100)}`;
/** −1〜1の調整を、0を真ん中にした±100で見せる */
const signed = (v: number) => {
  const n = Math.round(v * 100);
  return n > 0 ? `+${n}` : `${n}`;
};
const signedFixed = (v: number) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1));
const degrees = (v: number) => `${Math.round(v)}`;

/** 下のスライダーで動かす項目。丸いボタンにはアイコン、スライダーの名前には短い英語、読み上げには日本語を使う */
interface Param {
  value: string;
  label: string;
  accessibilityLabel: string;
  icon: IconName;
  min: number;
  max: number;
  step: number;
  origin?: number;
  unit?: string;
  format: (v: number) => string;
  /** 深度のある写真でだけ使える */
  needsDepth?: boolean;
  get: () => number;
  set: (v: number) => void;
}

interface PresetState {
  presetId: string;
  params: LookParams;
  effects: LookEffects;
  blurAmount: number;
}

/** フィルターの id から、仕上げる画面の初期値・切替先の値をまとめて作る */
function presetStateFor(id: string): PresetState | null {
  if (id === NO_LOOK_ID) {
    // フィルターなし：色も効果もぼけも当てない
    return { presetId: id, params: neutralLook, effects: neutralEffects, blurAmount: 0 };
  }
  const preset = lookPresets.find((p) => p.id === id);
  if (!preset) return null;
  return { presetId: id, params: preset.params, effects: preset.effects, blurAmount: preset.blurAmount };
}

export interface EditScreenProps {
  /** 読み込み（RAWの現像、深度の取り出し）が終わった写真。終わるまでは null で、placeholderUri の絵を見せる */
  photo: LoadedPhoto | null;
  /** 読み込みが終わるまで、写真の代わりに見せる絵 */
  placeholderUri?: string;
  /** その絵のうち、仕上がる写真に残る範囲の、幅 ÷ 高さ。省くと絵の全体 */
  placeholderRatio?: number;
  /** 読み込みに失敗したときの理由 */
  loadError?: string | null;
  /** 開いたときに出すお知らせ */
  notice?: ToastMessage;
  /** 撮る画面で選んだ写り。あれば、それを最初の写りにする */
  initialLookId?: string;
  onBack: () => void;
}

/**
 * 写真に深度のぼけと色の変換を当て、保存する画面。
 * 上に戻ると保存、真ん中に写真、下に「フィルター」「背景ぼかし」「色と明るさ」を切り替える面を置く
 */
export function EditScreen({ photo, placeholderUri, placeholderRatio, loadError: photoError, notice, initialLookId, onBack }: EditScreenProps) {
  const theme = useStageTheme();
  // 深度のない写真に、写真から推定した深度（docs/mono-depth.md）。どの写真の深度かを一緒に持つ
  const [estimated, setEstimated] = useState<{ uri: string; depth: DepthMap } | null>(null);
  const current = useMemo<LoadedPhoto | null>(
    () => (photo && estimated && estimated.uri === photo.uri ? { ...photo, depth: estimated.depth } : photo),
    [photo, estimated],
  );
  const [modelStatus, setModelStatus] = useState<MonoDepthModelStatus>(() => monoDepthModelStatus());
  const [estimating, setEstimating] = useState<"download" | "estimate" | null>(null);
  const state = useLookImages(current);
  const layout = useStageLayout();
  // 撮る画面で選んだ写りを最初の値にする。何も選んでいなかったときは「None」（フィルターなし）で始める
  const initialLook = useMemo(() => presetStateFor(initialLookId ?? NO_LOOK_ID) ?? presetStateFor(NO_LOOK_ID)!, [initialLookId]);
  const [presetId, setPresetId] = useState<string>(initialLook.presetId);
  const [params, setParams] = useState<LookParams>(initialLook.params);
  // LUTでは表せない効果（切り出し、四隅の暗さ、粒子など）。自分で値を変えても、選んだフィルターのものを使い続ける
  const [effects, setEffects] = useState<LookEffects>(initialLook.effects);
  const [lutStrength, setLutStrength] = useState(1);
  // ぼけの強さの最初の値は、フィルターごとに決めてある
  const [blurAmount, setBlurAmount] = useState<number>(initialLook.blurAmount);
  // 触って選んだピント。選ぶまでは、写真の真ん中の深度を使う
  const [pickedFocus, setPickedFocus] = useState<number | null>(null);
  const [focusRange, setFocusRange] = useState(0.1);
  const [view, setView] = useState({ width: 0, height: 0 });
  // ピントを合わせた場所に、輪を出す
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [panel, setPanel] = useState<Panel>("look");
  // 項目の列で選んでいる項目。面ごとに覚えておく
  const [paramOf, setParamOf] = useState<{ lens: string; adjust: string }>({ lens: "blur", adjust: "exposure" });
  // スライダーを動かすたびに増やす。動かしている間だけ、プレビューを半分の解像度で描く（useSettled）。
  // フィルターの切り替えや、ピントを触ったときのような一度きりの変更は、初めから細かく描き、描き直しを1回で済ませる
  const [slideTick, setSlideTick] = useState(0);
  // スライダーに指を置いて動かしている間。途中で指を止めても、細かい描き直しを始めない（その間、指に付いてこなくなるため）
  const [dragging, setDragging] = useState(false);
  const slide = (apply: (v: number) => void) => (v: number) => {
    setSlideTick((t) => t + 1);
    apply(v);
  };
  const gesture = usePreviewGesture({ width: view.width, height: view.height, onTap: (x, y) => onTapPhoto(x, y) });
  const [saving, setSaving] = useState(false);
  const { toast, show, hide } = useToast();

  const images = state.status === "ready" ? state.images : null;
  const hasDepth = images?.depth != null;
  const centerDepth = (state.status === "ready" ? state.centerDepth : null) ?? 0.5;
  const focusDepth = pickedFocus ?? centerDepth;

  // スライダーを動かしている間は、半分の解像度・少ない点・粗いLUTで描いて軽くし、指を離して値が落ち着いたら、細かく描き直す
  const settled = useSettled(slideTick, 150) === slideTick;
  const sliding = dragging || !settled;
  // 用意したフィルターの細かいLUTは先に作ってあるので、粗くするのは、自分で色を変えているときだけ
  const lutSize = sliding && presetId === CUSTOM_ID ? FAST_LUT_SIZE : LUT_SIZE;
  // 描き直しにかかわる値は、すべてまとめて間引き、同じ瞬間に切り替える。
  // 1つでも別にすると、指を動かすたびに描き直して重くなり、色・粒子・切り出し・ぼけが少しずつずれて、ちらついて見える
  const lookBundle = useMemo(
    () => ({ params, effects, blurAmount, lutStrength, focusRange, pickedFocus, sliding, lutSize }),
    [params, effects, blurAmount, lutStrength, focusRange, pickedFocus, sliding, lutSize],
  );
  const throttled = useThrottled(lookBundle, PREVIEW_INTERVAL_MS);
  // 重い計算（LUT・プレビューの描画）は、選んだ札やメニューの表示を先に出してから行う。端末が重くても、操作が引っかからない
  const shown = useDeferredValue(throttled);
  const { params: lutParams, lutSize: shownLutSize } = shown;
  const lutImage = useMemo(() => makeLutImage(lutToTexture(buildLutCached(lutParams, shownLutSize))), [lutParams, shownLutSize]);
  // 作り直した後は、前のLUTの画像をすぐに手放す
  useEffect(() => () => lutImage.dispose(), [lutImage]);
  // 写真を読み込めなかったことも、お知らせとして出す
  const loadError = photoError ?? (state.status === "error" ? state.message : null);
  useEffect(() => {
    if (loadError) show({ tone: "danger", title: loadError });
  }, [loadError, show]);
  // お知らせは、開いたときと、後から届いたとき（RAWを保存できなかったときなど）に、1回ずつ出す
  useEffect(() => {
    if (notice) show(notice);
  }, [notice, show]);

  // 「フィルターの強さ」は、切り出し以外の効果もまとめて弱める
  const uniforms: LookUniforms = {
    lutSize: shown.lutSize,
    lutStrength: shown.lutStrength,
    hasDepth,
    focusDepth: shown.pickedFocus ?? centerDepth,
    focusRange: shown.focusRange,
    blurAmount: shown.blurAmount,
    ...effectUniforms(shown.effects, shown.lutStrength),
  };

  const pixelRatio = shown.sliding ? Math.max(1, PixelRatio.get() / 2) : PixelRatio.get();
  const preview = useMemo(() => {
    if (!images || view.width === 0 || view.height === 0) return null;
    return makePreviewImage(images, lutImage, uniforms, view.width, view.height, pixelRatio, gesture.committed, shown.sliding ? FAST_SAMPLES : MAX_SAMPLES);
    // uniforms は下の値から毎回作るので、中身の値で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images, lutImage, view, hasDepth, centerDepth, shown, gesture.committed, pixelRatio]);

  const placeholder = useFadeOut(preview !== null);

  // 作り直したら、前のプレビューの画像を手放す。今の画像は、画面に出ているので残す
  // 切り出しが変わるとき（iPhone ↔ Leica）は、前の画像を残して、新しい画像とすり替える。
  // 写真の大きさが一気に変わって見えないよう、前の画像は拡大・縮小しながら消え、新しい画像は、前の大きさから元の大きさへ落ち着く
  const shownPreview = useRef<{ image: SkImage; scale: number; crop: CropKind } | null>(null);
  const ghostRef = useRef<{ image: SkImage; scale: number } | null>(null);
  const swapAnim = useRef<Animated.CompositeAnimation | null>(null);
  const [ghost, setGhost] = useState<{ image: SkImage; scale: number } | null>(null);
  const [swap] = useState(() => new Animated.Value(1));
  // 描く前に（画面に出る前に）すり替えの用意をする。後だと、新しい画像が一瞬だけ新しい大きさで出て、カクッと見える
  useLayoutEffect(() => {
    const previous = shownPreview.current;
    shownPreview.current = preview ? { image: preview.image, scale: preview.scale, crop: shown.effects.crop } : null;
    if (!previous || previous.image === preview?.image) return;
    if (preview && previous.crop !== shown.effects.crop && previous.scale !== preview.scale) {
      // 前のすり替えが動いていたら先に止めて手放す
      swapAnim.current?.stop();
      swapAnim.current = null;
      if (ghostRef.current) {
        ghostRef.current.image.dispose();
        ghostRef.current = null;
      }
      // 前の画像は、消えるまで手放さない
      const nextGhost = { image: previous.image, scale: previous.scale };
      ghostRef.current = nextGhost;
      setGhost(nextGhost);
      swap.setValue(0);
      const anim = Animated.spring(swap, { toValue: 1, useNativeDriver: true, damping: 20, stiffness: 170, mass: 1 });
      swapAnim.current = anim;
      anim.start(({ finished }) => {
        if (!finished || ghostRef.current !== nextGhost) return;
        swapAnim.current = null;
        ghostRef.current = null;
        setGhost(null);
        nextGhost.image.dispose();
      });
    } else {
      previous.image.dispose();
    }
  }, [preview, shown.effects.crop, swap]);

  // 画面を閉じるときに、残っているプレビューとすり替え用の画像を確実に手放す
  useEffect(
    () => () => {
      swapAnim.current?.stop();
      swapAnim.current = null;
      ghostRef.current?.image.dispose();
      ghostRef.current = null;
      shownPreview.current?.image.dispose();
      shownPreview.current = null;
    },
    [],
  );

  function onLayout(e: LayoutChangeEvent) {
    const { width, height } = e.nativeEvent.layout;
    // 大きさが変わると、拡大の基準が変わるので、拡大を戻す
    // 同じ大きさなら、プレビューを描き直さないように、値を変えない
    if (width === view.width && height === view.height) return;
    gesture.reset();
    // 輪は前の大きさでの位置なので消す（選んだピントは残る）
    setFocusPoint(null);
    setView({ width, height });
  }

  // 写真を触った場所の深度に、ピントを合わせる
  function onTapPhoto(tapX: number, tapY: number) {
    // ピントを合わせるのは、「レンズ」の面のときだけ。ほかの面では、写真を触っても何も起きない
    if (panel !== "lens" || !images?.depth || !preview) return;
    // 拡大している分を戻し、切り出しているときは、写真の中の切り出した四角の位置に直す
    const base = unzoomPoint(gesture.committed, tapX, tapY, view.width, view.height);
    const x = (base.x - preview.offsetX) / preview.scale + preview.rect.x;
    const y = (base.y - preview.offsetY) / preview.scale + preview.rect.y;
    const { rect } = preview;
    if (x < rect.x || y < rect.y || x > rect.x + rect.width || y > rect.y + rect.height) return;
    const d = readDepthAt(images.depth, images.photo, x, y);
    if (d === null) return;
    setPickedFocus(depthUnit(d, images.depthScale));
    // 輪は、拡大していない画面の位置で持つ。拡大や移動についてくる
    setFocusPoint({ x: base.x, y: base.y });
  }

  // 項目を替えるとスライダーを作り直すので、別の指で動かしている途中でも、動かし終えたことにする
  function choosePanel(next: Panel) {
    setDragging(false);
    setPanel(next);
  }

  function chooseParam(next: Partial<typeof paramOf>) {
    setDragging(false);
    setParamOf((s) => ({ ...s, ...next }));
  }

  function choosePreset(id: string) {
    const next = presetStateFor(id);
    if (!next) return;
    setPresetId(next.presetId);
    setParams(next.params);
    setEffects(next.effects);
    setBlurAmount(next.blurAmount);
    // None では強さのスライダーを動かせない。前のフィルターで下げた強さが残ると、自分の調整まで弱まるので戻す
    if (id === NO_LOOK_ID) setLutStrength(1);
  }

  /** 値を変えて、自分のLUTにする。続けて押しても前の変更を消さないように、前の値から作る */
  function tweak(update: (p: LookParams) => Partial<LookParams>) {
    setPresetId(CUSTOM_ID);
    setParams((p) => ({ ...p, ...update(p) }));
  }

  /** 深度のない写真に、推定した深度を付ける。モデルがまだなければ、先に落とす */
  async function estimateDepth() {
    if (!photo) return;
    hide();
    try {
      if (monoDepthModelStatus() === "missing") {
        setEstimating("download");
        await downloadMonoDepthModelAsync();
        setModelStatus(monoDepthModelStatus());
      }
      setEstimating("estimate");
      const depth = await estimateDepthAsync(photo);
      setPickedFocus(null);
      setFocusPoint(null);
      setEstimated({ uri: photo.uri, depth });
    } catch (e) {
      setModelStatus(monoDepthModelStatus());
      show({ tone: "danger", title: e instanceof Error ? e.message : String(e) });
    } finally {
      setEstimating(null);
    }
  }

  async function save() {
    if (!images) return;
    setSaving(true);
    hide();
    try {
      // 書き出しは元の大きさで描くので、少し時間がかかる。先に「保存中」を描かせてから始める
      await new Promise((resolve) => requestAnimationFrame(resolve));
      // 画面のLUTや効果は間引いて遅延させているので、保存には今の最新の値を使い、使い終わったら手放す
      const lut = makeLutImage(lutToTexture(buildLutCached(params, LUT_SIZE)));
      const saveUniforms: LookUniforms = {
        lutSize: LUT_SIZE,
        lutStrength,
        hasDepth,
        focusDepth,
        focusRange,
        blurAmount,
        ...effectUniforms(effects, lutStrength),
      };
      let bytes: Uint8Array;
      try {
        bytes = renderToJpeg(images, lut, saveUniforms);
      } finally {
        lut.dispose();
      }
      await saveJpegToLibrary(bytes);
      show({ tone: "success", title: "Saved to Photos" });
    } catch (e) {
      show({ tone: "danger", title: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  }

  const ring = FOCUS_RING;
  const liveShift = relativeTransform(gesture.live, gesture.committed);

  // 下のスライダーで動かす項目
  const strength: Param = { value: "strength", label: "Strength", accessibilityLabel: "フィルターの強さ", icon: "filters", min: 0, max: 1, step: 0.05, unit: "%", format: percent, get: () => lutStrength, set: slide(setLutStrength) };
  const lensParams: Param[] = [
    { value: "blur", label: "Blur", accessibilityLabel: "ぼかしの強さ", icon: "blur", min: 0, max: 1, step: 0.02, unit: "%", format: percent, needsDepth: true, get: () => blurAmount, set: slide(setBlurAmount) },
    { value: "range", label: "Focus range", accessibilityLabel: "ピントの範囲", icon: "range", min: 0, max: 0.5, step: 0.05, unit: "%", format: percent, needsDepth: true, get: () => focusRange, set: slide(setFocusRange) },
  ];
  const adjustParams: Param[] = [
    { value: "exposure", label: "Exposure", accessibilityLabel: "露出", icon: "exposure", min: lookRanges.exposure[0], max: lookRanges.exposure[1], step: 0.1, origin: 0, unit: " EV", format: signedFixed, get: () => params.exposure, set: slide((v) => tweak(() => ({ exposure: v }))) },
    { value: "temperature", label: "Warmth", accessibilityLabel: "暖かみ", icon: "temperature", min: -1, max: 1, step: 0.05, origin: 0, format: signed, get: () => params.temperature, set: slide((v) => tweak(() => ({ temperature: v }))) },
    { value: "tint", label: "Tint", accessibilityLabel: "色合い", icon: "tint", min: -1, max: 1, step: 0.05, origin: 0, format: signed, get: () => params.tint, set: slide((v) => tweak(() => ({ tint: v }))) },
    { value: "contrast", label: "Contrast", accessibilityLabel: "コントラスト", icon: "contrast", min: -1, max: 1, step: 0.05, origin: 0, format: signed, get: () => params.contrast, set: slide((v) => tweak(() => ({ contrast: v }))) },
    { value: "saturation", label: "Saturation", accessibilityLabel: "彩度", icon: "saturation", min: -1, max: 1, step: 0.05, origin: 0, format: signed, get: () => params.saturation, set: slide((v) => tweak(() => ({ saturation: v }))) },
    { value: "fade", label: "Fade", accessibilityLabel: "フェード", icon: "fade", min: 0, max: 1, step: 0.05, unit: "%", format: percent, get: () => params.fade, set: slide((v) => tweak(() => ({ fade: v }))) },
    { value: "shadowAmount", label: "Shadow tint", accessibilityLabel: "シャドウの色（濃さ）", icon: "shadow", min: 0, max: 1, step: 0.05, unit: "%", format: percent, get: () => params.shadows.amount, set: slide((v) => tweak((p) => ({ shadows: { ...p.shadows, amount: v } }))) },
    { value: "shadowHue", label: "Shadow hue", accessibilityLabel: "シャドウの色（色相）", icon: "shadowHue", min: 0, max: 360, step: 5, unit: "°", format: degrees, get: () => params.shadows.hue, set: slide((v) => tweak((p) => ({ shadows: { ...p.shadows, hue: v } }))) },
    { value: "highlightAmount", label: "Highlight tint", accessibilityLabel: "ハイライトの色（濃さ）", icon: "highlight", min: 0, max: 1, step: 0.05, unit: "%", format: percent, get: () => params.highlights.amount, set: slide((v) => tweak((p) => ({ highlights: { ...p.highlights, amount: v } }))) },
    { value: "highlightHue", label: "Highlight hue", accessibilityLabel: "ハイライトの色（色相）", icon: "highlightHue", min: 0, max: 360, step: 5, unit: "°", format: degrees, get: () => params.highlights.hue, set: slide((v) => tweak((p) => ({ highlights: { ...p.highlights, hue: v } }))) },
  ];
  const list = panel === "lens" ? lensParams : panel === "adjust" ? adjustParams : [];
  const param = panel === "look" ? strength : (list.find((p) => p.value === paramOf[panel]) ?? list[0]);
  // 深度のない写真では、ぼかしの項目を押せなくし、スライダーの代わりに深度を推定する操作を出す
  const depthBlocked = Boolean(param.needsDepth && !hasDepth);
  const custom = presetId === CUSTOM_ID;
  const panelRow = <OptionRow items={panels} value={panel} onChange={choosePanel} accessibilityLabel="仕上げの種類" />;

  return (
    <View style={[layout.root, { backgroundColor: theme.stage.background }]}>
      {/* 右上の小さな文字：フィルターの名前。自分で値を変えたら「Custom」 */}
      <View style={layout.status}>
        <Text style={{ color: theme.control.muted, fontSize: theme.control.statusSize, fontWeight: theme.fontWeight.semibold }}>
          {custom ? "Custom" : lookName(presetId)}
        </Text>
      </View>

      {/* 写真。撮る画面のファインダーと同じ位置と大きさの枠に、余白を付けて収める */}
      <View
        style={{
          ...layout.slot,
          overflow: "hidden",
          borderRadius: theme.viewfinder.radius,
          backgroundColor: theme.control.surface,
        }}
        onLayout={onLayout}
        accessible
        accessibilityLabel={preview ? "写真。2本指かダブルタップで拡大" : "写真を読み込み中"}
        aria-busy={!preview && !loadError}
        {...gesture.handlers}
      >
        {!placeholderUri && state.status === "loading" && !loadError ? (
          <View style={[styles.fill, styles.center]}>
            <Spinner />
          </View>
        ) : null}
        {ghost && preview ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                opacity: swap.interpolate({ inputRange: [0, 0.7], outputRange: [1, 0], extrapolate: "clamp" }),
                transform: [{ scale: swap.interpolate({ inputRange: [0, 1], outputRange: [1, preview.scale / ghost.scale] }) }],
              },
            ]}
            pointerEvents="none"
          >
            <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
              <SkiaImage image={ghost.image} x={0} y={0} width={view.width} height={view.height} fit="fill" />
            </Canvas>
          </Animated.View>
        ) : null}
        {preview ? (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              ghost
                ? {
                    opacity: swap.interpolate({ inputRange: [0, 0.7], outputRange: [0, 1], extrapolate: "clamp" }),
                    transform: [{ scale: swap.interpolate({ inputRange: [0, 1], outputRange: [ghost.scale / preview.scale, 1] }) }],
                  }
                : null,
            ]}
            pointerEvents="none"
          >
            {/* 指を動かしている間は、描いた画像を見かけだけ拡大して重ねる。離したら、見えている所を描き直す */}
            <View
              style={[
                StyleSheet.absoluteFill,
                {
                  transform: [
                    { translateX: liveShift.translateX },
                    { translateY: liveShift.translateY },
                    { scale: liveShift.scale },
                  ],
                },
              ]}
            >
              <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
                <SkiaImage image={preview.image} x={0} y={0} width={view.width} height={view.height} fit="fill" />
              </Canvas>
            </View>
          </Animated.View>
        ) : null}
        {/* 読み込みが終わるまでは、先に届いた絵を見せる。仕上がった写真が出たら、上から薄くして消す */}
        {placeholderUri && placeholder.shown ? (
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { opacity: placeholder.opacity }]}>
            {placeholderRatio ? (
              // 残る範囲の枠を置き、絵の真ん中で埋める。はみ出す分が、切り落とされる所に当たる
              <Image source={{ uri: placeholderUri }} style={placeholderRect(view, placeholderRatio)} resizeMode="cover" accessibilityIgnoresInvertColors />
            ) : (
              <Image source={{ uri: placeholderUri }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityIgnoresInvertColors />
            )}
            {!preview && !loadError ? <Spinner /> : null}
          </Animated.View>
        ) : null}
        {focusPoint && hasDepth ? (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: view.width / 2 + (focusPoint.x - view.width / 2) * gesture.live.k + gesture.live.tx - ring / 2,
              top: view.height / 2 + (focusPoint.y - view.height / 2) * gesture.live.k + gesture.live.ty - ring / 2,
              width: ring,
              height: ring,
              borderRadius: theme.radius.full,
              borderWidth: 1,
              borderColor: theme.stage.selected,
            }}
          />
        ) : null}
      </View>

      <View style={layout.controls}>
        {/* 上の列：撮り直す、面の切り替え、保存する。幅の狭い横の画面では、面の切り替えを次の行に分ける */}
        <View style={[styles.contextRow, { minHeight: theme.control.rowHeight, marginTop: theme.spacing.l, paddingHorizontal: layout.sidePadding, gap: theme.spacing.s }]}>
          <ControlButton icon="back" accessibilityLabel="撮り直す" onPress={onBack} disabled={saving} />
          {layout.landscape ? null : panelRow}
          <ControlButton icon="check" accessibilityLabel="保存する" onPress={save} disabled={!images} pending={saving} />
        </View>
        {layout.landscape ? <View style={[styles.optionRow, { height: theme.control.rowHeight, marginTop: theme.spacing.s }]}>{panelRow}</View> : null}

        {/* 下の列：フィルターの札か、調整する項目 */}
        <View style={[styles.optionRow, { height: theme.control.rowHeight, marginTop: theme.spacing.s }]}>
          <Reveal visible={panel === "look"} style={[StyleSheet.absoluteFill, styles.center]}>
            <OptionRow
              items={editLookChips.map((c) => ({ value: c.id, label: c.short, accessibilityLabel: c.name, ring: theme.control.rings[c.kind] }))}
              value={custom ? null : presetId}
              onChange={choosePreset}
              accessibilityLabel="フィルター"
            />
          </Reveal>
          <Reveal visible={panel === "lens"} style={[StyleSheet.absoluteFill, styles.center]}>
            <OptionRow
              items={lensParams.map((p) => ({ value: p.value, icon: p.icon, accessibilityLabel: p.accessibilityLabel, disabled: Boolean(p.needsDepth && !hasDepth) }))}
              value={paramOf.lens}
              onChange={(v) => chooseParam({ lens: v })}
              accessibilityLabel="レンズの項目"
            />
          </Reveal>
          <Reveal visible={panel === "adjust"} style={[StyleSheet.absoluteFill, styles.center]}>
            <OptionRow
              items={adjustParams.map((p) => ({ value: p.value, icon: p.icon, accessibilityLabel: p.accessibilityLabel, disabled: Boolean(p.needsDepth && !hasDepth) }))}
              value={paramOf.adjust}
              onChange={(v) => chooseParam({ adjust: v })}
              accessibilityLabel="調整の項目"
              scroll={adjustParams.length > 6}
            />
          </Reveal>
        </View>

        {/* いちばん下：選んだ項目のスライダー。撮る画面のシャッターの列と同じ場所 */}
        <View
          style={[
            styles.bottom,
            layout.landscape
              ? { minHeight: theme.shutterSize + theme.spacing.m * 2, paddingHorizontal: layout.sidePadding }
              : {
                  flex: 1,
                  // 撮る画面のシャッターの列と同じ高さを必ず取る。低い画面では写真の側が縮み、2つの画面で写真の大きさがそろう
                  minHeight: layout.bottomHeight,
                  paddingHorizontal: theme.spacing.ll + theme.spacing.s,
                  paddingBottom: Math.max(theme.spacing.m, layout.bottomInset),
                },
          ]}
        >
          {depthBlocked ? (
            <View style={{ gap: theme.spacing.s, alignItems: "center" }}>
              <Text style={{ color: theme.control.muted, fontSize: theme.control.labelSize, textAlign: "center" }}>
                {modelStatus === "unsupported"
                  ? "Blur isn’t available for this photo"
                  : modelStatus === "missing"
                    ? "This photo has no depth. The first estimate downloads a model (about 50 MB)."
                    : "This photo has no depth"}
              </Text>
              {modelStatus !== "unsupported" ? (
                <Button
                  onPress={estimateDepth}
                  disabled={!images || saving}
                  pending={estimating !== null}
                  pendingLabel={estimating === "download" ? "Downloading model" : "Estimating"}
                >
                  {modelStatus === "missing" ? "Download and estimate depth" : "Estimate depth"}
                </Button>
              ) : null}
            </View>
          ) : (
            <Slider
              key={param.value}
              label={param.label}
              accessibilityLabel={param.accessibilityLabel}
              value={param.get()}
              min={param.min}
              max={param.max}
              step={param.step}
              origin={param.origin}
              unit={param.unit}
              format={param.format}
              disabled={!images || (panel === "look" && presetId === NO_LOOK_ID)}
              onChange={param.set}
              onDragChange={setDragging}
            />
          )}
        </View>
      </View>
      <ToastView toast={toast} onHide={hide} />
    </View>
  );
}

/** 写真の枠の中で、比が ratio の絵を置く所 */
function placeholderRect(view: { width: number; height: number }, ratio: number) {
  return { position: "absolute" as const, ...fitInside({ left: 0, top: 0, ...view }, ratio) };
}

/** ピントを合わせた所に出す輪の直径 */
const FOCUS_RING = 52;

/** ready になったら、0.2秒で薄くして消す。消えたら shown が false になる */
function useFadeOut(ready: boolean) {
  const [opacity] = useState(() => new Animated.Value(1));
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (!ready || !shown) return;
    const animation = Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true });
    animation.start(({ finished }) => {
      if (finished) setShown(false);
    });
    return () => animation.stop();
  }, [ready, shown, opacity]);
  return { opacity, shown };
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  contextRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  optionRow: { justifyContent: "center" },
  bottom: { justifyContent: "center" },
});
