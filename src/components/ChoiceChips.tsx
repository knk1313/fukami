import { Text } from "@knk1313/mobile-foundation";
import { useState } from "react";
import { Animated, Pressable, ScrollView } from "react-native";

import { springConfig } from "../features/motion";
import { GlassSurface } from "./GlassSurface";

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
  /** true なら、札を真ん中に寄せる */
  centered?: boolean;
}

/**
 * 写りのような、少ない選択肢から1つ選ぶ丸い札の並び。役目は plain-ui のラジオボタンで、
 * 写真の下の狭い所に収めるため、横に並べて流せる形にした fukami の部品（docs/ui.md）。
 * 見た目の高さは32px、押せる範囲は44px。選んでいる札は面と文字の色で示す。
 */
export function ChoiceChips({ choices, value, onChange, accessibilityLabel, centered }: ChoiceChipsProps) {
  const theme = useStageTheme();
  const chipHeight = theme.spacing.ll;
  const slop = (theme.hitSize - chipHeight) / 2;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      contentContainerStyle={{
        gap: theme.spacing.s,
        paddingVertical: slop,
        ...(centered ? { flexGrow: 1, justifyContent: "center" } : null),
      }}
    >
      {choices.map((choice) => (
        <Chip key={choice.id} choice={choice} selected={choice.id === value} onChange={onChange} chipHeight={chipHeight} slop={slop} />
      ))}
    </ScrollView>
  );
}

function Chip({ choice, selected, onChange, chipHeight, slop }: { choice: Choice; selected: boolean; onChange: (id: string) => void; chipHeight: number; slop: number }) {
  const theme = useStageTheme();
  // 押している間は少し縮み、離すとバネで戻る
  const [scale] = useState(() => new Animated.Value(1));
  const press = (to: number) => Animated.spring(scale, { toValue: to, ...springConfig }).start();
  return (
          <Pressable
            onPressIn={() => press(0.93)}
            onPressOut={() => press(1)}
            accessibilityRole="radio"
            aria-checked={selected}
            accessibilityLabel={choice.label}
            accessibilityHint={choice.description}
            onPress={() => onChange(choice.id)}
            hitSlop={{ top: slop, bottom: slop }}
          >
            <Animated.View style={{ transform: [{ scale }] }}>
              <GlassSurface selected={selected} style={{ height: chipHeight, justifyContent: "center", paddingHorizontal: theme.spacing.m }}>
                <Text
                  variant="small"
                  numberOfLines={1}
                  style={{ fontWeight: theme.fontWeight.medium, color: selected ? "#1c1c1e" : "#ffffff" }}
                >
                  {choice.label}
                </Text>
              </GlassSurface>
            </Animated.View>
          </Pressable>
  );
}
