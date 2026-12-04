import { Button, Spinner, Stack, Text } from "@knk1313/mobile-foundation";
import { Canvas, Image as SkiaImage, type SkImage } from "@shopify/react-native-skia";
import { useEffect, useMemo, useRef, useState } from "react";
import { type LayoutChangeEvent, PixelRatio, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import type { DepthMap, LoadedPhoto, MonoDepthModelStatus } from "../../modules/fukami-depth";
import { PanelTabs } from "../components/PanelTabs";
import { Slider } from "../components/Slider";
import { downloadMonoDepthModelAsync, estimateDepthAsync, monoDepthModelStatus, saveJpegToLibrary } from "../features/photo";
import type { CameraKind } from "../components/CameraIcon";
import { CameraPicker, type CameraOption } from "../components/CameraPicker";
import { SettingsGroup } from "../components/SettingsGroup";
import { ToastView, useToast } from "../components/Toast";
import { usePreviewGesture } from "../features/usePreviewGesture";
import { relativeTransform, unzoomPoint } from "../features/zoomMath";
import { lookName, NO_LOOK_ID, NO_LOOK_NAME } from "../features/viewfinderLook";
import { useLookImages } from "../features/useLookImages";
import { useThrottled } from "../features/useThrottled";
import { blurAmountFor, buildLut, lookPresets, lookRanges, lutToTexture, neutralEffects, neutralLook, type LookEffects, type LookParams } from "../lut";
import { makeLutImage, makePreviewImage, readDepthAt, renderToJpeg } from "../render/look";
import { depthUnit, type LookUniforms } from "../render/lookShader";
import { useStageTheme } from "../theme/stage";

const LUT_SIZE = 33;
/** スライダーを動かしている間に、LUTを作り直す間隔の下限（ミリ秒） */
const LUT_INTERVAL_MS = 100;
const CUSTOM_ID = "custom";

type Panel = "look" | "blur" | "adjust";
const panels = [
  { value: "look", label: "カメラ" },
  { value: "blur", label: "ぼかし" },
  { value: "adjust", label: "色と明るさ" },
] as const;

const percent = (v: number) => `${Math.round(v * 100)}`;
/** −1〜1の調整を、0を真ん中にした±100で見せる */
const signed = (v: number) => {
  const n = Math.round(v * 100);
  return n > 0 ? `+${n}` : `${n}`;
};
const signedFixed = (v: number) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1));
const degrees = (v: number) => `${Math.round(v)}`;

export interface EditScreenProps {
  photo: LoadedPhoto;
  /** 撮る画面で選んだ写り。あれば、それを最初の写りにする */
  initialLookId?: string;
  onBack: () => void;
}

/**
 * 写真に深度のぼけと色の変換を当て、保存する画面。
 * 上に戻ると保存、真ん中に写真、下に「フィルター」「背景ぼかし」「色と明るさ」を切り替える面を置く
 */
export function EditScreen({ photo, initialLookId, onBack }: EditScreenProps) {
  const theme = useStageTheme();
  // 深度のない写真に、写真から推定した深度（docs/mono-depth.md）。どの写真の深度かを一緒に持つ
  const [estimated, setEstimated] = useState<{ uri: string; depth: DepthMap } | null>(null);
  const current = useMemo<LoadedPhoto>(
    () => (estimated && estimated.uri === photo.uri ? { ...photo, depth: estimated.depth } : photo),
    [photo, estimated],
  );
  const [modelStatus, setModelStatus] = useState<MonoDepthModelStatus>(() => monoDepthModelStatus());
  const [estimating, setEstimating] = useState<"download" | "estimate" | null>(null);
  const state = useLookImages(current);
  // 調整の面を開いているか。写真を触ると閉じ、右下のボタンでまた開く
  const [sheetOpen, setSheetOpen] = useState(true);
  const [presetId, setPresetId] = useState<string>(lookPresets[0].id);
  const [params, setParams] = useState<LookParams>(lookPresets[0].params);
  // LUTでは表せない効果（切り出し、四隅の暗さ、粒子など）。自分で値を変えても、選んだフィルターのものを使い続ける
  const [effects, setEffects] = useState<LookEffects>(lookPresets[0].effects);
  const [lutStrength, setLutStrength] = useState(1);
  // ぼけの強さの最初の値は、フィルターの元にしたレンズの数字から決める
  const [blurAmount, setBlurAmount] = useState(() => blurAmountFor(lookPresets[0].lens));
  // 触って選んだピント。選ぶまでは、写真の真ん中の深度を使う
  const [pickedFocus, setPickedFocus] = useState<number | null>(null);
  const [focusRange, setFocusRange] = useState(0.1);
  const [view, setView] = useState({ width: 0, height: 0 });
  // ピントを合わせた場所に、輪を出す
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [panel, setPanel] = useState<Panel>("look");
  const gesture = usePreviewGesture({ width: view.width, height: view.height, onTap: (x, y) => onTapPhoto(x, y) });
  const [saving, setSaving] = useState(false);
  const { toast, show, hide } = useToast();
  const insets = useSafeAreaInsets();

  const images = state.status === "ready" ? state.images : null;
  const hasDepth = images?.depth != null;
  const focusDepth = pickedFocus ?? (state.status === "ready" ? state.centerDepth : null) ?? 0.5;

  // スライダーを動かしている間は、LUTを作り直す回数を抑える（1回ごとに33³の表を作るため）
  const lutParams = useThrottled(params, LUT_INTERVAL_MS);
  const lutImage = useMemo(() => makeLutImage(lutToTexture(buildLut(lutParams, LUT_SIZE))), [lutParams]);
  // 作り直した後は、前のLUTの画像をすぐに手放す
  useEffect(() => () => lutImage.dispose(), [lutImage]);
  // 写真を読み込めなかったことも、お知らせとして出す
  const loadError = state.status === "error" ? state.message : null;
  useEffect(() => {
    if (loadError) show({ tone: "danger", title: loadError });
  }, [loadError, show]);

  // 「フィルターの強さ」は、切り出し以外の効果もまとめて弱める
  const uniforms: LookUniforms = {
    lutSize: LUT_SIZE,
    lutStrength,
    hasDepth,
    focusDepth,
    focusRange,
    blurAmount,
    vignette: effects.vignette * lutStrength,
    clarity: effects.clarity * lutStrength,
    glow: effects.glow * lutStrength,
    grain: effects.grain * lutStrength,
    crop: effects.crop,
  };

  const preview = useMemo(() => {
    if (!images || view.width === 0 || view.height === 0) return null;
    return makePreviewImage(images, lutImage, uniforms, view.width, view.height, PixelRatio.get(), gesture.committed);
    // uniforms は下の値から毎回作るので、中身の値で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images, lutImage, view, lutStrength, hasDepth, focusDepth, focusRange, blurAmount, effects, gesture.committed]);

  // 作り直したら、前のプレビューの画像を手放す。今の画像は、画面に出ているので残す
  const shownPreview = useRef<SkImage | null>(null);
  useEffect(() => {
    const previous = shownPreview.current;
    shownPreview.current = preview?.image ?? null;
    if (previous && previous !== shownPreview.current) previous.dispose();
  }, [preview]);

  function onLayout(e: LayoutChangeEvent) {
    const { width, height } = e.nativeEvent.layout;
    // 大きさが変わると（調整の面を開閉すると）、拡大の基準が変わるので、拡大を戻す
    if (width !== view.width || height !== view.height) gesture.reset();
    setView({ width, height });
  }

  // 写真を触った場所の深度に、ピントを合わせる
  function onTapPhoto(tapX: number, tapY: number) {
    // 調整の面が開いているときは、触ると閉じる。ぼかしの面では、ピントを合わせるために触るので、閉じない
    if (sheetOpen && !(panel === "blur" && hasDepth)) {
      setSheetOpen(false);
      return;
    }
    if (!images?.depth || !preview) return;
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
    if (id === NO_LOOK_ID) {
      // フィルターなし：色も効果もぼけも当てない
      setPresetId(id);
      setParams(neutralLook);
      setEffects(neutralEffects);
      setBlurAmount(0);
      return;
    }
    const preset = lookPresets.find((p) => p.id === id);
    if (!preset) return;
    setPresetId(id);
    setParams(preset.params);
    setEffects(preset.effects);
    setBlurAmount(blurAmountFor(preset.lens));
  }

  /** 値を変えて、自分のLUTにする。続けて押しても前の変更を消さないように、前の値から作る */
  function tweak(update: (p: LookParams) => Partial<LookParams>) {
    setPresetId(CUSTOM_ID);
    setParams((p) => ({ ...p, ...update(p) }));
  }

  /** 深度のない写真に、推定した深度を付ける。モデルがまだなければ、先に落とす */
  async function estimateDepth() {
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
      // 画面のLUTは間引いて作り直しているので、保存には今の値で作ったLUTを使い、使い終わったら手放す
      const lut = makeLutImage(lutToTexture(buildLut(params, LUT_SIZE)));
      let bytes: Uint8Array;
      try {
        bytes = renderToJpeg(images, lut, uniforms);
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

  // 撮る画面で選んだ写りを、最初の1回だけ当てる。描いている途中で当て直すので、選ぶ前の写りは画面に出ない
  const [initialLookApplied, setInitialLookApplied] = useState(false);
  if (!initialLookApplied) {
    setInitialLookApplied(true);
    // 撮る画面で何も選んでいなかった（ファインダーに何も当てていなかった）ときは、「iPhone」（フィルターなし）で始める
    choosePreset(initialLookId ?? NO_LOOK_ID);
  }

  const ring = theme.hitSize;
  const liveShift = relativeTransform(gesture.live, gesture.committed);
  const cameras: readonly CameraOption[] = [
    { id: NO_LOOK_ID, name: NO_LOOK_NAME, kind: "iphone" },
    ...lookPresets.map((p) => ({ id: p.id, name: p.name, kind: p.id as CameraKind })),
  ];
  const lookDescription =
    presetId === CUSTOM_ID
      ? "選んだフィルターから値を変えた、自分のフィルターです"
      : presetId === NO_LOOK_ID
        ? "iPhone の写りのままです。フィルターを当てません"
        : lookPresets.find((p) => p.id === presetId)?.description;

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.fill, { backgroundColor: theme.stage.background }]}>
      <ToastView toast={toast} onHide={hide} />
      <View style={[styles.bar, { paddingHorizontal: theme.spacing.s }]}>
        <View style={styles.barSide}>
          <Button variant="ghost" onPress={onBack} disabled={saving}>
            撮り直す
          </Button>
        </View>
        <Text variant="subheading" numberOfLines={1}>
          {presetId === CUSTOM_ID ? "自分のフィルター" : lookName(presetId)}
        </Text>
        <View style={[styles.barSide, { alignItems: "flex-end" }]}>
          <Button variant="primary" size="sm" onPress={save} disabled={!images || saving} pending={saving} pendingLabel="保存中">
            保存
          </Button>
        </View>
      </View>

      <View
        style={[styles.fill, { marginVertical: theme.spacing.m, overflow: "hidden" }]}
        onLayout={onLayout}
        accessible
        accessibilityLabel="写真。2本指で拡大。触ると調整の面を閉じる"
        {...gesture.handlers}
      >
        {state.status === "loading" ? (
          <View style={[styles.fill, styles.center]}>
            <Spinner label="写真を読み込み中" />
          </View>
        ) : null}
        {preview ? (
          // 指を動かしている間は、描いた画像を見かけだけ拡大して重ねる。離したら、見えている所を描き直す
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
            pointerEvents="none"
          >
            <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
              <SkiaImage image={preview.image} x={0} y={0} width={view.width} height={view.height} fit="fill" />
            </Canvas>
          </View>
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

      {sheetOpen ? (
      <View
        style={[
          styles.sheet,
          {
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="調整を閉じる"
          onPress={() => setSheetOpen(false)}
          style={{ height: 24, alignItems: "center", justifyContent: "center" }}
        >
          <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: theme.colors["muted-foreground"], opacity: 0.5 }} />
        </Pressable>
        <PanelTabs tabs={panels} value={panel} onChange={setPanel} accessibilityLabel="調整の種類" />

        <ScrollView style={styles.fill} contentContainerStyle={{ gap: theme.spacing.m, paddingBottom: theme.spacing.m }}>
          {panel === "look" ? (
            <>
              <CameraPicker
                options={cameras}
                value={presetId}
                onChange={choosePreset}
                iconWidth={64}
                accessibilityLabel="カメラ"
              />
              {presetId !== NO_LOOK_ID ? (
                <SettingsGroup>
                  <Slider label="強さ" value={lutStrength} min={0} max={1} step={0.05} unit="%" format={percent} onChange={setLutStrength} />
                </SettingsGroup>
              ) : null}
              {lookDescription ? (
                <Text variant="caption" tone="muted" style={{ marginHorizontal: theme.spacing.m }}>
                  {lookDescription}
                </Text>
              ) : null}
            </>
          ) : null}

          {panel === "blur" ? (
            hasDepth ? (
              <>
                <Text variant="caption" tone="muted">
                  写真を触ると、そこにピントが合い、手前や奥がぼけます。2本指で拡大して、細かい所も見られます
                  {current.depth?.stored === "estimated"
                    ? "。この深度は写真から推定したもので、前後の順だけがわかります"
                    : current.depth?.accuracy === "relative"
                      ? "。この写真の深度は、前後の順だけがわかる種類です"
                      : ""}
                </Text>
                <SettingsGroup>
                  <Slider label="ぼかしの強さ" value={blurAmount} min={0} max={1} step={0.05} unit="%" format={percent} onChange={setBlurAmount} />
                  <Slider label="ピントが合う範囲" value={focusRange} min={0} max={0.5} step={0.05} unit="%" format={percent} onChange={setFocusRange} />
                </SettingsGroup>
              </>
            ) : (
              <Stack gap="s">
                <Text variant="small" tone="muted">
                  {modelStatus === "unsupported"
                    ? "この写真には深度が入っていないので、ぼけは付けられません"
                    : "この写真には深度が入っていません。写真から深度を推定すると、ぼけを付けられます"}
                </Text>
                {modelStatus === "missing" ? (
                  <Text variant="caption" tone="muted">
                    初めの1回だけ、推定に使うモデル（約50MB）を落とします。写真は端末の外に送りません
                  </Text>
                ) : null}
                {modelStatus !== "unsupported" ? (
                  <Button
                    variant="secondary"
                    onPress={estimateDepth}
                    disabled={!images || saving}
                    pending={estimating !== null}
                    pendingLabel={estimating === "download" ? "モデルを落としています" : "推定中"}
                  >
                    {modelStatus === "missing" ? "モデルを落として推定する" : "深度を推定する"}
                  </Button>
                ) : null}
              </Stack>
            )
          ) : null}

          {panel === "adjust" ? (
            <>
              <Text variant="caption" tone="muted">
                選んだフィルターから値を変えると、「自分のフィルター」になります
              </Text>
              <SettingsGroup>
                <Slider label="明るさ" value={params.exposure} min={lookRanges.exposure[0]} max={lookRanges.exposure[1]} step={0.1} origin={0} unit="段" format={signedFixed} onChange={(v) => tweak(() => ({ exposure: v }))} />
                <Slider label="色味（青〜黄）" value={params.temperature} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={(v) => tweak(() => ({ temperature: v }))} />
                <Slider label="色かぶり（緑〜赤紫）" value={params.tint} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={(v) => tweak(() => ({ tint: v }))} />
                <Slider label="コントラスト（明暗の差）" value={params.contrast} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={(v) => tweak(() => ({ contrast: v }))} />
                <Slider label="鮮やかさ" value={params.saturation} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={(v) => tweak(() => ({ saturation: v }))} />
                <Slider label="色あせ" value={params.fade} min={0} max={1} step={0.05} unit="%" format={percent} onChange={(v) => tweak(() => ({ fade: v }))} />
              </SettingsGroup>
              <SettingsGroup>
                <Slider
                  label="暗い所の色づけ（濃さ）"
                  value={params.shadows.amount}
                  min={0}
                  max={1}
                  step={0.05}
                  unit="%"
                  format={percent}
                  onChange={(v) => tweak((p) => ({ shadows: { ...p.shadows, amount: v } }))}
                />
                <Slider
                  label="暗い所の色づけ（色合い）"
                  value={params.shadows.hue}
                  min={0}
                  max={360}
                  step={5}
                  unit="°"
                  format={degrees}
                  onChange={(v) => tweak((p) => ({ shadows: { ...p.shadows, hue: v } }))}
                />
                <Slider
                  label="明るい所の色づけ（濃さ）"
                  value={params.highlights.amount}
                  min={0}
                  max={1}
                  step={0.05}
                  unit="%"
                  format={percent}
                  onChange={(v) => tweak((p) => ({ highlights: { ...p.highlights, amount: v } }))}
                />
                <Slider
                  label="明るい所の色づけ（色合い）"
                  value={params.highlights.hue}
                  min={0}
                  max={360}
                  step={5}
                  unit="°"
                  format={degrees}
                  onChange={(v) => tweak((p) => ({ highlights: { ...p.highlights, hue: v } }))}
                />
              </SettingsGroup>
            </>
          ) : null}
        </ScrollView>
      </View>
      ) : (
        <Button
          variant="secondary"
          onPress={() => setSheetOpen(true)}
          style={{ position: "absolute", alignSelf: "center", bottom: insets.bottom + theme.spacing.m }}
        >
          調整する
        </Button>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  bar: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  barSide: { flex: 1, justifyContent: "center" },
  // 写真と面の高さの割合。面を切り替えても、写真の大きさを変えない
  sheet: { flex: 0.8 },
});
