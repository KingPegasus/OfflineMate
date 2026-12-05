import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync } from "expo-image-manipulator";
import { toRuntimeMessages, turnSendsImage } from "@/ai/llm-engine";
import {
  getModelsForTier,
  getVisionModelsForTier,
  OLD_TIER_DEFAULT_IDS,
  modelSupportsVision,
  resolveModelForTier,
  visionUnsupportedMessage,
} from "@/ai/model-registry";
import {
  deleteChatImages,
  pickChatImage,
  pruneUnreferencedChatImages,
  recoverCameraPhoto,
  resizeForVision,
  takeChatPhoto,
} from "@/utils/chat-images";
import { photoCapture } from "@/native/photo-capture";
import type { ChatMessage } from "@/types/assistant";

const msg = (role: ChatMessage["role"], content: string, imageUri?: string): ChatMessage => ({
  id: `${role}-${content}`,
  role,
  content,
  createdAt: 0,
  ...(imageUri ? { imageUri } : {}),
});

describe("vision models in the registry", () => {
  it("offers a vision model on every tier", () => {
    expect(getVisionModelsForTier("lite").map((m) => m.id)).toEqual(["lfm2.5-vl-450m"]);
    expect(getVisionModelsForTier("standard").map((m) => m.id)).toEqual(["lfm2.5-vl-1.6b", "lfm3-vl-2b"]);
    expect(getVisionModelsForTier("full").map((m) => m.id)).toEqual(["lfm2.5-vl-1.6b", "lfm3-vl-2b"]);
  });

  it("names Smartest's photo models for a text-only one", () => {
    expect(visionUnsupportedMessage("full", "lfm2.5-2.6b")).toContain("pick LFM 2.5 VL 1.6B or LFM3 VL 2B for Smartest");
  });

  it("makes a photo model the default on every tier, keeping the old text-only defaults as choices", () => {
    for (const tier of ["lite", "standard", "full"] as const) {
      expect(modelSupportsVision(resolveModelForTier(tier, null))).toBe(true);
      const old = resolveModelForTier(tier, OLD_TIER_DEFAULT_IDS[tier]);
      // Balanced's and Smartest's old defaults, Gemma 4 E2B and Qwen 3 4B, were removed in 0.15.0.
      if (tier !== "lite") {
        expect(old.id).toBe(resolveModelForTier(tier, null).id);
        continue;
      }
      expect(old.id).toBe(OLD_TIER_DEFAULT_IDS[tier]);
      expect(modelSupportsVision(old)).toBe(false);
    }
    expect(getModelsForTier("standard").filter(modelSupportsVision)).toHaveLength(2);
  });

  it("explains which model to pick when the active one is text-only", () => {
    expect(visionUnsupportedMessage("standard", "lfm2.5-vl-1.6b")).toBeNull();
    expect(visionUnsupportedMessage("standard", null)).toBeNull();
    const message = visionUnsupportedMessage("standard", "qwen3-1.7b");
    expect(message).toContain("Qwen 3 1.7B can only read text");
    expect(message).toContain("LFM 2.5 VL 1.6B or LFM3 VL 2B for Balanced in Settings");
  });

  it("carries the model card sampling overrides", () => {
    expect(resolveModelForTier("lite", "lfm2.5-vl-450m").generationOverrides).toEqual({ temperature: 0.1 });
  });
});

describe("toRuntimeMessages", () => {
  const history = [
    msg("system", "sys"),
    msg("user", "old photo", "file:///docs/chat-images/a.jpg"),
    msg("assistant", "a cat"),
    msg("user", "new photo", "file:///docs/chat-images/b.jpg"),
  ];

  it("sends only the newest image as mediaPath", () => {
    const out = toRuntimeMessages(history, true);
    expect(out.filter((m) => m.mediaPath)).toEqual([
      { role: "user", content: "new photo", mediaPath: "file:///docs/chat-images/b.jpg" },
    ]);
  });

  it("keeps the photo for one follow-up question, then drops it", () => {
    const followUp = [...history, msg("assistant", "a dog"), msg("user", "what colour is it?")];
    expect(toRuntimeMessages(followUp, true).filter((m) => m.mediaPath)).toHaveLength(1);
    const later = [...followUp, msg("assistant", "brown"), msg("user", "write a haiku about autumn")];
    expect(toRuntimeMessages(later, true).some((m) => m.mediaPath)).toBe(false);
  });

  it("sends no images to a text-only model", () => {
    expect(toRuntimeMessages(history, false).some((m) => m.mediaPath)).toBe(false);
  });
});

describe("chat images", () => {
  it("caps the longest side at 1024 px", () => {
    expect(resizeForVision(4000, 3000)).toEqual({ width: 1024 });
    expect(resizeForVision(3000, 4000)).toEqual({ height: 1024 });
    expect(resizeForVision(800, 600)).toBeUndefined();
  });

  it("returns cancelled when the picker is dismissed", async () => {
    await expect(pickChatImage()).resolves.toEqual({ status: "cancelled" });
  });

  it("re-encodes the picked photo as JPEG into app storage", async () => {
    vi.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: "content://picker/1", width: 4032, height: 3024 }],
    } as never);
    const result = await pickChatImage();
    expect(manipulateAsync).toHaveBeenCalledWith("content://picker/1", [{ resize: { width: 1024 } }], {
      compress: 0.85,
      format: "jpeg",
    });
    expect(result.status).toBe("picked");
    if (result.status === "picked") {
      expect(result.image.uri).toMatch(/^file:\/\/\/docs\/chat-images\/img-.+\.jpg$/);
    }
  });

  it("takes a photo with the camera app on Android, without the camera permission, and deletes the camera's copy", async () => {
    vi.mocked(photoCapture!.takePhoto).mockResolvedValueOnce({ uri: "file:///cache/camera/photo-1.jpg", width: 3024, height: 4032 });
    const result = await takeChatPhoto();
    expect(ImagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    expect(manipulateAsync).toHaveBeenCalledWith("file:///cache/camera/photo-1.jpg", [{ resize: { height: 1024 } }], {
      compress: 0.85,
      format: "jpeg",
    });
    expect(result.status).toBe("picked");
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith("file:///cache/camera/photo-1.jpg", { idempotent: true });
  });

  it("treats closing the camera as cancelled, and explains a phone with no camera app", async () => {
    await expect(takeChatPhoto()).resolves.toEqual({ status: "cancelled" });
    vi.mocked(photoCapture!.takePhoto).mockRejectedValueOnce(Object.assign(new Error("none"), { code: "NO_CAMERA_APP" }));
    await expect(takeChatPhoto()).resolves.toEqual({ status: "error", message: "This phone has no camera app." });
  });

  it("keeps a camera photo taken after Android closed the app, and deletes the camera's copy", async () => {
    await expect(recoverCameraPhoto()).resolves.toBeNull();
    vi.mocked(photoCapture!.recoverPhoto).mockReturnValueOnce({ uri: "file:///cache/camera/photo-2.jpg", width: 4032, height: 3024 });
    const image = await recoverCameraPhoto();
    expect(image?.uri).toMatch(/chat-images\/img-.+\.jpg$/);
    expect(manipulateAsync).toHaveBeenCalledWith("file:///cache/camera/photo-2.jpg", [{ resize: { width: 1024 } }], expect.anything());
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith("file:///cache/camera/photo-2.jpg", { idempotent: true });
  });

  it("deletes only files inside the chat-images folder", async () => {
    await deleteChatImages(["file:///docs/chat-images/a.jpg", "file:///docs/models/x.pte", undefined]);
    expect(FileSystem.deleteAsync).toHaveBeenCalledTimes(1);
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith("file:///docs/chat-images/a.jpg", { idempotent: true });
  });

  it("prunes copies no saved message points to", async () => {
    vi.mocked(FileSystem.readDirectoryAsync).mockResolvedValueOnce(["kept.jpg", "unsent.jpg"]);
    const removed = await pruneUnreferencedChatImages(["file:///docs/chat-images/kept.jpg", undefined]);
    expect(removed).toBe(1);
    expect(FileSystem.deleteAsync).toHaveBeenCalledTimes(1);
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith("file:///docs/chat-images/unsent.jpg", { idempotent: true });
  });

  it("keeps photos saved in the last few minutes, which can still be waiting to be sent", async () => {
    // Found reviewing 0.15.0: a camera photo recovered as Chat opened was saved while this ran, then deleted.
    const now = 1_800_000_000_000;
    const old = `img-${now - 11 * 60_000}-abc123.jpg`;
    const recovered = `img-${now + 500}-def456.jpg`;
    const recent = `img-${now - 60_000}-ghi789.jpg`;
    vi.mocked(FileSystem.readDirectoryAsync).mockResolvedValueOnce([old, recovered, recent]);
    expect(await pruneUnreferencedChatImages([], now)).toBe(1);
    expect(FileSystem.deleteAsync).toHaveBeenCalledTimes(1);
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(`file:///docs/chat-images/${old}`, { idempotent: true });
  });
});

// Photo questions get longer for the first words (4 minutes instead of 3): reading the image comes first.
describe("turnSendsImage", () => {
  const user = (content: string, imageUri?: string) => ({
    id: content,
    role: "user" as const,
    content,
    createdAt: 0,
    ...(imageUri ? { imageUri } : {}),
  });
  const reply = (content: string) => ({ id: content, role: "assistant" as const, content, createdAt: 0 });

  it("is true for the photo's own question and the follow-up right after", () => {
    expect(turnSendsImage([user("What is this?", "file:///menu.jpg")])).toBe(true);
    expect(turnSendsImage([user("What is this?", "file:///menu.jpg"), reply("A menu."), user("And the latte?")])).toBe(true);
  });

  it("is false once the photo is no longer sent, and for text-only chats", () => {
    expect(
      turnSendsImage([
        user("What is this?", "file:///menu.jpg"),
        reply("A menu."),
        user("And the latte?"),
        reply("$4.20"),
        user("Thanks"),
      ]),
    ).toBe(false);
    expect(turnSendsImage([user("Hello")])).toBe(false);
  });
});
