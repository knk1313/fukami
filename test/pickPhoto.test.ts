/** キャッシュの ImagePicker フォルダーの中身を持つ、偽の端末。選ぶ画面は、本物と同じく、選ぶたびに写しを1つ足す */
function load(options: { files?: string[]; canceled?: boolean; deleteFails?: boolean } = {}) {
  let copies: string[] | null = options.files ?? null;
  let count = 0;
  class Directory {
    constructor(
      readonly parent: string,
      readonly name: string,
    ) {}
    get isPicker() {
      return this.parent === "cache" && this.name === "ImagePicker";
    }
    get exists() {
      return this.isPicker && copies !== null;
    }
    delete() {
      if (options.deleteFails) throw new Error("delete failed");
      if (!this.exists) throw new Error("path does not exist");
      copies = null;
    }
  }
  let pickPhotoUri!: typeof import("../src/features/photo").pickPhotoUri;
  jest.isolateModules(() => {
    jest.doMock("expo-file-system", () => ({ Directory, File: class {}, Paths: { cache: "cache" } }));
    jest.doMock("expo-media-library", () => ({}));
    jest.doMock("../modules/fukami-depth", () => ({ __esModule: true, default: {} }));
    jest.doMock("expo-image-picker", () => ({
      UIImagePickerPreferredAssetRepresentationMode: { Current: "current" },
      launchImageLibraryAsync: async () => {
        if (options.canceled) return { canceled: true, assets: null };
        count += 1;
        const name = `picked-${count}.heic`;
        copies = [...(copies ?? []), name];
        return { canceled: false, assets: [{ uri: name }] };
      },
    }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ({ pickPhotoUri } = require("../src/features/photo"));
  });
  return { pickPhotoUri, copies: () => copies ?? [] };
}

describe("pickPhotoUri", () => {
  it("keeps only the copy of the photo picked last, so copies do not pile up in the cache", async () => {
    const { pickPhotoUri, copies } = load();
    await pickPhotoUri();
    await pickPhotoUri();
    await expect(pickPhotoUri()).resolves.toBe("picked-3.heic");
    expect(copies()).toEqual(["picked-3.heic"]);
  });

  it("removes the copies left by earlier runs even when nothing is picked", async () => {
    const { pickPhotoUri, copies } = load({ files: ["old-1.heic", "old-2.heic"], canceled: true });
    await expect(pickPhotoUri()).resolves.toBeNull();
    expect(copies()).toEqual([]);
  });

  it("still opens the library when the old copies cannot be removed", async () => {
    const { pickPhotoUri } = load({ files: ["old.heic"], deleteFails: true });
    await expect(pickPhotoUri()).resolves.toBe("picked-1.heic");
  });
});
