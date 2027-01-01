# Paste code

Copy React with Tailwind, or HTML with CSS, and paste it on the canvas. You get layers you can edit, not a picture.

## Bring code in

1. Copy the code of a component or a page.
2. Click an empty part of the canvas.
3. Press [[Ctrl V]].

Auto layout, text, icons, images and CSS variables come along. Hyperflow turns CSS variables from `:root` into tokens in the file.

## What it understands

| In your code | On the canvas |
| --- | --- |
| Flex and simple grids | Auto layout |
| Tailwind classes and `cn()` | The same sizes, colors and type |
| Fixed lists and `map()` | One layer for each item |
| Conditions and `useState` | The first state |
| Icons from `lucide-react` | Real vector icons |
| Button, Card, Badge, Input, Label and Separator from shadcn/ui | Their standard look |

Your code is only read, never run. Pages are laid out on a screen of 1280 × 800.

## When something is missing

- **A grey box where a picture was.** The site of the picture does not let other sites load it. Drop the file on the canvas instead.
- **An empty box where a component was.** Its file was not in what you copied. Paste the code of that component as well.
- **It was pasted as text.** The code draws nothing by itself, or has a mistake in it. The message at the bottom says which.

## Go back to code

Right-click a layer and choose **Copy as**, then **Copy as code**. Pasting that code gives you the same layers again. More in [Export](/docs/export).
