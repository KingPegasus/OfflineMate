import * as FileSystem from "expo-file-system/legacy";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { NO_CAMERA_APP, photoCapture } from "@/native/photo-capture";
import { waitingForUser } from "@/utils/user-wait";

const CHAT_IMAGES_DIR = `${FileSystem.documentDirectory}chat-images`;
/** Vision encoders downscale to a few hundred px anyway; this keeps memory and storage small. */
const MAX_IMAGE_SIDE_PX = 1024;

export type PickedChatImage = { uri: string; width: number; height: number };

export type PickChatImageResult =
  | { status: "picked"; image: PickedChatImage }
  | { status: "cancelled" }
  | { status: "error"; message: string };

async function ensureChatImagesDirectory() {
  const info = await FileSystem.getInfoAsync(CHAT_IMAGES_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(CHAT_IMAGES_DIR, { intermediates: true });
  }
}

/** Longest side capped at MAX_IMAGE_SIDE_PX; undefined when the image is already small enough. */
export function resizeForVision(width: number, height: number): { width: number } | { height: number } | undefined {
  if (!width || !height || Math.max(width, height) <= MAX_IMAGE_SIDE_PX) return undefined;
  return width >= height ? { width: MAX_IMAGE_SIDE_PX } : { height: MAX_IMAGE_SIDE_PX };
}

/** Re-encodes a photo as a smaller JPEG in our chat-images folder. JPEG re-encoding also drops EXIF, such as GPS. */
async function saveChatImage(uri: string, width: number, height: number): Promise<PickedChatImage> {
  const resize = resizeForVision(width, height);
  const encoded = await manipulateAsync(uri, resize ? [{ resize }] : [], {
    compress: 0.85,
    format: SaveFormat.JPEG,
  });
  await ensureChatImagesDirectory();
  const destination = `${CHAT_IMAGES_DIR}/img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  await FileSystem.moveAsync({ from: encoded.uri, to: destination });
  return { uri: destination, width: encoded.width, height: encoded.height };
}

/**
 * Opens the system photo picker (Android Photo Picker / iOS PHPicker). Neither needs a storage or
 * photo-library permission: the user chooses one image and the app only gets that file, so no
 * permission prompt is shown and none is declared. The copy is re-encoded as JPEG, which also drops
 * EXIF metadata such as GPS location, and stays in the app's private storage.
 */
export async function pickChatImage(): Promise<PickChatImageResult> {
  try {
    // waitingForUser: Android reports the picker as leaving the app, which must not free the model.
    const result = await waitingForUser(
      ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: false,
        allowsEditing: false,
        exif: false,
        quality: 1,
      }),
    );
    if (result.canceled || !result.assets?.[0]) return { status: "cancelled" };
    const asset = result.assets[0];
    return { status: "picked", image: await saveChatImage(asset.uri, asset.width, asset.height) };
  } catch (err) {
    console.warn("[OfflineMate] Image pick failed:", err);
    return {
      status: "error",
      message: "Could not open that image. Try a different photo (JPEG or PNG work best).",
    };
  }
}

const CAMERA_FAILED = "Could not take a photo. Try again, or pick one from your photos.";

/**
 * Takes a photo for the chat. On Android the phone's camera app takes it and saves it to a file shared for that one
 * photo, so no camera permission is needed (`modules/photo-capture`). On iOS the camera needs the camera permission,
 * which iOS asks for the first time. The photo is re-encoded like a picked one and isn't saved to the gallery.
 */
export async function takeChatPhoto(): Promise<PickChatImageResult> {
  try {
    if (photoCapture) {
      // waitingForUser: the camera app takes the screen, which must not free the model.
      const photo = await waitingForUser(photoCapture.takePhoto());
      if (!photo) return { status: "cancelled" };
      try {
        return { status: "picked", image: await saveChatImage(photo.uri, photo.width, photo.height) };
      } finally {
        void FileSystem.deleteAsync(photo.uri, { idempotent: true }).catch(() => undefined);
      }
    }
    const permission = await waitingForUser(ImagePicker.requestCameraPermissionsAsync());
    if (!permission.granted) {
      return { status: "error", message: "Allow camera access in Settings to take photos for the chat." };
    }
    const result = await waitingForUser(
      ImagePicker.launchCameraAsync({ mediaTypes: ["images"], allowsEditing: false, exif: false, quality: 1 }),
    );
    if (result.canceled || !result.assets?.[0]) return { status: "cancelled" };
    const asset = result.assets[0];
    return { status: "picked", image: await saveChatImage(asset.uri, asset.width, asset.height) };
  } catch (err) {
    console.warn("[OfflineMate] Taking a photo failed:", err);
    const code = (err as { code?: string } | null)?.code;
    return { status: "error", message: code === NO_CAMERA_APP ? "This phone has no camera app." : CAMERA_FAILED };
  }
}

/**
 * A camera photo whose app finished after Android closed OfflineMate (Android): saved like a taken photo, or null.
 * Without this, the photo was lost without a word, which is likely with a large model on a phone with little memory.
 */
export async function recoverCameraPhoto(): Promise<PickedChatImage | null> {
  let photo: { uri: string; width: number; height: number } | null = null;
  try {
    photo = photoCapture?.recoverPhoto() ?? null;
    if (!photo) return null;
    console.log("[OfflineMate] Recovered a camera photo taken while the app was closed");
    return await saveChatImage(photo.uri, photo.width, photo.height);
  } catch (err) {
    console.warn("[OfflineMate] Recovering a camera photo failed:", err);
    return null;
  } finally {
    if (photo) void FileSystem.deleteAsync(photo.uri, { idempotent: true }).catch(() => undefined);
  }
}

/** Only files inside our own chat-images folder are ever deleted. */
function isOwnChatImage(uri: string) {
  return uri.startsWith(`${CHAT_IMAGES_DIR}/`);
}

/** The file name of one of our chat photos ("img-….jpg"), or null for anything else. For backups. */
export function chatImageName(uri: string | undefined): string | null {
  if (!uri || !isOwnChatImage(uri)) return null;
  const name = uri.slice(CHAT_IMAGES_DIR.length + 1);
  return /^img-[\w-]+\.jpg$/.test(name) ? name : null;
}

export function readChatImageBase64(name: string): Promise<string> {
  return FileSystem.readAsStringAsync(`${CHAT_IMAGES_DIR}/${name}`, { encoding: FileSystem.EncodingType.Base64 });
}

/** Saves a photo from a backup and returns its path. A file with that name is already the same photo. */
export async function writeChatImageBase64(name: string, data: string): Promise<string> {
  await ensureChatImagesDirectory();
  const uri = `${CHAT_IMAGES_DIR}/${name}`;
  if (!(await FileSystem.getInfoAsync(uri)).exists) {
    await FileSystem.writeAsStringAsync(uri, data, { encoding: FileSystem.EncodingType.Base64 });
  }
  return uri;
}

export async function deleteChatImages(uris: (string | undefined)[]) {
  for (const uri of uris) {
    if (!uri || !isOwnChatImage(uri)) continue;
    try {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch (err) {
      console.warn("[OfflineMate] Could not delete chat image:", err);
    }
  }
}

/**
 * Photos saved this recently are never pruned. They can be attached but not sent yet: a camera photo recovered
 * when Chat opens, or one picked straight away, is saved while the prune runs (found reviewing 0.15.0).
 */
export const PRUNE_KEEP_RECENT_MS = 10 * 60 * 1000;

/** When a chat photo was saved, from its name ("img-<time>-<random>.jpg"), or null. */
function savedAt(name: string): number | null {
  const m = /^img-(\d{12,})-/.exec(name);
  return m ? Number(m[1]) : null;
}

/**
 * Deletes copies no saved message points to: a photo attached but never sent (the app was closed
 * first), or chats that weren't kept because "Keep chat history" is off. Run only once the saved
 * chats have loaded, or it would delete photos that are still in a chat.
 */
export async function pruneUnreferencedChatImages(
  referencedUris: (string | undefined)[],
  now: number = Date.now(),
): Promise<number> {
  try {
    const info = await FileSystem.getInfoAsync(CHAT_IMAGES_DIR);
    if (!info.exists) return 0;
    const referenced = new Set(referencedUris.filter(Boolean));
    const names = await FileSystem.readDirectoryAsync(CHAT_IMAGES_DIR);
    const orphans = names
      .filter((name) => (savedAt(name) ?? 0) < now - PRUNE_KEEP_RECENT_MS)
      .map((name) => `${CHAT_IMAGES_DIR}/${name}`)
      .filter((uri) => !referenced.has(uri));
    await deleteChatImages(orphans);
    return orphans.length;
  } catch (err) {
    console.warn("[OfflineMate] Could not prune chat images:", err);
    return 0;
  }
}
