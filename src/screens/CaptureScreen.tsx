import { Banner, Button, EmptyState, Stack } from "@knk1313/mobile-foundation";
import { useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import FukamiDepth, { DepthCameraView, type DepthCameraViewRef, type LoadedPhoto } from "../../modules/fukami-depth";
import { Capsule } from "../components/Capsule";
import { Shutter } from "../components/Shutter";
import { pickPhoto } from "../features/photo";
import { useStageTheme } from "../theme/stage";

export interface CaptureScreenProps {
  onPhoto: (photo: LoadedPhoto) => void;
}

type CameraState =
  | { status: "starting" }
  | { status: "ready"; depthSupported: boolean }
  | { status: "error"; message: string };

/** 撮るか、ライブラリから選ぶ画面。ファインダーを角の丸い枠に収め、下にシャッターを置く */
export function CaptureScreen({ onPhoto }: CaptureScreenProps) {
  const theme = useStageTheme();
  const cameraRef = useRef<DepthCameraViewRef>(null);
  const [camera, setCamera] = useState<CameraState>({ status: "starting" });
  const [busy, setBusy] = useState<"capture" | "pick" | null>(null);
  const [error, setError] = useState<string | null>(null);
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
      return shot ? FukamiDepth.loadPhotoAsync(shot.uri) : null;
    });

  const pick = () => run("pick", pickPhoto);
  const depthLabel =
    camera.status === "ready" ? (camera.depthSupported ? "深度あり" : "深度なし・色の変換だけ") : null;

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
            onCameraReady={({ nativeEvent }) =>
              setCamera({ status: "ready", depthSupported: nativeEvent.depthSupported })
            }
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
        {error ? <Banner tone="danger" title={error} /> : null}

        {hasCamera ? (
          <View style={styles.controls}>
            <View style={styles.side}>
              <Button variant="ghost" onPress={pick} disabled={busy !== null} pending={busy === "pick"} pendingLabel="読み込み中">
                写真から選ぶ
              </Button>
            </View>
            <Shutter onPress={capture} disabled={camera.status !== "ready" || busy !== null} pending={busy === "capture"} />
            <View style={styles.side} />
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
});
