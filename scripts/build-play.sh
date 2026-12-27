#!/bin/sh
# The Google Play variant: no Spotify, no self-update, packed as an AAB. Run from the project root.
set -e
VITE_STORE=play LARPIFY_STORE=play npx tauri android build --aab --target aarch64 armv7
ls -l src-tauri/gen/android/app/build/outputs/bundle/universalRelease/*.aab
