const { withAndroidStyles } = require("expo/config-plugins");

// Android 15+ (API 35): in apps that target API 35 or higher, a TextView breaks lines by how far its
// letters are drawn (their bounds). React Native 0.88 measures text by the letters' spacing (their
// advances). A line that just fits when it's measured can wrap when it's drawn. The new line has no
// room, so the last word can't be seen. Turning this off in the app's theme makes drawing match measuring.
// Remove this plugin once React Native includes react/react-native#58280 (expected in 0.89). See
// "Text can lose its last word" in docs/PLATFORM_ISSUES.md.
const ITEM_NAME = "android:useBoundsForWidth";
const THEME = "AppTheme";

function withTextLineBreaking(config) {
  return withAndroidStyles(config, (cfg) => {
    cfg.modResults = setAdvanceBasedLineBreaking(cfg.modResults);
    return cfg;
  });
}

/** Sets it to false in AppTheme, once. The attribute is from API 35, and older Android versions ignore it. */
function setAdvanceBasedLineBreaking(styles) {
  const theme = styles.resources?.style?.find((style) => style.$.name === THEME);
  if (!theme) throw new Error(`with-text-line-breaking: ${THEME} not found in styles.xml`);
  styles.resources.$ = { ...styles.resources.$, "xmlns:tools": "http://schemas.android.com/tools" };
  theme.item = [
    ...(theme.item ?? []).filter((item) => item.$.name !== ITEM_NAME),
    { $: { name: ITEM_NAME, "tools:targetApi": "35" }, _: "false" },
  ];
  return styles;
}

module.exports = withTextLineBreaking;
module.exports.setAdvanceBasedLineBreaking = setAdvanceBasedLineBreaking;
