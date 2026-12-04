import { Banner, Button, Spinner, Stack, Text } from "@knk1313/mobile-foundation";
import { Canvas, Picture } from "@shopify/react-native-skia";
import { useEffect, useMemo, useState } from "react";
import { type GestureResponderEvent, type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { DepthMap, LoadedPhoto, MonoDepthModelStatus } from "../../modules/fukami-depth";
import { ChoiceChips } from "../components/ChoiceChips";
import { PanelTabs } from "../components/PanelTabs";
import { Slider } from "../components/Slider";
import { downloadMonoDepthModelAsync, estimateDepthAsync, monoDepthModelStatus, saveJpegToLibrary } from "../features/photo";
import { useLookImages } from "../features/useLookImages";
import { useThrottled } from "../features/useThrottled";
import { buildLut, lookPresets, lookRanges, lutToTexture, type LookParams } from "../lut";
import { makeLutImage, makePreviewPicture, readDepthAt, renderToJpeg } from "../render/look";
import { depthUnit, type LookUniforms } from "../render/lookShader";
import { useStageTheme } from "../theme/stage";

const LUT_SIZE = 33;
/** スライダーを動かしている間に、LUTを作り直す間隔の下限（ミリ秒） */
const LUT_INTERVAL_MS = 100;
const CUSTOM_ID = "custom";

type Panel = "look" | "blur" | "adjust";
const panels = [
  { value: "look", label: "写り" },
  { value: "blur", label: "ぼけ" },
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

export interface EditScreenProps {
  photo: LoadedPhoto;
  /** 撮る画面で選んだ写り。あれば、それを最初の写りにする */
  initialLookId?: string;
  onBack: () => void;
}

/**
 * 写真に深度のぼけと色の変換を当て、保存する画面。
 * 上に戻ると保存、真ん中に写真、下に「写り」「ぼけ」「調整」を切り替える面を置く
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
  const [presetId, setPresetId] = useState<string>(lookPresets[1].id);
  const [params, setParams] = useState<LookParams>(lookPresets[1].params);
  const [lutStrength, setLutStrength] = useState(1);
  const [blurAmount, setBlurAmount] = useState(0.8);
  // 触って選んだピント。選ぶまでは、写真の真ん中の深度を使う
  const [pickedFocus, setPickedFocus] = useState<number | null>(null);
  const [focusRange, setFocusRange] = useState(0.1);
  const [view, setView] = useState({ width: 0, height: 0 });
  // ピントを合わせた場所に、輪を出す
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [panel, setPanel] = useState<Panel>("look");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const images = state.status === "ready" ? state.images : null;
  const hasDepth = images?.depth != null;
  const focusDepth = pickedFocus ?? (state.status === "ready" ? state.centerDepth : null) ?? 0.5;

  // スライダーを動かしている間は、LUTを作り直す回数を抑える（1回ごとに33³の表を作るため）
  const lutParams = useThrottled(params, LUT_INTERVAL_MS);
  const lutImage = useMemo(() => makeLutImage(lutToTexture(buildLut(lutParams, LUT_SIZE))), [lutParams]);
  // 作り直した後は、前のLUTの画像をすぐに手放す
  useEffect(() => () => lutImage.dispose(), [lutImage]);

  const uniforms: LookUniforms = { lutSize: LUT_SIZE, lutStrength, hasDepth, focusDepth, focusRange, blurAmount };

  const preview = useMemo(() => {
    if (!images || view.width === 0 || view.height === 0) return null;
    return makePreviewPicture(images, lutImage, uniforms, view.width, view.height);
    // uniforms は下の値から毎回作るので、中身の値で比べる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images, lutImage, view, lutStrength, hasDepth, focusDepth, focusRange, blurAmount]);

  function onLayout(e: LayoutChangeEvent) {
    const { width, height } = e.nativeEvent.layout;
    setView({ width, height });
  }

  // 写真を触った場所の深度に、ピントを合わせる
  function onTapPhoto(e: GestureResponderEvent) {
    if (!images?.depth || !preview) return;
    const x = (e.nativeEvent.locationX - preview.offsetX) / preview.scale;
    const y = (e.nativeEvent.locationY - preview.offsetY) / preview.scale;
    if (x < 0 || y < 0 || x > images.photo.width() || y > images.photo.height()) return;
    const d = readDepthAt(images.depth, images.photo, x, y);
    if (d === null) return;
    setPickedFocus(depthUnit(d, images.depthScale));
    setFocusPoint({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
  }

  function choosePreset(id: string) {
    const preset = lookPresets.find((p) => p.id === id);
    if (!preset) return;
    setPresetId(id);
    setParams(preset.params);
  }

  /** 値を変えて、自分のLUTにする。続けて押しても前の変更を消さないように、前の値から作る */
  function tweak(update: (p: LookParams) => Partial<LookParams>) {
    setPresetId(CUSTOM_ID);
    setParams((p) => ({ ...p, ...update(p) }));
  }

  /** 深度のない写真に、推定した深度を付ける。モデルがまだなければ、先に落とす */
  async function estimateDepth() {
    setMessage(null);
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
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setEstimating(null);
    }
  }

  async function save() {
    if (!images) return;
    setSaving(true);
    setMessage(null);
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
      setMessage({ tone: "success", text: "写真に保存しました" });
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  }

  // 撮る画面で選んだ写りを、最初の1回だけ当てる。描いている途中で当て直すので、選ぶ前の写りは画面に出ない
  const [initialLookApplied, setInitialLookApplied] = useState(false);
  if (!initialLookApplied) {
    setInitialLookApplied(true);
    if (initialLookId) choosePreset(initialLookId);
  }

  const ring = theme.hitSize;
  const lookChoices = [
    ...lookPresets.map((p) => ({ id: p.id, label: p.name, description: p.description })),
    ...(presetId === CUSTOM_ID ? [{ id: CUSTOM_ID, label: "自分の写り", description: "値を変えて作った写り" }] : []),
  ];
  const lookDescription =
    presetId === CUSTOM_ID ? "選んだ写りから値を変えた、自分の写りです" : lookPresets.find((p) => p.id === presetId)?.description;

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.stage.background }]}>
      <View style={[styles.bar, { paddingHorizontal: theme.spacing.s }]}>
        <Button variant="ghost" onPress={onBack} disabled={saving}>
          撮り直す
        </Button>
        <Button variant="primary" onPress={save} disabled={!images || saving} pending={saving} pendingLabel="保存中">
          保存する
        </Button>
      </View>

      <Pressable
        style={styles.fill}
        onLayout={onLayout}
        onPress={onTapPhoto}
        accessibilityLabel={hasDepth ? "写真。触った場所にピントを合わせる" : "写真"}
      >
        {state.status === "loading" ? (
          <View style={[styles.fill, styles.center]}>
            <Spinner label="写真を読み込み中" />
          </View>
        ) : null}
        {state.status === "error" ? (
          <View style={[styles.fill, styles.center, { padding: theme.spacing.m }]}>
            <Banner tone="danger" title={state.message} />
          </View>
        ) : null}
        {preview ? (
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Picture picture={preview.picture} />
          </Canvas>
        ) : null}
        {focusPoint && hasDepth ? (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: focusPoint.x - ring / 2,
              top: focusPoint.y - ring / 2,
              width: ring,
              height: ring,
              borderRadius: theme.radius.full,
              borderWidth: 1,
              borderColor: theme.stage.selected,
            }}
          />
        ) : null}
      </Pressable>

      <View
        style={[
          styles.sheet,
          {
            backgroundColor: theme.stage.sheet,
            borderTopLeftRadius: theme.frameRadius,
            borderTopRightRadius: theme.frameRadius,
            paddingTop: theme.spacing.m,
            paddingHorizontal: theme.spacing.m,
            gap: theme.spacing.m,
          },
        ]}
      >
        {message ? <Banner tone={message.tone} title={message.text} /> : null}
        <PanelTabs tabs={panels} value={panel} onChange={setPanel} accessibilityLabel="調整の種類" />

        <ScrollView style={styles.fill} contentContainerStyle={{ gap: theme.spacing.m, paddingBottom: theme.spacing.m }}>
          {panel === "look" ? (
            <>
              <Stack gap="xs">
                <ChoiceChips choices={lookChoices} value={presetId} onChange={choosePreset} accessibilityLabel="写り" />
                {lookDescription ? (
                  <Text variant="caption" tone="muted">
                    {lookDescription}
                  </Text>
                ) : null}
              </Stack>
              <Slider label="効き" value={lutStrength} min={0} max={1} step={0.05} unit="%" format={percent} onChange={setLutStrength} />
            </>
          ) : null}

          {panel === "blur" ? (
            hasDepth ? (
              <>
                <Text variant="caption" tone="muted">
                  写真を触ると、そこにピントを合わせます
                  {current.depth?.stored === "estimated"
                    ? "。この深度は写真から推定したもので、前後の順だけがわかります"
                    : current.depth?.accuracy === "relative"
                      ? "。この写真の深度は、前後の順だけがわかる種類です"
                      : ""}
                </Text>
                <Slider label="ぼけの強さ" value={blurAmount} min={0} max={1} step={0.05} unit="%" format={percent} onChange={setBlurAmount} />
                <Slider label="ピントの幅" value={focusRange} min={0} max={0.5} step={0.05} unit="%" format={percent} onChange={setFocusRange} />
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
                選んだ写りから値を変えると、自分の写りになります
              </Text>
              <Slider label="露出" value={params.exposure} min={lookRanges.exposure[0]} max={lookRanges.exposure[1]} step={0.1} origin={0} unit="段" format={signedFixed} onChange={(v) => tweak(() => ({ exposure: v }))} />
              <Slider label="色温度" value={params.temperature} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={(v) => tweak(() => ({ temperature: v }))} />
              <Slider label="色かぶり" value={params.tint} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={(v) => tweak(() => ({ tint: v }))} />
              <Slider label="コントラスト" value={params.contrast} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={(v) => tweak(() => ({ contrast: v }))} />
              <Slider label="彩度" value={params.saturation} min={-1} max={1} step={0.05} origin={0} format={signed} onChange={(v) => tweak(() => ({ saturation: v }))} />
              <Slider label="フェード" value={params.fade} min={0} max={1} step={0.05} unit="%" format={percent} onChange={(v) => tweak(() => ({ fade: v }))} />
              <Slider
                label="暗部の色の強さ"
                value={params.shadows.amount}
                min={0}
                max={1}
                step={0.05}
                unit="%"
                format={percent}
                onChange={(v) => tweak((p) => ({ shadows: { ...p.shadows, amount: v } }))}
              />
              <Slider
                label="暗部の色相"
                value={params.shadows.hue}
                min={0}
                max={360}
                step={5}
                unit="°"
                format={degrees}
                onChange={(v) => tweak((p) => ({ shadows: { ...p.shadows, hue: v } }))}
              />
              <Slider
                label="明部の色の強さ"
                value={params.highlights.amount}
                min={0}
                max={1}
                step={0.05}
                unit="%"
                format={percent}
                onChange={(v) => tweak((p) => ({ highlights: { ...p.highlights, amount: v } }))}
              />
              <Slider
                label="明部の色相"
                value={params.highlights.hue}
                min={0}
                max={360}
                step={5}
                unit="°"
                format={degrees}
                onChange={(v) => tweak((p) => ({ highlights: { ...p.highlights, hue: v } }))}
              />
            </>
          ) : null}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  // 写真と面の高さの割合。面を切り替えても、写真の大きさを変えない
  sheet: { flex: 0.8 },
});
