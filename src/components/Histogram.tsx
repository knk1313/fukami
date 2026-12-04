import { Canvas, Path, Skia } from "@shopify/react-native-skia";
import { Text } from "@knk1313/mobile-foundation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, View } from "react-native";

import { CLIP_WARNING, histogramPath, type HistogramFeed } from "../features/histogram";
import { useStageTheme } from "../theme/stage";

export interface HistogramProps {
  /** カメラから届く、明るさごとの割合（左が暗く、右が明るい）と白とびの割合 */
  feed: HistogramFeed;
}

const NO_BINS: readonly number[] = [];

/** 小さいときと大きいときの、グラフの幅と高さ */
const SMALL = { width: 96, height: 48 };
const LARGE = { width: 224, height: 112 };

/**
 * ファインダーの明るさの分布（docs/capture.md）。いつもは小さく出し、触ると大きくなる。
 * 白とびが多いときは、右下に割合を危険の色で出す。まだ値が届いていないときは、何も出さない
 */
export function Histogram({ feed }: HistogramProps) {
  const theme = useStageTheme();
  const sample = useSyncExternalStore(feed.subscribe, feed.get);
  const bins = sample?.bins ?? NO_BINS;
  const clipped = sample?.clipped ?? 0;
  const [large, setLarge] = useState(false);
  const size = large ? LARGE : SMALL;
  const path = useMemo(
    () => Skia.Path.MakeFromSVGString(histogramPath(bins, size.width, size.height)) ?? Skia.Path.Make(),
    [bins, size.width, size.height],
  );
  const warn = clipped >= CLIP_WARNING;
  const percent = Math.max(1, Math.round(clipped * 100));
  if (!sample) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="ヒストグラム"
      accessibilityValue={{ text: warn ? `白とび ${percent}%` : "白とびなし" }}
      accessibilityHint={large ? "触ると小さくします" : "触ると大きくします"}
      onPress={() => setLarge(!large)}
      style={{
        padding: theme.spacing.xs,
        borderRadius: theme.radius.lg,
        backgroundColor: theme.stage.capsule,
        gap: theme.spacing.xs,
      }}
    >
      <Canvas style={size}>
        <Path path={path} color={theme.colors.foreground} opacity={0.8} />
      </Canvas>
      {warn ? (
        <View style={{ alignSelf: "flex-end" }}>
          <Text variant="caption" style={{ color: theme.colors["danger-text"] }}>
            {`白とび ${percent}%`}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
