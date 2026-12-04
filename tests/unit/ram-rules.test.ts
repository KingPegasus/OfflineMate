import { describe, expect, it } from "vitest";
import { getModelsForTier, getTierSpec, MODEL_TIERS } from "@/ai/model-registry";
import { checkModelDownload, mayDownload, LARGE_MODEL_MB, tierInUseWarning, tierNeedsLabel, tierTooBig } from "@/utils/ram-rules";

// What phones report: about 0.3–0.6 GB less than the RAM they're sold with.
const PHONE = { "3 GB": 2.7, "4 GB": 3.6, "6 GB": 5.5, "8 GB": 7.4, "10 GB": 9.7, "12 GB": 11.2, "16 GB": 15.1 };

describe("which sizes a phone can download", () => {
  it.each([
    ["3 GB", { lite: false, standard: true, full: true }],
    ["4 GB", { lite: false, standard: true, full: true }],
    ["6 GB", { lite: false, standard: false, full: true }],
    ["8 GB", { lite: false, standard: false, full: true }],
    ["10 GB", { lite: false, standard: false, full: false }],
    ["12 GB", { lite: false, standard: false, full: false }],
    ["16 GB", { lite: false, standard: false, full: false }],
  ] as const)("%s", (phone, tooBig) => {
    for (const tier of MODEL_TIERS) expect(tierTooBig(tier.key, PHONE[phone]), tier.key).toBe(tooBig[tier.key]);
  });

  it("never blocks when the RAM isn't known", () => {
    for (const ram of [null, 0, -1, Number.NaN]) {
      for (const tier of MODEL_TIERS) {
        expect(tierTooBig(tier.key, ram)).toBe(false);
        expect(checkModelDownload(tier.key, tier.primary, ram)).toEqual({ kind: "ok" });
      }
    }
  });

  it("explains a block in plain words, with the size that fits", () => {
    const check = checkModelDownload("standard", getTierSpec("standard").primary, PHONE["4 GB"]);
    expect(check).toEqual({
      kind: "blocked",
      title: "Balanced is too big for this phone",
      message:
        "Balanced needs a phone with at least 6 GB of RAM. Yours has 4 GB, so it would probably close or not start. Light works best on your phone.",
    });
    const smartest = checkModelDownload("full", getTierSpec("full").primary, PHONE["8 GB"]);
    expect(smartest.kind === "blocked" && smartest.message).toContain("Balanced works best on your phone.");
    expect(tierNeedsLabel("full")).toBe("Needs 10 GB+");
  });
});

describe("large models", () => {
  const large = getModelsForTier("standard").filter((m) => m.estimatedSizeMb >= LARGE_MODEL_MB);

  it("warn before downloading on 6 and 8 GB phones, but not on 12 GB", () => {
    expect(large.length).toBeGreaterThan(0);
    for (const model of large) {
      expect(checkModelDownload("standard", model, PHONE["8 GB"]).kind, model.id).toBe("warn");
      expect(checkModelDownload("standard", model, PHONE["12 GB"]).kind, model.id).toBe("ok");
    }
  });

  it("the recommended models download without a warning where their size is allowed", () => {
    expect(checkModelDownload("standard", getTierSpec("standard").primary, PHONE["6 GB"])).toEqual({ kind: "ok" });
    expect(checkModelDownload("lite", getTierSpec("lite").primary, PHONE["3 GB"])).toEqual({ kind: "ok" });
    // Smartest's default (Gemma 4 E2B multimodal, 4.2 GB) is over the large-model size, but isn't warned about
    // on a 10 GB phone: the warning would recommend the same model.
    expect(getTierSpec("full").primary.estimatedSizeMb).toBeGreaterThanOrEqual(LARGE_MODEL_MB);
    expect(checkModelDownload("full", getTierSpec("full").primary, PHONE["10 GB"])).toEqual({ kind: "ok" });
    expect(checkModelDownload("full", getModelsForTier("full").find((m) => m.id === "qwen3-4b")!, PHONE["10 GB"]).kind).toBe("warn");
  });
});

describe("starting a download", () => {
  const ui = (answer: boolean) => {
    const calls: string[] = [];
    return {
      calls,
      alert: (title: string) => void calls.push(`alert: ${title}`),
      confirm: async (title: string) => {
        calls.push(`confirm: ${title}`);
        return answer;
      },
    };
  };
  const blocked = checkModelDownload("standard", getTierSpec("standard").primary, PHONE["4 GB"]);
  const large = getModelsForTier("standard").find((m) => m.estimatedSizeMb >= LARGE_MODEL_MB)!;
  const warn = checkModelDownload("standard", large, PHONE["8 GB"]);

  it("never starts a blocked one, and says why", async () => {
    const shown = ui(true);
    expect(await mayDownload(blocked, false, shown)).toBe(false);
    expect(shown.calls).toEqual(["alert: Balanced is too big for this phone"]);
  });

  it("asks first for a warning", async () => {
    expect(await mayDownload(warn, false, ui(true))).toBe(true);
    expect(await mayDownload(warn, false, ui(false))).toBe(false);
  });

  it("always allows a re-download and an allowed model, without asking", async () => {
    const shown = ui(false);
    expect(await mayDownload(blocked, true, shown)).toBe(true);
    expect(await mayDownload({ kind: "ok" }, false, shown)).toBe(true);
    expect(shown.calls).toEqual([]);
  });
});

it("warns about a size in use that's too big, and only then", () => {
  expect(tierInUseWarning("full", PHONE["8 GB"])).toMatch(/^Smartest is bigger than this phone's 8 GB of RAM/);
  expect(tierInUseWarning("standard", PHONE["8 GB"])).toBeNull();
  expect(tierInUseWarning("full", null)).toBeNull();
});
