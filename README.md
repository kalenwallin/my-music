![MyMusic cover art](.github/readme/cover.png)

# MyMusic

MyMusic is an Expo Android music player with a TanStack Start web app. Stream your phone’s music to your Mac over Tailscale, switch playback devices and edit playlists and tags from either screen.

![MyMusic screenshots](.github/readme/screenshots.png)

Open MyMusic on your Android phone and keep Tailscale connected on both devices. On the Mac, double-click MyMusic.command or run `cd web && npm run dev`, then visit http://127.0.0.1:3027. Keep one Mac tab open for playback. Choose the phone or monitor icon to switch outputs. A browser may ask for a click to enable audio. Closing the phone service in Settings also stops streaming.

## Library

The Android MediaStore supplies audio and covers. MyMusic loads the library on first launch and automatically rescans when the app reopens or Android reports audio changes while the playback service is running. Both automatic options default to on. Change them or run a manual scan in Settings → Library. Excluded folders there leaves folders such as Alarms or Recordings out of the scan, along with their subfolders. A song's ⋯ menu can also exclude its folder. Excluded songs disappear from both clients and playback skips them, but playlists, queues and counts keep them in case you include the folder again. The phone owns playlists, favorites, counts, tag overrides and 20 independent queues. The web app accesses these over Tailscale. Press the three dots beside a song for playlists, queue changes, tag editing and file actions. Song info follows Musicolet's layout: tags, file and audio details read from the song file, ReplayGain tags and play history. Its link icons open the folder, album, artist or genre. Read/Calculate RG under ReplayGain measures the song on the phone, or its whole album as the Albums tab groups it (ReplayGain 2.0, −18 LUFS reference), or reads the file's ReplayGain tags instead. Values already known are skipped unless you choose Reload. MyMusic stores calculated values in its own data and leaves the audio files unchanged. To switch back to an existing file tag, choose Reload and Prefer embedded RG tags. To cover the whole library, turn on Settings → Library → Calculate missing ReplayGain. The phone then measures the track gain of every song that has neither a stored nor a tagged one, in the background and one at a time, and does the same for new songs. Songs under the Minimum length setting are left out. The setting shows how many are left. If some songs could not be measured, tap it to see each one and why; the dialog also has Turn off. Otherwise tap it to turn it off and stop; finished songs keep their values. It is off by default. Album gain is shown in Song info. Phone playback uses track gain only. Tap the album art on Now playing or in Song info to view it full size. Save to gallery stores it in Pictures/MyMusic, and the Mac downloads it. Drag tracks on the Mac or use Move to position. The play counter advances at natural completion. Time ranges start with MyMusic history.

Saving tags updates both clients and then writes the changed tags into the song file. Approve Android's edit prompt, or the MyMusic edit notification if the app is in the background. A file write from the Mac waits for that approval on the phone. If you swipe the notification away or leave the prompt open, it comes back within a few seconds until you allow or deny it. Closing MyMusic cancels the request. To write every edit that is still only in MyMusic, choose Settings → Library → Write tag edits to files. Android then asks once for up to 2,000 songs, and MyMusic writes them in the background. Tap the setting again to stop after the current song. Songs that could not be written keep their edit in MyMusic, and the setting lists each one and why. Once the rescanned file shows the edit, MyMusic drops its own copy. If Android or the file type refuses, the edit stays in MyMusic only, and the original file is unchanged. Edit tags can also change or remove a song's album art. Its edit button lists the phone's newest photos, opens a file picker, or searches Google Images for the album; a picture saved from the search appears in the recent photos when you return. Recent photos need photo access and stay on the phone. Backups do not include edited artwork that is not yet written to its file. ReplayGain on phone plays songs at about −14 LUFS, as loud as Spotify and YouTube Music. To change that, use Settings → ReplayGain level. It uses the track gain from Read/Calculate RG or the file's tags, and only turns songs down: those quieter than the level play unchanged. **Boost on phone** in the Volume dialog makes songs up to 12 dB louder than the phone's full volume, for example in a noisy room. It limits peaks, but high levels can still distort. It is off by default, stays on until you turn it off, and does not affect Mac playback. **Gapless playback on phone** in Settings prepares the next song before the current one ends, so there is no pause between them. It is on by default. Crossfade takes its place where it applies. Android file moves and renames require a system prompt. **⋯ → Delete song** permanently deletes the file after you approve Android's prompt, or the MyMusic notification if the app is in the background. The song also leaves playlists and queues. Play counts and history are kept. Back up music before editing or deleting files.

Daily snapshots live under the app's external files directory and expire after 14 snapshots. Uninstalling removes app data. Export a backup from Settings before uninstalling. Restore assumes the same MediaStore IDs.

Android also backs up playlists, favorites, counts, tag overrides, queues and settings to the phone's Google account about once a day, without interrupting playback. This needs backup turned on in Android settings. Song files and edited artwork are not included. To back up now, run `adb shell bmgr backupnow com.kalenwallin.mymusic`. Android restores the backup when the app is installed again with the same signing key. Song IDs can differ on another phone, so playlists may not match there.

M3U exports use phone-relative paths.

Settings → Library → Artist and genre separators splits a tag such as "Jeremih, J. Cole" into several artists. It also applies to album artists and composers. Add names that contain a separator, such as "Tyler, The Creator", to Separator exceptions to keep them whole.

## Accent color

Settings → Appearance → Accent color offers **Album art** (the default) and four fixed colors. Album art takes the most prominent color of the current song's cover and adjusts it to stay readable. Songs without art, or with black and white art, use the last fixed color you chose. In the Light theme the fixed colors are replaced by green.

## Audio cutter

Choose **⋯ → Audio cutter** on a song. MyMusic pauses playback and opens the waveform. Web previews follow the selected output. With Android selected, the Mac streams the edited preview to the updated phone app. Returning from the cutter starts the current queue song on the selected output. Replacing that song starts the edited version from the beginning. Trim, split, remove sections, preview the kept blocks, adjust fades and undo or redo edits. Each time you open the cutter, it loads the selected song from the library. Closing the cutter discards unsaved edits.

**Save as new** uses Android’s file picker or saves to the Mac. To overwrite a library song in place, match its original format and choose **Replace original**. This overwrites immediately and cannot be undone. Approve Android write access if prompted, using the MyMusic edit notification if the app is in the background. The original is checked against the opened file before writing, and the write is verified. On Android, MyMusic copies every tag and embedded picture from the original and verifies them before overwriting the song. If the song has ReplayGain tags, the track gain and peak are recalculated for the edit (ReplayGain 2.0, −18 LUFS reference). Album values are kept. **Phone** in the web editor also supports the original ADB workflow with an authorized device. Regular library editing uses MyMusic’s existing connection.

Install FFmpeg on the Mac for web export and patchelf for the Android build. The editor lives in web/cutter. Restart npm run dev after editing its source. Run `node --test web/cutter/test/*.test.mjs` for the editing and FFmpeg tests.

## Build

Use Node 24, npm, Bun, JDK 17, Android SDK 37 and the checked-in native Android project. For Mac streaming, create a local `web/.env.local` with both Tailscale IPv4 addresses before building. Replace the placeholders with the addresses shown in Tailscale.

```dotenv
PHONE_IP=<phone IPv4>
MAC_IP=<Mac IPv4>
```

The build adds a pairing token. Leave the addresses unset for phone-only use.

```sh
(cd mobile && npm ci)
(cd web && npm ci)
./build.sh
(cd mobile && npx tsc --noEmit)
(cd web && npm run check && npm run build)
```

The ARM64 APK is mobile/android/app/build/outputs/apk/release/app-release.apk. The release variant uses the Expo template debug signing key for personal testing. Keep that local keystore for updates. The web build checks TanStack Start compilation. The paired local proxy is provided by the Vite development server. The Android UI is bundled locally from the shared React player in an Expo WebView. Kotlin handles MediaPlayer, audio focus, notifications, persistence and the HTTP service.

The personal build includes pairing tokens. Keep it private. Update web/.env.local if addressing changes. To rotate tokens remove the TOKEN line in web/.env.local and delete mobile/secret.ts, rebuild, install the update and restart the local web server. Do not expose the server to the public internet.

## Original import

tools/import.py accepts a directory of Musicolet M3U exports, the all-time songs CSV and an output JSON path. The one-time import reads import.json in the phone's MyMusic external files directory. It maps paths to MediaStore IDs on first initialization and does not replay on updates. Keep the original exports until a backup has been checked.

tools/dates.py accepts a Musicolet backup ZIP and an output JSON path, and needs Java 11 or later. It extracts each song's Date added to library. Put the output in the same phone directory as added.json and restart MyMusic. The one-time import stores the dates in MyMusic's state, where they replace Android's date added, which Android can reset when a file is edited or replaced. For other songs, MyMusic keeps the date Android gave when it first saw the song.

## Limits

This is an independent implementation. It lacks Musicolet's custom decoder and bit-perfect USB routing, library-wide album gain calculation, editing tags beyond the eight shown, folder renaming, all per-device audio options, full theme and notification customization and historical period breakdowns. Browser playback depends on supported codecs. The Android service uses system codecs.
