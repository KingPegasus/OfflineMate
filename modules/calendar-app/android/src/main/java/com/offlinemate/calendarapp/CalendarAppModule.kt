package com.offlinemate.calendarapp

import android.content.ActivityNotFoundException
import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Opens the phone's calendar app (Samsung Calendar, Google Calendar…) with Android's calendar category, so only
 * calendar apps can answer. A `content://com.android.calendar/time/…` link was also offered to Google Messages,
 * Samsung Messages and Google Search on a Samsung S23, and opened Messages on an emulator.
 */
class CalendarAppModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OfflineMateCalendarApp")

    /** False when no calendar app is installed or it couldn't be opened. */
    Function("open") {
      val context = appContext.currentActivity ?: appContext.reactContext ?: return@Function false
      val intent = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_CALENDAR)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(intent)
        true
      } catch (e: ActivityNotFoundException) {
        false
      } catch (e: SecurityException) {
        false
      }
    }
  }
}
