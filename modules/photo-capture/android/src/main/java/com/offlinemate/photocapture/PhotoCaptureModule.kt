package com.offlinemate.photocapture

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.media.ExifInterface
import android.net.Uri
import android.provider.MediaStore
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/** Its own class so its name can't clash with another library's FileProvider in the merged manifest. */
class PhotoCaptureFileProvider : FileProvider()

/**
 * Takes a photo with the phone's camera app (JS side: `src/native/photo-capture.ts`).
 *
 * The camera app takes the photo and writes it to a file this app shares with it for that one photo, so OfflineMate
 * needs no camera permission (the CAMERA permission is blocked in app.json). expo-image-picker's camera always asks
 * for that permission, so it isn't used on Android.
 */
class PhotoCaptureModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("No React context")

  private var pending: Promise? = null
  private var pendingFile: File? = null

  override fun definition() = ModuleDefinition {
    Name("OfflineMatePhotoCapture")

    /** Opens the camera app. Resolves with { uri, width, height } of the photo as it's seen, or null if cancelled. */
    AsyncFunction("takePhoto") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("ERR_NO_ACTIVITY", "OfflineMate isn't open.", null)
        return@AsyncFunction
      }
      if (pending != null) {
        promise.reject("ERR_BUSY", "The camera is already open.", null)
        return@AsyncFunction
      }
      val dir = File(context.cacheDir, "camera").apply { mkdirs() }
      // Photos left from an earlier time. One that Android kept after closing the app is offered by recoverPhoto.
      dir.listFiles()?.forEach { it.delete() }
      val file = File(dir, "photo-${System.currentTimeMillis()}.jpg")
      val uri: Uri = FileProvider.getUriForFile(context, "${context.packageName}.photocapture", file)
      val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
      val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
        .putExtra(MediaStore.EXTRA_OUTPUT, uri)
        .addFlags(flags)
      // Some camera apps only get access to EXTRA_OUTPUT through the clip data.
      intent.clipData = ClipData.newRawUri("", uri)
      pending = promise
      pendingFile = file
      try {
        activity.startActivityForResult(intent, REQUEST_PHOTO)
      } catch (_: ActivityNotFoundException) {
        pending = null
        pendingFile = null
        promise.reject("NO_CAMERA_APP", "This phone has no camera app.", null)
      }
    }

    /**
     * A photo taken after Android closed OfflineMate while the camera app was open (common with a large model loaded
     * on a phone with little memory): the camera app still saved it, but the call that asked for it is gone. Returns
     * it like takePhoto, or null. The JS side attaches it and deletes the file.
     */
    Function("recoverPhoto") {
      if (pending != null) return@Function null
      val photo = File(context.cacheDir, "camera").listFiles()
        ?.filter { it.isFile && it.length() > 0 }
        ?.maxByOrNull { it.lastModified() }
      photo?.let { describe(it) }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_PHOTO) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      val file = pendingFile
      pending = null
      pendingFile = null
      // Some camera apps return OK without saving anything, so check the file itself.
      if (payload.resultCode == Activity.RESULT_OK && file != null && file.length() > 0) {
        promise.resolve(describe(file))
      } else {
        file?.delete()
        promise.resolve(null)
      }
    }
  }

  /** The photo's file:// address and its size as it's shown. */
  private fun describe(file: File): Map<String, Any> {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    // Camera apps often save the photo sideways with a note to turn it; report the size as it's shown.
    val turned = try {
      when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
        ExifInterface.ORIENTATION_ROTATE_90, ExifInterface.ORIENTATION_ROTATE_270,
        ExifInterface.ORIENTATION_TRANSPOSE, ExifInterface.ORIENTATION_TRANSVERSE -> true
        else -> false
      }
    } catch (_: Exception) {
      false
    }
    return mapOf(
      "uri" to Uri.fromFile(file).toString(),
      "width" to if (turned) bounds.outHeight else bounds.outWidth,
      "height" to if (turned) bounds.outWidth else bounds.outHeight,
    )
  }

  companion object {
    private const val REQUEST_PHOTO = 47_201
  }
}
