export default `
Skill for diagrams:
- Default to a transparent canvas. Use whitespace and short headings to group related nodes. If a boundary helps, use an unfilled group of kind frame. Use filled panels only when requested.
- Give each page one clear reading direction. For a large architecture, start with about 5–9 major blocks showing the main path, then place service, data or deployment details on separate pages. If the user needs a single page, simplify and space it out.
- Give each node one short readable title. Use 15–18 px for node labels, widen the box for longer names and keep implementation details in separate notes or pages. Use the same shape and color for the same meaning, with one neutral and at most two accents.
- Connect meaningful relationships to node ids, and label only links whose meaning is unclear. Keep link labels short. Leave space around nodes for links and put their labels in empty space, clear of other labels, headings and boxes. Label both branches of a decision.
- Call tidy_diagram for a crowded unpinned layout, then check_file and look_at_file. Fix cut-off text, overlapping labels and links that cross boxes. Recheck the affected page before reporting completion.`
