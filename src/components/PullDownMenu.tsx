import { Canvas, Path } from "@shopify/react-native-skia";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, Modal, Pressable, StyleSheet, useWindowDimensions } from "react-native";

import { springConfig } from "../features/motion";
import { useStageTheme } from "../theme/stage";
import { Text } from "./Text";
import { GlassSurface } from "./GlassSurface";

/** プルダウンの選択肢 */
export interface Choice {
  id: string;
  label: string;
  /** 読み上げで、名前のあとに伝える説明 */
  description?: string;
}

export interface PullDownMenuProps {
  choices: readonly Choice[];
  /** 選んでいる id。どれにも当たらないとき（自分で作った値など）は、fallbackLabel を出す */
  value: string;
  onChange: (id: string) => void;
  fallbackLabel: string;
  accessibilityLabel: string;
  /** ボタンの見た目を差し替える（アイコンだけのボタンなど）。省くと、名前と山形のボタン */
  trigger?: ReactNode;
  /** ボタンの外に広げる、押せる範囲 */
  hitSlop?: number;
  /** 長押し。開発用の確認などに使う */
  onLongPress?: () => void;
}

/** ボタンの幅は固定。名前の長さで幅が変わると、切り替えのたびに、ボタンが伸び縮みして見えるため。入りきらない名前は、末尾を省く */
const BUTTON_WIDTH = 150;
/** 名前の枠の幅も固定する（ボタンの幅 − 左右の余白 − 山形 − すきま）。枠の幅が変わらなければ、切り替えの動きが加わっても、途中で「Leica…」と省かれない */
const LABEL_WIDTH = BUTTON_WIDTH - 14 * 2 - 12 - 6;
const MENU_WIDTH = 220;
const ROW_HEIGHT = 44;

/**
 * iPhone のプルダウンメニュー（UIMenu）のように、触ると、ボタンの下に、選択肢の面がバネで開く。
 * 選んでいるものには、チェックが付く。面の外を触ると閉じる。撮る画面と仕上げる画面の写りの選択、撮る画面の構図の線の選択に使う、fukami の部品（docs/ui.md）
 */
export function PullDownMenu({ choices, value, onChange, fallbackLabel, accessibilityLabel, trigger, hitSlop = 4, onLongPress }: PullDownMenuProps) {
  const theme = useStageTheme();
  const { width: windowWidth } = useWindowDimensions();
  const anchor = useRef<ComponentRef<typeof Pressable>>(null);
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const [progress] = useState(() => new Animated.Value(0));
  const current = choices.find((c) => c.id === value);
  const [pressScale] = useState(() => new Animated.Value(1));
  const closing = useRef(false);
  const press = (to: number) => Animated.spring(pressScale, { toValue: to, ...springConfig }).start();

  useEffect(() => () => progress.stopAnimation(), [progress]);

  function show() {
    closing.current = false;
    anchor.current?.measureInWindow((x, y, width, height) => {
      setRect({ x, y, width, height });
      setOpen(true);
      progress.setValue(0);
      Animated.spring(progress, { toValue: 1, ...springConfig }).start();
    });
  }
  function hide(then?: () => void) {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(progress, { toValue: 0, duration: 140, useNativeDriver: true }).start(({ finished }) => {
      closing.current = false;
      if (!finished) return;
      setOpen(false);
      then?.();
    });
  }

  // ボタンの真ん中に合わせ、画面の端からはみ出さないようにする
  const left = Math.min(Math.max(theme.spacing.m, rect.x + rect.width / 2 - MENU_WIDTH / 2), windowWidth - MENU_WIDTH - theme.spacing.m);
  const originX = rect.x + rect.width / 2 - left - MENU_WIDTH / 2;

  return (
    <>
      <Pressable
        ref={anchor}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ text: current?.label ?? fallbackLabel }}
        onPress={show}
        onLongPress={onLongPress}
        // 差し替えたボタンは、丸いボタン（GlassButton）と同じく、押している間は少し縮み、離すとバネで戻る
        onPressIn={trigger ? () => press(0.88) : undefined}
        onPressOut={trigger ? () => press(1) : undefined}
        hitSlop={hitSlop}
      >
        {trigger ? <Animated.View style={{ transform: [{ scale: pressScale }] }}>{trigger}</Animated.View> : (
          <GlassSurface style={{ width: BUTTON_WIDTH, height: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 14 }}>
            <Text variant="small" numberOfLines={1} style={{ width: LABEL_WIDTH, textAlign: "center", fontWeight: theme.fontWeight.medium, color: theme.glass.foreground }}>
              {current?.label ?? fallbackLabel}
            </Text>
            <Canvas style={{ width: 12, height: 12 }} pointerEvents="none">
              <Path path="M2 4.5l4 4 4-4" style="stroke" strokeWidth={1.8} strokeCap="round" strokeJoin="round" color={theme.glass.foreground} />
            </Canvas>
          </GlassSurface>
        )}
      </Pressable>

      <Modal visible={open} transparent animationType="none" onRequestClose={() => hide()} statusBarTranslucent>
        <Pressable accessibilityLabel="メニューを閉じる" style={StyleSheet.absoluteFill} onPress={() => hide()} />
        <Animated.View
          accessibilityRole="menu"
          style={{
            position: "absolute",
            left,
            top: rect.y + rect.height + 8,
            width: MENU_WIDTH,
            borderRadius: 18,
            overflow: "hidden",
            backgroundColor: theme.float.background,
            borderWidth: 0.5,
            borderColor: theme.float.border,
            shadowColor: theme.float.shadow,
            shadowOpacity: 0.35,
            shadowRadius: 24,
            shadowOffset: { width: 0, height: 12 },
            opacity: progress,
            // ボタンの方向から、広がるように出る
            transform: [
              { translateX: originX },
              { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) },
              { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) },
              { translateX: -originX },
            ],
          }}
        >
          {choices.map((choice, i) => {
            const selected = choice.id === value;
            return (
              <Pressable
                key={choice.id}
                accessibilityRole="menuitem"
                accessibilityLabel={choice.label}
                accessibilityHint={choice.description}
                accessibilityState={{ selected }}
                onPress={() => hide(() => onChange(choice.id))}
                style={({ pressed }) => ({
                  height: ROW_HEIGHT,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 16,
                  backgroundColor: pressed ? theme.float.pressed : "transparent",
                  borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: theme.float.divider,
                })}
              >
                <Text style={{ fontSize: 17, color: theme.float.foreground }}>{choice.label}</Text>
                {selected ? (
                  <Canvas style={{ width: 18, height: 18 }} pointerEvents="none">
                    <Path path="M3 9.5l4 4L15 4.5" style="stroke" strokeWidth={2} strokeCap="round" strokeJoin="round" color={theme.float.foreground} />
                  </Canvas>
                ) : null}
              </Pressable>
            );
          })}
        </Animated.View>
      </Modal>
    </>
  );
}
