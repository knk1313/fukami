/** 拡大の状態。画面の真ん中を中心に k 倍にし、tx・ty だけ動かす（画面の点） */
export interface Zoom {
  k: number;
  tx: number;
  ty: number;
}

export const noZoom: Zoom = { k: 1, tx: 0, ty: 0 };
export const MAX_ZOOM = 6;

/** 拡大の倍率と、動かせる範囲を収める。写真の端が、画面の端より内側に入り込まないようにする */
export function clampZoom(z: Zoom, width: number, height: number): Zoom {
  const k = Math.min(Math.max(z.k, 1), MAX_ZOOM);
  const maxX = ((k - 1) * width) / 2;
  const maxY = ((k - 1) * height) / 2;
  return { k, tx: Math.min(Math.max(z.tx, -maxX), maxX), ty: Math.min(Math.max(z.ty, -maxY), maxY) };
}

/**
 * ピンチの途中の拡大。始めの拡大 start のとき、始めの2本の指の真ん中 from にあった点が、
 * 今の2本の指の真ん中 to に来るようにして、指の間の距離の比（ratio）だけ拡大する。
 * 点は、画面の左上からの位置。
 */
export function pinchZoom(
  start: Zoom,
  ratio: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
  width: number,
  height: number,
): Zoom {
  const k = Math.min(Math.max(start.k * ratio, 1), MAX_ZOOM);
  const cx = width / 2;
  const cy = height / 2;
  // from の下にある、拡大する前の位置
  const bx = cx + (from.x - cx - start.tx) / start.k;
  const by = cy + (from.y - cy - start.ty) / start.k;
  return clampZoom({ k, tx: to.x - cx - (bx - cx) * k, ty: to.y - cy - (by - cy) * k }, width, height);
}

/** 画面の点を、拡大する前の（拡大の影響を除いた）画面の点に直す */
export function unzoomPoint(z: Zoom, x: number, y: number, width: number, height: number): { x: number; y: number } {
  return { x: width / 2 + (x - width / 2 - z.tx) / z.k, y: height / 2 + (y - height / 2 - z.ty) / z.k };
}

/** 描き直した拡大 committed の画像の上に、今の拡大 live を重ねるための、見かけだけの変形 */
export function relativeTransform(live: Zoom, committed: Zoom): { scale: number; translateX: number; translateY: number } {
  const scale = live.k / committed.k;
  return { scale, translateX: live.tx - committed.tx * scale, translateY: live.ty - committed.ty * scale };
}
