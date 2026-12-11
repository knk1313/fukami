import { requireNativeView } from "expo";
import type { ComponentType, Ref } from "react";
import { Platform } from "react-native";

import type { DepthCameraViewProps, DepthCameraViewRef } from "./FukamiDepth.types";

type NativeProps = DepthCameraViewProps & { ref?: Ref<DepthCameraViewRef> };

let NativeView: ComponentType<NativeProps> | null = null;

/**
 * 深度つきで撮るカメラ。今は iOS だけにある（Android には画面の部品を作っていない）。
 * 撮るときは ref の takePictureAsync を呼ぶ。
 */
export default function DepthCameraView(props: NativeProps) {
  if (Platform.OS !== "ios") {
    throw new Error("DepthCameraView is only available on iOS");
  }
  // Android で読み込んだだけで失敗しないように、使うときに初めて取りに行く
  NativeView ??= requireNativeView<NativeProps>("FukamiDepth");
  return <NativeView {...props} />;
}
