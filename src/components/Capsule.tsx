import { Text, View, type StyleProp, type ViewStyle } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface CapsuleProps {
  /** 短い英語（「AE/AF Lock」） */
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
          paddingHorizontal: theme.control.capsulePadding.horizontal,
          paddingVertical: theme.control.capsulePadding.vertical,
          borderRadius: theme.radius.full,
          backgroundColor: theme.control.surface,
        },
        style,
      ]}
    >
      <Text style={{ color: theme.control.foreground, fontSize: theme.control.statusSize, fontWeight: theme.fontWeight.semibold }}>{children}</Text>
    </View>
  );
}
