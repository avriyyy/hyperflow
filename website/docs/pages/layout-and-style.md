# Layout and style

Auto layout keeps rows, lists and buttons in shape when their content changes. Style them from the Properties panel, where every value can also be a token.

## Add auto layout

1. Select two or more layers, or one frame.
2. Press [[Shift A]].
3. Set the direction, **Gap**, **Padding** and **Alignment** in Properties.

Drag a layer inside the frame and follow the line to see where it lands. Drag it out to take it out of the layout. [[Alt Shift A]] removes auto layout and leaves everything where it is.

## Choose how something sizes

Click the unit next to **W** or **H** to choose a mode.

| Mode | What it does |
| --- | --- |
| px | Stays at the size you typed. |
| Hug | As large as the content needs. |
| Fill | Takes the room that is left in the parent. |
| Relative | A percentage of the parent. |
| Calculate | A percentage of the parent, plus or minus pixels. |
| Auto | For text: the height follows the lines. |

A label in a button is usually **Hug** both ways. A paragraph in a card is usually **Fill** wide and **Auto** high. Add a minimum or maximum when a size may move only so far.

## Place something freely

In a frame without auto layout, layers stay where you put them. Set the anchors under **Position** to say which side they keep to when the frame changes size. Inside auto layout, choose **Absolute position** to place one layer freely, such as a badge on a corner.

## Fills

- A layer can have up to eight fills on top of each other.
- Each fill is solid, or a linear, radial or conic gradient.
- Press [[I]] to pick a color from anywhere on the canvas, where your system allows it.

## Strokes, corners and effects

- **Stroke** has a width and color, and can sit on single sides.
- **Corner radius** is one number, or one for each corner.
- **Shadow** can be stacked. Turn on **Inside the layer** for an inner shadow.
- **Layer blur** softens the layer. **Background blur** softens what is behind it and needs a fill you can partly see through.
- **Blend mode** and **Opacity** are under Appearance.

## Copy a style

Select a layer and press [[Ctrl Alt C]], then select others and press [[Ctrl Alt V]]. They take the fill, stroke, corners and effects, and keep their content and size.
