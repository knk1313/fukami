import type { LoadedPhoto } from "../modules/fukami-depth";
import { cachedFilesOf } from "../src/features/photoCache";

const photo: LoadedPhoto = { uri: "file:///cache/fukami/a.jpg", width: 4, height: 3 };

describe("cachedFilesOf", () => {
  it("keeps nothing when no photo is open", () => {
    expect(cachedFilesOf(null)).toEqual([]);
  });

  it("keeps the photo when it has no depth", () => {
    expect(cachedFilesOf(photo)).toEqual(["file:///cache/fukami/a.jpg"]);
  });

  it("keeps the photo and both depth files", () => {
    const withDepth: LoadedPhoto = {
      ...photo,
      depth: {
        uri: "file:///cache/fukami/a-depth.png",
        floatUri: "file:///cache/fukami/a-depth.f32",
        width: 4,
        height: 3,
        min: 0,
        max: 1,
        source: "disparity",
        quality: "high",
        accuracy: "absolute",
        stored: "float",
        sourceWidth: 4,
        sourceHeight: 3,
      },
    };
    expect(cachedFilesOf(withDepth)).toEqual([
      "file:///cache/fukami/a.jpg",
      "file:///cache/fukami/a-depth.png",
      "file:///cache/fukami/a-depth.f32",
    ]);
  });
});
