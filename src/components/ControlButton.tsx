import { ImageFormat, PaintStyle, Skia, TileMode } from "@shopify/react-native-skia";
import { useMemo, useState } from "react";
import { ActivityIndicator, Animated, Image, PixelRatio, Pressable, Text, View } from "react-native";

import { springConfig } from "../features/motion";
import { useStageTheme } from "../theme/stage";
import { Icon, type IconName } from "./Icon";
import { Upright } from "./Upright";

export interface ControlButtonProps {
  /** 読み上げの名前（日本語） */
  accessibilityLabel: string;
  /** ボタンの中に出す、短い英語か記号（「4:3」「1×」「Off」）。icon と thumbnailUri がないときに使う */
  label?: string;
  icon?: IconName;
  /** 写真のサムネイル（「写真から選ぶ」）。あれば、丸いボタンいっぱいに写真を出す */
  thumbnailUri?: string | null;
  /** 列に並べる44px（sm）か、シャッターの左右に置く56px（md） */
  size?: "sm" | "md";
  /** 選べるボタンのとき、選んでいるか。指定すると、選んでいる間は白く塗る */
  selected?: boolean;
  /** フィルターの札のとき、外側の輪の色。並べた色で輪を一周塗る */
  ring?: readonly string[];
  disabled?: boolean;
  /** 処理中。中身の代わりに回る印を出し、押しても何もしない */
  pending?: boolean;
  onPress?: () => void;
}

const RING = 2;

const ringCache = new Map<string, string>();

/** フィルター札の外側の輪を CPU ラスタライザで画面の実画素（1:1）に滑らかに描いてキャッシュする */
function renderRingUri(ring: readonly string[], diameter: number, scale: number): string | null {
  const px = Math.max(1, Math.round(diameter * scale));
  const key = `${ring.join(",")}|${px}`;
  const cached = ringCache.get(key);
  if (cached) return cached;

  const surface = Skia.Surface.Make(px, px);
  if (!surface) return null;
  const paint = Skia.Paint();
  const colors = [...ring, ring[0]].map((c) => Skia.Color(c));
  const shader = Skia.Shader.MakeSweepGradient(diameter / 2, diameter / 2, colors, null, TileMode.Clamp);
  let snapshot: ReturnType<typeof surface.makeImageSnapshot> | null = null;
  try {
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color("transparent"));
    canvas.scale(px / diameter, px / diameter);
    paint.setAntiAlias(true);
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(RING);
    paint.setShader(shader);
    canvas.drawCircle(diameter / 2, diameter / 2, diameter / 2 - RING / 2, paint);
    surface.flush();
    snapshot = surface.makeImageSnapshot();
    const uri = `data:image/png;base64,${snapshot.encodeToBase64(ImageFormat.PNG, 100)}`;
    ringCache.set(key, uri);
    return uri;
  } finally {
    snapshot?.dispose();
    shader.dispose();
    paint.dispose();
    surface.dispose();
  }
}

/**
 * 丸い操作ボタン。撮る画面と仕上げる画面の、押せるものはすべてこれにする（docs/ui.md）。
 * 選んでいないときは黒に近い面、選んでいるときは白い面に暗い文字・線。押している間は少し縮み、離すとバネで戻る
 */
export function ControlButton({ accessibilityLabel, label, icon, thumbnailUri, size = "sm", selected, ring, disabled, pending, onPress }: ControlButtonProps) {
  const theme = useStageTheme();
  const diameter = size === "md" ? theme.control.md : theme.control.sm;
  const [scale] = useState(() => new Animated.Value(1));
  const press = (to: number) => Animated.spring(scale, { toValue: to, ...springConfig }).start();
  const inactive = Boolean(disabled || pending);
  const on = Boolean(selected);
  const ink = on ? theme.control.onSelected : theme.control.foreground;
  const inner = ring ? diameter - RING * 2 : diameter;
  const pixelScale = Math.max(2, PixelRatio.get());
  const ringUri = useMemo(() => (ring ? renderRingUri(ring, diameter, pixelScale) : null), [ring, diameter, pixelScale]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      aria-selected={selected}
      aria-disabled={inactive}
      aria-busy={Boolean(pending)}
      disabled={inactive}
      onPress={onPress}
      onPressIn={() => press(0.92)}
      onPressOut={() => press(1)}
      // 押せる範囲は44px より狭くしない
      hitSlop={Math.max(0, (theme.hitSize - diameter) / 2)}
    >
      <Animated.View style={{ width: diameter, height: diameter, opacity: disabled && !pending ? 0.35 : 1, transform: [{ scale }] }}>
        {ringUri ? (
          <Image source={{ uri: ringUri, width: diameter, height: diameter, scale: pixelScale }} style={{ position: "absolute", width: diameter, height: diameter }} fadeDuration={0} pointerEvents="none" />
        ) : null}
        <View
          style={{
            position: "absolute",
            top: (diameter - inner) / 2,
            left: (diameter - inner) / 2,
            width: inner,
            height: inner,
            borderRadius: theme.radius.full,
            backgroundColor: on ? theme.control.selected : theme.control.surface,
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          {pending ? (
            <ActivityIndicator color={ink} />
          ) : thumbnailUri ? (
            <Image source={{ uri: thumbnailUri }} accessibilityIgnoresInvertColors style={{ width: "100%", height: "100%" }} resizeMode="cover" />
          ) : icon ? (
            <Upright>
              <Icon name={icon} color={ink} />
            </Upright>
          ) : (
            <Upright>
              <Text
                numberOfLines={1}
                style={{ color: ink, fontSize: theme.control.labelSize, fontWeight: theme.fontWeight.semibold, fontVariant: ["tabular-nums"] }}
              >
                {label}
              </Text>
            </Upright>
          )}
        </View>
      </Animated.View>
    </Pressable>
  );
}
