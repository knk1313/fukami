import { noticeRoute } from "../src/features/noticeRoute";

describe("noticeRoute", () => {
  it("sends the notice as a device notification when permission is granted", () => {
    expect(noticeRoute({ granted: true, canAskAgain: false })).toBe("notify");
  });

  it("asks for permission first when it has not been decided yet", () => {
    expect(noticeRoute({ granted: false, canAskAgain: true })).toBe("ask");
  });

  it("falls back to the in-app toast when permission was refused", () => {
    expect(noticeRoute({ granted: false, canAskAgain: false })).toBe("toast");
  });

  it("falls back to the in-app toast when permission could not be read", () => {
    expect(noticeRoute(null)).toBe("toast");
  });
});
