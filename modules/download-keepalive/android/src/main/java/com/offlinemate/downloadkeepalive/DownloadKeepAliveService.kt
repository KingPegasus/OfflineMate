package com.offlinemate.downloadkeepalive

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log

/**
 * Keeps OfflineMate running while a model downloads, so switching to another app doesn't stop it.
 *
 * The download itself runs in the app (expo-file-system's OkHttp downloader). Without this, Android
 * and phone makers' battery savers freeze or close a backgrounded app after a while, which cut the
 * multi-GB download off (tester report, 0.12.0). A foreground service with a progress notification
 * tells Android the app is busy with something the user started; the wake and Wi-Fi locks keep the
 * CPU and Wi-Fi up when the screen turns off. It downloads nothing and stops when the app says the
 * downloads are done (or cancelled).
 */
class DownloadKeepAliveService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null
  private var wifiLock: WifiManager.WifiLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = buildNotification(
      this,
      intent?.getStringExtra(EXTRA_TITLE) ?: "Downloading",
      intent?.getStringExtra(EXTRA_TEXT) ?: "",
      -1,
    )
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (e: Exception) {
      // Android 12+ refuses when the app is already in the background; the download still runs
      // while the app is open.
      Log.w(TAG, "Could not start the download service", e)
      stopSelf()
      return START_NOT_STICKY
    }
    acquireLocks()
    running = true
    return START_NOT_STICKY
  }

  private fun acquireLocks() {
    if (wakeLock == null) {
      val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
      // Timeout as a backstop if the app dies without stopping the service.
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "OfflineMate:modelDownload").apply {
        setReferenceCounted(false)
        acquire(LOCK_TIMEOUT_MS)
      }
    }
    if (wifiLock == null) {
      val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      @Suppress("DEPRECATION")
      val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        WifiManager.WIFI_MODE_FULL_HIGH_PERF
      } else {
        WifiManager.WIFI_MODE_FULL
      }
      wifiLock = wm.createWifiLock(mode, "OfflineMate:modelDownload").apply {
        setReferenceCounted(false)
        acquire()
      }
    }
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    // Android 15 limits dataSync services to 6 hours a day; a model download is far shorter.
    Log.w(TAG, "Download service timed out")
    stopSelf()
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    // The app was swiped away: its download is gone, so don't keep a notification for it.
    stopSelf()
  }

  override fun onDestroy() {
    running = false
    try { wakeLock?.takeIf { it.isHeld }?.release() } catch (_: Exception) {}
    try { wifiLock?.takeIf { it.isHeld }?.release() } catch (_: Exception) {}
    wakeLock = null
    wifiLock = null
    super.onDestroy()
  }

  companion object {
    const val TAG = "OfflineMateDownload"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val NOTIFICATION_ID = 4107
    private const val CHANNEL_ID = "model-downloads"
    private const val LOCK_TIMEOUT_MS = 3L * 60 * 60 * 1000

    @Volatile
    var running = false
      private set

    fun buildNotification(context: Context, title: String, text: String, percent: Int): Notification {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL_ID) == null) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL_ID, "Model downloads", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shows progress while OfflineMate downloads its assistant"
            setShowBadge(false)
          },
        )
      }
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val tap = launch?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      }
      @Suppress("DEPRECATION")
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL_ID)
      } else {
        Notification.Builder(context)
      }
      builder
        .setSmallIcon(android.R.drawable.stat_sys_download)
        .setContentTitle(title)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setProgress(100, percent.coerceIn(0, 100), percent < 0)
      if (text.isNotEmpty()) builder.setContentText(text)
      if (tap != null) builder.setContentIntent(tap)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
      }
      return builder.build()
    }
  }
}
