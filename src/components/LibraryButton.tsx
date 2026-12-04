import { Text } from "@knk1313/mobile-foundation";
import { useState } from "react";
import { ActivityIndicator, Animated, Image, Pressable, View } from "react-native";

import { springConfig } from "../features/motion";
import { useStageTheme } from "../theme/stage";

export interface LibraryButtonProps {
  /** ライブラリのいちばん新しい写真。読めないときは null で、「写真」と出す */
  thumbnailUri: string | null;
  onPress: () => void;
  disabled?: boolean;
  /** 写真を選んでいる間。サムネイルの上に回る印を出し、押しても何もしない */
  pending?: boolean;
}

/** 写真の大きさ。押せる範囲の44pxより少し大きくし、サムネイルを見やすくする */
const SIZE = 48;

/**
 * 撮る画面の「写真から選ぶ」ボタン。iPhone のカメラのように、ライブラリのいちばん新しい写真を角の丸い四角で見せる。
 * 押している間は、ほかの丸いボタン（GlassButton）と同じく、少し縮んでバネで戻る
 */
export function LibraryButton({ thumbnailUri, onPress, disabled, pending }: LibraryButtonProps) {
  const theme = useStageTheme();
  const [scale] = useState(() => new Animated.Value(1));
  const press = (to: number) => Animated.spring(scale, { toValue: to, ...springConfig }).start();
  const inactive = Boolean(disabled || pending);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="写真から選ぶ"
      aria-disabled={inactive}
      aria-busy={Boolean(pending)}
      disabled={inactive}
      onPress={onPress}
      onPressIn={() => press(0.88)}
      onPressOut={() => press(1)}
    >
      <Animated.View
        style={{
          width: SIZE,
          height: SIZE,
          borderRadius: theme.radius.lg,
          borderWidth: 1.5,
          borderColor: theme.stage.selected,
          backgroundColor: theme.colors.muted,
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          opacity: disabled && !pending ? 0.4 : 1,
          transform: [{ scale }],
        }}
      >
        {thumbnailUri ? (
          <Image source={{ uri: thumbnailUri }} accessibilityIgnoresInvertColors style={{ width: "100%", height: "100%" }} resizeMode="cover" />
        ) : (
          <Text variant="caption">写真</Text>
        )}
        {pending ? (
          <View
            style={{
              position: "absolute",
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.float.background,
            }}
          >
            <ActivityIndicator color={theme.float.foreground} />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}
