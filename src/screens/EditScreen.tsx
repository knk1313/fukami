import { Banner, Button, ListItem, Separator, Spinner, Stack, Text, useTheme } from "@knk1313/mobile-foundation";
import { Canvas, Picture } from "@shopify/react-native-skia";
import { useMemo, useState } from "react";
import { type GestureResponderEvent, type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { LoadedPhoto } from "../../modules/fukami-depth";
import { Stepper } from "../components/Stepper";
import { saveJpegToLibrary } from "../features/photo";
import { useLookImages } from "../features/useLookImages";
import { buildLut, lookPresets, lookRanges, lutToTexture, type LookParams } from "../lut";
import { makeLutImage, makePreviewPicture, readDepthAt, renderToJpeg } from "../render/look";
import type { LookUniforms } from "../render/lookShader";

const LUT_SIZE = 33;

export interface EditScreenProps {
  photo: LoadedPhoto;
  onBack: () => void;
}

/** 写真に深度のぼけと色の変換を当て、保存する画面 */
export function EditScreen({ photo, onBack }: EditScreenProps) {
  const theme = useTheme();
  const state = useLookImages(photo);
  const [presetId, setPresetId] = useState<string>(lookPresets[1].id);
  const [params, setParams] = useState<LookParams>(lookPresets[1].params);
  const [lutStrength, setLutStrength] = useState(1);
  const [blurAmount, setBlurAmount] = useState(0.8);
  // 触って選んだピント。選ぶまでは、写真の真ん中の深度を使う
  const [pickedFocus, setFocusDepth] = useState<number | null>(null);
  const [focusRange, setFocusRange] = useState(0.1);
  const [view, setView] = useState({ width: 0, height: 0 });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const images = state.status === "ready" ? state.images : null;
  const hasDepth = images?.depth != null;
  const focusDepth = pickedFocus ?? (state.status === "ready" ? state.centerDepth : null) ?? 0.5;

  const lutImage = useMemo(() => makeLutImage(lutToTexture(buildLut(params, LUT_SIZE))), [params]);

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
    if (d !== null) setFocusDepth(d);
  }

  function choosePreset(id: string) {
    const preset = lookPresets.find((p) => p.id === id);
    if (!preset) return;
    setPresetId(id);
    setParams(preset.params);
  }

  /** 値を変えて、自分のLUTにする。続けて押しても前の変更を消さないように、前の値から作る */
  function tweak(update: (p: LookParams) => Partial<LookParams>) {
    setPresetId("custom");
    setParams((p) => ({ ...p, ...update(p) }));
  }

  async function save() {
    if (!images) return;
    setSaving(true);
    setMessage(null);
    try {
      // 書き出しは元の大きさで描くので、少し時間がかかる。先に「保存中」を描かせてから始める
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const bytes = renderToJpeg(images, lutImage, uniforms);
      await saveJpegToLibrary(bytes);
      setMessage({ tone: "success", text: "写真に保存しました" });
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  }

  const percent = (v: number) => `${Math.round(v * 100)}`;

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.colors.background }]}>
      <Pressable
        style={styles.photo}
        onLayout={onLayout}
        onPress={onTapPhoto}
        accessibilityLabel={hasDepth ? "写真。触った場所にピントを合わせる" : "写真"}
      >
        {state.status === "loading" ? (
          <View style={styles.center}>
            <Spinner label="写真を読み込み中" />
          </View>
        ) : null}
        {state.status === "error" ? (
          <View style={styles.center}>
            <Banner tone="danger" title={state.message} />
          </View>
        ) : null}
        {preview ? (
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Picture picture={preview.picture} />
          </Canvas>
        ) : null}
      </Pressable>

      <ScrollView style={styles.controls} contentContainerStyle={{ padding: theme.spacing.m, gap: theme.spacing.m }}>
        {message ? <Banner tone={message.tone} title={message.text} /> : null}

        <Stack direction="row" gap="s" justify="space-between">
          <Button variant="ghost" onPress={onBack} disabled={saving}>
            撮り直す
          </Button>
          <Button variant="primary" onPress={save} disabled={!images || saving} pending={saving} pendingLabel="保存中">
            保存する
          </Button>
        </Stack>

        <Stack gap="s">
          <Text variant="subheading">深度のぼけ</Text>
          {hasDepth ? (
            <>
              <Text variant="caption" tone="muted">
                写真を触ると、そこにピントを合わせます
                {photo.depth?.accuracy === "relative" ? "（この写真の深度は、前後の順だけがわかる種類です）" : ""}
              </Text>
              <Stepper label="ぼけの強さ" value={blurAmount} min={0} max={1} step={0.1} format={percent} onChange={setBlurAmount} />
              <Stepper label="ピントの幅" value={focusRange} min={0} max={0.5} step={0.05} format={percent} onChange={setFocusRange} />
            </>
          ) : (
            <Text variant="caption" tone="muted">
              この写真には深度が入っていないので、ぼけは付けられません
            </Text>
          )}
        </Stack>

        <Separator />

        <Stack gap="s">
          <Text variant="subheading">色の変換（LUT）</Text>
          <Stepper label="効き" value={lutStrength} min={0} max={1} step={0.1} format={percent} onChange={setLutStrength} />
          {lookPresets.map((preset) => (
            <ListItem
              key={preset.id}
              title={preset.name}
              description={preset.description}
              selected={preset.id === presetId}
              onPress={() => choosePreset(preset.id)}
            />
          ))}
        </Stack>

        <Separator />

        <Stack gap="s">
          <Text variant="subheading">自分で作る</Text>
          <Text variant="caption" tone="muted">
            選んだ写りから値を変えると、自分のLUTになります
          </Text>
          <Stepper label="露出" value={params.exposure} min={lookRanges.exposure[0]} max={lookRanges.exposure[1]} step={0.1} onChange={(v) => tweak(() => ({ exposure: v }))} />
          <Stepper label="色温度" value={params.temperature} min={-1} max={1} step={0.1} onChange={(v) => tweak(() => ({ temperature: v }))} />
          <Stepper label="色かぶり" value={params.tint} min={-1} max={1} step={0.1} onChange={(v) => tweak(() => ({ tint: v }))} />
          <Stepper label="コントラスト" value={params.contrast} min={-1} max={1} step={0.05} onChange={(v) => tweak(() => ({ contrast: v }))} />
          <Stepper label="彩度" value={params.saturation} min={-1} max={1} step={0.1} onChange={(v) => tweak(() => ({ saturation: v }))} />
          <Stepper label="フェード" value={params.fade} min={0} max={1} step={0.1} onChange={(v) => tweak(() => ({ fade: v }))} />
          <Stepper
            label="暗部の色の強さ"
            value={params.shadows.amount}
            min={0}
            max={1}
            step={0.1}
            onChange={(v) => tweak((p) => ({ shadows: { ...p.shadows, amount: v } }))}
          />
          <Stepper
            label="暗部の色相"
            value={params.shadows.hue}
            min={0}
            max={360}
            step={15}
            format={(v) => `${Math.round(v)}°`}
            onChange={(v) => tweak((p) => ({ shadows: { ...p.shadows, hue: v } }))}
          />
          <Stepper
            label="明部の色の強さ"
            value={params.highlights.amount}
            min={0}
            max={1}
            step={0.1}
            onChange={(v) => tweak((p) => ({ highlights: { ...p.highlights, amount: v } }))}
          />
          <Stepper
            label="明部の色相"
            value={params.highlights.hue}
            min={0}
            max={360}
            step={15}
            format={(v) => `${Math.round(v)}°`}
            onChange={(v) => tweak((p) => ({ highlights: { ...p.highlights, hue: v } }))}
          />
        </Stack>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  photo: { flex: 3 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  controls: { flex: 2 },
});
