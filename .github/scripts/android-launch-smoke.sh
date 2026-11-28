#!/usr/bin/env bash
set -euo pipefail

apk=${1:?Pass the standalone APK path}
evidence="$RUNNER_TEMP/almostflow-android-evidence"
export ANDROID_AVD_HOME="$RUNNER_TEMP/almostflow-android-avd"
mkdir -p "$evidence" "$ANDROID_AVD_HOME"

adb=("$ANDROID_HOME/platform-tools/adb" -s emulator-5554)
app=dev.almostflow.mobile
component="$app/.MainActivity"
remote_dump=/sdcard/almostflow-smoke.xml

# Called by the EXIT trap.
# shellcheck disable=SC2329
capture() {
  local result=$?
  trap - EXIT
  if [[ $result -ne 0 ]]; then
    timeout 10s "${adb[@]}" logcat -d -t 500 > "$evidence/logcat.txt" 2>&1 || true
  fi
  timeout 10s "${adb[@]}" exec-out screencap -p > "$evidence/screen.png" 2>/dev/null || true
  timeout 10s "${adb[@]}" emu kill >/dev/null 2>&1 || true
  exit "$result"
}
trap capture EXIT

printf 'no\n' | "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd \
  --name almostflow-smoke --package 'system-images;android-36;google_apis;x86_64' --device pixel_6

# The smoke installs one APK on a clean device.
config="$ANDROID_AVD_HOME/almostflow-smoke.avd/config.ini"
sed -i '/^disk\.dataPartition\.size[[:space:]]*=/d' "$config"
printf 'disk.dataPartition.size=2048M\n' >> "$config"
"$ANDROID_HOME/emulator/emulator" @almostflow-smoke -port 5554 \
  -accel on -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader \
  > "$evidence/emulator.log" 2>&1 &

timeout 150s "${adb[@]}" wait-for-device
for _ in {1..60}; do
  if [[ "$(timeout 5s "${adb[@]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then
    break
  fi
  sleep 2
done
[[ "$(timeout 5s "${adb[@]}" shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] || {
  echo "::error::Android emulator did not finish booting"
  exit 1
}

"${adb[@]}" shell wm dismiss-keyguard
"${adb[@]}" shell settings put global window_animation_scale 0
"${adb[@]}" shell settings put global transition_animation_scale 0
"${adb[@]}" shell settings put global animator_duration_scale 0
# System crash dialogs can cover the foreground app on a loaded CI emulator.
"${adb[@]}" shell settings put global hide_error_dialogs 1
"${adb[@]}" shell settings put global show_first_crash_dialog 0
"${adb[@]}" shell input keyevent KEYCODE_BACK
"${adb[@]}" shell wm size 720x1280
"${adb[@]}" shell wm density 320
sleep 5
timeout 60s "${adb[@]}" install "$apk"
timeout 35s "${adb[@]}" shell am start -W -n "$component" | tee "$evidence/launch.txt"
grep -Eq '^Status: ok[[:space:]]*$' "$evidence/launch.txt"

for _ in {1..12}; do
  if timeout 10s "${adb[@]}" shell uiautomator dump "$remote_dump" >/dev/null 2>&1 &&
    timeout 10s "${adb[@]}" pull "$remote_dump" "$evidence/window.xml" >/dev/null &&
    python3 - "$app" "$evidence/window.xml" <<'PY'
import sys
import xml.etree.ElementTree as ET

package, filename = sys.argv[1:]
labels = set()
for node in ET.parse(filename).iter("node"):
    if node.get("package") == package:
        labels.update(node.get(attr, "") for attr in ("text", "content-desc"))
expected = {"almostflow.", "Sign in", "Email", "Password"}
sys.exit(0 if expected <= labels else 1)
PY
  then
    "${adb[@]}" shell dumpsys activity activities > "$evidence/activities.txt"
    grep -E 'topResumedActivity|mResumedActivity' "$evidence/activities.txt" > "$evidence/resumed.txt"
    grep -F "$component" "$evidence/resumed.txt"
    echo "Verified foreground Android app and bundled sign-in UI."
    exit 0
  fi
  if [[ -s "$evidence/window.xml" ]]; then
    if coordinates=$(python3 - "$evidence/window.xml" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

nodes = list(ET.parse(sys.argv[1]).iter("node"))
if any(node.get("text") == "System UI isn't responding" for node in nodes):
    for node in nodes:
        if node.get("text") == "Wait":
            bounds = [int(value) for value in re.findall(r"\d+", node.get("bounds", ""))]
            if len(bounds) == 4:
                x1, y1, x2, y2 = bounds
                print((x1 + x2) // 2, (y1 + y2) // 2)
                sys.exit(0)
sys.exit(1)
PY
    ); then
      read -r x y <<< "$coordinates"
      timeout 5s "${adb[@]}" shell input tap "$x" "$y" || true
    fi
  fi
  sleep 2
done

echo "::error::Android launched but the sign-in screen did not render"
exit 1
