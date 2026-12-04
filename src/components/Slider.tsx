import { Text } from "@knk1313/mobile-foundation";
import { useRef, useState } from "react";
import {
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  View,
} from "react-native";

import { useStageTheme } from "../theme/stage";
import { filledSpan, fractionOf, snapValue, valueFromPosition } from "./sliderMath";

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** 値の単位（%、° など）。値の表示と読み上げの両方に付ける */
  unit?: string;
  /** 数値の見せ方。省くと、刻みの桁に合わせた小数で出す */
  format?: (value: number) => string;
  /** 済んだ量を塗り始める値。−1〜1の調整では0を渡し、0から左右に塗る */
  origin?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/**
 * 動かしながら写りを見て決める値のスライダー。plain-ui の Slider（docs/components/slider.md）を React Native に直したもの。
 * つまみの見た目は20pxの円、押せる範囲は高さ44px。今の値は溝の右に単位を付けて出す。
 * 縦に並べて縦にスクロールする面に置くので、横に動かしたときだけ値を変え、縦の動きはスクロールに渡す。
 * 触って離しただけのときは、触った所の値にする。
 */
export function Slider({ label, value, min, max, step, unit = "", format, origin, disabled, onChange }: SliderProps) {
  const theme = useStageTheme();
  const [width, setWidth] = useState(0);
  const range = { min, max, step };
  const thumb = theme.iconSize.md;
  const inset = thumb / 2;
  const trackWidth = Math.max(0, width - thumb);
  const [from, to] = filledSpan(value, range, origin);
  const shown = `${format ? format(value) : value.toFixed(decimals(step))}${unit}`;

  // 横に動かしている間だけ true。最後に知らせた値は、親が描き直す前に同じ値を何度も知らせないために持つ
  const dragging = useRef(false);
  const lastEmitted = useRef(value);
  const start = useRef({ x: 0, y: 0 });

  // 刻みに丸めた値が変わったときだけ知らせる。指を動かすたびに写真を描き直さないため
  function emit(next: number) {
    if (next === lastEmitted.current) return;
    lastEmitted.current = next;
    onChange(next);
  }

  function moveTo(e: GestureResponderEvent) {
    emit(valueFromPosition(e.nativeEvent.locationX - inset, trackWidth, range));
  }

  // 触り始めた所から、指がどれだけ動いたか
  function moved(e: GestureResponderEvent) {
    return { dx: e.nativeEvent.pageX - start.current.x, dy: e.nativeEvent.pageY - start.current.y };
  }

  function onGrant(e: GestureResponderEvent) {
    dragging.current = false;
    lastEmitted.current = value;
    start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
  }

  function onMove(e: GestureResponderEvent) {
    const { dx, dy } = moved(e);
    if (!dragging.current && Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy)) dragging.current = true;
    if (dragging.current) moveTo(e);
  }

  function onRelease(e: GestureResponderEvent) {
    const { dx, dy } = moved(e);
    if (!dragging.current && Math.abs(dx) <= SLOP && Math.abs(dy) <= SLOP) moveTo(e);
    dragging.current = false;
  }

  function onAction(e: AccessibilityActionEvent) {
    const delta = e.nativeEvent.actionName === "increment" ? step : e.nativeEvent.actionName === "decrement" ? -step : 0;
    if (delta !== 0) emit(snapValue(value + delta, range));
  }

  return (
    <View style={{ gap: 0, opacity: disabled ? 0.5 : 1 }}>
      {/* 名前を左、今の値を右に出し、溝はその下の全幅に置く（iOS の設定の並べ方） */}
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: theme.spacing.m }}>
        <Text variant="body" importantForAccessibility="no" accessibilityElementsHidden style={{ flexShrink: 1 }}>
          {label}
        </Text>
        <Text
          variant="small"
          tone="muted"
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={{ flexShrink: 0, textAlign: "right", fontVariant: ["tabular-nums"] }}
        >
          {shown}
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          // 状態は aria-* で渡す（react-native-web は accessibilityState を読まないため。iOS と Android でも同じに働く）
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={shown}
          aria-disabled={Boolean(disabled)}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={onAction}
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => !disabled}
          // 横に動かし始めてからは、まわりのスクロールに指を渡さない。それまでは渡す
          onResponderTerminationRequest={() => !dragging.current}
          onResponderGrant={onGrant}
          onResponderMove={onMove}
          onResponderRelease={onRelease}
          onResponderTerminate={() => {
            dragging.current = false;
          }}
          style={{ flex: 1, height: theme.hitSize, justifyContent: "center" }}
        >
          {/* 幅を測るまでは隠す。パネルを切り替えた直後に、つまみが左端（値0）に一瞬出るのを防ぐ */}
          <View pointerEvents="none" style={{ marginHorizontal: inset, height: theme.spacing.s, opacity: width > 0 ? 1 : 0 }}>
            <View style={{ flex: 1, borderRadius: theme.radius.full, backgroundColor: theme.colors["muted-foreground"], opacity: 0.3 }} />
            <View
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: from * trackWidth,
                width: (to - from) * trackWidth,
                borderRadius: theme.radius.full,
                backgroundColor: theme.stage.selected,
              }}
            />
          </View>
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: (theme.hitSize - thumb) / 2,
              opacity: width > 0 ? 1 : 0,
              left: fractionOf(value, range) * trackWidth,
              width: thumb,
              height: thumb,
              borderRadius: theme.radius.full,
              backgroundColor: theme.stage.selected,
              borderWidth: 2,
              borderColor: theme.stage.sheet,
            }}
          />
        </View>
      </View>
    </View>
  );
}

/** 触っただけか、動かしたかを分ける指の動きの幅（px） */
const SLOP = 8;

function decimals(step: number): number {
  const text = String(step);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}
