import { Text } from "@knk1313/mobile-foundation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useStageTheme } from "../theme/stage";

export type ToastTone = "success" | "info" | "danger";

export interface ToastMessage {
  tone: ToastTone;
  title: string;
  /** 補足。1行で足りないときだけ付ける */
  detail?: string;
}

/** 成功と案内は短く、誤りは読み切れるように長く出す（ミリ秒） */
const DURATION: Record<ToastTone, number> = { success: 2500, info: 5000, danger: 6000 };
const FADE_MS = 200;

/** 画面の上に、一時的に出すお知らせ。出したら一定時間で消える。新しいものは前のものと置き換える */
export function useToast() {
  const [toast, setToast] = useState<(ToastMessage & { key: number }) | null>(null);
  const counter = useRef(0);
  const show = useCallback((message: ToastMessage) => {
    counter.current += 1;
    setToast({ ...message, key: counter.current });
  }, []);
  const hide = useCallback(() => setToast(null), []);
  return { toast, show, hide };
}

export interface ToastViewProps {
  toast: (ToastMessage & { key: number }) | null;
  onHide: () => void;
}

/** useToast の表示側。画面の一番上に重ねて置く。触っても下の操作を邪魔しない */
export function ToastView({ toast, onHide }: ToastViewProps) {
  // key を変えて、新しいお知らせのたびに、出し直す
  return toast ? <ToastCard key={toast.key} toast={toast} onHide={onHide} /> : null;
}

function ToastCard({ toast, onHide }: { toast: ToastMessage; onHide: () => void }) {
  const theme = useStageTheme();
  const insets = useSafeAreaInsets();
  const [opacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: FADE_MS, useNativeDriver: true }).start();
    const timer = setTimeout(onHide, DURATION[toast.tone]);
    return () => clearTimeout(timer);
  }, [toast.tone, onHide, opacity]);

  const accent = theme.colors[`${toast.tone}-solid`];
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.wrap, { top: insets.top + theme.spacing.s, paddingHorizontal: theme.spacing.m, opacity }]}
    >
      <View
        accessibilityRole="alert"
        style={{
          gap: theme.spacing.xs,
          paddingVertical: theme.spacing.s,
          paddingHorizontal: theme.spacing.m,
          borderRadius: theme.frameRadius - theme.spacing.s,
          borderLeftWidth: 4,
          borderLeftColor: accent,
          backgroundColor: theme.stage.sheet,
        }}
      >
        <Text variant="body">{toast.title}</Text>
        {toast.detail ? <Text variant="small">{toast.detail}</Text> : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, zIndex: 10 },
});
