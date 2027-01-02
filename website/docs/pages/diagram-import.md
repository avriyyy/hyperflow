# Import and share diagrams

Start with an existing diagram or a few lines of Mermaid. Choose an editable handoff when another person needs to move shapes or revise the flow.

## Open a diagram

Use **Open from this computer** on Home to create a separate file. In an existing diagram, choose **Pages → Import diagram**. Supported inputs include draw.io (.drawio or .xml), Excalidraw (.excalidraw) and Mermaid (.mmd or .mermaid). Keep the original for comparison.

## Try a Mermaid flow

On an empty page choose **Mermaid** and enter the following flow. Each identifier stands for one node. Both outcomes lead to the same recording step.

```mermaid
flowchart TD
  A[Read distance] --> B{Below 50 cm?}
  B -->|Yes| C[Sound alarm]
  B -->|No| D[Silence alarm]
  C --> E[Record reading]
  D --> E
```

Check for five shapes, five directed connections and two labeled branches. Move the shared destination and confirm both lines follow. If the import fails, reduce the text to the first two lines, then add one connection at a time. Custom styling and click actions can be lost in translation.

## Choose a download

| Output | Use it for | What to check |
| --- | --- | --- |
| draw.io or Excalidraw | Further editing in another editor | Reopen and compare groups, symbols and connection endpoints |
| Mermaid | A text version of a flow | Only the first page is written. Groups flatten and pictures and freehand marks are omitted |
| SVG | A scalable illustration | Check fonts and contrast in the destination app |
| PNG | A screenshot-like illustration | Check dimensions and label sharpness |
| PDF | Reading or printing | Check page order and edges at print size |

If the diagram is part of a report, use **Insert → From a file** in [Document](/docs/document) and inspect it at the actual column width. Split a large overview into several diagrams if the labels become too small.

> Compare this imported process to the source text. List missing decisions or extra connections before rearranging anything.

Use [layout and connectors](/docs/diagram-layout) to repair the flow.
