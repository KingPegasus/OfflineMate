import { getTierSpec, modelDisplayName, type ModelSpec } from "@/ai/model-registry";
import { soldRamGb } from "@/utils/tier-recommendation";
import type { ModelTier } from "@/types/assistant";

/**
 * Which sizes and models a phone can download, from the RAM it was sold with. Phones report less (a 6 GB
 * phone reports about 5.5 GB), so the reported figure is rounded up to a sold size first. When the RAM
 * can't be read, nothing is blocked.
 *
 * - Balanced used about 3.1 GB on the Pixel emulator, beside Android and other apps, so it doesn't fit on
 *   a 4 GB phone. Android closes the app, or the model doesn't start.
 * - Smartest's larger models need more again. Its default (Gemma 4 E2B multimodal, since 0.15.0) is bigger than
 *   Balanced's, and Balanced reads photos too, so an 8 GB phone still has a size that does everything.
 * - Models already on the phone are never blocked: they may work, and taking them away after an update
 *   would be worse.
 */

/** The smallest sold RAM (GB) for each size. */
export const MIN_SOLD_RAM_GB: Record<ModelTier, number> = { lite: 0, standard: 6, full: 10 };

/** Models this big (MB) get a warning on phones under 12 GB, even where their size is allowed. */
export const LARGE_MODEL_MB = 2400;
const LARGE_MODEL_SAFE_RAM_GB = 12;

export type RamCheck =
  | { kind: "ok" }
  | { kind: "blocked" | "warn"; title: string; message: string };

const OK: RamCheck = { kind: "ok" };

/** The smallest size that fits, for the message. */
function sizeThatFits(soldGb: number): string {
  if (soldGb >= MIN_SOLD_RAM_GB.full) return getTierSpec("full").label;
  return getTierSpec(soldGb >= MIN_SOLD_RAM_GB.standard ? "standard" : "lite").label;
}

/** Whether a size is too big for the phone. Null RAM (unknown) is never too big. */
export function tierTooBig(tier: ModelTier, reportedGb: number | null): boolean {
  if (reportedGb === null || !Number.isFinite(reportedGb) || reportedGb <= 0) return false;
  return soldRamGb(reportedGb) < MIN_SOLD_RAM_GB[tier];
}

/** "Needs 6 GB+", shown on a size that's too big. */
export function tierNeedsLabel(tier: ModelTier): string {
  return `Needs ${MIN_SOLD_RAM_GB[tier]} GB+`;
}

/** Whether to block a download, warn first, or allow it. */
export function checkModelDownload(tier: ModelTier, model: ModelSpec, reportedGb: number | null): RamCheck {
  if (reportedGb === null || !Number.isFinite(reportedGb) || reportedGb <= 0) return OK;
  const sold = soldRamGb(reportedGb);
  const label = getTierSpec(tier).label;
  if (tierTooBig(tier, reportedGb)) {
    return {
      kind: "blocked",
      title: `${label} is too big for this phone`,
      message:
        `${label} needs a phone with at least ${MIN_SOLD_RAM_GB[tier]} GB of RAM. Yours has ${sold} GB, so it would ` +
        `probably close or not start. ${sizeThatFits(sold)} works best on your phone.`,
    };
  }
  // A size's own default isn't warned about: the size's RAM limit already covers it, and the warning
  // would recommend the model itself.
  const isDefault = model.id === getTierSpec(tier).primary.id;
  if (tier !== "lite" && !isDefault && model.estimatedSizeMb >= LARGE_MODEL_MB && sold < LARGE_MODEL_SAFE_RAM_GB) {
    return {
      kind: "warn",
      title: "This model may be too big",
      message:
        `${modelDisplayName(model)} is one of the largest models. On a phone with ${sold} GB of RAM it may close or ` +
        `be slow. The recommended model, ${modelDisplayName(getTierSpec(tier).primary)}, is a safer choice.`,
    };
  }
  return OK;
}

/**
 * Whether a download may start: blocked ones never do, and a warning needs a yes. A re-download replaces
 * files already on the phone, so it's never blocked.
 */
export async function mayDownload(
  check: RamCheck,
  isRedownload: boolean,
  ui: { alert(title: string, message: string): void; confirm(title: string, message: string): Promise<boolean> },
): Promise<boolean> {
  if (isRedownload || check.kind === "ok") return true;
  if (check.kind === "blocked") {
    ui.alert(check.title, check.message);
    return false;
  }
  return ui.confirm(check.title, check.message);
}

/** Shown in Settings when the size in use is bigger than the phone should run (downloaded before 0.15.0). */
export function tierInUseWarning(tier: ModelTier, reportedGb: number | null): string | null {
  if (!tierTooBig(tier, reportedGb)) return null;
  const sold = soldRamGb(reportedGb!);
  return `${getTierSpec(tier).label} is bigger than this phone's ${sold} GB of RAM should run, so it may close or be slow. ${sizeThatFits(sold)} works best here.`;
}
