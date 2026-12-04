import { ThemeProvider } from "@knk1313/mobile-foundation";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { LoadedPhoto } from "../modules/fukami-depth";
import type { ToastMessage } from "./components/Toast";
import { CaptureScreen, type OpenPhoto } from "./screens/CaptureScreen";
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

/** 仕上げる画面に出している写真。読み込みが終わるまでは photo が null で、先に届いた絵（placeholderUri）を見せる */
interface Opened {
  /** 開くたびに変わる番号。前の写真の読み込みが後から届いても、取り違えないため */
  id: number;
  placeholderUri: string;
  photo: LoadedPhoto | null;
  loadError: string | null;
  notice?: ToastMessage;
}

export default function App() {
  const [opened, setOpened] = useState<Opened | null>(null);
  const openCount = useRef(0);
  // 撮る画面で選んだ写り。仕上げる画面の最初の写りにする
  const [lookId, setLookId] = useState<string | undefined>(undefined);

  // 写真の読み込み（RAWの現像、深度の取り出し）を待たずに、仕上げる画面を開く。重い処理は裏で続け、終わったら写真を差し込む
  function open({ placeholderUri, load, lookId: look, notice }: OpenPhoto) {
    openCount.current += 1;
    const id = openCount.current;
    setLookId(look);
    setOpened({ id, placeholderUri, photo: null, loadError: null, notice });
    const update = (patch: Partial<Opened>) => setOpened((o) => (o && o.id === id ? { ...o, ...patch } : o));
    load.then(
      (photo) => update({ photo }),
      (e: unknown) => update({ loadError: e instanceof Error ? e.message : String(e) }),
    );
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider mode="dark" accent="blue">
        <StatusBar style="light" />
        {/* 撮る画面は、仕上げる画面の裏に残す。戻ったときに、カメラを立ち上げ直さず、すぐに動かすため */}
        <CaptureScreen active={opened === null} initialLookId={lookId} onOpen={open} />
        {opened ? (
          <FadeIn>
            <EditScreen
              // 写真ごとに作り直し、前の写真の調整を持ち越さない
              key={opened.id}
              photo={opened.photo}
              placeholderUri={opened.placeholderUri}
              loadError={opened.loadError}
              notice={opened.notice}
              initialLookId={lookId}
              onBack={() => setOpened(null)}
            />
          </FadeIn>
        ) : null}
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
