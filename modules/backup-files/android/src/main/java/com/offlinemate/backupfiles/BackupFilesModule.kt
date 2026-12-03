package com.offlinemate.backupfiles

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.FileOutputStream
import java.security.SecureRandom
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * Backup files for OfflineMate (JS side: `src/native/backup-files.ts`).
 *
 * - Android's own "Save as" and "Open" dialogs (ACTION_CREATE_DOCUMENT / ACTION_OPEN_DOCUMENT), so the user can
 *   pick Google Drive, Downloads or any other place. Google Drive isn't offered by the folder picker
 *   (ACTION_OPEN_DOCUMENT_TREE), so backups are single files.
 * - Keeping permission to a saved file, so weekly backups can write a new copy to it.
 * - Reading and writing the file as text.
 * - AES-256-GCM encryption with a key from PBKDF2-HMAC-SHA256, using Android's own crypto.
 *
 * Nothing here uses the network: if the user picks Google Drive, the Drive app uploads the file.
 */
class BackupFilesModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("No React context")

  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("OfflineMateBackupFiles")

    /** Opens "Save as". Resolves with the new file's content:// address, or null if cancelled. */
    AsyncFunction("chooseSaveLocation") { suggestedName: String, mimeType: String, initialUri: String?, promise: Promise ->
      val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType(mimeType)
        .putExtra(Intent.EXTRA_TITLE, suggestedName)
      // Where the screen opens. Android accepts a provider's root (such as Google Drive's); if it doesn't know it,
      // the screen opens where it usually does.
      if (initialUri != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(initialUri))
      }
      start(intent, REQUEST_SAVE, promise)
    }

    /** Opens "Open". Resolves with the chosen file's content:// address, or null if cancelled. */
    AsyncFunction("chooseBackupFile") { initialUri: String?, promise: Promise ->
      // Any type: Google Drive and other apps often label a backup as application/octet-stream.
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType("*/*")
      if (initialUri != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(initialUri))
      }
      start(intent, REQUEST_OPEN, promise)
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_SAVE && payload.requestCode != REQUEST_OPEN) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      val uri = payload.data?.data
      if (payload.resultCode != Activity.RESULT_OK || uri == null) {
        promise.resolve(null)
        return@OnActivityResult
      }
      if (payload.requestCode == REQUEST_SAVE) {
        // Keep write access after restarts, for weekly backups. Some apps don't offer it; then each backup
        // needs "Save as" again, which the JS side notices with canWrite().
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        try {
          context.contentResolver.takePersistableUriPermission(uri, flags)
        } catch (_: SecurityException) {
        }
      }
      promise.resolve(uri.toString())
    }

    /** Replaces the file's contents. Throws if the app can no longer write to it. */
    AsyncFunction("writeText") { uri: String, text: String ->
      val target = Uri.parse(uri)
      val resolver = context.contentResolver
      val bytes = outOfMemoryIsTooBig { text.toByteArray(Charsets.UTF_8) }
      // "wt" empties the file first. Some apps only accept "w", which may leave the end of a longer old backup
      // behind; so the file is cut to the new length afterwards, where the app allows it (a stream that's
      // uploaded as a whole, as cloud apps often give, starts empty anyway).
      val pfd = try {
        resolver.openFileDescriptor(target, "wt")
      } catch (_: Exception) {
        null
      } ?: resolver.openFileDescriptor(target, "w") ?: throw FileException("Couldn't open the backup file for writing.")
      pfd.use {
        FileOutputStream(it.fileDescriptor).use { out ->
          out.write(bytes)
          out.flush()
          try {
            out.channel.truncate(bytes.size.toLong())
          } catch (_: Exception) {
          }
        }
      }
      // Return nothing: the last expression above is a FileChannel, which can't be sent back to JavaScript.
      Unit
    }

    AsyncFunction("readText") { uri: String, maxBytes: Int ->
      // The file is held about five times over while it's read: the bytes, the growing buffer, a copy and the text.
      // That has to fit in the app's Java memory (its heap limit), which is much smaller than the phone's free RAM:
      // checking free RAM let large backups through to an OutOfMemoryError (found reviewing 0.15.0).
      val size = fileSize(Uri.parse(uri))
      val memory = ActivityManager.MemoryInfo().also {
        (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(it)
      }
      if (size != null && (size * READ_COPIES > freeJavaMemory() || size * 4 > memory.availMem)) throw TooBigException()
      val stream = context.contentResolver.openInputStream(Uri.parse(uri))
        ?: throw FileException("Couldn't open the backup file.")
      outOfMemoryIsTooBig {
        stream.use { input ->
          val bytes = input.readNBytesCompat(maxBytes + 1)
          if (bytes.size > maxBytes) throw FileException("This file is too big to be an OfflineMate backup.")
          String(bytes, Charsets.UTF_8)
        }
      }
    }

    /** True while the app still has write permission for a file it saved. */
    Function("canWrite") { uri: String ->
      context.contentResolver.persistedUriPermissions.any { it.uri.toString() == uri && it.isWritePermission }
    }

    Function("forget") { uri: String ->
      try {
        context.contentResolver.releasePersistableUriPermission(
          Uri.parse(uri),
          Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
        )
      } catch (_: SecurityException) {
      }
    }

    /** The file's name as the user sees it, or null. */
    Function("displayName") { uri: String ->
      try {
        context.contentResolver.query(Uri.parse(uri), arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
          if (it.moveToFirst()) it.getString(0) else null
        }
      } catch (_: Exception) {
        null
      }
    }

    Function("randomBytes") { count: Int ->
      val bytes = ByteArray(count)
      SecureRandom().nextBytes(bytes)
      b64(bytes)
    }

    /** PBKDF2-HMAC-SHA256, 256-bit key. Slow on purpose, so it runs off the main thread. */
    AsyncFunction("deriveKey") { password: String, saltB64: String, iterations: Int ->
      val spec = PBEKeySpec(password.toCharArray(), unb64(saltB64), iterations, 256)
      try {
        b64(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded)
      } finally {
        spec.clearPassword()
      }
    }

    AsyncFunction("encrypt") { text: String, keyB64: String, nonceB64: String ->
      outOfMemoryIsTooBig { b64(cipher(Cipher.ENCRYPT_MODE, keyB64, nonceB64).doFinal(text.toByteArray(Charsets.UTF_8))) }
    }

    /** Throws WRONG_PASSWORD when the key is wrong or the data was changed. */
    AsyncFunction("decrypt") { dataB64: String, keyB64: String, nonceB64: String ->
      try {
        outOfMemoryIsTooBig { String(cipher(Cipher.DECRYPT_MODE, keyB64, nonceB64).doFinal(unb64(dataB64)), Charsets.UTF_8) }
      } catch (_: AEADBadTagException) {
        throw WrongPasswordException()
      }
    }
  }

  private fun start(intent: Intent, requestCode: Int, promise: Promise) {
    val activity = appContext.currentActivity
    if (activity == null) {
      promise.reject("ERR_NO_ACTIVITY", "OfflineMate isn't open.", null)
      return
    }
    if (pending != null) {
      promise.reject("ERR_BUSY", "A file dialog is already open.", null)
      return
    }
    pending = promise
    try {
      activity.startActivityForResult(intent, requestCode)
    } catch (e: Exception) {
      pending = null
      promise.reject("ERR_NO_PICKER", "This phone has no app for choosing files.", e)
    }
  }

  private fun cipher(mode: Int, keyB64: String, nonceB64: String): Cipher =
    Cipher.getInstance("AES/GCM/NoPadding").apply {
      init(mode, SecretKeySpec(unb64(keyB64), "AES"), GCMParameterSpec(128, unb64(nonceB64)))
    }

  private fun b64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)

  private fun unb64(text: String) = Base64.decode(text, Base64.NO_WRAP)

  private fun java.io.InputStream.readNBytesCompat(limit: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(64 * 1024)
    var total = 0
    while (total < limit) {
      val n = read(buffer, 0, minOf(buffer.size, limit - total))
      if (n < 0) break
      out.write(buffer, 0, n)
      total += n
    }
    return out.toByteArray()
  }

  /** What the app's Java memory can still grow by. */
  private fun freeJavaMemory(): Long {
    val runtime = Runtime.getRuntime()
    return runtime.maxMemory() - (runtime.totalMemory() - runtime.freeMemory())
  }

  /** Reports running out of Java memory as TOO_BIG_FOR_MEMORY, so the app can say the backup is too big. */
  private inline fun <T> outOfMemoryIsTooBig(block: () -> T): T =
    try {
      block()
    } catch (_: OutOfMemoryError) {
      throw TooBigException()
    }

  private fun fileSize(uri: Uri): Long? =
    try {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use {
        if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null
      }
    } catch (_: Exception) {
      null
    }

  private class TooBigException : CodedException("TOO_BIG_FOR_MEMORY", "This backup is too big for the memory free now (OutOfMemoryError).", null)

  private class FileException(message: String) : CodedException("ERR_BACKUP_FILE", message, null)

  private class WrongPasswordException : CodedException("WRONG_PASSWORD", "Wrong password, or the file was changed.", null)

  companion object {
    private const val REQUEST_SAVE = 47_101
    private const val REQUEST_OPEN = 47_102
    /** How many times over a file is held in Java memory while it's read. */
    private const val READ_COPIES = 5
  }
}
