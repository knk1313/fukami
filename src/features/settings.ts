import { File, Paths } from "expo-file-system";
import { useEffect, useRef, useState } from "react";

import { defaultSettings, parseSettings, serializeSettings, type Settings } from "./settingsData";

/** 設定は端末の書類の場所に置く（キャッシュと違い、端末が勝手に消さない）。アプリの外には出さない */
function settingsFile(): File {
  return new File(Paths.document, "settings.json");
}

async function loadSettings(): Promise<Settings> {
  const file = settingsFile();
  if (!file.exists) return { ...defaultSettings };
  return parseSettings(await file.text());
}

async function saveSettings(settings: Settings): Promise<void> {
  await settingsFile().write(serializeSettings(settings));
}

/**
 * シャッター音を鳴らすか。切り替えは端末に残し、次に開いたときも同じにする。
 * 読み込む前は鳴らす（既定の値）。読み込みや保存に失敗しても、今開いている間は切り替えが効く
 */
export function useShutterSound(): [boolean, (enabled: boolean) => void] {
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  // 読み込みが終わる前に切り替えたときは、読み込んだ値で上書きしない
  const changed = useRef(false);

  useEffect(() => {
    let alive = true;
    loadSettings()
      .then((loaded) => {
        if (alive && !changed.current) setSettings(loaded);
      })
      .catch((e: unknown) => console.warn("設定を読めませんでした", e));
    return () => {
      alive = false;
    };
  }, []);

  function setShutterSound(enabled: boolean) {
    changed.current = true;
    const next = { ...settings, shutterSound: enabled };
    setSettings(next);
    saveSettings(next).catch((e: unknown) => console.warn("設定を保存できませんでした", e));
  }

  return [settings.shutterSound, setShutterSound];
}
