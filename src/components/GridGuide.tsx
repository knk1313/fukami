import { Canvas, Group, Line, vec } from "@shopify/react-native-skia";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { guideById, type GuideId } from "../features/composition";
import { useStageTheme } from "../theme/stage";

/** 線の太さ（画素） */
const LINE_WIDTH = 1;
/** 映像を隠さないように、線は薄くする */
const LINE_OPACITY = 0.45;

export interface GridGuideProps {
  guide: GuideId;
}

/** 親いっぱいに、選んだ構図の線を引く目安。触れない。線の位置は`features/composition.ts` */
export function GridGuide({ guide }: GridGuideProps) {
  const theme = useStageTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width, height } = size;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {width > 0 && height > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Group opacity={LINE_OPACITY}>
            {guideById(guide).lines.map((l, i) => (
              <Line
                key={i}
                p1={vec(l.x1 * width, l.y1 * height)}
                p2={vec(l.x2 * width, l.y2 * height)}
                color={theme.colors.foreground}
                strokeWidth={LINE_WIDTH}
              />
            ))}
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}
