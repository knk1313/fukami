import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Image, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { springConfig } from "../features/motion";
import { deliverNotice } from "../features/notice";
import { useStageTheme } from "../theme/stage";
import { Text } from "./Text";

export type ToastTone = "success" | "info" | "danger";

export interface ToastMessage {
  tone: ToastTone;
  title: string;
  /** 補足。1行で足りないときだけ付ける */
  detail?: string;
}

/** 成功と案内は短く、誤りは読み切れるように長く出す（ミリ秒） */
const DURATION: Record<ToastTone, number> = { success: 2500, info: 5000, danger: 6000 };
const LEAVE_MS = 220;

/**
 * お知らせを出す。端末の通知で出せるときは通知で出し、出せないとき（許可がないなど）だけ、画面の上のトーストで出す（docs/ui.md）。
 * トーストは一定時間で消え、新しいものは前のものと置き換える
 */
export function useToast() {
  const [toast, setToast] = useState<(ToastMessage & { key: number }) | null>(null);
  const counter = useRef(0);
  const show = useCallback((message: ToastMessage) => {
    counter.current += 1;
    const key = counter.current;
    deliverNotice(message).then((notified) => {
      // 通知で出せなかったときだけ、画面に出す。待っている間に次のお知らせが来たら、古いものは出さない
      if (!notified && key === counter.current) setToast({ ...message, key });
    });
  }, []);
  // 消すときは、通知の許可を待っている途中のお知らせも取り消す
  const hide = useCallback(() => {
    counter.current += 1;
    setToast(null);
  }, []);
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
  // 0 = 画面の上の外、1 = 出ている位置。iPhone の通知のように、上からバネで降りてきて、上へ戻る
  const [enter] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(enter, { toValue: 1, ...springConfig }).start();
    const timer = setTimeout(() => {
      Animated.timing(enter, { toValue: 0, duration: LEAVE_MS, useNativeDriver: true }).start(onHide);
    }, DURATION[toast.tone]);
    return () => clearTimeout(timer);
  }, [toast.tone, onHide, enter]);

  const accent = theme.colors[`${toast.tone}-solid`];
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[
        styles.wrap,
        {
          top: insets.top + theme.spacing.xs,
          paddingHorizontal: theme.spacing.m,
          opacity: enter.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }),
          transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [-90, 0] }) }, { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
        },
      ]}
    >
      <View
        accessibilityRole="alert"
        style={{
          // 横の画面で、端から端まで伸びないようにする
          width: "100%",
          maxWidth: 480,
          alignSelf: "center",
          flexDirection: "row",
          alignItems: "flex-start",
          gap: 12,
          padding: 14,
          // iPhone の通知バナーの形：大きな角丸、暗い半透明の面、細い縁、やわらかい影
          borderRadius: 26,
          backgroundColor: theme.float.background,
          borderWidth: 0.5,
          borderColor: theme.float.border,
          shadowColor: theme.float.shadow,
          shadowOpacity: 0.3,
          shadowRadius: 20,
          shadowOffset: { width: 0, height: 10 },
        }}
      >
        {/* アプリのアイコン。色の印は、アイコンの右下の小さな点に移す */}
        <View>
          <Image source={require("../../assets/icon.png")} style={{ width: 38, height: 38, borderRadius: 9 }} />
          <View
            style={{
              position: "absolute",
              right: -3,
              bottom: -3,
              width: 14,
              height: 14,
              borderRadius: 7,
              backgroundColor: accent,
              borderWidth: 2,
              borderColor: theme.float.solid,
            }}
          />
        </View>
        <View style={styles.fill}>
          <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: theme.fontWeight.semibold, color: theme.float.foreground }}>{toast.title}</Text>
          {toast.detail ? (
            <Text style={{ fontSize: 15, lineHeight: 20, color: theme.float.secondary }}>{toast.detail}</Text>
          ) : null}
        </View>
        <Text style={{ fontSize: 13, lineHeight: 20, color: theme.float.tertiary }}>now</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  wrap: { position: "absolute", left: 0, right: 0, zIndex: 10 },
});
