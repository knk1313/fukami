import { Banner, Button, EmptyState, Stack, Text } from "@knk1313/mobile-foundation";
import { useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import FukamiDepth, {
  DepthCameraView,
  type DepthCameraViewRef,
  type LoadedPhoto,
  type RawFormat,
} from "../../modules/fukami-depth";
import { Capsule } from "../components/Capsule";
import { Shutter } from "../components/Shutter";
import { pickPhoto } from "../features/photo";
import { useShutterSound } from "../features/settings";
import { useStageTheme } from "../theme/stage";

export interface CaptureScreenProps {
  onPhoto: (photo: LoadedPhoto) => void;
}

type CameraState =
  | { status: "starting" }
  | {
      status: "ready";
      depthSupported: boolean;
      soundSuppressible: boolean;
      rawFormat: RawFormat;
      /** 撮る深度の大きさ（例：768×576）。実機で、一番大きい深度で撮れているかを見るため */
      depthSize: string | null;
    }
  | { status: "error"; message: string };

const RAW_LABELS: Record<RawFormat, string> = {
  proraw: "ProRAW",
  bayer: "RAW",
  none: "RAWなし",
};

/** 撮るか、ライブラリから選ぶ画面。ファインダーを角の丸い枠に収め、下にシャッターを置く */
export function CaptureScreen({ onPhoto }: CaptureScreenProps) {
  const theme = useStageTheme();
  const cameraRef = useRef<DepthCameraViewRef>(null);
  const [camera, setCamera] = useState<CameraState>({ status: "starting" });
  const [busy, setBusy] = useState<"capture" | "pick" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shutterSound, setShutterSound] = useShutterSound();
  // RAWで撮れなかったときの理由（以後は普通の写真で撮る）。撮れたときは null
  const [rawSkipped, setRawSkipped] = useState<string | null>(null);
  const hasCamera = Platform.OS === "ios";

  async function run(kind: "capture" | "pick", task: () => Promise<LoadedPhoto | null>) {
    setBusy(kind);
    setError(null);
    try {
      const photo = await task();
      if (photo) onPhoto(photo);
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
              setCamera({
                status: "ready",
                depthSupported: nativeEvent.depthSupported,
                soundSuppressible: nativeEvent.shutterSoundSuppressionSupported,
                rawFormat: nativeEvent.rawFormat,
                depthSize: nativeEvent.depthFormat?.match(/\d+×\d+/)?.[0] ?? null,
              });
            }}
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
        {depthLabel ? <Capsule style={[styles.top, { top: theme.spacing.m }]}>{depthLabel}</Capsule> : null}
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
  top: { position: "absolute" },
  // シャッターを真ん中に保つため、左右に同じ幅の場所を取る
  controls: { flexDirection: "row", alignItems: "center" },
  side: { flex: 1, alignItems: "flex-start" },
  end: { alignItems: "flex-end" },
});
