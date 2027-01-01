# Tokens

Give a value a name and connect layers to it. Change the token, and everything that uses it changes, on every page of the file.

## Create a token

1. Open **Tokens** in the card at the left of the canvas.
2. Choose **+** next to the search and pick a kind.
3. Give it a name and a value, then choose **Create token**.

Use a slash to make groups: `color/accent`. A new file can also start from **Hyperflow basics**, from the brand of the project or from a file with tokens.

| Kind | Good for |
| --- | --- |
| Color | Backgrounds, text, buttons, borders |
| Size | Type sizes, spacing, corner radius, widths |
| Number | Opacity and line height |
| Font | The font of headings or body text |
| Weight | Regular, medium, bold |

## Connect a layer

Select a layer, then point at a value in Properties, choose **(x)** and pick a token. The field shows the name instead of the number. Choose the broken link next to it to go back to a value of its own.

It also works from the other side: with a layer selected, hold [[Ctrl]] and click a token, or right-click it to say what it is for.

## Light, dark and other themes

A theme gives tokens another value.

1. Choose **Add theme** and name it, for example `Dark`. The values you have now become the theme Light.
2. Open a token, turn on **Different in Light and Dark** and set both values.
3. Click a theme to see the file in it.

The table view shows all themes next to each other. To give a single frame a theme of its own, select it and choose one under **Appearance**.

## Point one token at another

A token can take its value from another of the same kind. Open it, choose the link next to the value and pick the other token. Make `brand` pink, point `button/background` at `brand`, and you can later give buttons their own color without touching a single layer.

## Change it everywhere

Click a token and change its value. Layers, components and instances follow at once.

If you delete a token, the layers keep the last value. They only stop following it.

## Import and export

- The arrow at the top brings in a JSON file, in the Design Tokens format of the W3C or from Tokens Studio.
- **Export as JSON** and **Copy as CSS** are in the menu next to it.

A token with a name you already have gets the new value, and layers stay connected.

## Tokens and your agent

An agent reads the tokens of a file before it draws and connects new layers to them. That is the simplest way to keep its work in your style: set the colors and type sizes first, then ask for screens.

When the agent [builds the design as code](/docs/design-to-code), it gets the same tokens as a stylesheet, under the same names.
