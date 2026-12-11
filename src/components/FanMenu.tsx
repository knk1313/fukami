import { useEffect, useRef, useState } from "react";
import { Animated, View } from "react-native";

import { fanOffsets } from "../features/fanLayout";
import { useStageTheme } from "../theme/stage";
import { ControlButton } from "./ControlButton";
import type { IconName } from "./Icon";

export interface FanOption<T extends string> {
  value: T;
  /** 読み上げの名前（日本語） */
  accessibilityLabel: string;
  icon: IconName;
}

export interface FanMenuProps<T extends string> {
  options: readonly FanOption<T>[];
  value: T;
  /** 開いているか。開け閉めは親が持ち、親が外を触ったら閉じる */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (value: T) => void;
  /** 選んだものが「入っている」ときに、ボタンを白く塗る（構図の線が「なし」でないときなど） */
  active?: boolean;
  /** 読み上げの名前（日本語） */
  accessibilityLabel: string;
  disabled?: boolean;
}

/**
 * 押すと、選択肢の丸いボタンが右上へ扇形に開くボタン（docs/ui.md）。
 * 開くときは、ボタンの位置から1つずつ少し弾んで広がり、閉じるときは逆の順に、弾まずにボタンへ戻る
 */
export function FanMenu<T extends string>({ options, value, open, onOpenChange, onChange, active, accessibilityLabel, disabled }: FanMenuProps<T>) {
  const theme = useStageTheme();
  const diameter = theme.control.sm;
  const offsets = fanOffsets(options.length, diameter, theme.control.fanGap, theme.control.fanMinRadius);
  const [progress] = useState(() => options.map(() => new Animated.Value(0)));
  const animation = useRef<Animated.CompositeAnimation | null>(null);
  const current = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    animation.current?.stop();
    if (open) {
      animation.current = Animated.stagger(
        24,
        progress.map((p) =>
          Animated.spring(p, {
            toValue: 1,
            useNativeDriver: true,
            damping: 16,
            stiffness: 280,
            mass: 0.75,
            restDisplacementThreshold: 0.01,
            restSpeedThreshold: 0.01,
          }),
        ),
      );
      animation.current.start();
    } else {
      animation.current = Animated.stagger(
        16,
        [...progress].reverse().map((p) => Animated.timing(p, { toValue: 0, duration: 180, useNativeDriver: true })),
      );
      animation.current.start();
    }
    return () => animation.current?.stop();
  }, [open, progress]);

  return (
    <View style={{ width: diameter, height: diameter }}>
      {/* 選択肢は閉じている間も残し、ボタンの裏で透明にしておく。閉じる動きの最後まで見せるため */}
      {options.map((o, i) => {
            const p = progress[i];
            return (
              <Animated.View
                key={o.value}
                pointerEvents={open ? "auto" : "none"}
                accessibilityElementsHidden={!open}
                importantForAccessibility={open ? "auto" : "no-hide-descendants"}
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  opacity: p.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: "clamp" }),
                  transform: [
                    { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [0, offsets[i].dx] }) },
                    { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [0, offsets[i].dy] }) },
                    { scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
                  ],
                }}
              >
                <ControlButton
                  accessibilityLabel={o.accessibilityLabel}
                  icon={o.icon}
                  selected={o.value === value}
                  onPress={() => {
                    onChange(o.value);
                    onOpenChange(false);
                  }}
                />
              </Animated.View>
            );
          })}
      <ControlButton
        accessibilityLabel={`${accessibilityLabel}：${current.accessibilityLabel}`}
        icon={current.icon}
        selected={active}
        disabled={disabled}
        onPress={() => onOpenChange(!open)}
      />
    </View>
  );
}
