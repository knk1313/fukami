import { useRef, useState } from "react";
import {
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  Text,
  View,
} from "react-native";

import { useStageTheme } from "../theme/stage";
import { decimalsOf, filledSpan, fractionOf, snapValue, valueFromPosition } from "./sliderMath";

export interface SliderProps {
  /** 溝の上に出す名前。短い英語（「Exposure」） */
  label: string;
  /** 読み上げの名前（日本語）。省くと label を使う */
  accessibilityLabel?: string;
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
  /** 横に動かし始めたら true、指を離したら false で呼ぶ。動かしている間だけ、描画を軽くするのに使う */
  onDragChange?: (dragging: boolean) => void;
}

/**
 * 動かしながら写りを見て決める値のスライダー。細い線と目盛りに、白い丸のつまみを置く（docs/ui.md）。
 * つまみの見た目は20pxの円、押せる範囲は高さ44px。名前と今の値は、溝の上の真ん中に出す。
 * 横に動かしたときだけ値を変え、縦の動きはまわりに渡す。
 * 触って離しただけのときは、触った所の値にする。
 */
export function Slider({ label, accessibilityLabel, value, min, max, step, unit = "", format, origin, disabled, onChange, onDragChange }: SliderProps) {
  const theme = useStageTheme();
  const [width, setWidth] = useState(0);
  const range = { min, max, step };
  const thumb = theme.iconSize.md;
  const inset = thumb / 2;
  const trackWidth = Math.max(0, width - thumb);
  const [from, to] = filledSpan(value, range, origin);
  const shown = `${format ? format(value) : value.toFixed(decimalsOf(step))}${unit}`;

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

  function setDragging(next: boolean) {
    if (dragging.current === next) return;
    dragging.current = next;
    onDragChange?.(next);
  }

  function onGrant(e: GestureResponderEvent) {
    setDragging(false);
    lastEmitted.current = value;
    start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
  }

  function onMove(e: GestureResponderEvent) {
    const { dx, dy } = moved(e);
    if (!dragging.current && Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy)) setDragging(true);
    if (dragging.current) moveTo(e);
  }

  function onRelease(e: GestureResponderEvent) {
    const { dx, dy } = moved(e);
    if (!dragging.current && Math.abs(dx) <= SLOP && Math.abs(dy) <= SLOP) moveTo(e);
    setDragging(false);
  }

  function onAction(e: AccessibilityActionEvent) {
    const delta = e.nativeEvent.actionName === "increment" ? step : e.nativeEvent.actionName === "decrement" ? -step : 0;
    if (delta !== 0) emit(snapValue(value + delta, range));
  }

  const ticks = Array.from({ length: TICKS + 1 }, (_, i) => i / TICKS);
  return (
    <View style={{ gap: theme.spacing.xs, opacity: disabled ? 0.35 : 1 }}>
      {/* 名前と今の値を、溝の上の真ん中に並べる */}
      <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "baseline", gap: theme.spacing.s }}>
        <Text
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={{ color: theme.control.muted, fontSize: theme.control.statusSize, fontWeight: theme.fontWeight.semibold }}
        >
          {label}
        </Text>
        <Text
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={{ color: theme.control.foreground, fontSize: theme.control.labelSize, fontWeight: theme.fontWeight.semibold, fontVariant: ["tabular-nums"] }}
        >
          {shown}
        </Text>
      </View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel ?? label}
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
        onResponderTerminate={() => setDragging(false)}
        style={{ height: theme.hitSize, justifyContent: "center" }}
      >
        {/* 幅を測るまでは隠す。項目を切り替えた直後に、つまみが左端（値0）に一瞬出るのを防ぐ */}
        <View pointerEvents="none" style={{ marginHorizontal: inset, height: TICK_HEIGHT, justifyContent: "center", opacity: width > 0 ? 1 : 0 }}>
          {/* 細い線と、10% ごとの目盛り。構図の線と同じ描き方 */}
          <View style={{ height: 1, backgroundColor: theme.control.track }} />
          {ticks.map((t) => (
            <View key={t} style={{ position: "absolute", top: 0, bottom: 0, left: t * trackWidth, width: 1, backgroundColor: theme.control.track }} />
          ))}
          <View
            style={{
              position: "absolute",
              top: (TICK_HEIGHT - 2) / 2,
              height: 2,
              left: from * trackWidth,
              width: (to - from) * trackWidth,
              backgroundColor: theme.control.selected,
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
            backgroundColor: theme.control.selected,
          }}
        />
      </View>
    </View>
  );
}

/** 目盛りの数と高さ（px） */
const TICKS = 10;
const TICK_HEIGHT = 9;

/** 触っただけか、動かしたかを分ける指の動きの幅（px） */
const SLOP = 8;
