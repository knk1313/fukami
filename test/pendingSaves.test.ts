import { settlePendingSaves, trackSave } from "../src/features/photo";

jest.mock("expo-file-system", () => ({}));
jest.mock("expo-image-picker", () => ({}));
jest.mock("expo-media-library", () => ({}));
jest.mock("../modules/fukami-depth", () => ({ __esModule: true, default: {} }));

it("片付けの前に、途中の保存が終わるのを待つ。失敗しても止まらない", async () => {
  let finish = () => {};
  const saving = trackSave(new Promise<void>((resolve) => (finish = resolve)));
  trackSave(Promise.reject(new Error("保存できない"))).catch(() => {});
  let settled = false;
  const waiting = settlePendingSaves().then(() => (settled = true));
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(settled).toBe(false);
  finish();
  await saving;
  await waiting;
  expect(settled).toBe(true);
});
