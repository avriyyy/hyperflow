# Scenes, clips and keyframes

A scene contains layers. A layer’s clip determines when it appears. Keyframes change a property during that interval. A transition connects two scenes.

## Make a title arrive and settle

1. Choose **Add scene** and **Add text**. Enter a short title. Select its clip and move the playhead to a time when the title is visible.
2. In **Properties → Enter and leave**, choose an entrance. Press [[Space]] to preview. Leave time to read the full title before its exit.
3. For precise motion, open **Keyframes**. Set a position at the first point, move the playhead forward and set a second position. Choose an ease and replay from before the first point.
4. Step through the movement with the left and right arrows. Check that the final position leaves room for captions and that the title stays visible until the next cut.

Use a single animation to start. If the title moves twice, inspect both the entrance and the position keys. An entrance and a keyframed move can affect the same layer at the same time.

## Edit timing

| Action | Control |
| --- | --- |
| Play backward, pause, play forward | [[J]], [[K]], [[L]] |
| Move one second | [[Shift Left]] or [[Shift Right]] |
| Split a selected clip at the playhead | [[S]] |
| Move several layers together | Hold [[Shift]] to select them, then choose **Group layers** |

A split requires a point inside the clip. Check the selection before pressing [[S]], especially when captions are selected. Use [[Ctrl Z]] to undo an unintended split.

## Move between scenes

Select the first scene and use **Transition to the next scene**. Preview the last second of the outgoing scene and the first second of the next. A nested scene can play both on its own and inside another. Turn on **Only inside other scenes** if you only want the nested appearance.

> Keep the title still for two seconds after its entrance. End its exit before the next scene. Do not change the voice clip.

Play the result yourself, then [check captions and export](/docs/motion-export).
