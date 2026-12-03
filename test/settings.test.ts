import { defaultSettings, parseSettings, serializeSettings } from "../src/features/settingsData";

describe("parseSettings", () => {
  test("保存した設定を読み直すと、同じ値に戻る", () => {
    expect(parseSettings(serializeSettings({ shutterSound: false }))).toEqual({ shutterSound: false });
    expect(parseSettings(serializeSettings({ shutterSound: true }))).toEqual({ shutterSound: true });
  });

  test("壊れたファイルや、オブジェクトでない中身なら、既定の値にする", () => {
    for (const text of ["", "{", "null", "1", '"text"', "[]"]) {
      expect(parseSettings(text)).toEqual(defaultSettings);
    }
  });

  test("足りない項目や型の違う項目は、既定の値で埋める", () => {
    expect(parseSettings("{}")).toEqual(defaultSettings);
    expect(parseSettings('{"shutterSound":"off"}')).toEqual(defaultSettings);
  });

  test("知らない項目は読み捨てる", () => {
    expect(parseSettings('{"shutterSound":false,"other":1}')).toEqual({ shutterSound: false });
  });

  test("既定ではシャッター音を鳴らす", () => {
    expect(defaultSettings.shutterSound).toBe(true);
  });
});
