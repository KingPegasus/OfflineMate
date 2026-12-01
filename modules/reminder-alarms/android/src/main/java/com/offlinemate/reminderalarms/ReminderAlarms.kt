package com.offlinemate.reminderalarms

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.notifications.notifications.interfaces.SchedulableNotificationTrigger
import expo.modules.notifications.notifications.model.Notification
import expo.modules.notifications.notifications.triggers.DateTrigger
import expo.modules.notifications.service.NotificationsService
import expo.modules.notifications.service.delegates.ExpoSchedulingDelegate
import kotlin.concurrent.thread

private const val TAG = "OfflineMateReminders"

/** Reminders this close to their time are left alone, so one that's going off right now isn't touched. */
private const val GOING_OFF_MS = 5_000L

/** How late a reminder must be before it counts as overdue. */
private const val OVERDUE_MS = 60_000L

/**
 * Sets Android's alarms for saved reminders again. Android cancels an app's exact alarms when the
 * user turns off the exact-alarm permission, and all of its alarms on a force stop. Alarms set before
 * the permission was turned on also stay inexact. expo-notifications keeps its list of reminders with
 * their original times, but only sets the alarms again after a restart or an app update.
 *
 * - The same reminder reuses the same PendingIntent, which replaces its alarm, so there's never a second.
 * - It can't be done from JS: a "time interval" reminder would start counting again from now.
 * - It isn't expo's own setup: that deletes any reminder whose time has passed, including one Android
 *   is still delivering late. Those are returned instead, and shown before they're removed.
 *
 * [afterRestart]: after a restart, Android has no alarms left for the app, so any past reminder is
 * overdue. One due within a few seconds counts as overdue too: its time could pass before its alarm is
 * set, and expo deletes a past reminder instead of setting it. An app update is treated the same way. If
 * its old alarm is still there, showing the reminder cancels that alarm.
 */
internal fun restoreReminderAlarms(context: Context, afterRestart: Boolean = false): List<String> {
  val overdueMs = if (afterRestart) 0L else OVERDUE_MS
  val delegate = ExpoSchedulingDelegate(context)
  val now = System.currentTimeMillis()
  val overdue = mutableListOf<String>()
  var restored = 0
  for (request in delegate.getAllScheduledNotifications()) {
    val trigger = request.trigger as? SchedulableNotificationTrigger ?: continue
    try {
      val next = trigger.nextTriggerDate()
      if (next == null) {
        // Reminders from before 0.14.0 don't expose their time; their next date is only null once it passed.
        val due = (trigger as? DateTrigger)?.timestamp
        if (due == null || now - due >= overdueMs) overdue.add(request.identifier)
      } else if (next.time - now > GOING_OFF_MS) {
        delegate.scheduleNotification(request)
        restored++
      } else if (afterRestart && trigger is DateTrigger) {
        // Only one-time reminders: showing one removes it, and a repeating one must stay.
        overdue.add(request.identifier)
      } else if (afterRestart) {
        delegate.scheduleNotification(request)
        restored++
      }
    } catch (e: Exception) {
      Log.w(TAG, "Could not set the alarm for reminder ${request.identifier}", e)
    }
  }
  Log.i(TAG, "Set $restored reminder alarms again, ${overdue.size} overdue")
  return overdue
}

/** Sent only when the permission is turned on (Android stops the app when it's turned off), even if the app is closed. */
class ExactAlarmPermissionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED) return
    try {
      // Overdue reminders stay saved; the app shows them the next time it opens.
      restoreReminderAlarms(context.applicationContext)
    } catch (e: Exception) {
      Log.w(TAG, "Could not set the reminder alarms again", e)
    }
  }
}

/**
 * Takes over from expo-notifications after a restart or an app update (`plugins/with-reminder-restart.js`).
 * Expo deletes reminders whose time has passed without showing them, such as while the phone was off.
 */
class ReminderRestartReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action !in NotificationsService.SETUP_ACTIONS) return
    val app = context.applicationContext
    val pending = goAsync()
    thread {
      try {
        val overdue = restoreReminderAlarms(app, afterRestart = true)
        // If they can't be shown, they stay saved. The app shows them once notifications are allowed.
        if (NotificationManagerCompat.from(app).areNotificationsEnabled()) {
          val delegate = ExpoSchedulingDelegate(app)
          for (id in overdue) {
            try {
              val request = delegate.getScheduledNotification(id) ?: continue
              NotificationsService.receive(app, Notification(request))
              delegate.removeScheduledNotifications(listOf(id))
            } catch (e: Exception) {
              // It stays saved, so the app shows it the next time it opens.
              Log.w(TAG, "Could not show the missed reminder $id", e)
            }
          }
        }
      } catch (e: Exception) {
        Log.w(TAG, "Could not restore reminders after a restart or update", e)
      } finally {
        pending.finish()
      }
    }
  }
}

/** JS side: `src/utils/reminder-alarms.ts`. */
class ReminderAlarmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ReminderAlarms")

    AsyncFunction("restore") {
      val context = appContext.reactContext ?: throw IllegalStateException("No React context")
      restoreReminderAlarms(context.applicationContext)
    }
  }
}
