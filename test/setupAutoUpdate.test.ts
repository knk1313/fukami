// Node の型は入れていない（アプリの型と混ざるため）ので、require で読む
/* eslint-disable @typescript-eslint/no-require-imports */
const { spawnSync } = require("node:child_process");
const { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
/* eslint-enable @typescript-eslint/no-require-imports */

const script: string = resolve("scripts/ios/setup-auto-update.sh");

/** macOS のコマンドと git を、何もしない偽物に置き換えて、設定だけを書かせる */
function sandbox() {
  const root = mkdtempSync(join(tmpdir(), "fukami-setup-"));
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const name of ["git", "node", "npm", "npx", "pod", "xcodebuild", "xcrun", "plutil", "launchctl"]) {
    writeFileSync(join(bin, name), "#!/bin/sh\nexit 0\n");
    chmodSync(join(bin, name), 0o755);
  }
  writeFileSync(join(bin, "uname"), "#!/bin/sh\necho Darwin\n");
  chmodSync(join(bin, "uname"), 0o755);
  // 専用のチェックアウトは、もう置いてあることにする
  const checkout = join(root, "state/fukami");
  mkdirSync(join(checkout, ".git"), { recursive: true });
  mkdirSync(join(checkout, "scripts/ios"), { recursive: true });
  writeFileSync(join(checkout, "scripts/ios/auto-update.sh"), "");

  const config = join(root, "config/config.env");
  const setup = (firstPath: string, args: string[]): string => {
    const result = spawnSync("/bin/bash", [script, ...args], {
      encoding: "utf8",
      env: {
        NODE_ENV: "test",
        HOME: root,
        LANG: "C.UTF-8",
        PATH: `${firstPath}:${bin}:/usr/bin:/bin`,
        FUKAMI_CONFIG_DIR: join(root, "config"),
        FUKAMI_STATE_DIR: join(root, "state"),
      },
    });
    if (result.status !== 0) throw new Error(result.stdout + result.stderr);
    return readFileSync(config, "utf8");
  };
  return { setup, remove: () => rmSync(root, { recursive: true, force: true }) };
}

describe("setup-auto-update.sh", () => {
  it("records the PATH of the current terminal when it is run again, and keeps the team and device", () => {
    const { setup, remove } = sandbox();
    try {
      expect(setup("/old/node/bin", ["--team", "TEAM123456", "--device", "phone"])).toContain("FUKAMI_PATH=/old/node/bin:");
      const again = setup("/new/node/bin", []);
      expect(again).toContain("FUKAMI_PATH=/new/node/bin:");
      expect(again).not.toContain("/old/node/bin");
      expect(again).toContain("FUKAMI_TEAM_ID=TEAM123456");
      expect(again).toContain("FUKAMI_DEVICE=phone");
    } finally {
      remove();
    }
  });
});
