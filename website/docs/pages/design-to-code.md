# Turn a design into code

Your agent builds the design in your code project, as HTML, React or whatever your project uses. Hyperflow gives it the exact values, so nothing has to be guessed from a picture.

## Hand it over

1. Select the frames that belong together. Shift-click to add more.
2. Right-click and choose **Copy as**, then **Copy prompt to build it**.
3. Paste it into your own agent that is [connected](/docs/connect-an-agent), in the folder of your code project.

You can also ask in your own words, in [the panel](/docs/flowy) or in your connected agent. Pointing at what you selected is enough.

```
Build what I selected in this project.
```

Or name the frames.

```
Build Home, Connect and Files from Hyperflow in this project.
Use our own components where they fit.
```

## What the agent gets

| Part | How it arrives |
| --- | --- |
| Tokens | A stylesheet with every color, size, distance and font under its own name, such as `--color-accent` |
| Text styles | Font, size, weight, line height and letter spacing, with an example of each |
| Fonts | The families and weights in use, with the link to load them |
| Icons | Each one once, as the SVG from your file |
| Pictures | The original files, with links that work for an hour |
| Components | Their names and variants |
| Values without a token | What they are, how often they appear, and the token that already has the same value |
| Sections | The parts of each frame, which it reads one by one as code |

## Get a result that matches

- **Use tokens for what repeats.** The agent takes over the names, so your code and your design speak of the same thing.
- **Name your frames and layers.** The agent reads those names, and they often become the names of components.
- **Draw the wide and the narrow screen** if both matter. With one size, the agent works out the other from the same parts.
- **Tell it to compare.** It can take a picture of your frame and hold its own page next to it.

## After the design changes

Tell the agent what changed, or let it look: "Read the tokens from Hyperflow again and update our stylesheet." Because the names stay the same, a new value is often the only thing to replace.

Changing the code does not change the design. Ask the agent to draw the change in Hyperflow as well, or [paste the code](/docs/paste-code) back as layers.

## Take a file yourself

[Export](/docs/export) saves a frame as React with Tailwind or as HTML with CSS, without an agent.
