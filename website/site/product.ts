import type { Tone } from '../../src/flow/shader'
import type { FileKind } from '../../src/work/model'

// What the pages about the seven kinds say. Everything in here is in the app and in the docs.
export type Product = {
  slug: string
  kind: FileKind
  name: string
  title: string
  lead: string
  // What several of them are called.
  many: string
  // A few words for the menu.
  hint: string
  // For search engines and shared links.
  about: string
  film: string
  shows: string
  tone: Tone
  seed: number
  try: { title: string; text: string }
  more: { title: string; list: [string, string][] }
  asks: string[]
  opens: string
  saves: string
  fine: string
  docs: string
}
export const products: Product[] = [
  {
    slug: 'documents',
    kind: 'doc',
    name: 'Documents',
    title: 'Long texts that stay in shape',
    lead: 'Reports, letters and a whole thesis on real pages. Numbers, contents and captions keep themselves right while you and your agent write.',
    many: 'documents',
    hint: 'Reports, letters, a thesis',
    about: 'Write reports, letters and theses on real pages with your own agent. Page numbers, citations, equations and captions, and a file Word can open.',
    film: 'doc',
    shows: 'An agent writes a page about Hyperflow with a table',
    tone: 'rose',
    seed: 1.2,
    try: {
      title: 'A cover you only fill in',
      text: 'Give your agent the cover your campus or office wants, as Word or PDF. It measures the paper, the margins and the fonts, and turns the parts that change into fields. Then you only type.',
    },
    more: {
      title: 'Made for the parts that take the longest',
      list: [
        ['Numbers that differ', 'No number on the cover, roman ones for the first pages, then chapters from 1. Each section has its own paper, margins and columns.'],
        ['Sources', 'Paste BibTeX or look up a DOI. The list of references follows APA, IEEE, Harvard, MLA, Chicago or Vancouver.'],
        ['Equations', 'Written in LaTeX with a preview, numbered if you like. In Word they are still equations.'],
        ['Captions', 'Figures and tables count themselves, also by chapter. “See Table 2.1” changes when the table moves.'],
        ['Suggestions', 'Let an agent only suggest. Every change waits at the side until you accept it.'],
        ['Contents', 'Contents, figures and tables get their lists and page numbers from the text itself.'],
      ],
    },
    asks: ['Turn my notes into a report with a summary on the first page.', 'Make this look like the PDF from my faculty.', 'Shorten chapter 2, but leave the quotes alone.'],
    opens: 'Word, PDF, Markdown, text',
    saves: 'PDF, Word, Markdown, text',
    fine: 'A scanned PDF holds only pictures of pages, so there are no words to open.',
    docs: '/docs/document',
  },
  {
    slug: 'slides',
    kind: 'slides',
    name: 'Slides',
    title: 'From notes to a deck you can present',
    lead: 'Draw it by hand or let your agent lay it out. Fonts and colors come from one style, so slide twelve looks like slide one.',
    many: 'decks',
    hint: 'Decks with notes and movement',
    about: 'Make presentations with your own agent. One style for the whole deck, charts, animations and speaker notes. Opens and saves PowerPoint.',
    film: 'slides',
    shows: 'An agent draws a cover and a chart',
    tone: 'dawn',
    seed: 2.3,
    try: {
      title: 'Say one thing at a time',
      text: 'Things on a slide can wait for your click. You see your notes and what comes next, the room sees only the slide.',
    },
    more: {
      title: 'Everything within reach',
      list: [
        ['Styles', 'Change the fonts and colors of the whole deck at once, or take them from the brand of your project.'],
        ['Charts and tables', 'Type the numbers in, or bring cells and charts over from a sheet.'],
        ['Linked files', 'A diagram on a slide stays connected to its own file. Change it there, then update the slide.'],
        ['Movement', 'Let parts enter, stress or leave, one after another or together. Slides have transitions too.'],
        ['Notes', 'What you want to say stays with the slide, for you alone.'],
        ['Layers', 'Put things in front or behind, group them, line them up and lock what is finished.'],
      ],
    },
    asks: ['Make ten slides from this report. One idea on each.', 'Move the long explanations into my notes.', 'Check every slide for text that is too small to read.'],
    opens: 'PowerPoint',
    saves: 'PowerPoint, PDF, pictures',
    fine: 'Look through a PowerPoint file once before you present it. Its layouts become plain objects on the slide.',
    docs: '/docs/slides',
  },
  {
    slug: 'sheets',
    kind: 'sheet',
    name: 'Sheets',
    title: 'Numbers that explain themselves',
    lead: 'Formulas, charts and filters that calculate while you type. Your agent builds the table, and you can check every step it took.',
    many: 'sheets',
    hint: 'Formulas, charts, filters',
    about: 'Spreadsheets with formulas, charts and filters, made by hand or with your own agent. Opens and saves Excel and CSV.',
    film: 'sheet',
    shows: 'An agent counts the files in the library and draws a chart of them',
    tone: 'deep',
    seed: 3.6,
    try: {
      title: 'Change a number, see all of it move',
      text: 'This is a small one for a launch party. Type over an amount or a price. The totals are formulas, and the chart reads the totals.',
    },
    more: {
      title: 'What you know from Excel',
      list: [
        ['Formulas', 'Type = and go. They work across sheets, and names for ranges keep them readable.'],
        ['Charts', 'Select the cells and insert one. It follows when the cells change.'],
        ['Rules with colors', 'Mark what is late, too high or missing without looking for it.'],
        ['Tables', 'Filter and sort with headings that stay in view.'],
        ['Whole workbooks', 'Several sheets in a file, with notes, frozen rows, number formats and protected cells.'],
        ['Off to the others', 'Put cells or a chart into a document or on a slide of the same project.'],
      ],
    },
    asks: ['Clean up this CSV and tell me what you changed.', 'Add a sheet that sums the costs by month.', 'Find the formulas that are wrong and suggest a repair.'],
    opens: 'Excel, CSV, TSV',
    saves: 'Excel, CSV, TSV',
    fine: 'CSV and TSV hold the values of one sheet. For formulas, formats and charts take Excel.',
    docs: '/docs/sheet',
  },
  {
    slug: 'diagrams',
    kind: 'diagram',
    name: 'Diagrams',
    title: 'Draw how things connect',
    lead: 'Flows, databases, networks and org charts. Describe one to your agent or draw it yourself, and the lines keep up.',
    many: 'diagrams',
    hint: 'Flows, databases, org charts',
    about: 'Draw flowcharts, database schemas, networks and org charts with your own agent. Opens and saves draw.io, Excalidraw and Mermaid.',
    film: 'diagram',
    shows: 'An agent draws how a request becomes a file',
    tone: 'mist',
    seed: 4.9,
    try: {
      title: 'Move a step, the lines come along',
      text: 'Drag any of these. When it gets messy, let it arrange itself again.',
    },
    more: {
      title: 'For work, for class and for code',
      list: [
        ['Shapes with a meaning', 'BPMN, UML, database tables and lanes, next to plain boxes and arrows.'],
        ['Logos', 'PostgreSQL, Docker, AWS, React and about 170 others are in the library, ready to search.'],
        ['Arranges itself', 'From the top, from the left or as a tree. Pin a shape that has to stay.'],
        ['From text', 'Paste Mermaid and go on drawing.'],
        ['Several pages', 'Keep the overview on one page and the details on the next.'],
        ['Easy to read anywhere', 'On a dark slide or a white page, its lines and words are checked against what is behind them.'],
      ],
    },
    asks: ['Read the code in this folder and draw how the parts talk to each other.', 'Make a flow from this procedure. A diamond for every decision.', 'Add a cache between the app and the database.'],
    opens: 'draw.io, Excalidraw, Mermaid',
    saves: 'draw.io, Excalidraw, Mermaid, PDF, SVG, PNG',
    fine: 'Mermaid keeps the first page only, without pictures and freehand lines.',
    docs: '/docs/diagram',
  },
  {
    slug: 'designs',
    kind: 'design',
    name: 'Designs',
    title: 'Design it here, build it in your code',
    lead: 'Screens, posters and logos on an endless canvas. When it is right, your agent takes the exact values and builds it in your own project.',
    many: 'designs',
    hint: 'Screens, posters, logos',
    about: 'Design screens, posters and logos on an endless canvas with your own agent, then build them with the exact tokens, icons and pictures.',
    film: 'design',
    shows: 'An agent draws a home page and its phone version',
    tone: 'rose',
    seed: 6.2,
    try: {
      title: 'One token, everywhere it is used',
      text: 'Colors and sizes have names. Change one and every screen follows, and the code your agent writes uses the same name.',
    },
    more: {
      title: 'A real canvas, not a picture of one',
      list: [
        ['Auto layout', 'Frames that make room for their content, so a longer word breaks nothing.'],
        ['Components', 'Make a button once with its variants and place it everywhere.'],
        ['Themes', 'Light, dark or a second brand: the same design with other values.'],
        ['From Figma', 'Copy layers there and paste them here. The way back works too.'],
        ['From code', 'Paste HTML or React and go on with layers.'],
        ['Straight into your project', 'Colors, fonts, icons and pictures arrive with their names and original files. Nothing is guessed from a screenshot.'],
      ],
    },
    asks: ['Design a booking page for a small guesthouse, wide and on the phone.', 'Build what I selected in this project, with our own components.', 'Read the tokens again and update our stylesheet.'],
    opens: 'Figma, SVG, HTML, React',
    saves: 'React, HTML, Figma, SVG, PNG, JPG, WebP, PDF',
    fine: 'From Figma you paste layers. A PDF of a design holds a picture of it.',
    docs: '/docs/canvas-basics',
  },
  {
    slug: 'circuits',
    kind: 'circuit',
    name: 'Circuits',
    title: 'See your circuit respond',
    lead: 'Connect a board and sensors, write the sketch and run it on your computer. Try a different input and watch what changes.',
    many: 'circuits',
    hint: 'Boards, sensors and code',
    about: 'Wire Arduino and ESP32 projects in Hyperflow. Edit sketches, simulate sensor inputs and inspect serial output before building the hardware.',
    film: 'circuit',
    shows: 'An agent connects an ultrasonic sensor and buzzer to an Arduino Uno. Moving the distance slider changes the Serial readings.',
    tone: 'deep',
    seed: 2.8,
    try: {
      title: 'Try a parking alarm',
      text: 'Move the obstacle closer to the sensor. Below 50 cm, the buzzer pulses faster as the gap closes. Open the Distance alarm template in Hyperflow to change the threshold in code.',
    },
    more: {
      title: 'From a wiring idea to a running sketch',
      list: [
        ['Wiring', 'Pick a board and connect pins. Check the warnings in Properties and review suggested repairs before applying them.'],
        ['Code', 'Open the sketch beside your wiring. Click an error in Build to jump to the line, or add it to an agent prompt.'],
        ['Simulation', 'Run or pause with the wiring locked. Select an input to change the conditions without moving a component.'],
        ['Serial and Plotter', 'Read messages from the board and plot numeric output over time. Send a line back to the sketch.'],
        ['Parts and pins', 'See what each pin connects to and take the wiring table with you as a CSV file.'],
        ['Eight examples', 'Start with traffic lights, a thermostat or a plant keeper. Open the code to see what drives each part.'],
      ],
    },
    asks: ['Connect an ultrasonic sensor and buzzer to this Uno.', 'Make the alarm start at 30 cm and print the distance to Serial.', 'Run the circuit at two distances and explain the readings.'],
    opens: 'Circuit templates and editable sketches',
    saves: 'Arduino sketch ZIP, wiring CSV, PNG, SVG, PDF',
    fine: 'Circuits is in beta. The first run may need to download board tools. Peripheral support varies and simulations cannot validate real hardware.',
    docs: '/docs/circuits',
  },
  {
    slug: 'motion',
    kind: 'motion',
    name: 'Motion',
    title: 'Titles and explainers that move',
    lead: 'Text, pictures, charts and code on a timeline, with music and sounds. Your agent sets the timing, and you nudge it until it fits.',
    many: 'animations',
    hint: 'Titles, clips, explainers',
    about: 'Make animated titles, explainers and social clips on a timeline with your own agent. With music, sounds and captions. Saves MP4, WebM and GIF.',
    film: 'motion',
    shows: 'An agent makes a film about Hyperflow, and it plays in the app',
    tone: 'dawn',
    seed: 7.7,
    try: {
      title: 'The way it moves is the message',
      text: 'The same words with another ease feel different. Pull the playhead and look at each frame.',
    },
    more: {
      title: 'A studio without the learning year',
      list: [
        ['Keyframes', 'Give a value two points in time and choose how it gets from one to the other.'],
        ['Text that acts', 'Word by word, letter by letter, in many styles for titles and captions.'],
        ['Effects', 'Blur, glow, grain, chroma key and color looks from a .cube file.'],
        ['Music and sounds', '20 pieces of music and 98 sounds are inside. It finds the beat, and music steps back when somebody speaks.'],
        ['Captions', 'Import SRT or type them, and highlight the word that is spoken.'],
        ['Code, if you want', 'A layer can be a component your agent wrote, with its texts and colors as fields.'],
      ],
    },
    asks: ['Make a 15 second teaser for the opening on Saturday.', 'Show these numbers as a chart that builds up.', 'Put a soft sound under each title.'],
    opens: 'Pictures, video, sound, SRT, VTT',
    saves: 'MP4, WebM, GIF, SRT, VTT',
    fine: 'Your computer makes the video, so a long one takes a while.',
    docs: '/docs/motion',
  },
]
export const productOf = (slug: string) => products.find((p) => p.slug === slug)!
