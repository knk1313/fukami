import type { LoadedPhoto } from "../../modules/fukami-depth";

/** 開いている写真が使うキャッシュのファイル（写真と、深度の PNG と浮動小数のファイル）。キャッシュを片付けるときに残す */
export function cachedFilesOf(photo: LoadedPhoto | null): string[] {
  if (!photo) return [];
  return photo.depth ? [photo.uri, photo.depth.uri, photo.depth.floatUri] : [photo.uri];
}
