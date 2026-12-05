#!/usr/bin/env bash
# Cut the 48.6 s screen track from the raw emulator recordings (real-time playback, idle gaps trimmed).
# Scene timings must match SCENES in video/overlay.html.
set -euo pipefail
cd "$(dirname "$0")/.."
FF=${FFMPEG:-ffmpeg}

# screenrecord writes variable-frame-rate video (frames only when the screen changes),
# so convert each clip to a constant 30 fps first; otherwise trims lose time.
for c in v1 v2 v3 v4 v5; do
  "$FF" -y -loglevel error -i raw/$c.mp4 -vf "fps=30,format=yuv420p" -c:v libx264 -preset fast -crf 12 raw/$c-cfr.mp4
done

seg() { echo "[$1:v]trim=$2:$3,setpts=PTS-STARTPTS,fps=30,settb=AVTB[$4];"; }
# fade <input> <from1> <to1> <from2> <to2> <name>: a 0.3 s cross-fade between two parts of a clip. It replaces Android's
# panel animations, because the bright panels sliding in look like white flashes. Its length is both parts minus 0.3 s.
fade() {
  local at; at=$(awk "BEGIN { print $3 - $2 - 0.3 }")
  echo "$(seg $1 $2 $3 $6x)$(seg $1 $4 $5 $6y)[$6x][$6y]xfade=transition=fade:duration=0.3:offset=$at,settb=AVTB,setpts=PTS-STARTPTS[$6];"
}
F=""
# Recorded on the final 0.15.0 release build (2026-12-05, Balanced, LFM 2.5 VL 1.6B). Inputs: 0 = v1 (airplane mode and chat),
# 1 = v2 (photo), 2 = v3 (reminder, with On-time reminders turned on), 3 = v4 (note), 4 = v5 (sizes and models).
# Intro 0-5.0: hold the first chat frame
F+="[0:v]trim=0:0.04,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=6,trim=0:5.0,setpts=PTS-STARTPTS,fps=30,settb=AVTB[a0];"
# 01 Airplane mode 5.0-9.6: quick settings, Airplane mode on, closing
F+=$(fade 0 1.9 2.4 3.6 4.7 b1)
F+=$(fade 0 6.6 9.6 12.6 13.2 b2)
# 02 Ask 9.6-17.2: typing and Send, then the answer (the wait for the first word is cut)
F+=$(seg 0 16.8 18.7 c1)
F+=$(seg 0 21.3 21.7 c1s)
F+=$(seg 0 25.0 30.3 c2)
# 03 Photo 17.2-26.8: the photo picker, the menu attached, the question, Send, then the answer (the 80 s wait is cut)
F+=$(fade 1 4.6 5.1 5.9 7.2 d1)
F+=$(fade 1 8.3 8.85 9.9 11.35 d2)
F+=$(seg 1 17.4 18.5 d3)
F+=$(seg 1 21.6 22.8 d4)
F+=$(seg 1 102.8 106.9 d5)
# 04 Reminder 26.8-32.0: typing, Send, then the reply (the 20 s wait is cut)
F+=$(seg 2 6.2 7.7 e1)
F+=$(seg 2 9.8 10.6 e2)
F+=$(seg 2 31.0 33.9 e3)
# 05 Notes 32.0-37.2: the Notes tab, typing a note, Save note
F+=$(seg 3 4.6 5.3 f1)
F+=$(seg 3 10.8 12.8 f2)
F+=$(seg 3 16.0 18.5 f3)
# 06 Sizes 37.2-42.8: Light, Balanced and Smartest, then Light's model list with Delete (held under the end card)
F+=$(seg 4 4.5 6.5 g1)
F+="[4:v]trim=6.7:8.4,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=10,fps=30,settb=AVTB[g2];"
# Paint over the satellite icon, which demo mode doesn't hide before airplane mode goes on.
F+="[a0][b1][b2][c1][c1s][c2][d1][d2][d3][d4][d5][e1][e2][e3][f1][f2][f3][g1][g2]concat=n=19:v=1:a=0,trim=0:48.6,setpts=PTS-STARTPTS,"
F+="drawbox=x=680:y=28:w=290:h=84:color=white:t=fill:enable='lt(t,5.2)'[v]"
"$FF" -y -loglevel error -i raw/v1-cfr.mp4 -i raw/v2-cfr.mp4 -i raw/v3-cfr.mp4 -i raw/v4-cfr.mp4 -i raw/v5-cfr.mp4 \
  -filter_complex "$F" -map "[v]" -c:v libx264 -preset medium -crf 14 -pix_fmt yuv420p -r 30 raw/screen.mp4
echo "wrote raw/screen.mp4"
