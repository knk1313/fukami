import { Directory, File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { Asset, AssetField, MediaType, Query, requestPermissionsAsync } from "expo-media-library";
import { Platform } from "react-native";

import FukamiDepth, { type DepthMap, type LoadedPhoto, type MonoDepthModelStatus } from "../../modules/fukami-depth";
import { parseDepthFloats } from "../render/depthFloat";
import { cachedFilesOf } from "./photoCache";

/**
 * 写真を選ぶ画面（expo-image-picker）が、選んだ写真を元の大きさのまま写しておく置き場所を空にする。
 * 自分では消さないので、放っておくと、選んだ枚数だけ溜まる。消えるのは写しだけで、写真のライブラリの写真には触らない
 */
function clearPickedCopies(): void {
  try {
    const copies = new Directory(Paths.cache, "ImagePicker");
    if (copies.exists) copies.delete();
  } catch {
    // 消せなくても、写真は選べる。次に選ぶときに、もう一度消す
  }
}

/**
 * 写真のライブラリから1枚選び、その場所を返す。選ばなかったときは null。
 * iOS では、深度が残るように、変換しない元の形式（HEICなど）で受け取る。
 * 読み込み（FukamiDepth.loadPhotoAsync）は呼ぶ側で行う。読み込みを待たずに、仕上げる画面を先に開くため。
 * 前に選んだ写真の写しは、仕上げる画面が代わりの絵として使い終えている、選ぶ直前に消す
 */
export async function pickPhotoUri(): Promise<string | null> {
  clearPickedCopies();
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: "images",
    quality: 1,
    exif: false,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return result.assets[0].uri;
}

/**
 * 写真のライブラリの、いちばん新しい写真の場所。撮る画面の「写真から選ぶ」のサムネイルに使う。
 * 読む許可がないとき、写真が1枚もないとき、読めなかったときは null（許可は、初めて呼んだときに頼む）
 */
export async function latestPhotoUriAsync(): Promise<string | null> {
  try {
    const permission = await requestPermissionsAsync(false);
    if (!permission.granted) return null;
    const [asset] = await new Query()
      .eq(AssetField.MEDIA_TYPE, MediaType.IMAGE)
      .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
      .limit(1)
      .exe();
    if (!asset) return null;
    // iOS の id は ph:// の場所で、表示する大きさで読める。getUri は、iCloud にある写真を元の大きさで落とすことがある
    return Platform.OS === "ios" ? asset.id : await asset.getUri();
  } catch {
    return null;
  }
}

/** 写りを当てたJPEGを写真のライブラリに保存する。元の写真は書き換えない */
export async function saveJpegToLibrary(bytes: Uint8Array): Promise<void> {
  const permission = await requestPermissionsAsync(true);
  if (!permission.granted) {
    throw new Error("Saving to Photos isn’t allowed. Turn it on in the Settings app.");
  }
  const file = new File(Paths.cache, `fukami-${Date.now()}.jpg`);
  await file.write(bytes);
  try {
    await Asset.create(file.uri);
  } finally {
    file.delete();
  }
}

/**
 * 撮った写真のファイル（RAWか、普通の写真）を、そのまま写真のライブラリに保存する。撮った1枚を、仕上げて保存しなくても残すため（docs/capture.md）。
 * 読み込みや片付けがファイルを消すことがあるので、呼ぶ側で、消える前に終わるのを待つ
 */
export async function saveCaptureToLibrary(uri: string): Promise<void> {
  const permission = await requestPermissionsAsync(true);
  if (!permission.granted) {
    throw new Error("Saving to Photos isn’t allowed. Turn it on in the Settings app.");
  }
  await Asset.create(uri);
}

/** 終わっていない保存。片付けが、保存中のファイルを消さないように待つ */
const pendingSaves = new Set<Promise<unknown>>();

/** 撮った写真の保存を覚えておく。task が失敗しても、そのまま返す */
export function trackSave<T>(task: Promise<T>): Promise<T> {
  pendingSaves.add(task);
  const done = () => pendingSaves.delete(task);
  task.then(done, done);
  return task;
}

/** 今ある保存がすべて終わる（失敗を含む）のを待つ */
export async function settlePendingSaves(): Promise<void> {
  await Promise.allSettled([...pendingSaves]);
}

/** 深度を浮動小数のまま読む。行優先・左上からの視差（docs/depth.md） */
export async function readDepthFloatsAsync(depth: DepthMap): Promise<Float32Array> {
  const buffer = await new File(depth.floatUri).arrayBuffer();
  return parseDepthFloats(buffer, depth.width, depth.height);
}

/**
 * 撮った写真・読み込んだ写真・深度のファイルを、キャッシュから片付ける。keep（開いている写真）のファイルと、
 * 呼んだ後に作ったファイルは残す。古いネイティブのアプリや Android では何もしない
 */
export async function clearCachedPhotosAsync(keep: LoadedPhoto | null): Promise<void> {
  if (typeof FukamiDepth.clearCachedFilesAsync !== "function") return;
  await FukamiDepth.clearCachedFilesAsync(cachedFilesOf(keep));
}

/** 写真から深度を推定するモデルの状態（docs/mono-depth.md）。古いネイティブのアプリで関数がなければ unsupported */
export function monoDepthModelStatus(): MonoDepthModelStatus {
  return typeof FukamiDepth.monoDepthModelStatus === "function" ? FukamiDepth.monoDepthModelStatus() : "unsupported";
}

/** 推定のモデル（約50MB）を落とす。落とすのはモデルだけで、写真は端末の外に送らない */
export function downloadMonoDepthModelAsync(): Promise<void> {
  return FukamiDepth.downloadMonoDepthModelAsync();
}

/** 深度のない写真から、深度を推定する。accuracy はいつも relative（前後の順だけが正しい） */
export function estimateDepthAsync(photo: LoadedPhoto): Promise<DepthMap> {
  return FukamiDepth.estimateDepthAsync(photo.uri);
}
