import { Banner, Button, EmptyState, Stack, Text, useTheme } from "@knk1313/mobile-foundation";
import { useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import FukamiDepth, { DepthCameraView, type DepthCameraViewRef, type LoadedPhoto } from "../../modules/fukami-depth";
import { pickPhoto } from "../features/photo";

export interface CaptureScreenProps {
  onPhoto: (photo: LoadedPhoto) => void;
}

type CameraState =
  | { status: "starting" }
  | { status: "ready"; depthSupported: boolean }
  | { status: "error"; message: string };

/** 撮るか、ライブラリから選ぶ画面 */
export function CaptureScreen({ onPhoto }: CaptureScreenProps) {
  const theme = useTheme();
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

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.colors.background }]}>
      <View style={styles.fill}>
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
          <EmptyState
            title="この端末では、まだ撮れません"
            description="Android の撮影と深度の取得は、これから作ります。ライブラリの写真に色の変換を当てられます。"
          />
        )}
      </View>

      <Stack padding="m" gap="s">
        {camera.status === "ready" && !camera.depthSupported ? (
          <Banner tone="info" title="このカメラでは深度を取れません">
            <Text variant="small">撮った写真には、色の変換だけを当てます。</Text>
          </Banner>
        ) : null}
        {camera.status === "error" ? <Banner tone="danger" title={camera.message} /> : null}
        {error ? <Banner tone="danger" title={error} /> : null}

        <Stack direction="row" gap="s" justify="center">
          {hasCamera ? (
            <Button
              variant="primary"
              size="lg"
              onPress={capture}
              disabled={camera.status !== "ready" || busy !== null}
              pending={busy === "capture"}
              pendingLabel="撮影中"
            >
              撮る
            </Button>
          ) : null}
          <Button
            variant={hasCamera ? "secondary" : "primary"}
            size="lg"
            onPress={() => run("pick", pickPhoto)}
            disabled={busy !== null}
            pending={busy === "pick"}
            pendingLabel="読み込み中"
          >
            写真から選ぶ
          </Button>
        </Stack>
      </Stack>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
