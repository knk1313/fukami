// 見本では、ブラウザの画面に切り欠きがないので、安全な領域を取らない
import type { ReactNode } from "react";
import { View, type ViewProps } from "react-native-web";

export function SafeAreaProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function SafeAreaView(props: ViewProps) {
  return <View {...props} />;
}
