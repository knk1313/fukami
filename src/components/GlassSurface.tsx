import { Canvas, LinearGradient, RoundedRect, vec } from "@shopify/react-native-skia";
import { type ReactNode, useState } from "react";
import { type LayoutChangeEvent, StyleSheet, View, type ViewStyle } from "react-native";

export interface GlassSurfaceProps {
  /** 入っている状態。ほぼ不透明の白い面になる（iOS のコントロールセンターの「オン」） */
  selected?: boolean;
  /** 角の丸み。省くと、短い辺の半分（完全な丸・カプセル） */
  radius?: number;
  style?: ViewStyle;
  children?: ReactNode;
}

/** 切れている状態の面：青みのある灰色の半透明。上がやや明るい */
const OFF_FILL = ["rgba(128,136,150,0.46)", "rgba(92,100,114,0.52)"];
/** 縁の光：上から光が当たって、上の縁が明るく、下の縁にも、うっすら反射が残る */
const RIM = ["rgba(255,255,255,0.62)", "rgba(255,255,255,0.10)", "rgba(255,255,255,0.10)", "rgba(255,255,255,0.34)"];
const RIM_STOPS = [0, 0.3, 0.7, 1];
const ON_FILL = ["rgba(252,252,252,0.98)", "rgba(244,246,250,0.98)"];

/**
 * iOS 26 のコントロールセンターのような、Liquid Glass の面。fukami の部品（docs/ui.md）。
 * 切れているときは、青みのある灰色の半透明に、上が明るい細い縁の光。入っているときは、ほぼ不透明の白い面。
 * Skia で、面と縁を描き、中身を上に重ねる。背景のぼかしは入れない（描くのは、色と縁だけ）。
 */
export function GlassSurface({ selected, radius, style, children }: GlassSurfaceProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const onLayout = (e: LayoutChangeEvent) => setSize(e.nativeEvent.layout);
  const { width, height } = size;
  const r = radius ?? Math.min(width, height) / 2;
  const fill = selected ? ON_FILL : OFF_FILL;
  return (
    <View onLayout={onLayout} style={style}>
      {width > 0 && height > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <RoundedRect x={0} y={0} width={width} height={height} r={r}>
            <LinearGradient start={vec(0, 0)} end={vec(0, height)} colors={fill} />
          </RoundedRect>
          {selected ? null : (
            <RoundedRect x={0.75} y={0.75} width={width - 1.5} height={height - 1.5} r={Math.max(0, r - 0.75)} style="stroke" strokeWidth={1.5}>
              <LinearGradient start={vec(0, 0)} end={vec(0, height)} colors={RIM} positions={RIM_STOPS} />
            </RoundedRect>
          )}
        </Canvas>
      ) : null}
      {children}
    </View>
  );
}
