import { useEffect, useRef, useState } from "react";

/**
 * value が続けて変わるとき、interval ミリ秒に1回までしか新しい値を返さない。最後の値は必ず返す。
 * スライダーを動かしている間に、重い計算（LUTを作り直すこと）を値の刻みごとに走らせないために使う。
 */
export function useThrottled<T>(value: T, interval: number): T {
  const [shown, setShown] = useState(value);
  const lastAt = useRef(0);

  useEffect(() => {
    const wait = lastAt.current + interval - Date.now();
    const timer = setTimeout(
      () => {
        lastAt.current = Date.now();
        setShown(value);
      },
      Math.max(0, wait),
    );
    return () => clearTimeout(timer);
  }, [value, interval]);

  return shown;
}
