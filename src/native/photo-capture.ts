import { requireOptionalNativeModule } from "expo";

/**
 * The local camera module (`modules/photo-capture`): opens the phone's camera app, which saves the photo to a file it
 * gets access to for that one photo, so the app needs no camera permission. Android only; on iOS and in tests it's
 * missing, and expo-image-picker's camera is used instead.
 */
export interface PhotoCaptureNative {
  /** The photo's file:// address and its size as shown (after any turn the camera app asks for), or null if cancelled. */
  takePhoto(): Promise<{ uri: string; width: number; height: number } | null>;
  /** A photo the camera app saved after Android closed OfflineMate during takePhoto, or null. */
  recoverPhoto(): { uri: string; width: number; height: number } | null;
}

export const photoCapture = requireOptionalNativeModule<PhotoCaptureNative>("OfflineMatePhotoCapture");

/** The error code when no app on the phone can take photos. */
export const NO_CAMERA_APP = "NO_CAMERA_APP";
