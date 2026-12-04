import { ThemeProvider } from "@knk1313/mobile-foundation";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Animated, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { LoadedPhoto } from "../modules/fukami-depth";
import { CaptureScreen } from "./screens/CaptureScreen";
import { EditScreen } from "./screens/EditScreen";

/**
 * 写真が主役の画面なので、端末の設定にかかわらず暗い表示にする。
 * 色のついた面は、主な操作（primary）の1つだけにする。その色に blue を使う（docs/ui.md）。
 * 画面は「撮る」と「仕上げる」の2つだけなので、画面の切り替えの仕組み（Expo Router）はまだ入れない。
 */
/** 仕上げる画面を、撮る画面の上に、さっと浮かび上がらせる。切り替えが、ぱっと変わる感じにならないようにする */
function FadeIn({ children }: { children: React.ReactNode }) {
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
  }, [opacity]);
  return <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>{children}</Animated.View>;
}

export default function App() {
  const [photo, setPhoto] = useState<LoadedPhoto | null>(null);
  // 撮る画面で選んだ写り。仕上げる画面の最初の写りにする
  const [lookId, setLookId] = useState<string | undefined>(undefined);

  return (
    <SafeAreaProvider>
      <ThemeProvider mode="dark" accent="blue">
        <StatusBar style="light" />
        {/* 撮る画面は、仕上げる画面の裏に残す。戻ったときに、カメラを立ち上げ直さず、すぐに動かすため */}
        <CaptureScreen
          active={photo === null}
          initialLookId={lookId}
          onPhoto={(next, look) => {
            setLookId(look);
            setPhoto(next);
          }}
        />
        {photo ? (
          <FadeIn>
            <EditScreen photo={photo} initialLookId={lookId} onBack={() => setPhoto(null)} />
          </FadeIn>
        ) : null}
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
