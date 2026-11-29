package com.offlinemate.downloadkeepalive

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS side: `src/ai/download-keepalive.ts`. */
class DownloadKeepAliveModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("No React context")

  override fun definition() = ModuleDefinition {
    Name("DownloadKeepAlive")

    /** Starts the service. Returns false when Android refuses (app already in the background). */
    Function("start") { title: String, text: String ->
      val intent = Intent(context, DownloadKeepAliveService::class.java)
        .putExtra(DownloadKeepAliveService.EXTRA_TITLE, title)
        .putExtra(DownloadKeepAliveService.EXTRA_TEXT, text)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        true
      } catch (e: Exception) {
        Log.w(DownloadKeepAliveService.TAG, "Could not start the download service", e)
        false
      }
    }

    /** Updates the notification; percent < 0 shows an indeterminate bar. */
    Function("update") { title: String, text: String, percent: Int ->
      if (!DownloadKeepAliveService.running) return@Function
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.notify(
        DownloadKeepAliveService.NOTIFICATION_ID,
        DownloadKeepAliveService.buildNotification(context, title, text, percent),
      )
    }

    Function("stop") {
      context.stopService(Intent(context, DownloadKeepAliveService::class.java))
    }
  }
}
