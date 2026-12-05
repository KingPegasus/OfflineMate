import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const moduleDir = path.join(process.cwd(), "modules", "connect-timeout");
const packageFile = path.join(
  moduleDir,
  "android/src/main/java/com/offlinemate/connecttimeout/ConnectTimeoutPackage.kt",
);

/**
 * React Native's OkHttp 4 tries a server's addresses one at a time, with no connection timeout. One that
 * never answers stops it from ever trying the working one. With OkHttp 4.9.2, a dead address first
 * failed after the app's 10-second limit. With a 3-second connection timeout, it worked in 3.8 seconds.
 * Expo only runs this if autolinking finds the Package (see openmp-env-module.test.ts).
 */
describe("connection timeout module", () => {
  const source = fs.readFileSync(packageFile, "utf8");

  it("is an Android-only local Expo module that Expo autolinking can find", () => {
    const config = JSON.parse(fs.readFileSync(path.join(moduleDir, "expo-module.config.json"), "utf8"));
    expect(config.platforms).toEqual(["android"]);
    expect(path.basename(packageFile)).toMatch(/Package\.kt$/);
    expect(source).toMatch(/\bimport\s+expo\.modules\.core\.interfaces\.Package\b/);
    expect(source).toMatch(/^package com\.offlinemate\.connecttimeout\b/m);
  });

  it("sets the timeout as the app starts", () => {
    expect(source).toMatch(/override fun onCreate\(application: Application\)\s*\{\s*applyConnectTimeout\(application\)/);
    expect(source).toContain(".connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)");
  });

  it("leaves time for a second address within each weather try", () => {
    const seconds = Number(/CONNECT_TIMEOUT_SECONDS = (\d+)L/.exec(source)?.[1]);
    const weather = fs.readFileSync("src/tools/weather.ts", "utf8");
    const tryMs = Number(/TRY_TIMEOUT_MS = ([\d_]+);/.exec(weather)?.[1]?.replace(/_/g, ""));
    expect(seconds).toBeGreaterThan(0);
    expect(seconds * 1000 * 2).toBeLessThanOrEqual(tryMs);
  });

  it("shares one cache, because OkHttp needs one per folder", () => {
    expect(source).toMatch(/val cache by lazy/);
    expect(source).toMatch(/createClientBuilder\(\)\s*\.cache\(cache\)/);
  });
});
