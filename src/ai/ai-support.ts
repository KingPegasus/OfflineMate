/**
 * Whether ExecuTorch, which runs the AI models, works on this phone. It's 64-bit only, so it's missing
 * on 32-bit Android (see "32-bit Android" in `docs/PLATFORM_ISSUES.md`). Without this check, people
 * there could download a model of hundreds of MB that can't run.
 */
let supported = true;

/** Set once at app start (`app/_layout.tsx`), which keeps ExecuTorch's native code out of unit tests. */
export function setAiModelsSupported(value: boolean) {
  supported = value;
}

export function aiModelsSupported(): boolean {
  return supported;
}

export const UNSUPPORTED_PHONE_TITLE = "The assistant can't run on this phone";

/** "Usually": ExecuTorch could also fail to load for another reason, such as an old Android version. */
export const UNSUPPORTED_PHONE_MESSAGE =
  "This is usually because the phone has a 32-bit version of Android, and the assistant needs a 64-bit one. " +
  "Downloading a model won't help. You can still save and read notes in the Notes tab.";

/** Stops a model from downloading or loading where it can't run, even if a screen forgot to check. */
export function assertAiModelsSupported() {
  if (!supported) throw new Error(`${UNSUPPORTED_PHONE_TITLE}. ${UNSUPPORTED_PHONE_MESSAGE}`);
}
