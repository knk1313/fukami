import { Text } from "@knk1313/mobile-foundation";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface CapsuleProps {
  children: string;
  /** 外側の配置だけに使う */
  style?: StyleProp<ViewStyle>;
}

/** 写真やファインダーの上に重ねる、状態を伝える小さな札。押せない */
export function Capsule({ children, style }: CapsuleProps) {
  const theme = useStageTheme();
  return (
    <View
      style={[
        {
          alignSelf: "center",
          paddingHorizontal: theme.spacing.m,
          paddingVertical: theme.spacing.xs,
          borderRadius: theme.radius.full,
          backgroundColor: theme.stage.capsule,
        },
        style,
      ]}
    >
      <Text variant="caption">{children}</Text>
    </View>
  );
}
