// Empty stand-ins for Android's libjnigraphics.so and libandroid.so. Without Android's library namespaces, the real
// ones pull in libhwui, whose protobuf clashes with the one inside libexecutorch.so. Loading a model doesn't use them.
extern "C" int AndroidBitmap_getInfo(...) { return -1; }
extern "C" int AndroidBitmap_lockPixels(...) { return -1; }
extern "C" int AndroidBitmap_unlockPixels(...) { return -1; }
