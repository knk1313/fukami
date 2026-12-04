import { StyleSheet, View } from "react-native";

import { useStageTheme } from "../theme/stage";

/** 線の太さ（画素） */
const LINE_WIDTH = 1;
/** 映像を隠さないように、線は薄くする */
const LINE_OPACITY = 0.45;

/** 親いっぱいに、縦2本・横2本の線（3×3の分割）を引く構図の目安。触れない */
export function GridGuide() {
  const theme = useStageTheme();
  const line = { position: "absolute", backgroundColor: theme.colors.foreground, opacity: LINE_OPACITY } as const;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[line, { left: "33.3333%", top: 0, bottom: 0, width: LINE_WIDTH }]} />
      <View style={[line, { left: "66.6667%", top: 0, bottom: 0, width: LINE_WIDTH }]} />
      <View style={[line, { top: "33.3333%", left: 0, right: 0, height: LINE_WIDTH }]} />
      <View style={[line, { top: "66.6667%", left: 0, right: 0, height: LINE_WIDTH }]} />
    </View>
  );
}
