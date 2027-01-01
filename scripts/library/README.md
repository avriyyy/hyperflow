Run `bash scripts/library/build.sh` to regenerate the catalog from pinned graphics, CC0 arcade effects and original synthesis.
Set `FFMPEG` if FFmpeg is installed outside `~/.local/bin/ffmpeg`.

`pick.mjs` decides what stays: only what people know and use. `logos.txt` and `icons.txt` list the logos and icons, one per line. Keep `public/library` below 6 MB.

Run `python3 scripts/library/recorded.py KEYS BANK FILM public/library` afterwards. It adds what is cut from recordings: typing, the mouse, paper and the music with real instruments. Its header says what the folders hold, and `NOTICE` where the recordings come from.
