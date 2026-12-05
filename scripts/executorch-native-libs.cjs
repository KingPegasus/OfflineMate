#!/usr/bin/env node
/**
 * Downloads react-native-executorch's native libraries after patch-package has run.
 *
 * The library downloads them in its own postinstall, from the GitHub release named by
 * `nativeLibsVersion` in its package.json. 0.11.1 names v0.11.1-libs, whose Android arm64
 * libexecutorch.so crashes ARMv8.0 phones (Cortex-A53/A73) with SIGILL whenever a model is freed
 * (crash 1 in docs/CRASHES.md, software-mansion/react-native-executorch#1665). Our patch moves it to
 * v0.11.5-libs, which has the fix. npm runs a dependency's postinstall before ours, so the patch
 * would come too late for that download: package.json's allowScripts declines the library's own
 * script, and this runs it here instead, after the patch. With npm versions that ignore
 * allowScripts, the library downloads the old files first and this replaces them.
 *
 * RNET_SKIP_DOWNLOAD and the library's other RNET_* settings still apply.
 */
/* global __dirname */
const { spawnSync } = require("node:child_process");
const path = require("node:path");

/** The first libs release without the ARMv8.0 crash. */
const MIN_LIBS = [0, 11, 5];

const root = path.resolve(__dirname, "..");
const pkgDir = path.join(root, "node_modules", "react-native-executorch");

let libsVersion;
try {
  libsVersion = require(path.join(pkgDir, "package.json")).nativeLibsVersion;
} catch {
  console.log("[executorch-native-libs] react-native-executorch isn't installed; nothing to download.");
  process.exit(0);
}

const parts = String(libsVersion).split(".").map(Number);
const diff = MIN_LIBS.map((min, i) => (parts[i] || 0) - min).find((d) => d !== 0) ?? 0;
if (diff < 0) {
  console.error(
    `[executorch-native-libs] react-native-executorch asks for native libs ${libsVersion}, older than ${MIN_LIBS.join(".")}. ` +
      "Those crash ARMv8.0 phones when a model is freed. Check that patches/react-native-executorch+*.patch applied.",
  );
  process.exit(1);
}

const result = spawnSync(process.execPath, [path.join(pkgDir, "scripts", "download-libs.js")], {
  stdio: "inherit",
  env: { ...process.env, INIT_CWD: root },
});
process.exit(result.status ?? 1);
