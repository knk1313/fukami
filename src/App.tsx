import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { LoadedPhoto } from "../modules/fukami-depth";
import type { ToastMessage } from "./components/Toast";
import { setupNotices } from "./features/notice";
import { clearCachedPhotosAsync } from "./features/photo";
import { CaptureScreen, type OpenPhoto } from "./screens/CaptureScreen";
import { EditScreen } from "./screens/EditScreen";

/**
 * 写真が主役の画面なので、端末の設定にかかわらず暗い表示にする（値は theme/stage.ts）。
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

// アプリを開いている間も、お知らせの通知をバナーで出す
setupNotices();

export default function App() {
  const [opened, setOpened] = useState<Opened | null>(null);
  const openCount = useRef(0);
  // 仕上げる画面に今出している写真の番号。閉じている間は null
  const shownId = useRef<number | null>(null);
  // 撮る画面で選んだ写り。仕上げる画面の最初の写りにする
  const [lookId, setLookId] = useState<string | undefined>(undefined);

  // 前に開いたときの写真と深度のファイルが、キャッシュに残っていれば片付ける（docs/prototype.md）
  useEffect(() => {
    clearCachedPhotosAsync(null).catch(() => {});
  }, []);

  // 写真の読み込み（RAWの現像、深度の取り出し）を待たずに、仕上げる画面を開く。重い処理は裏で続け、終わったら写真を差し込む
  function open({ placeholderUri, load, lookId: look, notice, lateNotice }: OpenPhoto) {
    openCount.current += 1;
    const id = openCount.current;
    shownId.current = id;
    setLookId(look);
    setOpened({ id, placeholderUri, photo: null, loadError: null, notice });
    const update = (patch: Partial<Opened>) => setOpened((o) => (o && o.id === id ? { ...o, ...patch } : o));
    // 後から決まったお知らせは、この写真を開いている仕上げる画面に差し込む。もう閉じていれば、撮る画面が自分で出す
    lateNotice?.then((late) => {
      if (late && shownId.current === id) update({ notice: late });
    });
    load.then(
      (photo) => {
        update({ photo });
        // この写真のほかは要らないので、前の写真や撮り直した写真のファイルを片付ける。
        // 閉じた後は、次に撮った写真を消さないよう片付けない（次に開いた写真の読み込みが終わったときに片付ける）
        if (shownId.current === id) clearCachedPhotosAsync(photo).catch(() => {});
      },
      (e: unknown) => update({ loadError: e instanceof Error ? e.message : String(e) }),
    );
  }

  return (
    <SafeAreaProvider>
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
            onBack={() => {
              shownId.current = null;
              setOpened(null);
            }}
          />
        </FadeIn>
      ) : null}
    </SafeAreaProvider>
  );
}
