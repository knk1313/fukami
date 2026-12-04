import { Canvas, LinearGradient, RoundedRect, vec } from "@shopify/react-native-skia";
import { type ReactNode, useState } from "react";
import { type LayoutChangeEvent, StyleSheet, View, type ViewStyle } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface GlassSurfaceProps {
  /** 入っている状態。ほぼ不透明の白い面になる（iOS のコントロールセンターの「オン」） */
  selected?: boolean;
  /** 角の丸み。省くと、短い辺の半分（完全な丸・カプセル） */
  radius?: number;
  style?: ViewStyle;
  children?: ReactNode;
}

/**
 * iOS 26 のコントロールセンターのような、Liquid Glass の面。fukami の部品（docs/ui.md）。
 * 切れているときは、青みのある灰色の半透明に、上が明るい細い縁の光。入っているときは、ほぼ不透明の白い面。
 * Skia で、面と縁を描き、中身を上に重ねる。背景のぼかしは入れない（描くのは、色と縁だけ）。
 */
export function GlassSurface({ selected, radius, style, children }: GlassSurfaceProps) {
  const { glass } = useStageTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const onLayout = (e: LayoutChangeEvent) => setSize(e.nativeEvent.layout);
  const { width, height } = size;
  const r = radius ?? Math.min(width, height) / 2;
  const fill = selected ? glass.onFill : glass.offFill;
  return (
    <View onLayout={onLayout} style={style}>
      {width > 0 && height > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <RoundedRect x={0} y={0} width={width} height={height} r={r}>
            <LinearGradient start={vec(0, 0)} end={vec(0, height)} colors={fill} />
          </RoundedRect>
          {selected ? null : (
            <RoundedRect x={0.75} y={0.75} width={width - 1.5} height={height - 1.5} r={Math.max(0, r - 0.75)} style="stroke" strokeWidth={1.5}>
              <LinearGradient start={vec(0, 0)} end={vec(0, height)} colors={glass.rim} positions={glass.rimStops} />
            </RoundedRect>
          )}
        </Canvas>
      ) : null}
      {children}
    </View>
  );
}
