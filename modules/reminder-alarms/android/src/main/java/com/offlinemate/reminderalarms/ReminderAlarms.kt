package com.offlinemate.reminderalarms

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.notifications.notifications.interfaces.SchedulableNotificationTrigger
import expo.modules.notifications.notifications.triggers.DateTrigger
import expo.modules.notifications.service.delegates.ExpoSchedulingDelegate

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
 *   is still delivering late. Those are returned instead, and JS shows each one before removing it.
 */
internal fun restoreReminderAlarms(context: Context): List<String> {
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
        if (due == null || now - due >= OVERDUE_MS) overdue.add(request.identifier)
      } else if (next.time - now > GOING_OFF_MS) {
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
