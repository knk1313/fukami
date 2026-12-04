import { useEffect, useState } from "react";

/**
 * value が変わってから、ms ミリ秒の間、変わらなかったときに、その値を返す（それまでは前の落ち着いた値）。
 * 値が落ち着いたかは、返した値が今の value と同じか（===）で分かる。
 * 動かしている間は軽い処理にして、止まったら本来の処理に切り替えるために使う。
 */
export function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
