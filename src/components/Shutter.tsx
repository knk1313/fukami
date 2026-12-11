import { ActivityIndicator, Pressable, View } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface ShutterProps {
  onPress: () => void;
  disabled?: boolean;
  /** 撮っている間。押しても何もしない */
  pending?: boolean;
}

/** 外の輪と内の輪の太さ（px） */
const OUTER = 2;
const INNER = 2.5;

/** 撮るボタン。白い外の輪と細い内の輪で、真ん中は黒（docs/ui.md） */
export function Shutter({ onPress, disabled, pending }: ShutterProps) {
  const theme = useStageTheme();
  const size = theme.shutterSize;
  const inactive = Boolean(disabled || pending);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={pending ? "撮影中" : "撮る"}
      aria-disabled={inactive}
      aria-busy={Boolean(pending)}
      disabled={inactive}
      onPress={onPress}
      style={{
        width: size,
        height: size,
        borderRadius: theme.radius.full,
        borderWidth: OUTER,
        borderColor: theme.control.foreground,
        backgroundColor: theme.stage.background,
        padding: theme.control.shutterGap,
        opacity: disabled && !pending ? 0.35 : 1,
      }}
    >
      {({ pressed }) => (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: theme.radius.full,
            borderWidth: INNER,
            borderColor: pending ? theme.control.track : theme.control.foreground,
            // 押している間は内の輪を少し縮め、押したことを手に返す
            transform: [{ scale: pressed ? 0.88 : 1 }],
          }}
        >
          {pending ? <ActivityIndicator color={theme.control.foreground} /> : null}
        </View>
      )}
    </Pressable>
  );
}
