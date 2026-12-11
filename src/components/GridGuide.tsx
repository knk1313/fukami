import { Canvas, Group, Line, vec } from "@shopify/react-native-skia";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { guideMarks, type GuideId } from "../features/composition";
import { useStageTheme } from "../theme/stage";

/** 線の太さ（画素） */
const LINE_WIDTH = 1;
/** 映像を隠さないように、少し透かす */
const LINE_OPACITY = 0.8;
/** 十字の腕の長さと、端の目盛りの長さ（px） */
const ARM = 9;
const TICK = 7;

export interface GridGuideProps {
  guide: GuideId;
}

/**
 * 親いっぱいに、選んだ構図の目安を描く。触れない。
 * 縦横の線は、交わる所の十字と端の目盛りだけにし、映像を線で区切らない（docs/capture.md）。斜めの線はそのまま引く
 */
export function GridGuide({ guide }: GridGuideProps) {
  const theme = useStageTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width: w, height: h } = size;
  const { xs, ys, diagonals } = guideMarks(guide);
  const segments: [number, number, number, number][] = [];
  for (const x of xs) {
    for (const y of ys) {
      segments.push([x * w - ARM, y * h, x * w + ARM, y * h], [x * w, y * h - ARM, x * w, y * h + ARM]);
    }
    segments.push([x * w, 0, x * w, TICK], [x * w, h - TICK, x * w, h]);
  }
  for (const y of ys) segments.push([0, y * h, TICK, y * h], [w - TICK, y * h, w, y * h]);
  for (const l of diagonals) segments.push([l.x1 * w, l.y1 * h, l.x2 * w, l.y2 * h]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      {w > 0 && h > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Group opacity={LINE_OPACITY}>
            {segments.map(([x1, y1, x2, y2], i) => (
              <Line key={i} p1={vec(x1, y1)} p2={vec(x2, y2)} color={theme.control.foreground} strokeWidth={LINE_WIDTH} />
            ))}
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}
