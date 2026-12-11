type Status = { granted: boolean; canAskAgain: boolean; ios?: { allowsAlert: boolean | null; alertStyle: number } };

const banner = { allowsAlert: true, alertStyle: 1 };

function load(options: { current: Status; afterAsk?: Status; scheduleFails?: boolean; readFails?: boolean }) {
  const mock = {
    getPermissionsAsync: jest.fn(async () => {
      if (options.readFails) throw new Error("read failed");
      return options.current;
    }),
    requestPermissionsAsync: jest.fn(async () => {
      if (options.afterAsk) options.current = options.afterAsk;
      return options.current;
    }),
    scheduleNotificationAsync: jest.fn(async () => {
      if (options.scheduleFails) throw new Error("schedule failed");
      return "id";
    }),
    setNotificationHandler: jest.fn(),
    IosAlertStyle: { NONE: 0, BANNER: 1, ALERT: 2 },
  };
  let deliverNotice!: typeof import("../src/features/notice").deliverNotice;
  jest.isolateModules(() => {
    jest.doMock("expo-notifications", () => mock);
    // モジュールの状態（許可を求めたか）をテストごとに作り直すため、ここで読み込む
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ({ deliverNotice } = require("../src/features/notice"));
  });
  return { deliverNotice, mock };
}

const message = { tone: "success" as const, title: "Saved to Photos" };

describe("deliverNotice", () => {
  it("shows the notice as a device notification when banners are allowed", async () => {
    const { deliverNotice, mock } = load({ current: { granted: true, canAskAgain: false, ios: banner } });
    await expect(deliverNotice({ ...message, detail: "detail" })).resolves.toBe(true);
    expect(mock.scheduleNotificationAsync).toHaveBeenCalledWith({ content: { title: "Saved to Photos", body: "detail" }, trigger: null });
  });

  it("asks for permission on the first notice and uses the answer", async () => {
    const { deliverNotice, mock } = load({ current: { granted: false, canAskAgain: true }, afterAsk: { granted: true, canAskAgain: false, ios: banner } });
    await expect(deliverNotice(message)).resolves.toBe(true);
    expect(mock.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it("falls back to the toast when permission is refused", async () => {
    const { deliverNotice, mock } = load({ current: { granted: false, canAskAgain: true }, afterAsk: { granted: false, canAskAgain: false } });
    await expect(deliverNotice(message)).resolves.toBe(false);
    expect(mock.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it("asks only once even when two notices arrive before the answer", async () => {
    const { deliverNotice, mock } = load({ current: { granted: false, canAskAgain: true }, afterAsk: { granted: false, canAskAgain: true } });
    await expect(Promise.all([deliverNotice(message), deliverNotice(message)])).resolves.toEqual([false, false]);
    await expect(deliverNotice(message)).resolves.toBe(false);
    expect(mock.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it("falls back to the toast when notifications are allowed but iOS banners are off", async () => {
    const { deliverNotice, mock } = load({ current: { granted: true, canAskAgain: false, ios: { allowsAlert: true, alertStyle: 0 } } });
    await expect(deliverNotice(message)).resolves.toBe(false);
    expect(mock.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it("falls back to the toast when the notification cannot be scheduled", async () => {
    const { deliverNotice } = load({ current: { granted: true, canAskAgain: false, ios: banner }, scheduleFails: true });
    await expect(deliverNotice(message)).resolves.toBe(false);
  });

  it("falls back to the toast when permission cannot be read", async () => {
    const { deliverNotice, mock } = load({ current: { granted: true, canAskAgain: false }, readFails: true });
    await expect(deliverNotice(message)).resolves.toBe(false);
    expect(mock.requestPermissionsAsync).not.toHaveBeenCalled();
  });
});
