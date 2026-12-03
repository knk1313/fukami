import { Text } from "@knk1313/mobile-foundation";
import { Pressable, ScrollView } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface Choice {
  id: string;
  label: string;
  /** 読み上げで、名前のあとに伝える説明 */
  description?: string;
}

export interface ChoiceChipsProps {
  choices: readonly Choice[];
  /** 選んでいる id。どれも選んでいないときは null */
  value: string | null;
  onChange: (id: string) => void;
  accessibilityLabel: string;
}

/**
 * 写りのような、少ない選択肢から1つ選ぶ丸い札の並び。役目は plain-ui のラジオボタンで、
 * 写真の下の狭い所に収めるため、横に並べて流せる形にした fukami の部品（docs/ui.md）。
 * 見た目の高さは32px、押せる範囲は44px。選んでいる札は面と文字の色で示す。
 */
export function ChoiceChips({ choices, value, onChange, accessibilityLabel }: ChoiceChipsProps) {
  const theme = useStageTheme();
  const chipHeight = theme.spacing.ll;
  const slop = (theme.hitSize - chipHeight) / 2;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      contentContainerStyle={{ gap: theme.spacing.s, paddingVertical: slop }}
    >
      {choices.map((choice) => {
        const selected = choice.id === value;
        return (
          <Pressable
            key={choice.id}
            accessibilityRole="radio"
            aria-checked={selected}
            accessibilityLabel={choice.label}
            accessibilityHint={choice.description}
            onPress={() => onChange(choice.id)}
            hitSlop={{ top: slop, bottom: slop }}
            style={{
              height: chipHeight,
              justifyContent: "center",
              paddingHorizontal: theme.spacing.m,
              borderRadius: theme.radius.full,
              backgroundColor: selected ? theme.stage.selected : theme.colors.muted,
            }}
          >
            <Text
              variant="small"
              numberOfLines={1}
              style={{
                fontWeight: theme.fontWeight.medium,
                color: selected ? theme.stage.selectedForeground : theme.colors.foreground,
              }}
            >
              {choice.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
