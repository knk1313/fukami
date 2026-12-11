import * as Notifications from "expo-notifications";

import type { ToastMessage } from "../components/Toast";
import { noticeRoute, type NoticePermission } from "./noticeRoute";

/** アプリを開いている間も、通知をバナーで出す。音とバッジは使わない。起動したときに一度だけ呼ぶ */
export function setupNotices(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

async function readPermission(): Promise<NoticePermission | null> {
  try {
    const p = await Notifications.getPermissionsAsync();
    return { granted: p.granted, canAskAgain: p.canAskAgain };
  } catch {
    return null;
  }
}

/**
 * お知らせを、端末の通知で出す（docs/ui.md）。許可をまだ聞いていなければ、ここで聞く。
 * 通知で出せたら true。許可がないときや、出せなかったときは false を返し、呼んだ側が画面のトーストで出す
 */
export async function deliverNotice(message: ToastMessage): Promise<boolean> {
  let route = noticeRoute(await readPermission());
  if (route === "ask") {
    try {
      const asked = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: false, allowBadge: false } });
      route = noticeRoute({ granted: asked.granted, canAskAgain: false });
    } catch {
      route = "toast";
    }
  }
  if (route !== "notify") return false;
  try {
    await Notifications.scheduleNotificationAsync({ content: { title: message.title, body: message.detail ?? "" }, trigger: null });
    return true;
  } catch {
    return false;
  }
}
