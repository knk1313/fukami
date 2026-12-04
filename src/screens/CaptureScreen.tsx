import { EmptyState, Text } from "@knk1313/mobile-foundation";
import { Canvas, Group, Path, RoundedRect } from "@shopify/react-native-skia";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import FukamiDepth, {
  DepthCameraView,
  type CameraControlRanges,
  type CameraStatusEvent,
  type DepthCameraViewRef,
  type LoadedPhoto,
  type RawFormat,
} from "../../modules/fukami-depth";
import type { CameraKind } from "../components/CameraIcon";
import { CameraPicker, type CameraOption } from "../components/CameraPicker";
import { Capsule } from "../components/Capsule";
import { GridGuide } from "../components/GridGuide";
import { Histogram } from "../components/Histogram";
import { Shutter } from "../components/Shutter";
import { ToastView, useToast } from "../components/Toast";
import { autoControls, type CameraControls } from "../features/exposure";
import { createHistogramFeed } from "../features/histogram";
import { lookName, NO_LOOK_ID, NO_LOOK_NAME, viewfinderLut } from "../features/viewfinderLook";
import { cropRatio, lookPresets } from "../lut";
import { latestPhotoUriAsync, pickPhoto } from "../features/photo";
import { useStageTheme } from "../theme/stage";

export interface CaptureScreenProps {
  /** 前に撮る画面で選んでいた写り。撮り直しても、選んだ写りのままにする */
  initialLookId?: string;
  /** lookId は、撮る画面で写りを選んだときだけ渡す。仕上げる画面の最初の写りにする */
  onPhoto: (photo: LoadedPhoto, lookId?: string) => void;
}

/**
 * ファインダーの範囲。選んだフィルターが切り出す比（長い辺 ÷ 短い辺）なら、その縦長の四角を、箱の中に収まる最大の大きさで真ん中に置く。
 * 余った所は黒帯になる。切り出さないときは、箱いっぱい。向きは、アプリが縦向きだけなので、縦長で決める
 */
function viewfinderFrame(box: { width: number; height: number }, lookId: string | null) {
  const ratio = cropRatio(lookPresets.find((p) => p.id === lookId)?.effects.crop ?? null);
  if (ratio === null || box.width === 0 || box.height === 0) return StyleSheet.absoluteFill;
  const height = Math.min(box.height, box.width * ratio);
  const width = height / ratio;
  return { position: "absolute", left: (box.width - width) / 2, top: (box.height - height) / 2, width, height } as const;
}

/** 撮る画面で選べるカメラ。先頭の iPhone は、フィルターを当てない */
const CAMERAS: readonly CameraOption[] = [
  { id: NO_LOOK_ID, name: NO_LOOK_NAME, kind: "iphone" },
  ...lookPresets.map((p) => ({ id: p.id, name: p.name, kind: p.id as CameraKind })),
];

type CameraState =
  | { status: "starting" }
  | {
      status: "ready";
      depthSupported: boolean;
      rawFormat: RawFormat;
      /** 撮る前に変えられる範囲（docs/capture.md） */
      ranges: CameraControlRanges;
      /** ファインダーに写りを当てられるか。ゼブラとヒストグラムも、これが true のときだけ使える */
      lutSupported: boolean;
    }
  | { status: "error"; message: string };

/** 触った所に出す輪の直径と、固定しないときに輪を消すまでの時間（ミリ秒） */
const FOCUS_RING = 64;
const FOCUS_RING_MS = 1500;
/** この長さ（ミリ秒）押し続けると、ピントと露出を固定する */
const LOCK_PRESS_MS = 500;

const RAW_LABELS: Record<RawFormat, string> = {
  proraw: "ProRAW",
  bayer: "RAW",
  none: "RAWなし",
};

/** 撮るか、ライブラリから選ぶ画面。ファインダーを角の丸い枠に収め、下にシャッターを置く */
export function CaptureScreen({ initialLookId, onPhoto }: CaptureScreenProps) {
  const theme = useStageTheme();
  const cameraRef = useRef<DepthCameraViewRef>(null);
  const [camera, setCamera] = useState<CameraState>({ status: "starting" });
  const [busy, setBusy] = useState<"capture" | "pick" | null>(null);
  const { toast, show, hide } = useToast();
  // RAWで撮れなかったときの理由（以後は普通の写真で撮る）。撮れたときは null
  const [rawSkipped, setRawSkipped] = useState<string | null>(null);
  // 撮る前の露出・ホワイトバランス・ピントの指定と、カメラから届く今の値（docs/capture.md）
  const [controls] = useState<CameraControls>(autoControls);
  const [status, setStatus] = useState<CameraStatusEvent | null>(null);
  // ファインダーに当てる写り。選ぶまでは null で、何も当てない（docs/capture.md）
  const [lookId, setLookId] = useState<string | null>(initialLookId ?? null);
  const lut = useMemo(() => viewfinderLut(lookId ?? NO_LOOK_ID), [lookId]);
  // 白とびを撮る前に確かめる道具（docs/capture.md）。ヒストグラムは最初から出し、ゼブラは入れたときだけ重ねる
  const [histogramOn] = useState(false);
  const [zebraOn] = useState(false);
  const [gridOn, setGridOn] = useState(true);
  const [histogramFeed] = useState(createHistogramFeed);
  // 触った所に出す輪。固定したときは消さずに残す
  // ファインダーの箱の大きさ。切り出すフィルターで、映す範囲を決めるのに使う
  const [box, setBox] = useState({ width: 0, height: 0 });
  const { width: windowWidth } = useWindowDimensions();
  const [focusMark, setFocusMark] = useState<{ x: number; y: number; locked: boolean } | null>(null);
  const hasCamera = Platform.OS === "ios";
  // 写真のライブラリの、いちばん新しい写真。「写真から選ぶ」のサムネイルにする。撮る画面を開くたびに読み直す
  const [latestUri, setLatestUri] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    latestPhotoUriAsync().then((uri) => {
      if (alive) setLatestUri(uri);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!focusMark || focusMark.locked) return;
    const timer = setTimeout(() => setFocusMark(null), FOCUS_RING_MS);
    return () => clearTimeout(timer);
  }, [focusMark]);

  const locked = status?.locked ?? false;

  // 触ったらそこに合わせ、長押しなら合わせた後で固定する。調整を開いているときは、閉じるだけにする
  function focusAt(e: GestureResponderEvent, lock: boolean) {
    const { locationX: x, locationY: y } = e.nativeEvent;
    setFocusMark({ x, y, locked: lock });
    cameraRef.current?.focusAtAsync(x, y, lock).catch(() => {
      // カメラが閉じている間などは合わせられない。次に触ったときにやり直せばよい
    });
  }

  async function run(kind: "capture" | "pick", task: () => Promise<LoadedPhoto | null>) {
    setBusy(kind);
    hide();
    try {
      const photo = await task();
      if (photo) onPhoto(photo, lookId ?? undefined);
    } catch (e) {
      show({ tone: "danger", title: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  const capture = () =>
    run("capture", async () => {
      const shot = await cameraRef.current?.takePictureAsync();
      if (!shot) return null;
      setRawSkipped(shot.rawSkipped ? (shot.rawSkippedReason ?? "理由は分かりません") : null);
      // RAWで撮れたときは、RAWを現像した写真を元にし、普通の写真からは深度だけを取る（docs/raw.md）
      const loaded = await (shot.rawUri
        ? FukamiDepth.loadRawPhotoAsync(shot.rawUri, shot.uri)
        : FukamiDepth.loadPhotoAsync(shot.uri));
      if (__DEV__) {
        // 実機で、どの深度をどの大きさで使えたかを確かめるため（docs/depth.md）
        console.log("[fukami] depth", loaded.depth ?? "なし");
      }
      return loaded;
    });

  const pick = () => run("pick", pickPhoto);
  // 状態のお知らせは、画面に居座らせず、変わったときだけトーストで出す
  const cameraError = camera.status === "error" ? camera.message : null;
  useEffect(() => {
    if (cameraError) show({ tone: "danger", title: cameraError });
  }, [cameraError, show]);
  // RAWで撮れなかったときは、撮った直後に理由を知らせる
  useEffect(() => {
    if (rawSkipped !== null) {
      show({
        tone: "info",
        title: "この機種では、深度を残したままRAWで撮れませんでした",
        detail: `深度を残すために、iPhoneが仕上げた写真を元にしています（${rawSkipped}）。`,
      });
    }
  }, [rawSkipped, show]);
  const lookKey = lookId ?? NO_LOOK_ID;
  const frame = viewfinderFrame(box, lookId);
  const rawLabel =
    camera.status === "ready" && rawSkipped === null && camera.rawFormat !== "none" ? RAW_LABELS[camera.rawFormat] : null;
  const depthOn = camera.status === "ready" && camera.depthSupported;

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.stage.background }]}>
      {/* 上の列：グリッドの切り替えと、RAW・深度の状態 */}
      <View style={[styles.bar, { paddingHorizontal: theme.spacing.s }]}>
        {hasCamera ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="グリッド"
            aria-checked={gridOn}
            onPress={() => setGridOn(!gridOn)}
            style={styles.barSide}
          >
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: theme.radius.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: gridOn ? theme.stage.selected : theme.colors.muted,
              }}
            >
              <GridIcon color={gridOn ? theme.stage.selectedForeground : theme.stage.selected} />
            </View>
          </Pressable>
        ) : (
          <View style={styles.barSide} />
        )}
        <View style={{ flexDirection: "row", gap: theme.spacing.s, alignItems: "center" }}>
          {hasCamera && camera.status === "ready" ? (
            <>
              <StatusBadge label={rawLabel ?? "RAW"} off={rawLabel === null} />
              <StatusBadge label="深度" off={!depthOn} />
            </>
          ) : null}
        </View>
        <View style={styles.barSide} />
      </View>

      {/* ファインダー。縦横比は 3:4。切り出すフィルターでは、その範囲だけを映し、外を黒帯にする */}
      <View
        style={{ width: "100%", height: (windowWidth * 4) / 3, flexShrink: 1, overflow: "hidden" }}
        onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      >
        <View style={frame}>
          {hasCamera ? (
            <DepthCameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              onCameraReady={({ nativeEvent }) => {
                // カメラを開き直すと、RAWで撮れなかった記録はネイティブ側で消えるので、画面の表示も戻す
                setRawSkipped(null);
                // 前に開いていたときのヒストグラムを出さない
                histogramFeed.push(null);
                setCamera({
                  status: "ready",
                  depthSupported: nativeEvent.depthSupported,
                  rawFormat: nativeEvent.rawFormat,
                  ranges: nativeEvent.controls,
                  lutSupported: nativeEvent.viewfinderLutSupported,
                });
              }}
              manualExposure={controls.manualExposure}
              exposureBias={controls.exposureBias}
              whiteBalance={controls.whiteBalance}
              lensPosition={controls.lensPosition}
              viewfinderLut={lut}
              histogramEnabled={histogramOn}
              zebraEnabled={zebraOn}
              onHistogram={({ nativeEvent }) => {
                // 切った後に届いた分は使わない（入れ直したときに古い形を出さないため）
                if (histogramOn) histogramFeed.push(nativeEvent);
              }}
              onCameraStatus={({ nativeEvent }) => setStatus(nativeEvent)}
              onCameraError={({ nativeEvent }) => setCamera({ status: "error", message: nativeEvent.message })}
            />
          ) : (
            <View style={[styles.fill, styles.center]}>
              <EmptyState
                title="この端末では、まだ撮れません"
                description="Android の撮影と深度の取得は、これから作ります。ライブラリの写真に色の変換を当てられます。"
              />
            </View>
          )}
          {hasCamera && gridOn ? <GridGuide /> : null}
          {camera.status === "ready" && camera.ranges.pointOfInterest ? (
            <Pressable
              style={StyleSheet.absoluteFill}
              accessibilityRole="button"
              accessibilityLabel="ファインダー"
              accessibilityHint="触るとそこにピントと露出を合わせ、長押しで固定します"
              delayLongPress={LOCK_PRESS_MS}
              onPress={(e) => focusAt(e, false)}
              onLongPress={(e) => focusAt(e, true)}
            />
          ) : null}
          {focusMark ? (
            <View
              pointerEvents="none"
              style={[
                styles.ring,
                {
                  left: focusMark.x - FOCUS_RING / 2,
                  top: focusMark.y - FOCUS_RING / 2,
                  width: FOCUS_RING,
                  height: FOCUS_RING,
                  borderRadius: theme.radius.full,
                  borderColor: theme.colors.foreground,
                },
              ]}
            />
          ) : null}
        </View>
        <View pointerEvents="none" style={[styles.overlayBottom, { bottom: theme.spacing.s }]}>
          {locked ? <Capsule>AE/AFロック</Capsule> : null}
          {lookKey !== NO_LOOK_ID ? <Capsule>{lookName(lookKey)}</Capsule> : null}
        </View>
        {camera.status === "ready" && camera.lutSupported && histogramOn ? (
          <View style={{ position: "absolute", top: theme.spacing.s, right: theme.spacing.s }}>
            <Histogram feed={histogramFeed} />
          </View>
        ) : null}
      </View>

      {/* カメラの選択。横にスクロールして、真ん中に止まったものを選ぶ。最初は iPhone（フィルターなし） */}
      {hasCamera ? (
        <View style={{ marginTop: theme.spacing.m }}>
          <CameraPicker
            options={CAMERAS}
            value={lookKey}
            onChange={setLookId}
            iconWidth={76}
            scroll
            accessibilityLabel="カメラ"
          />
        </View>
      ) : null}

      {/* 下の列：写真から選ぶ、シャッター */}
      <View style={[styles.controls, styles.fill, { paddingHorizontal: theme.spacing.l }]}>
        <View style={styles.side}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="写真から選ぶ"
            aria-disabled={busy !== null}
            aria-busy={busy === "pick"}
            disabled={busy !== null}
            onPress={pick}
            style={{
              width: 48,
              height: 48,
              borderRadius: theme.radius.lg,
              borderWidth: 1.5,
              borderColor: theme.stage.selected,
              backgroundColor: theme.colors.muted,
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
              opacity: busy !== null ? 0.5 : 1,
            }}
          >
            {latestUri ? (
              <Image source={{ uri: latestUri }} accessibilityIgnoresInvertColors style={{ width: "100%", height: "100%" }} resizeMode="cover" />
            ) : (
              <Text variant="caption">{busy === "pick" ? "読込中" : "写真"}</Text>
            )}
          </Pressable>
        </View>
        {hasCamera ? (
          <Shutter onPress={capture} disabled={camera.status !== "ready" || busy !== null} pending={busy === "capture"} />
        ) : null}
        {/* シャッターを真ん中に保つため、右にも同じ幅の場所を取る */}
        <View style={styles.side} />
      </View>
      <ToastView toast={toast} onHide={hide} />
    </SafeAreaView>
  );
}

/** RAW と深度の状態を、上の列に出す小さな札。使えないものは、打ち消し線で示す */
function StatusBadge({ label, off }: { label: string; off: boolean }) {
  const theme = useStageTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}${off ? "なし" : "あり"}`}
      style={{
        paddingHorizontal: theme.spacing.s,
        paddingVertical: 3,
        borderRadius: theme.radius.md,
        backgroundColor: off ? "transparent" : theme.colors.muted,
        borderWidth: off ? 1.5 : 0,
        borderColor: theme.colors.border,
      }}
    >
      <Text
        variant="caption"
        tone={off ? "muted" : "default"}
        style={{ fontWeight: theme.fontWeight.medium, textDecorationLine: off ? "line-through" : "none" }}
      >
        {label}
      </Text>
    </View>
  );
}

/** グリッドの絵（外枠と、縦横2本ずつの線）。Skia で描く */
function GridIcon({ color }: { color: string }) {
  return (
    <Canvas style={{ width: 17, height: 17 }} pointerEvents="none">
      <Group transform={[{ scale: 17 / 22 }]}>
        <RoundedRect x={2.5} y={2.5} width={17} height={17} r={3} style="stroke" strokeWidth={1.8} color={color} />
        <Path path="M8.2 2.5v17M13.8 2.5v17M2.5 8.2h17M2.5 13.8h17" style="stroke" strokeWidth={1.8} color={color} />
      </Group>
    </Canvas>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  bar: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  barSide: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  overlayBottom: { position: "absolute", left: 0, right: 0, alignItems: "center", gap: 8 },
  ring: { position: "absolute", borderWidth: 1.5 },
  // シャッターを真ん中に保つため、左右に同じ幅の場所を取る
  controls: { flexDirection: "row", alignItems: "center" },
  side: { flex: 1, alignItems: "flex-start" },
  end: { alignItems: "flex-end" },
});
