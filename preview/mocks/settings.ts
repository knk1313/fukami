// 見本では、設定を端末に残さず、開いている間だけ覚える
import { useState } from "react";

export function useShutterSound(): [boolean, (enabled: boolean) => void] {
  return useState(true);
}
