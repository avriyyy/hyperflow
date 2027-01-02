# Motion

Use Motion to animate text, pictures and code in a sequence of scenes. The timeline shows when each clip appears. Export a video to watch it outside Hyperflow.

[Timing and keyframes](/docs/motion-timeline) · [Captions, audio and export](/docs/motion-export)

## Make a scene

1. Choose **Motion** on Home or in a project. Open **Add scene** and pick a starting point.
2. Choose **Add text**. Select the layer and use the **Properties** column on the right to change the words, font and color.
3. Use **Add layer** to bring in a picture or video. Choose **Add audio** for sound. These are clips on the timeline.
4. Press [[Space]] to play or pause. Use the left and right arrows to step through individual frames. Hold [[Shift]] with either arrow to move a second at a time.
5. Select a clip and move the playhead inside it. Press [[S]] to split the clip at that frame. Use [[Ctrl Z]] to undo the split.

Press [[J]] to play backward, [[K]] to pause and [[L]] to play forward. Select a scene to change its transition in Properties.

## Move, combine and change layers

Select a layer and open its sections in Properties:

| Section | What you can do there |
| --- | --- |
| **Keyframes** | Give a value a point in time. The layer moves from one point to the next, with the ease you choose. |
| **Enter and leave** | Bring words in one by one, or let a layer rise, fade or slide |
| **Effects** | Blur, glow, grain, chroma key, color looks from a `.cube` file and more. Drag them to change the order. |
| **Blend and mask** | Mix with what is behind, or show a layer only inside another one |
| **Stroke and drawing** | Let a line draw itself |
| **Morph** | Turn one shape into another |
| **Depth, skew and path** | Tilt a layer, or let it travel along a path |

Hold [[Shift]] to select several layers and choose **Group layers** to move them as one. **Transition to the next scene** has cuts, wipes, zooms, **Morph** and others. A scene can also be placed inside another scene. Turn on **Only inside other scenes** when it should not play by itself.

## Motion library

Open **Motion library** to find effects, transitions, text animations, blocks, captions, graphics and sounds. Search in English or Indonesian. Hover or focus a preset to preview it. Click to apply it, or drag it to a layer, cut or timeline. Blocks add editable groups at the playhead and use the project’s colors and fonts.

In **Captions**, import or export SRT and VTT. Choose a style, set **Words per line**, or turn on **Highlight words**. Press [[S]] to split at the playhead. Select captions in one scene and choose **Join captions** to combine them.

Select an audio clip to add volume keys, fades and EQ, or change its speed and loop it. Set voice clips to **Voice** and use **Duck under voice** on a **Music** clip. **Detect beats** adds markers you can snap clips to. Playback and video export share the same mix and limiter.

## Work with code or an agent

Choose **Add code** for a layer drawn by a TSX component. Use **Edit code** to change it. An agent can write a component, expose its text and colors as inputs, or adjust the timing of a scene. Ask it to find a preset in the Motion library, apply it, and adjust the result. Play the video yourself to check timing and sound, because the agent cannot see the finished film.

## Open and export

Choose **Export** for MP4, WebM, animated GIF, the current frame as PNG, or **Project with player** (`.zip`). Video export runs on the computer of whoever looks at the file. If MP4 is unavailable, Motion tries WebM. GIF has no sound.

To reopen an editable project, open its `.zip` on Home. To put it in the current file, choose **Open Motion project** inside Motion and select its `.zip`. Confirm only if you want to replace what is in it. Comments and pending suggestions stay in the workspace.
