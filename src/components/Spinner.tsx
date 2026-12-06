import { ActivityIndicator, View } from "react-native";

import { useStageTheme } from "../theme/stage";
import { Text } from "./Text";

/** 処理中の印。label を渡すと、輪の横に文字を出し、読み上げにも伝える */
export function Spinner({ label }: { label?: string }) {
  const theme = useStageTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? "処理中"}
      accessibilityState={{ busy: true }}
      style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.s }}
    >
      <ActivityIndicator size="small" color={theme.colors.icon} />
      {label ? <Text tone="muted">{label}</Text> : null}
    </View>
  );
}
