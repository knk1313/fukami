import { Banner, Button, EmptyState, Stack, Text } from "@knk1313/mobile-foundation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import FukamiDepth, {
  DepthCameraView,
  type CameraControlRanges,
  type CameraStatusEvent,
  type DepthCameraViewRef,
  type LoadedPhoto,
  type RawFormat,
} from "../../modules/fukami-depth";
import { CameraControlPanel } from "../components/CameraControlPanel";
import { Capsule } from "../components/Capsule";
import { Histogram } from "../components/Histogram";
import { ChoiceChips } from "../components/ChoiceChips";
import { OverlayPanel } from "../components/OverlayPanel";
import { Shutter } from "../components/Shutter";
import { ValueChip } from "../components/ValueChip";
import { autoControls, chipTexts, type CameraControls, type ControlKind } from "../features/exposure";
import { createHistogramFeed } from "../features/histogram";
import { lookName, NO_LOOK_ID, viewfinderLut } from "../features/viewfinderLook";
import { lookPresets } from "../lut";
import { pickPhoto } from "../features/photo";
import { useShutterSound } from "../features/settings";
import { useStageTheme } from "../theme/stage";

export interface CaptureScreenProps {
  /** 前に撮る画面で選んでいた写り。撮り直しても、選んだ写りのままにする */
  initialLookId?: string;
  /** lookId は、撮る画面で写りを選んだときだけ渡す。仕上げる画面の最初の写りにする */
  onPhoto: (photo: LoadedPhoto, lookId?: string) => void;
}

/** 札を触ると開く面。露出などの値か、写り */
type OpenPanel = ControlKind | "look";

const LOOK_CHOICES = lookPresets.map((p) => ({ id: p.id, label: p.name, description: p.description }));

type CameraState =
  | { status: "starting" }
  | {
      status: "ready";
      depthSupported: boolean;
      soundSuppressible: boolean;
      rawFormat: RawFormat;
      /** 撮る深度の大きさ（例：768×576）。実機で、一番大きい深度で撮れているかを見るため */
      depthSize: string | null;
      /** 撮る前に変えられる範囲（docs/capture.md） */
      ranges: CameraControlRanges;
      /** ファインダーに写りを当てられるか。ゼブラとヒストグラムも、これが true のときだけ使える */
      lutSupported: boolean;
    }
  | { status: "error"; message: string };

/** 札の読み上げ。札の短い名前の代わりに伝える */
const CHIP_NAMES: Record<ControlKind, string> = {
  iso: "ISO感度",
  shutter: "シャッター速度",
  whiteBalance: "ホワイトバランス",
  bias: "露出補正",
  focus: "ピント",
};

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
  const [error, setError] = useState<string | null>(null);
  const [shutterSound, setShutterSound] = useShutterSound();
  // RAWで撮れなかったときの理由（以後は普通の写真で撮る）。撮れたときは null
  const [rawSkipped, setRawSkipped] = useState<string | null>(null);
  // 撮る前の露出・ホワイトバランス・ピントの指定と、カメラから届く今の値（docs/capture.md）
  const [controls, setControls] = useState<CameraControls>(autoControls);
  const [status, setStatus] = useState<CameraStatusEvent | null>(null);
  const [openControl, setOpenControl] = useState<OpenPanel | null>(null);
  // ファインダーに当てる写り。選ぶまでは null で、何も当てない（docs/capture.md）
  const [lookId, setLookId] = useState<string | null>(initialLookId ?? null);
  const lut = useMemo(() => viewfinderLut(lookId ?? NO_LOOK_ID), [lookId]);
  // 白とびを撮る前に確かめる道具（docs/capture.md）。ヒストグラムは最初から出し、ゼブラは入れたときだけ重ねる
  const [histogramOn, setHistogramOn] = useState(true);
  const [zebraOn, setZebraOn] = useState(false);
  const [histogramFeed] = useState(createHistogramFeed);
  // 触った所に出す輪。固定したときは消さずに残す
  const [focusMark, setFocusMark] = useState<{ x: number; y: number; locked: boolean } | null>(null);
  const hasCamera = Platform.OS === "ios";

  useEffect(() => {
    if (!focusMark || focusMark.locked) return;
    const timer = setTimeout(() => setFocusMark(null), FOCUS_RING_MS);
    return () => clearTimeout(timer);
  }, [focusMark]);

  const locked = status?.locked ?? false;

  // 触ったらそこに合わせ、長押しなら合わせた後で固定する。調整を開いているときは、閉じるだけにする
  function focusAt(e: GestureResponderEvent, lock: boolean) {
    if (openControl !== null) {
      setOpenControl(null);
      return;
    }
    const { locationX: x, locationY: y } = e.nativeEvent;
    setFocusMark({ x, y, locked: lock });
    cameraRef.current?.focusAtAsync(x, y, lock).catch(() => {
      // カメラが閉じている間などは合わせられない。次に触ったときにやり直せばよい
    });
  }

  async function run(kind: "capture" | "pick", task: () => Promise<LoadedPhoto | null>) {
    setBusy(kind);
    setError(null);
    try {
      const photo = await task();
      if (photo) onPhoto(photo, lookId ?? undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
  // 音を消したいのに、iOS が消すのを許さない端末では、鳴ることを先に伝える
  const soundStaysOn = !shutterSound && camera.status === "ready" && !camera.soundSuppressible;
  // 写真の元（RAWの形式）と、深度の有無。RAWで撮れなかった後は「RAWなし」にする
  const depthLabel =
    camera.status === "ready"
      ? `${RAW_LABELS[rawSkipped === null ? camera.rawFormat : "none"]}・${
          camera.depthSupported
            ? `深度あり${camera.depthSize ? ` ${camera.depthSize}` : ""}`
            : "深度なし・色の変換だけ"
        }`
      : null;

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.stage.background }]}>
      <View
        style={[
          styles.fill,
          {
            marginHorizontal: theme.spacing.s,
            borderRadius: theme.frameRadius,
            overflow: "hidden",
            backgroundColor: theme.stage.sheet,
          },
        ]}
      >
        {hasCamera ? (
          <DepthCameraView
            ref={cameraRef}
            style={styles.fill}
            shutterSoundEnabled={shutterSound}
            onCameraReady={({ nativeEvent }) => {
              // カメラを開き直すと、RAWで撮れなかった記録はネイティブ側で消えるので、画面の表示も戻す
              setRawSkipped(null);
              // 前に開いていたときのヒストグラムを出さない
              histogramFeed.push(null);
              setCamera({
                status: "ready",
                depthSupported: nativeEvent.depthSupported,
                soundSuppressible: nativeEvent.shutterSoundSuppressionSupported,
                rawFormat: nativeEvent.rawFormat,
                depthSize: nativeEvent.depthFormat?.match(/\d+×\d+/)?.[0] ?? null,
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
        <View pointerEvents="box-none" style={[styles.top, { top: theme.spacing.m, gap: theme.spacing.s }]}>
          {depthLabel ? <Capsule>{depthLabel}</Capsule> : null}
          {camera.status === "ready" ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              accessibilityLabel="撮る前の設定"
              contentContainerStyle={{ gap: theme.spacing.s, paddingHorizontal: theme.spacing.m }}
            >
              {chipTexts(status).map((chip) => (
                <ValueChip
                  key={chip.kind}
                  label={chip.label}
                  value={chip.value}
                  auto={chip.auto}
                  selected={openControl === chip.kind}
                  accessibilityLabel={CHIP_NAMES[chip.kind]}
                  onPress={() => setOpenControl(openControl === chip.kind ? null : chip.kind)}
                />
              ))}
              {camera.lutSupported ? (
                <ValueChip
                  label="写り"
                  value={lookName(lookId ?? NO_LOOK_ID)}
                  auto={false}
                  selected={openControl === "look"}
                  accessibilityLabel="写り"
                  onPress={() => setOpenControl(openControl === "look" ? null : "look")}
                />
              ) : null}
              {camera.lutSupported ? (
                <ValueChip
                  label="ヒスト"
                  value={histogramOn ? "オン" : "オフ"}
                  auto={false}
                  selected={histogramOn}
                  toggle
                  accessibilityLabel="ヒストグラム"
                  onPress={() => {
                    // 入れたときは、前の値を消してから新しい値を待つ（古い形を出さないため）
                    if (!histogramOn) histogramFeed.push(null);
                    setHistogramOn(!histogramOn);
                  }}
                />
              ) : null}
              {camera.lutSupported ? (
                <ValueChip
                  label="ゼブラ"
                  value={zebraOn ? "オン" : "オフ"}
                  auto={false}
                  selected={zebraOn}
                  toggle
                  accessibilityLabel="ゼブラ"
                  onPress={() => setZebraOn(!zebraOn)}
                />
              ) : null}
            </ScrollView>
          ) : null}
          {locked ? <Capsule>AE/AFロック</Capsule> : null}
          {camera.status === "ready" && camera.lutSupported && histogramOn ? (
            <View style={{ alignSelf: "flex-end", marginRight: theme.spacing.m }}>
              <Histogram feed={histogramFeed} />
            </View>
          ) : null}
        </View>
        {camera.status === "ready" && openControl === "look" ? (
          <OverlayPanel
            title="写り"
            onClose={() => setOpenControl(null)}
            style={[styles.panel, { left: theme.spacing.s, right: theme.spacing.s, bottom: theme.spacing.s }]}
          >
            <ChoiceChips
              choices={LOOK_CHOICES}
              value={lookId ?? NO_LOOK_ID}
              onChange={setLookId}
              accessibilityLabel="ファインダーの写り"
            />
            <Text variant="caption" tone="muted">
              選んだ写りは、撮った後の仕上げる画面でも最初の写りになります。
            </Text>
          </OverlayPanel>
        ) : null}
        {camera.status === "ready" && openControl !== null && openControl !== "look" ? (
          <CameraControlPanel
            kind={openControl}
            ranges={camera.ranges}
            status={status}
            controls={controls}
            onChange={setControls}
            onClose={() => setOpenControl(null)}
            style={[styles.panel, { left: theme.spacing.s, right: theme.spacing.s, bottom: theme.spacing.s }]}
          />
        ) : null}
      </View>

      <Stack padding="m" gap="m">
        {camera.status === "error" ? <Banner tone="danger" title={camera.message} /> : null}
        {soundStaysOn ? (
          <Banner tone="info" title="この端末では、シャッター音を消せません">
            <Text variant="small">
              日本や韓国などの、撮るときに音を鳴らす決まりのある地域の端末と、iOS 18 より前では、iOS が音を鳴らします。
            </Text>
          </Banner>
        ) : null}
        {rawSkipped !== null ? (
          <Banner tone="info" title="この機種では、深度を残したままRAWで撮れませんでした">
            <Text variant="small">深度を残すために、iPhoneが仕上げた写真を元にしています（{rawSkipped}）。</Text>
          </Banner>
        ) : null}
        {error ? <Banner tone="danger" title={error} /> : null}

        {hasCamera ? (
          <View style={styles.controls}>
            <View style={styles.side}>
              <Button variant="ghost" onPress={pick} disabled={busy !== null} pending={busy === "pick"} pendingLabel="読み込み中">
                写真から選ぶ
              </Button>
            </View>
            <Shutter onPress={capture} disabled={camera.status !== "ready" || busy !== null} pending={busy === "capture"} />
            <View style={[styles.side, styles.end]}>
              <Button
                variant="ghost"
                accessibilityRole="switch"
                accessibilityLabel="シャッター音"
                accessibilityState={{ checked: shutterSound }}
                onPress={() => setShutterSound(!shutterSound)}
              >
                {shutterSound ? "音あり" : "音なし"}
              </Button>
            </View>
          </View>
        ) : (
          <Button variant="primary" size="lg" onPress={pick} disabled={busy !== null} pending={busy === "pick"} pendingLabel="読み込み中">
            写真から選ぶ
          </Button>
        )}
      </Stack>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  top: { position: "absolute", left: 0, right: 0 },
  panel: { position: "absolute" },
  ring: { position: "absolute", borderWidth: 1.5 },
  // シャッターを真ん中に保つため、左右に同じ幅の場所を取る
  controls: { flexDirection: "row", alignItems: "center" },
  side: { flex: 1, alignItems: "flex-start" },
  end: { alignItems: "flex-end" },
});
