import skill from './skill'

export const examples = [
  [
    { id: 'draft', data: { type: 'shape', in: 'page', role: 'Process', text: [{ text: 'Draft release' }] } },
    { id: 'review', data: { type: 'shape', in: 'page', shape: 'diamond', role: 'Decision', text: [{ text: 'Approved?' }] } },
    { id: 'publish', data: { type: 'shape', in: 'page', role: 'Process', text: [{ text: 'Publish' }] } },
    { id: 'submit', data: { type: 'link', in: 'page', from: { id: 'draft' }, to: { id: 'review' } } },
    { id: 'yes', data: { type: 'link', in: 'page', from: { id: 'review' }, to: { id: 'publish' }, label: 'Yes' } },
  ],
  [
    { id: 'review', set: { text: [{ text: 'Ready?', bold: true }] } },
    { id: 'yes', set: { label: 'Ready' } },
  ],
  [
    { id: 'account', data: { type: 'table', in: 'page', text: [{ text: 'Account' }], rows: [{ key: 'PK', name: 'id', type: 'int' }] } },
    {
      id: 'order',
      data: {
        type: 'table',
        in: 'page',
        text: [{ text: 'Order' }],
        rows: [
          { key: 'PK', name: 'id', type: 'int' },
          { key: 'FK', name: 'account_id', type: 'int' },
        ],
      },
    },
    {
      id: 'owns',
      data: { type: 'link', in: 'page', from: { id: 'account', row: 0 }, to: { id: 'order', row: 1 }, start: 'one', end: 'zeroMany' },
    },
  ],
]
export const guide = `${skill}

A good page answers one question. Use a flowchart for what happens next, swimlanes for who does it, a sequence for who calls whom over time, a state chart for what can change, an entity table for which records belong together, a class diagram for responsibilities, a tree for ownership and a mind map for exploring related ideas. Aim for 5–12 steps. Split detailed branches into named pages. Read left to right (LR) for a short process and top to bottom (TB) for a deep one. Put returns on the outside.

Start with read_file. Use the actual page id in place of page below. Give every new item an id and data with type and in. Omit at and both coordinates on new shapes. Add all shapes and links together so automatic placement sees the graph. Existing coordinates stay fixed. Change only the relevant fields with set. Never rebuild a page to fix one label. For manual placement use pixels, 160 × 68 steps, 56 px between ranks and 28 px between peers. Leave 24 px padding and 48 px at the top inside containers. Use pinned:true only if the user explicitly wants a fixed position. Check the outline and look_at_file after editing.

A page has name, direction LR or TB, gap in pixels, font, look clean or sketch and palette [{name,value}]. Match role to an existing project color name. Use one neutral plus one or two accents, each with a consistent meaning. Prefer a role to a fixed fill or stroke. Use a legend only if the meaning cannot be read from the labels. Use the same shape for the same meaning. Rounded boxes are actions, diamonds are questions, cylinders are stores. Write short verb phrases, name decisions as questions and label the outgoing links with distinct answers. Avoid unexplained acronyms, tiny type, orphan boxes, repeated names and crossing lines.

Shapes accept shape (rounded by default, rectangle, ellipse, diamond, parallelogram, cylinder, document, cloud, actor, hexagon, triangle, note, text, icon, picture), x,y,w,h,rotation in degrees, radius, fill, stroke, weight, dash (solid, dashed, dotted), opacity (0–1), role, locked, color, font, size, align (left, center, right), text as runs [{text,bold?,italic?,color?,size?}]. For pictures use picture id with optional source {file,item,rev} for a linked part. Open its properties to refresh from the original file. Icons include server, user, mail, globe and check. A group has kind group, container, swimlane or frame. Set children's in to its id, coordinates are relative. A table uses text for its title and rows [{name,key?,type?}]. Ink takes points [{x,y}] relative to its box.

Links take from and to as {id,side?,row?} or a free {x,y}. Rows count from zero. Omit side for automatic attachment or choose top, right, bottom, left. Use line elbow, straight or curved, optional via points, label, startLabel and endLabel. To move the main label along or off the link, set labelAt with fraction (0–1 along the path), distance (pixels perpendicular to the path), and offset {x,y} (additional pixels). Heads start and end accept none, arrow, open, circle, one, many, zeroOne, zeroMany, oneMany, inheritance, aggregation or composition. Defaults are none and arrow. Use a link instead of drawing a line in ink so it follows both ends.

A release flow
${JSON.stringify(examples[0])}

Change two labels on that flow
${JSON.stringify(examples[1])}

A separate database page
${JSON.stringify(examples[2])}`
