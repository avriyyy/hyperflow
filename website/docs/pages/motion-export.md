# Captions, audio and video export

Check the picture, words and sound together before rendering the full sequence. Keep an editable project copy for later revisions.

## Time the captions

Open **Captions** to import SRT or VTT. Check the first cue, one after a scene change and the last cue against the spoken words. If all cues drift by the same interval, check where the voice clip starts. If the drift grows over time, check the duration and playback speed of the source clip.

Choose a style and set **Words per line**. Select a caption and press [[S]] to split at the playhead. Select captions in one scene and choose **Join captions** to combine them. Inspect line breaks with **Highlight words** on. Export SRT or VTT if the player needs a separate subtitle file.

## Balance the audio

1. Choose **Add audio**. Select a voice recording and set its role to **Voice**.
2. Set the background clip to **Music** and enable **Duck under voice**. Play from just before the first spoken words to after the last phrase.
3. Adjust fades and volume keys to remove abrupt changes. Check the transition with headphones and speakers. **Detect beats** can add markers for timing a cut.

## Pick an output

| Export | What it contains |
| --- | --- |
| MP4 or WebM | A rendered video with the timeline mix. If MP4 is unavailable, Motion tries WebM |
| GIF | A silent animation |
| PNG | The frame at the playhead |
| Project with player (.zip) | A project that can be opened again with its player |

Rendering runs on your computer. Wait for completion and check the actual file extension. Play the exported file outside Hyperflow. Confirm the start, a scene change and the end, including audio and captions.

## Recover an editable project

Open the ZIP from Home to work on a separate copy. **Open Motion project** inside an existing file replaces the current project after confirmation. Workspace comments and pending suggestions stay in the workspace. Keep a [workspace backup](/docs/share-and-sync) if you need those too.

See [scenes and keyframes](/docs/motion-timeline) for timing controls.
