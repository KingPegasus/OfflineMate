const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

// After a restart or an app update, expo-notifications deletes reminders whose time has passed without
// showing them, so one that came due while the phone was off was lost. This stops its receiver getting
// those events. ReminderRestartReceiver (modules/reminder-alarms) gets them instead, and shows missed
// reminders before removing them. Every other notification event still goes to Expo.
// Don't use this plugin without that receiver: reminders wouldn't be set again after a restart.
const EXPO_RECEIVER = "expo.modules.notifications.service.NotificationsService";
const EXPO_ACTION = "expo.modules.notifications.NOTIFICATION_EVENT";

function replaceExpoReceiver(application) {
  const others = (application.receiver ?? []).filter((r) => r.$["android:name"] !== EXPO_RECEIVER);
  application.receiver = [
    ...others,
    {
      $: {
        "android:name": EXPO_RECEIVER,
        "android:enabled": "true",
        "android:exported": "false",
        // Otherwise the restart and update events from Expo's own manifest would be added back.
        "tools:node": "replace",
      },
      "intent-filter": [
        { $: { "android:priority": "-1" }, action: [{ $: { "android:name": EXPO_ACTION } }] },
      ],
    },
  ];
  return application;
}

function withReminderRestart(config) {
  return withAndroidManifest(config, (cfg) => {
    AndroidConfig.Manifest.ensureToolsAvailable(cfg.modResults);
    replaceExpoReceiver(AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults));
    return cfg;
  });
}

module.exports = withReminderRestart;
module.exports.replaceExpoReceiver = replaceExpoReceiver;
module.exports.EXPO_RECEIVER = EXPO_RECEIVER;
module.exports.EXPO_ACTION = EXPO_ACTION;
