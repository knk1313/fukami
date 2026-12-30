import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Animated } from "react-native";

import { iconAngle } from "../features/captureAspect";
import { springConfig } from "../features/motion";

const TiltContext = createContext<Animated.AnimatedInterpolation<string> | null>(null);

/** 画面が端末と一緒に回るまでの間は、アイコンを回さずに待つ（ミリ秒） */
const SETTLE_MS = 350;

/**
 * 画面の向きをロックしたまま端末を横に持ったとき、中の Upright を、読める向きに回す（docs/ui.md）。
 * 画面が端末と一緒に回るときは tilt が0に戻るので、何も回らない
 */
export function TiltProvider({ tilt, children }: { tilt: number; children: ReactNode }) {
  const [degrees] = useState(() => new Animated.Value(0));
  const [rotate] = useState(() => degrees.interpolate({ inputRange: [-360, 360], outputRange: ["-360deg", "360deg"] }));
  const shown = useRef(0);
  const target = iconAngle(tilt);
  useEffect(() => {
    if (target === shown.current) return;
    const timer = setTimeout(
      () => {
        shown.current = target;
        Animated.spring(degrees, { toValue: target, ...springConfig, damping: 20 }).start();
      },
      target === 0 ? 0 : SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [target, degrees]);
  return <TiltContext.Provider value={rotate}>{children}</TiltContext.Provider>;
}

/** 端末の向きに合わせて、その場で回る中身。TiltProvider の外では回らない */
export function Upright({ children }: { children: ReactNode }) {
  const rotate = useContext(TiltContext);
  if (!rotate) return children;
  return <Animated.View style={{ transform: [{ rotate }] }}>{children}</Animated.View>;
}
