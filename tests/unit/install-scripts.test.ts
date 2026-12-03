import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const readJson = (file: string) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const installedExecutorch = (): string =>
  readJson("package-lock.json").packages["node_modules/react-native-executorch"].version;

/**
 * react-native-executorch's postinstall downloads the ExecuTorch native libraries (iOS xcframeworks,
 * Android .so files) from the release named by its `nativeLibsVersion`. We patch that version
 * (crash 1 in docs/CRASHES.md: v0.11.1-libs crash ARMv8.0 phones when a model is freed), so the
 * download has to run after patch-package: our postinstall runs it, and allowScripts declines the
 * library's own script, which npm would otherwise run first with the old version.
 */
describe("ExecuTorch native libraries", () => {
  it("allowScripts decides the installed react-native-executorch version", () => {
    const allowScripts: Record<string, boolean> = readJson("package.json").allowScripts ?? {};
    const installed = installedExecutorch();
    const key = `react-native-executorch@${installed}`;
    expect(
      key in allowScripts,
      `allowScripts has no entry for ${key}, so npm 11 warns about it. Add "${key}": false ` +
        "(scripts/executorch-native-libs.cjs downloads the libraries after the patch).",
    ).toBe(true);
    expect(allowScripts[key]).toBe(false);
  });

  it("downloads the libraries after patch-package", () => {
    const postinstall: string = readJson("package.json").scripts.postinstall;
    expect(postinstall).toMatch(/^patch-package && node scripts\/executorch-native-libs\.cjs$/);
  });

  it("patches the libs version to one without the ARMv8.0 crash", () => {
    const installed = installedExecutorch();
    const patch = fs.readFileSync(path.join(root, "patches", `react-native-executorch+${installed}.patch`), "utf8");
    const version = /^\+\s*"nativeLibsVersion": "(\d+)\.(\d+)\.(\d+)"/m.exec(patch);
    expect(version, "the patch should set nativeLibsVersion").not.toBeNull();
    const [major, minor, patchLevel] = version!.slice(1).map(Number);
    expect(major * 1e6 + minor * 1e3 + patchLevel!).toBeGreaterThanOrEqual(11005);
  });
});
