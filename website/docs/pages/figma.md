# Figma

Copy in one and paste in the other. It works in both directions, without a plugin.

## From Figma to Hyperflow

1. Select layers in Figma and press [[Ctrl C]].
2. Click the canvas in Hyperflow and press [[Ctrl V]].

Layers, auto layout, text, icons, images and tokens stay editable. Images are downloaded from Figma while you paste, so you need to be online.

## From Hyperflow to Figma

1. Select layers in Hyperflow. Press [[Ctrl A]] first to take the whole page.
2. Right-click, choose **Copy as**, then **Copy to Figma**. You also find it in the command menu, [[Ctrl K]].
3. Open your file in Figma and press [[Ctrl V]].

## What changes on the way

| In Hyperflow | In Figma |
| --- | --- |
| Components and instances | Plain frames |
| Tokens | A collection named Hyperflow that you can use, but not edit |
| Icons with a mask, filter or text inside | Images |

> Figma does not document its clipboard. If it changes, this can stop working until Hyperflow is updated. Exporting as SVG always works.
