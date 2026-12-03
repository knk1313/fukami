import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { Asset, requestPermissionsAsync } from "expo-media-library";

import FukamiDepth, { type DepthMap, type LoadedPhoto } from "../../modules/fukami-depth";
import { parseDepthFloats } from "../render/depthFloat";

/**
 * 写真のライブラリから1枚選ぶ。選ばなかったときは null。
 * iOS では、深度が残るように、変換しない元の形式（HEICなど）で受け取る。
 */
export async function pickPhoto(): Promise<LoadedPhoto | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: "images",
    quality: 1,
    exif: false,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return FukamiDepth.loadPhotoAsync(result.assets[0].uri);
}

/** 写りを当てたJPEGを写真のライブラリに保存する。元の写真は書き換えない */
export async function saveJpegToLibrary(bytes: Uint8Array): Promise<void> {
  const permission = await requestPermissionsAsync(true);
  if (!permission.granted) {
    throw new Error("写真への保存が許可されていません。設定のアプリから許可してください");
  }
  const file = new File(Paths.cache, `fukami-${Date.now()}.jpg`);
  await file.write(bytes);
  try {
    await Asset.create(file.uri);
  } finally {
    file.delete();
  }
}

/** 深度を浮動小数のまま読む。行優先・左上からの視差（docs/depth.md） */
export async function readDepthFloatsAsync(depth: DepthMap): Promise<Float32Array> {
  const buffer = await new File(depth.floatUri).arrayBuffer();
  return parseDepthFloats(buffer, depth.width, depth.height);
}
