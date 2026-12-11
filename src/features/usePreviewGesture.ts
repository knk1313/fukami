import { useEffect, useRef, useState } from "react";
import type { GestureResponderEvent } from "react-native";

import { clampZoom, noZoom, pinchZoom, type Zoom } from "./zoomMath";

/** 触って離しただけとみなす、指の動きの幅（px） */
const TAP_SLOP = 10;
/** 続けて2回触ったとみなす間隔（ミリ秒）。1回目の処理は、この間待ってから行う */
const DOUBLE_TAP_MS = 250;
/** ダブルタップで拡大する倍率 */
const DOUBLE_TAP_ZOOM = 2.5;

interface Options {
  width: number;
  height: number;
  /** 1回だけ触って離したとき。画面の左上からの位置。ダブルタップと分けるため、少し遅れて呼ぶ */
  onTap: (x: number, y: number) => void;
}

type Touch = { x: number; y: number };

function touchesOf(e: GestureResponderEvent): Touch[] {
  return e.nativeEvent.touches.map((t) => ({ x: t.locationX, y: t.locationY }));
}

function distance(a: Touch, b: Touch): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function middle(a: Touch, b: Touch): Touch {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * 写真のプレビューの、ピンチで拡大、1本指で動かす、触って離すと onTap の指の動き。
 * live は、指を動かしている間の拡大。committed は、描き直した画像の拡大。指を離したときに committed を live に合わせる
 */
export function usePreviewGesture({ width, height, onTap }: Options) {
  const [committed, setCommitted] = useState<Zoom>(noZoom);
  const [live, setLive] = useState<Zoom>(noZoom);
  const liveRef = useRef<Zoom>(noZoom);
  // 今の動きの始まり。指の数が変わるたびに取り直す
  const base = useRef<{ zoom: Zoom; touches: Touch[] }>({ zoom: noZoom, touches: [] });
  const moved = useRef(0);
  const multi = useRef(false);
  // 1回目の触りを待っている間の、時計と位置
  const pendingTap = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  // 250ms 後のタイマー発火時に、常に最新の onTap を呼ぶ
  const onTapRef = useRef(onTap);
  useEffect(() => {
    onTapRef.current = onTap;
  }, [onTap]);
  const clearPendingTap = () => {
    if (!pendingTap.current) return;
    clearTimeout(pendingTap.current.timer);
    pendingTap.current = null;
  };
  useEffect(() => clearPendingTap, []);

  function setBoth(z: Zoom) {
    liveRef.current = z;
    setLive(z);
    setCommitted(z);
  }

  function reset() {
    clearPendingTap();
    setBoth(noZoom);
  }

  /** ダブルタップ：拡大していれば元に戻し、していなければ、触った所を中心に拡大する */
  function toggleZoom(x: number, y: number) {
    if (liveRef.current.k > 1) {
      setBoth(noZoom);
      return;
    }
    const p = { x, y };
    setBoth(pinchZoom(noZoom, DOUBLE_TAP_ZOOM, p, p, width, height));
  }

  function rebase(touches: Touch[]) {
    base.current = { zoom: liveRef.current, touches };
  }

  const handlers = {
    onStartShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      moved.current = 0;
      multi.current = false;
      rebase(touchesOf(e));
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const touches = touchesOf(e);
      if (touches.length !== base.current.touches.length) {
        rebase(touches);
        if (touches.length > 1) multi.current = true;
        return;
      }
      const start = base.current;
      let next: Zoom | null = null;
      if (touches.length >= 2) {
        const [a, b] = touches;
        const [a0, b0] = start.touches;
        const ratio = distance(a, b) / Math.max(distance(a0, b0), 1);
        next = pinchZoom(start.zoom, ratio, middle(a0, b0), middle(a, b), width, height);
        moved.current = TAP_SLOP + 1;
      } else if (touches.length === 1) {
        const dx = touches[0].x - start.touches[0].x;
        const dy = touches[0].y - start.touches[0].y;
        moved.current = Math.max(moved.current, Math.hypot(dx, dy));
        // 拡大していないときは動かさない
        if (start.zoom.k > 1) next = clampZoom({ k: start.zoom.k, tx: start.zoom.tx + dx, ty: start.zoom.ty + dy }, width, height);
      }
      if (next) {
        liveRef.current = next;
        setLive(next);
      }
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      if (!multi.current && moved.current <= TAP_SLOP) {
        const x = e.nativeEvent.locationX;
        const y = e.nativeEvent.locationY;
        const pending = pendingTap.current;
        if (pending) {
          // 続けて2回目：ダブルタップ
          clearTimeout(pending.timer);
          pendingTap.current = null;
          toggleZoom(x, y);
          return;
        }
        const timer = setTimeout(() => {
          pendingTap.current = null;
          onTapRef.current(x, y);
        }, DOUBLE_TAP_MS);
        pendingTap.current = { timer, x, y };
        return;
      }
      // 離したときに、描き直す
      setCommitted(liveRef.current);
    },
    onResponderTerminate: () => setCommitted(liveRef.current),
  };

  return { committed, live, handlers, reset };
}
