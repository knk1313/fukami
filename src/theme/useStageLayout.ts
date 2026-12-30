import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { stageLayout } from "../features/stageLayout";
import { useFold } from "./FoldProvider";
import { useStageTheme } from "./stage";

/** 撮る画面と仕上げる画面で同じ値を使い、写真の位置と大きさをそろえる */
export function useStageLayout() {
  const theme = useStageTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const fold = useFold();
  const { inset } = theme.viewfinder;
  // いちばん下の操作（シャッターの列、スライダー）の高さ。下の余白は、ホームバーの分を下回らない
  const bottomHeight = theme.shutterSize + Math.max(theme.spacing.m, insets.bottom) * 2;
  const { landscape, slot, before, after } = stageLayout({
    width,
    height,
    insets,
    fold,
    metrics: {
      inset,
      statusHeight: theme.control.statusHeight,
      controlsHeight: theme.spacing.l + theme.control.rowHeight + theme.spacing.s + theme.control.rowHeight + bottomHeight,
      sideWidth: theme.control.sideWidth,
    },
  });
  return {
    landscape,
    /** 写真の枠の大きさと置き場所 */
    slot: { ...slot, alignSelf: "center", ...(landscape ? { marginLeft: before } : { marginTop: before }) } as const,
    bottomHeight,
    bottomInset: insets.bottom,
    /** 操作の列の、左右の余白 */
    sidePadding: landscape ? theme.spacing.s : theme.spacing.l,
    /** 画面全体。縦は上から、横は左から、写真の枠と操作を並べる */
    root: landscape
      ? ({
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          paddingTop: Math.max(insets.top, inset),
          paddingBottom: Math.max(insets.bottom, inset),
          paddingLeft: Math.max(insets.left, inset),
          paddingRight: Math.max(insets.right, inset),
        } as const)
      : ({ flex: 1, paddingTop: insets.top + theme.control.statusHeight, paddingLeft: insets.left, paddingRight: insets.right } as const),
    /** 右上の小さな文字 */
    status: {
      position: "absolute",
      top: landscape ? Math.max(insets.top, inset) : insets.top,
      right: (landscape ? Math.max(insets.right, inset) : insets.right) + (landscape ? theme.spacing.s : theme.spacing.l),
      height: theme.control.statusHeight,
      justifyContent: "center",
    } as const,
    /** 操作の列をまとめる面。横の画面では、写真の右で下に寄せる */
    controls: landscape
      ? ({ flex: 1, alignSelf: "stretch", marginLeft: after, justifyContent: "flex-end" } as const)
      : ({ flex: 1, marginTop: after } as const),
  };
}
