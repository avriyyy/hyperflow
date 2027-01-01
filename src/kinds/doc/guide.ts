export const examples = [
  [
    { id: 'start', set: { style: 'title', runs: [{ text: 'Review of the proposal' }] } },
    { id: 'scope', data: { type: 'text', at: 'a3', style: 'heading1', runs: [{ text: 'Scope' }] } },
    { id: 'request', data: { type: 'text', at: 'a4', runs: [{ text: 'Please confirm which sites the review should cover.' }] } },
  ],
  [
    { id: 'page', set: { language: 'id-ID', left: 40, top: 40, right: 30, bottom: 30, 'footer/center': '{page}' } },
    {
      id: 'styles',
      set: {
        'names/body': { font: 'Times New Roman', size: 12, line: 1.5, first: 12.7, after: 0 },
        'names/heading1': { numbering: 'chapter', align: 'center', pageBreak: true },
        'names/heading2': { numbering: 'alpha' },
        'names/heading3': { numbering: 'number' },
      },
    },
    { id: 'start', set: { style: 'heading1', runs: [{ text: 'Pendahuluan' }] } },
  ],
  [
    { id: 'start', set: { style: 'heading1', runs: [{ text: 'Decisions required' }] } },
    {
      id: 'decisions',
      data: {
        type: 'table',
        at: 'a3',
        header: true,
        widths: [65, 90],
        rows: [
          [{ runs: [{ text: 'Question' }] }, { runs: [{ text: 'Decision' }] }],
          [{ runs: [{ text: 'Who approves the scope?' }] }, { runs: [{ text: 'Pending' }] }],
        ],
      },
    },
  ],
]
export const guide =
  'A document has one page and one styles item, followed by blocks in reading order. Reuse IDs and write one paragraph per text item. ' +
  'Use named heading styles in order. Use appendix for lettered appendices. Use a section break with setup to change paper or page numbering. ' +
  'Use verified source items and citation runs, and insert a bibliography. Use equation items for display math. ' +
  'Use captions and reference runs for automatic numbering. Keep footnotes linked to the paragraph with on. ' +
  'Write {{Name}} for a part that is still missing or differs each time: the user clicks it and types, and it keeps its format. ' +
  'Fill such fields by name with fill_fields. Preserve approved wording, and check the pages before export.'

// Agents say after or before. The keys of the order are made for them.
const noKeys = (key: string, value: unknown) => (key === 'at' ? undefined : value)
export const topics = {
  'page setup': 'Paper geometry, indents, column widths and band distances are in millimeters. Type and spacing are in points. ' +
    'A section break starts a new page. Set its setup object to override page defaults, including start, numbers, showNumbers, and differentFirst. ' +
    'Header and footer left, center and right support {page}, {pages} and {chapter}. Omit start to continue numbering.',
  references: 'Use source.kind, title, authors [{family,given}], year, container, publisher, pages, doi and url as applicable. ' +
    'The page citationStyle chooses APA 7, IEEE, Harvard, MLA 9, Chicago author-date or Vancouver. ' +
    'A generated inline run has text set to U+FFFC (the object replacement character) and one of ' +
    'citation {sources:[{id,page?}],narrative?}, equation (a LaTeX string), or reference {id,format?}. ' +
    'Reference formats are label, title and page. Set captionNumber to document or chapter on a captioned item. ' +
    'For a contents block use toc with list contents, figures, or tables. Set depth and dots as needed.',
  formatting: 'Use styles.names for shared styles and format for a single paragraph. Use keep for headings and pageBreak to start a new page. ' +
    'Lists use bullet, number or check, with level starting at zero. Fixed images use fixed {x,y,page}, with pages starting at one. ' +
    'first is the indent of the first line, negative for a hanging one. Line is a multiple of single spacing, as in Word. lineHeight {rule: "exact"|"atLeast", points} sets it in points instead. suffix is what follows a number: tab, space or nothing. ' +
    'Line up labels and values such as "Course : ..." with tab characters and tabs [{at, align?, dots?}] in mm from the left margin, never with spaces. ' +
    'marker writes a number your way: "{1}.", "{a})", "({i})", "BAB {I}", "{1}.{1}", or a bullet such as "-". start sets the number of an item. ' +
    'A floating picture that belongs to a paragraph has fixed {x, y, from: "paragraph"} and stands right before it. crop cuts off parts of a picture, from 0 to 1. A logo on the computer of the user comes in with open_from_computer and fileId. ' +
    'Use table only for data. Set column widths within the writing area. Merged cells use span and rows, and covered cells are omitted.',
  examples: examples.map((v) => JSON.stringify(v, noKeys)).join('\n'),
}
