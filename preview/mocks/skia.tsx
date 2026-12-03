// 見本では Skia で描かず、見本の写真をそのまま出す。ぼけと色の変換は描かない
import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native-web";

import { samplePhoto } from "../sample";

export function Canvas({ style }: { style?: ViewStyle; children?: ReactNode }) {
  return (
    <View style={style}>
      <img src={samplePhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
    </View>
  );
}

export function Picture() {
  return null;
}
