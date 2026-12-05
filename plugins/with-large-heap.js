const { withAndroidManifest } = require("expo/config-plugins");

// Backups and restores hold the whole file several times in Java memory: the JSON, its bytes, the encrypted bytes
// and their base64 text. Android gives a normal app 192 MB of Java memory on a Pixel, so an encrypted backup with six
// 3 MB chat photos failed with an OutOfMemoryError in `OfflineMateBackupFiles.encrypt` (0.15.0, Pixel emulator).
// `largeHeap` raises the limit (576 MB there). The AI models use native memory, which this doesn't change.
function setLargeHeap(manifest) {
  const app = manifest.manifest.application?.[0];
  if (app) app.$ = { ...(app.$ ?? {}), "android:largeHeap": "true" };
  return manifest;
}

function withLargeHeap(config) {
  return withAndroidManifest(config, (cfg) => {
    cfg.modResults = setLargeHeap(cfg.modResults);
    return cfg;
  });
}

module.exports = withLargeHeap;
module.exports.setLargeHeap = setLargeHeap;
