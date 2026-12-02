import { describe, expect, it } from "vitest";
import { describeLastBackup } from "@/utils/backup-time";

describe("when the last backup ran, in plain words", () => {
  const now = new Date(2026, 11, 10, 15, 0).getTime();
  it.each([
    [new Date(2026, 11, 10, 9, 5), /^today at /],
    [new Date(2026, 11, 9, 23, 59), /^yesterday at /],
    [new Date(2026, 11, 7, 12, 0), /^3 days ago$/],
    [new Date(2026, 10, 1, 12, 0), /^on /],
  ])("%s", (at, expected) => {
    expect(describeLastBackup(at.getTime(), now)).toMatch(expected);
  });
});

