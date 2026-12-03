import { ActivityIndicator, Pressable, View } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface ShutterProps {
  onPress: () => void;
  disabled?: boolean;
  /** 撮っている間。押しても何もしない */
  pending?: boolean;
}

/** 撮るボタン。輪の中に円を置いた、カメラのシャッターの形にする */
export function Shutter({ onPress, disabled, pending }: ShutterProps) {
  const theme = useStageTheme();
  const size = theme.shutterSize;
  const gap = theme.spacing.xs;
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
        padding: gap,
        borderRadius: theme.radius.full,
        borderWidth: gap,
        borderColor: theme.stage.selected,
        opacity: disabled && !pending ? 0.5 : 1,
      }}
    >
      {({ pressed }) => (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: theme.radius.full,
            backgroundColor: theme.stage.selected,
            // 押している間は円を少し縮め、押したことを手に返す
            transform: [{ scale: pressed ? 0.9 : 1 }],
          }}
        >
          {pending ? <ActivityIndicator color={theme.stage.selectedForeground} /> : null}
        </View>
      )}
    </Pressable>
  );
}
