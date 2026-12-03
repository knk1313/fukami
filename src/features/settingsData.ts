/** 端末に残す設定 */
export interface Settings {
  /** 撮るときにシャッター音を鳴らすか */
  shutterSound: boolean;
}

export const defaultSettings: Settings = { shutterSound: true };

/**
 * 保存したファイルの中身を設定にする。項目を足しても古いファイルを読めるように、
 * 足りない項目や型の違う項目は既定の値で埋める。壊れたファイルなら、既定の値に戻す
 */
export function parseSettings(text: string): Settings {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ...defaultSettings };
  }
  if (typeof data !== "object" || data === null) return { ...defaultSettings };
  const record = data as Record<string, unknown>;
  return {
    shutterSound: typeof record.shutterSound === "boolean" ? record.shutterSound : defaultSettings.shutterSound,
  };
}

export function serializeSettings(settings: Settings): string {
  return JSON.stringify(settings);
}
