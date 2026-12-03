// 画面の見本。ブラウザで fukami の画面を描き、Playwright でスクリーンショットを撮る（e2e/screenshots.spec.ts）。
// ネイティブの部品（カメラ、深度、Skia）は preview/mocks/ に置き換えるので、ぼけと色の変換は写らない。
// 開く画面は URL の # で選ぶ（#capture、#edit）
import { ThemeProvider } from "@knk1313/mobile-foundation";
import { createRoot } from "react-dom/client";

import type { LoadedPhoto } from "../modules/fukami-depth";
import { CaptureScreen } from "../src/screens/CaptureScreen";
import { EditScreen } from "../src/screens/EditScreen";
import { sampleLoadedPhoto } from "./sample";

function Screen() {
  const name = window.location.hash.replace(/^#/, "") || "capture";
  if (name === "edit") return <EditScreen photo={sampleLoadedPhoto as unknown as LoadedPhoto} onBack={() => {}} />;
  return <CaptureScreen onPhoto={() => {}} />;
}

// アプリ（src/App.tsx）と同じテーマにする
const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <ThemeProvider mode="dark" accent="blue">
      <Screen />
    </ThemeProvider>,
  );
}
