import { Canvas, Image as SkiaImage, type SkImage } from "@shopify/react-native-skia";
import { type ComponentRef, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, Image, type LayoutChangeEvent, PixelRatio, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import type { DepthMap, LoadedPhoto, MonoDepthModelStatus } from "../../modules/fukami-depth";
import { Button } from "../components/Button";
import { PanelTabs } from "../components/PanelTabs";
import { Slider } from "../components/Slider";
import { Spinner } from "../components/Spinner";
import { downloadMonoDepthModelAsync, estimateDepthAsync, monoDepthModelStatus, saveJpegToLibrary } from "../features/photo";
import { PullDownMenu } from "../components/PullDownMenu";
import { GlassButton } from "../components/GlassButton";
import { SettingsGroup } from "../components/SettingsGroup";
import { Text } from "../components/Text";
import { type ToastMessage, ToastView, useToast } from "../components/Toast";
import { usePreviewGesture } from "../features/usePreviewGesture";
import { relativeTransform, unzoomPoint } from "../features/zoomMath";
import { cameraChoices } from "../features/cameraChoices";
import { NO_LOOK_ID } from "../features/viewfinderLook";
import { useLookImages } from "../features/useLookImages";
import { animateContent } from "../features/motion";
import { useSettled } from "../features/useSettled";
import { useThrottled } from "../features/useThrottled";
import { blurAmountFor, buildLutCached, lookPresets, lookRanges, lutToTexture, neutralEffects, neutralLook, type CropKind, type LookEffects, type LookParams } from "../lut";
import { makeLutImage, makePreviewImage, readDepthAt, renderToJpeg } from "../render/look";
import { cropRect, depthUnit, effectUniforms, type LookUniforms } from "../render/lookShader";
import { useStageTheme } from "../theme/stage";

const LUT_SIZE = 33;
/** スライダーを動かしている間に、LUTを作り直す間隔の下限（ミリ秒） */
const LUT_INTERVAL_MS = 100;
const CUSTOM_ID = "custom";
/** 面を閉じているときに出す、開くボタンの直径 */
const OPEN_BUTTON = 52;

type Panel = "blur" | "adjust";
const panels = [
  { value: "blur", label: "レンズ" },
  { value: "adjust", label: "調整" },
] as const;

const percent = (v: number) => `${Math.round(v * 100)}`;
/** −1〜1の調整を、0を真ん中にした±100で見せる */
const signed = (v: number) => {
  const n = Math.round(v * 100);
  return n > 0 ? `+${n}` : `${n}`;
};
const signedFixed = (v: number) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1));
const degrees = (v: number) => `${Math.round(v)}`;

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
  return { presetId: id, params: preset.params, effects: preset.effects, blurAmount: blurAmountFor(preset.lens) };
}

export interface EditScreenProps {
  /** 読み込み（RAWの現像、深度の取り出し）が終わった写真。終わるまでは null で、placeholderUri の絵を見せる */
  photo: LoadedPhoto | null;
  /** 読み込みが終わるまで、写真の代わりに見せる絵 */
  placeholderUri?: string;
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
export function EditScreen({ photo, placeholderUri, loadError: photoError, notice, initialLookId, onBack }: EditScreenProps) {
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
  // 調整の面を開いているか。写真を触ると閉じ、右下のボタンでまた開く
  const [sheetOpen, setSheetOpenNow] = useState(true);
  // 面は消さずに残し、下から滑らせる。0 = 閉じている、1 = 開いている。
  // 開くときは、少し弾んで落ち着き、閉じるときは、弾まずに、さっと下へ戻る
  const [sheetProgress] = useState(() => new Animated.Value(1));
  const { height: windowHeight } = useWindowDimensions();
  const setSheetOpen = (open: boolean) => {
    // 写真の領域の大きさの変化を、バネで動かす（面の滑りと同じ時間）
    setSheetOpenNow(open);
    Animated.spring(sheetProgress, {
      toValue: open ? 1 : 0,
      useNativeDriver: true,
      damping: open ? 18 : 30,
      stiffness: open ? 190 : 260,
      mass: 1,
    }).start();
  };
  // 撮る画面で選んだ写りを最初の値にする。何も選んでいなかったときは「None」（フィルターなし）で始める
  const initialLook = useMemo(() => presetStateFor(initialLookId ?? NO_LOOK_ID) ?? presetStateFor(NO_LOOK_ID)!, [initialLookId]);
  const [presetId, setPresetId] = useState<string>(initialLook.presetId);
  const [params, setParams] = useState<LookParams>(initialLook.params);
  // LUTでは表せない効果（切り出し、四隅の暗さ、粒子など）。自分で値を変えても、選んだフィルターのものを使い続ける
  const [effects, setEffects] = useState<LookEffects>(initialLook.effects);
  const [lutStrength, setLutStrength] = useState(1);
  // ぼけの強さの最初の値は、フィルターの元にしたレンズの数字から決める
  const [blurAmount, setBlurAmount] = useState<number>(initialLook.blurAmount);
  // 触って選んだピント。選ぶまでは、写真の真ん中の深度を使う
  const [pickedFocus, setPickedFocus] = useState<number | null>(null);
  const [focusRange, setFocusRange] = useState(0.1);
  const [view, setView] = useState({ width: 0, height: 0 });
  // ピントを合わせた場所に、輪を出す
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [panel, setPanelNow] = useState<Panel>("blur");
  // 面の中身は、両方とも作っておき、見せる方だけを切り替える。切り替えのたびにスライダーを作り直すと、引っかかるため。
  // 入れ替わりは、ネイティブの動きで、すっと浮かび上がらせる
  const [panelFade] = useState(() => new Animated.Value(1));
  const panelScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const setPanel = (next: Panel) => {
    if (next !== panel) setPanelNow(next);
  };
  // 薄くするのは、新しい中身が画面に出る直前（描き終えてから）にする。押した時点で薄くすると、
  // 描き終えるまでの間、前の中身も新しい中身も見えない空の面が出る
  const panelShown = useRef(panel);
  useLayoutEffect(() => {
    if (panelShown.current === panel) return;
    panelShown.current = panel;
    panelScroll.current?.scrollTo({ y: 0, animated: false });
    panelFade.setValue(0);
    Animated.timing(panelFade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [panel, panelFade]);
  // スライダーを動かすたびに増やす。動かしている間だけ、プレビューを半分の解像度で描く（useSettled）。
  // フィルターの切り替えや、ピントを触ったときのような一度きりの変更は、初めから細かく描き、描き直しを1回で済ませる
  const [slideTick, setSlideTick] = useState(0);
  const slide = (apply: (v: number) => void) => (v: number) => {
    setSlideTick((t) => t + 1);
    apply(v);
  };
  const gesture = usePreviewGesture({ width: view.width, height: view.height, onTap: (x, y) => onTapPhoto(x, y) });
  const [saving, setSaving] = useState(false);
  const { toast, show, hide } = useToast();
  const insets = useSafeAreaInsets();

  const images = state.status === "ready" ? state.images : null;
  const hasDepth = images?.depth != null;
  const focusDepth = pickedFocus ?? (state.status === "ready" ? state.centerDepth : null) ?? 0.5;

  // スライダーを動かしている間は、LUTを作り直す回数を抑える（1回ごとに33³の表を作るため）
  // LUT・効果・ぼけの強さは、まとめて同じ瞬間に切り替える。別々に変わると、色・粒子・切り出し・ぼけが
  // 少しずつずれて現れて、ちらついて見えるため
  const lookBundle = useMemo(() => ({ params, effects, blurAmount }), [params, effects, blurAmount]);
  const throttled = useThrottled(lookBundle, LUT_INTERVAL_MS);
  // 重い計算（LUT・プレビューの描画）は、選んだ札やメニューの表示を先に出してから行う。端末が重くても、操作が引っかからない
  const shown = useDeferredValue(throttled);
  const lutParams = shown.params;
  const lutImage = useMemo(() => makeLutImage(lutToTexture(buildLutCached(lutParams, LUT_SIZE))), [lutParams]);
  // 作り直した後は、前のLUTの画像をすぐに手放す
  useEffect(() => () => lutImage.dispose(), [lutImage]);
  // 写真を読み込めなかったことも、お知らせとして出す
  const loadError = photoError ?? (state.status === "error" ? state.message : null);
  useEffect(() => {
    if (loadError) show({ tone: "danger", title: loadError });
  }, [loadError, show]);
  // 開いたときのお知らせは、最初の1回だけ出す
  useEffect(() => {
    if (notice) show(notice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 「フィルターの強さ」は、切り出し以外の効果もまとめて弱める
  const uniforms: LookUniforms = {
    lutSize: LUT_SIZE,
    lutStrength,
    hasDepth,
    focusDepth,
    focusRange,
    blurAmount: shown.blurAmount,
    ...effectUniforms(shown.effects, lutStrength),
  };

  // 面の高さ：上の列を除いた高さを、写真と 1 : 0.8 に分ける（写真の領域は、この分だけ下を空ける）
  const sheetHeight = Math.round(((windowHeight - insets.top - 44) * 0.8) / 1.8);
  // 面を閉じたときの写真の拡大率。写真の領域は、開閉で作り直さず（作り直すと、プレビューを描き直して重い）、
  // 拡大・移動の変形だけで動かす。閉じたときの高さ（Hc）に収まる大きさまで拡大する
  const openHeight = view.height;
  const closedHeight = openHeight + sheetHeight - insets.bottom - OPEN_BUTTON - theme.spacing.m;
  let closedScale = 1;
  if (images && openHeight > 0 && view.width > 0) {
    const r = cropRect(images.photo.width(), images.photo.height(), shown.effects.crop);
    const fitOpen = Math.min(view.width / r.width, openHeight / r.height);
    const fitClosed = Math.min(view.width / r.width, closedHeight / r.height);
    closedScale = Math.max(1, fitClosed / fitOpen);
  }
  // 閉じる動きが終わってから、拡大した分だけ細かく描き直す（動いている間は、描き直さない）
  const closedSettled = useSettled(!sheetOpen, 350);
  const boost = !sheetOpen && closedSettled ? closedScale : 1;
  // スライダーを動かしている間は、半分の解像度で描いて軽くし、止まって0.15秒したら、細かく描き直す
  const sliding = useSettled(slideTick, 150) !== slideTick;
  const pixelRatio = (sliding ? Math.max(1, PixelRatio.get() / 2) : PixelRatio.get()) * boost;
  const preview = useMemo(() => {
    if (!images || view.width === 0 || view.height === 0) return null;
    return makePreviewImage(images, lutImage, uniforms, view.width, view.height, pixelRatio, gesture.committed);
    // uniforms は下の値から毎回作るので、中身の値で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images, lutImage, view, lutStrength, hasDepth, focusDepth, focusRange, shown, gesture.committed, pixelRatio]);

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
    // 大きさが変わると（調整の面を開閉すると）、拡大の基準が変わるので、拡大を戻す
    // 同じ大きさなら、プレビューを描き直さないように、値を変えない
    if (width === view.width && height === view.height) return;
    gesture.reset();
    setView({ width, height });
  }

  // 写真を触った場所の深度に、ピントを合わせる
  function onTapPhoto(tapX: number, tapY: number) {
    // ピントを合わせるのは、「ぼかし」の面のときだけ。ほかの面では、写真を触っても何も起きない
    if (!(sheetOpen && panel === "blur") || !images?.depth || !preview) return;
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

  function choosePreset(id: string) {
    const next = presetStateFor(id);
    if (!next) return;
    setPresetId(next.presetId);
    setParams(next.params);
    setEffects(next.effects);
    setBlurAmount(next.blurAmount);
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
      show({ tone: "success", title: "写真に保存しました" });
    } catch (e) {
      show({ tone: "danger", title: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  }

  const ring = theme.hitSize;
  const liveShift = relativeTransform(gesture.live, gesture.committed);

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.fill, { backgroundColor: theme.stage.background }]}>
      <ToastView toast={toast} onHide={hide} />
      <View style={[styles.bar, { paddingHorizontal: theme.spacing.m }]}>
        <GlassButton icon="back" accessibilityLabel="撮り直す" onPress={onBack} disabled={saving} />
        <View style={styles.title}>
          <PullDownMenu
            choices={cameraChoices}
            value={presetId}
            onChange={(id) => {
              animateContent();
              choosePreset(id);
            }}
            fallbackLabel="カスタム"
            accessibilityLabel="フィルター"
          />
        </View>
        <GlassButton icon="check" accessibilityLabel="保存する" onPress={save} disabled={!images} pending={saving} />
      </View>

      <Animated.View
        // 写真の領域は、面を開いたときの大きさのまま、動かさない。閉じるときは、変形だけで、広い所へ移す
        style={[
          styles.fill,
          {
            marginTop: theme.spacing.m,
            marginBottom: theme.spacing.m + sheetHeight,
            overflow: "hidden",
            transform: [
              { translateY: sheetProgress.interpolate({ inputRange: [0, 1], outputRange: [(closedHeight - openHeight) / 2, 0] }) },
              { scale: sheetProgress.interpolate({ inputRange: [0, 1], outputRange: [closedScale, 1] }) },
            ],
          },
        ]}
        onLayout={onLayout}
        accessible
        accessibilityLabel={preview ? "写真。2本指かダブルタップで拡大" : "写真を読み込み中"}
        aria-busy={!preview && !loadError}
        {...gesture.handlers}
      >
        {!placeholderUri && state.status === "loading" && !loadError ? (
          <View style={[styles.fill, styles.center]}>
            <Spinner label="写真を読み込み中" />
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
            <Image source={{ uri: placeholderUri }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityIgnoresInvertColors />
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
      </Animated.View>

      <Animated.View
        pointerEvents={sheetOpen ? "auto" : "none"}
        style={[
          styles.sheet,
          {
            height: sheetHeight,
            transform: [{ translateY: sheetProgress.interpolate({ inputRange: [0, 1], outputRange: [sheetHeight, 0] }) }],
            backgroundColor: theme.stage.sheet,
            borderTopLeftRadius: theme.frameRadius,
            borderTopRightRadius: theme.frameRadius,
            paddingHorizontal: theme.spacing.m,
            // 下の安全域も面の色で埋めて、面の下に黒い隙間を出さない
            paddingBottom: insets.bottom,
            gap: theme.spacing.s,
          },
        ]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.s, paddingTop: theme.spacing.s }}>
          <View style={styles.fill}>
            <PanelTabs tabs={panels} value={panel} onChange={setPanel} accessibilityLabel="調整の種類" />
          </View>
          <GlassButton icon="close" size={32} accessibilityLabel="調整を閉じる" onPress={() => setSheetOpen(false)} />
        </View>

        <Animated.View style={[styles.fill, { opacity: panelFade }]}>
          <ScrollView ref={panelScroll} style={styles.fill} contentContainerStyle={{ paddingBottom: theme.spacing.m }}>
            <View style={[{ gap: theme.spacing.m }, panel === "blur" ? null : styles.hidden]}>
              {hasDepth ? (
                <SettingsGroup>
                  {presetId !== NO_LOOK_ID ? (
                    <Slider label="フィルターの強さ" value={lutStrength} min={0} max={1} step={0.05} unit="%" format={percent} onChange={slide(setLutStrength)} />
                  ) : null}
                  <Slider label="ぼかしの強さ" value={blurAmount} min={0} max={1} step={0.05} unit="%" format={percent} onChange={slide(setBlurAmount)} />
                  <Slider label="ピントの範囲" value={focusRange} min={0} max={0.5} step={0.05} unit="%" format={percent} onChange={slide(setFocusRange)} />
                </SettingsGroup>
              ) : (
                <View style={{ gap: theme.spacing.s }}>
                  {presetId !== NO_LOOK_ID ? (
                    <SettingsGroup>
                      <Slider label="フィルターの強さ" value={lutStrength} min={0} max={1} step={0.05} unit="%" format={percent} onChange={slide(setLutStrength)} />
                    </SettingsGroup>
                  ) : null}
                  <Text variant="small" tone="muted">
                    {modelStatus === "unsupported" ? "この写真には、ぼかしを付けられません" : "この写真には深度がありません"}
                  </Text>
                  {modelStatus === "missing" ? (
                    <Text variant="caption" tone="muted">
                      初回のみ、モデル（約50MB）を落とします
                    </Text>
                  ) : null}
                  {modelStatus !== "unsupported" ? (
                    <Button
                      onPress={estimateDepth}
                      disabled={!images || saving}
                      pending={estimating !== null}
                      pendingLabel={estimating === "download" ? "モデルを落としています" : "推定中"}
                    >
                      {modelStatus === "missing" ? "モデルを落として推定する" : "深度を推定する"}
                    </Button>
                  ) : null}
                </View>
              )}
            </View>
  
            <View style={[{ gap: theme.spacing.m }, panel === "adjust" ? null : styles.hidden]}>
              <SettingsGroup>
                <Slider label="露出" value={params.exposure} min={lookRanges.exposure[0]} max={lookRanges.exposure[1]} step={0.1} origin={0} unit="段" format={signedFixed} onChange={slide((v) => tweak(() => ({ exposure: v })))} />
                <Slider label="暖かみ" value={params.temperature} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={slide((v) => tweak(() => ({ temperature: v })))} />
                <Slider label="色合い" value={params.tint} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={slide((v) => tweak(() => ({ tint: v })))} />
                <Slider label="コントラスト" value={params.contrast} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={slide((v) => tweak(() => ({ contrast: v })))} />
                <Slider label="彩度" value={params.saturation} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={slide((v) => tweak(() => ({ saturation: v })))} />
                <Slider label="フェード" value={params.fade} min={0} max={1} step={0.05} unit="%" format={percent} onChange={slide((v) => tweak(() => ({ fade: v })))} />
              </SettingsGroup>
              <SettingsGroup>
                <Slider
                  label="シャドウの色（濃さ）"
                  value={params.shadows.amount}
                  min={0}
                  max={1}
                  step={0.05}
                  unit="%"
                  format={percent}
                  onChange={slide((v) => tweak((p) => ({ shadows: { ...p.shadows, amount: v } })))}
                />
                <Slider
                  label="シャドウの色（色相）"
                  value={params.shadows.hue}
                  min={0}
                  max={360}
                  step={5}
                  unit="°"
                  format={degrees}
                  onChange={slide((v) => tweak((p) => ({ shadows: { ...p.shadows, hue: v } })))}
                />
                <Slider
                  label="ハイライトの色（濃さ）"
                  value={params.highlights.amount}
                  min={0}
                  max={1}
                  step={0.05}
                  unit="%"
                  format={percent}
                  onChange={slide((v) => tweak((p) => ({ highlights: { ...p.highlights, amount: v } })))}
                />
                <Slider
                  label="ハイライトの色（色相）"
                  value={params.highlights.hue}
                  min={0}
                  max={360}
                  step={5}
                  unit="°"
                  format={degrees}
                  onChange={slide((v) => tweak((p) => ({ highlights: { ...p.highlights, hue: v } })))}
                />
              </SettingsGroup>
            </View>
          </ScrollView>
        </Animated.View>
      </Animated.View>

      {/* 開くボタン：面が閉じるとき、面と入れ替わるように、ふわっと現れる */}
      <Animated.View
        pointerEvents={sheetOpen ? "none" : "auto"}
        style={{
          position: "absolute",
          right: theme.spacing.m,
          bottom: insets.bottom + theme.spacing.m,
          opacity: sheetProgress.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: "clamp" }),
          transform: [{ scale: sheetProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }) }],
        }}
      >
        <GlassButton icon="sliders" size={OPEN_BUTTON} accessibilityLabel="調整を開く" onPress={() => setSheetOpen(true)} />
      </Animated.View>
    </SafeAreaView>
  );
}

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
  // 見せていない面。作ったまま、場所も取らない
  hidden: { display: "none" },
  bar: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { flex: 1, alignItems: "center" },
  // 写真と面の高さの割合。面を切り替えても、写真の大きさを変えない
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
