import { Text } from "@knk1313/mobile-foundation";
import { Pressable } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface ValueChipProps {
  /** 値の名前（ISO、SS など）。小さく、薄く出す */
  label: string;
  /** 今の値。空なら名前だけを出す */
  value: string;
  /** 端末に任せている値なら true。値の後ろに「A」を付ける */
  auto: boolean;
  /** 調整を開いているなら true。toggle なら、入れているなら true */
  selected: boolean;
  /** 触るたびに入れたり切ったりする札（ゼブラなど）なら true。読み上げでスイッチとして伝える */
  toggle?: boolean;
  /** 読み上げで、名前の代わりに伝える言葉（ISO感度、シャッター速度 など） */
  accessibilityLabel: string;
  onPress: () => void;
}

/**
 * ファインダーの上に並べる、撮る前の値の札。触ると、その値だけの調整が開く（docs/capture.md）。
 * 見た目の高さは32px、押せる範囲は44px。開いている札は、選択肢の札と同じ面と文字の色で示す
 */
export function ValueChip({ label, value, auto, selected, toggle, accessibilityLabel, onPress }: ValueChipProps) {
  const theme = useStageTheme();
  const chipHeight = theme.spacing.ll;
  const slop = (theme.hitSize - chipHeight) / 2;
  const color = selected ? theme.stage.selectedForeground : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole={toggle ? "switch" : "button"}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={toggle ? undefined : { text: `${value}${auto ? "、自動" : ""}` }}
      accessibilityState={toggle ? { checked: selected } : undefined}
      aria-expanded={toggle ? undefined : selected}
      onPress={onPress}
      hitSlop={{ top: slop, bottom: slop }}
      style={{
        height: chipHeight,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.xs,
        paddingHorizontal: theme.spacing.m,
        borderRadius: theme.radius.full,
        backgroundColor: selected ? theme.stage.selected : theme.stage.capsule,
      }}
    >
      <Text variant="caption" style={{ color, opacity: 0.7 }}>
        {label}
      </Text>
      {value ? (
        <Text
          variant="small"
          numberOfLines={1}
          style={{ color, fontWeight: theme.fontWeight.medium, fontVariant: ["tabular-nums"] }}
        >
          {value}
        </Text>
      ) : null}
      {auto ? (
        <Text variant="caption" style={{ color, opacity: 0.7 }}>
          A
        </Text>
      ) : null}
    </Pressable>
  );
}
