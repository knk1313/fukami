// 画面の見本を preview-dist/ に書き出す。npm run preview:build で動かす
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const out = resolve(root, "preview-dist");
const mock = (file) => resolve(here, "mocks", file);

// アプリの中で、ネイティブに頼るモジュールを読むところを、見本の作り物に置き換える
const replaceNative = {
  name: "replace-native",
  setup(build) {
    const rules = [
      [/modules\/fukami-depth$/, "fukami-depth.tsx"],
      [/features\/useLookImages$/, "look-images.ts"],
      [/render\/look$/, "look.ts"],
      [/features\/photo$/, "photo.ts"],
      [/features\/settings$/, "settings.ts"],
    ];
    for (const [filter, file] of rules) build.onResolve({ filter }, () => ({ path: mock(file) }));
  },
};

mkdirSync(out, { recursive: true });
await esbuild.build({
  entryPoints: [resolve(here, "main.tsx")],
  bundle: true,
  outfile: resolve(out, "app.js"),
  format: "iife",
  jsx: "automatic",
  // mobile-foundation と react-native-web の中には、.js のファイルに JSX を書いたものがある
  loader: { ".jpg": "dataurl", ".js": "jsx" },
  define: { "process.env.NODE_ENV": '"production"', __DEV__: "false", global: "window" },
  alias: {
    "react-native": mock("react-native.ts"),
    "react-native-safe-area-context": mock("safe-area.tsx"),
    "expo-status-bar": mock("status-bar.ts"),
    "@shopify/react-native-skia": mock("skia.tsx"),
  },
  plugins: [replaceNative],
  minify: true,
  logLevel: "warning",
});

writeFileSync(
  resolve(out, "index.html"),
  `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>fukami の画面の見本</title>
    <style>
      html, body { height: 100%; margin: 0; background: #000; }
      /* 広い画面で開いても、スマホの大きさ（iPhone 15 の 393×852）で描く */
      body { display: flex; align-items: center; justify-content: center; }
      #root { display: flex; width: 100%; max-width: 393px; height: 100%; max-height: 852px; }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script src="./app.js"></script>
  </body>
</html>
`,
);
