import { type ReactNode, useEffect, useState } from "react";
import { Animated, Easing, type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";

export interface RevealProps {
  /** true でバネで現れ、false で弾まずに素早く縮んで消える（docs/ui.md） */
  visible: boolean;
  /** 消えている間も外さず残すか（状態を持ち続けたい部品用）。既定は false（消え終わったら外す） */
  keepMounted?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/**
 * メニューの列やボタンの出し入れに動きを付ける。
 * 現れるときは少し縮んだ所からバネで落ち着き、消えるときは弾まずに速く縮んで薄くなる（すべてネイティブ駆動）
 */
export function Reveal({ visible, keepMounted = false, style, children }: RevealProps) {
  const [t] = useState(() => new Animated.Value(visible ? 1 : 0));
  const [mounted, setMounted] = useState(visible);

  if (visible && !mounted) {
    setMounted(true);
  }

  useEffect(() => {
    if (visible) {
      // 短い余韻で素早く 1.0 に落ち着かせ、CoreAnimation の半端な拡大合成が長引いてガビつくのを防ぐ
      const anim = Animated.spring(t, {
        toValue: 1,
        useNativeDriver: true,
        damping: 20,
        stiffness: 320,
        mass: 0.7,
        restDisplacementThreshold: 0.01,
        restSpeedThreshold: 0.01,
      });
      anim.start();
      return () => anim.stop();
    }
    const anim = Animated.timing(t, { toValue: 0, duration: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start(({ finished }) => {
      if (finished && !keepMounted) setMounted(false);
    });
    return () => anim.stop();
  }, [visible, keepMounted, t]);

  if (!mounted && !keepMounted) return null;

  return (
    <Animated.View
      pointerEvents={visible ? "box-none" : "none"}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      style={[
        style,
        {
          opacity: t.interpolate({ inputRange: [0, 0.45], outputRange: [0, 1], extrapolate: "clamp" }),
          transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

export interface SwapButtonProps {
  /** false で primary（開くボタン）、true で secondary（閉じるボタン）を同じ場所で回しながら入れ替える */
  active: boolean;
  size: number;
  primary: ReactNode;
  secondary: ReactNode;
}

/**
 * 同じ位置で「開く」ボタンと「閉じる（×）」ボタンを、少し回しながら滑らかに入れ替える。
 * 開くときはバネで、閉じるときは弾まずに速く戻る
 */
export function SwapButton({ active, size, primary, secondary }: SwapButtonProps) {
  const [t] = useState(() => new Animated.Value(active ? 1 : 0));

  useEffect(() => {
    const anim = active
      ? Animated.spring(t, {
          toValue: 1,
          useNativeDriver: true,
          damping: 18,
          stiffness: 320,
          mass: 0.7,
          restDisplacementThreshold: 0.01,
          restSpeedThreshold: 0.01,
        })
      : Animated.timing(t, { toValue: 0, duration: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [active, t]);

  return (
    <View style={{ width: size, height: size }}>
      <Animated.View
        pointerEvents={active ? "none" : "auto"}
        accessibilityElementsHidden={active}
        importantForAccessibility={active ? "no-hide-descendants" : "auto"}
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: t.interpolate({ inputRange: [0, 0.55], outputRange: [1, 0], extrapolate: "clamp" }),
            transform: [
              { scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }) },
              { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "45deg"] }) },
            ],
          },
        ]}
      >
        {primary}
      </Animated.View>
      <Animated.View
        pointerEvents={active ? "auto" : "none"}
        accessibilityElementsHidden={!active}
        importantForAccessibility={active ? "auto" : "no-hide-descendants"}
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: t.interpolate({ inputRange: [0.35, 1], outputRange: [0, 1], extrapolate: "clamp" }),
            transform: [
              { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
              { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ["-45deg", "0deg"] }) },
            ],
          },
        ]}
      >
        {secondary}
      </Animated.View>
    </View>
  );
}
