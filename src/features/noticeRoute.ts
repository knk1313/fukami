/** お知らせを、端末の通知で出すか、画面のトーストで出すかを決める。画面に依らない判断だけを置き、テストで確かめる */

export interface NoticePermission {
  /** 通知を出す許可がある */
  granted: boolean;
  /** まだ聞いていないなど、許可を求める画面を出せる */
  canAskAgain: boolean;
  /** 許可があっても、バナーを出せるか。iOS で「通知のスタイル」をなしにしていると、出せない */
  canShowBanner: boolean;
}

/** notify：通知で出す。ask：許可を求めてから決め直す。toast：画面のトーストで出す */
export type NoticeRoute = "notify" | "ask" | "toast";

export function noticeRoute(permission: NoticePermission | null): NoticeRoute {
  // 許可を確かめられなかったときは、お知らせを失わないよう、画面に出す
  if (!permission) return "toast";
  // 許可があっても、バナーを出せないなら、お知らせが見えないので画面に出す
  if (permission.granted) return permission.canShowBanner ? "notify" : "toast";
  return permission.canAskAgain ? "ask" : "toast";
}
