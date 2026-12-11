import { noticeRoute } from "../src/features/noticeRoute";

describe("noticeRoute", () => {
  it("sends the notice as a device notification when permission is granted", () => {
    expect(noticeRoute({ granted: true, canAskAgain: false, canShowBanner: true })).toBe("notify");
  });

  it("asks for permission first when it has not been decided yet", () => {
    expect(noticeRoute({ granted: false, canAskAgain: true, canShowBanner: true })).toBe("ask");
  });

  it("falls back to the in-app toast when permission was refused", () => {
    expect(noticeRoute({ granted: false, canAskAgain: false, canShowBanner: true })).toBe("toast");
  });

  it("falls back to the in-app toast when notifications are allowed but banners are turned off", () => {
    expect(noticeRoute({ granted: true, canAskAgain: false, canShowBanner: false })).toBe("toast");
  });

  it("falls back to the in-app toast when permission could not be read", () => {
    expect(noticeRoute(null)).toBe("toast");
  });
});
