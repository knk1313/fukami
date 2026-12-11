import * as Notifications from "expo-notifications";
import { IosAlertStyle } from "expo-notifications";

import type { ToastMessage } from "../components/Toast";
import { noticeRoute, type NoticePermission } from "./noticeRoute";

/** アプリを開いている間も、通知をバナーで出す。音とバッジは使わない。起動したときに一度だけ呼ぶ */
export function setupNotices(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

function toPermission(p: Notifications.NotificationPermissionsStatus): NoticePermission {
  // iOS では、許可していても「通知のスタイル」をなしにすると、バナーが出ない
  const canShowBanner = p.ios ? p.ios.allowsAlert !== false && p.ios.alertStyle !== IosAlertStyle.NONE : true;
  return { granted: p.granted, canAskAgain: p.canAskAgain, canShowBanner };
}

async function readPermission(): Promise<NoticePermission | null> {
  try {
    return toPermission(await Notifications.getPermissionsAsync());
  } catch {
    return null;
  }
}

// 許可を求めるのは、アプリを開いている間に1回だけ。続けて届いたお知らせも、同じ答えを待つ
let asking: Promise<NoticePermission | null> | null = null;
function askOnce(): Promise<NoticePermission | null> {
  asking ??= Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: false, allowBadge: false } }).then(
    (p) => ({ ...toPermission(p), canAskAgain: false }),
    () => null,
  );
  return asking;
}

/**
 * お知らせを、端末の通知で出す（docs/ui.md）。許可をまだ聞いていなければ、ここで聞く。
 * 通知で出せたら true。許可がないときや、出せなかったときは false を返し、呼んだ側が画面のトーストで出す
 */
export async function deliverNotice(message: ToastMessage): Promise<boolean> {
  let route = noticeRoute(await readPermission());
  if (route === "ask") route = noticeRoute(await askOnce());
  // 一度聞いた後も ask が返る端末（Android）では、もう聞かずに画面に出す
  if (route !== "notify") return false;
  try {
    await Notifications.scheduleNotificationAsync({ content: { title: message.title, body: message.detail ?? "" }, trigger: null });
    return true;
  } catch {
    return false;
  }
}
