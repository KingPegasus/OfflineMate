#!/bin/bash
# Runs freemodel (load a model, free it, twice) with an APK's libexecutorch.so on an emulated ARMv8.0 CPU.
# See docs/PLATFORM_ISSUES.md, "ExecuTorch libraries crashed older ARM phones". Runs in WSL or Linux.
# usage: run.sh <folder with freemodel and the APK's .so files> <model.pte> [cpu, default cortex-a53]
# Needs: QEMU=<qemu-aarch64-static>, ANDROID_ROOT=<folder with system/bin/linker64 and system/lib64 from an arm64 system image>
set -u
DIR=$(cd "$1" && pwd)
cp -u "$DIR/libexecutorch.so" "$DIR/libexecutorch_jni.so"   # its soname
"$QEMU" -cpu "${3:-cortex-a53}" -L "$ANDROID_ROOT" -E LD_LIBRARY_PATH="$DIR:/system/lib64" "$DIR/freemodel" "$2"
echo "EXIT $?"
