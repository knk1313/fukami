import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import { Platform, type StyleProp, type ViewStyle } from "react-native";

/** 折り目の帯。ビューの左上から測る */
export interface FoldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FoldViewProps {
  style?: StyleProp<ViewStyle>;
  pointerEvents?: "none";
  /** 折り目の帯が現れた、動いた、消えた（fold がない）ときに届く */
  onFoldChange?: (event: { nativeEvent: { fold?: FoldRect } }) => void;
}

let NativeView: ComponentType<FoldViewProps> | null = null;

/** 折りたたみの iPhone の折り目を知らせる、見えないビュー。iOS だけにある */
export default function FoldView(props: FoldViewProps) {
  if (Platform.OS !== "ios") return null;
  NativeView ??= requireNativeView<FoldViewProps>("FukamiDepth", "FukamiFoldView");
  return <NativeView {...props} />;
}
