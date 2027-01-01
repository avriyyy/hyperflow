export const examples = [
  [
    { id: 'inputs', data: { type: 'sheet', at: 'a1', name: 'Assumptions', frozenRows: 1, widths: { A: 160 } } },
    {
      id: 'rates',
      data: {
        type: 'range',
        in: 'inputs',
        at: 'a0',
        start: 'A1',
        rows: [
          ['Input', 'Value'],
          ['Unit price (USD)', 12],
        ],
      },
    },
    { id: 'rate', data: { type: 'name', in: 'inputs', at: 'a1', name: 'UnitPrice', range: 'B2' } },
  ],
  [
    { id: 'sales', data: { type: 'sheet', at: 'a2', name: 'Sales', frozenRows: 1, widths: { C: 148 }, columns: { C: 'usd' } } },
    { id: 'usd', data: { type: 'style', at: 'a3', format: 'money' } },
    {
      id: 'orders',
      data: {
        type: 'range',
        at: 'a0',
        in: 'sales',
        start: 'A1',
        rows: [
          ['Month', 'Units', 'Revenue (USD)'],
          ['April', 3, '=B2*UnitPrice'],
          ['May', 5, '=B3*UnitPrice'],
          ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)'],
        ],
      },
    },
    {
      id: 'detail',
      data: {
        type: 'table',
        at: 'a1',
        in: 'sales',
        name: 'Orders',
        range: 'A1:C4',
        types: { A: 'text', B: 'number', C: 'money' },
        total: true,
      },
    },
  ],
  [
    {
      id: 'movement',
      data: {
        type: 'chart',
        in: 'sales',
        at: 'a2',
        range: 'A1:B3',
        kind: 'column',
        anchor: 'E2',
        title: 'May sold two more units than April',
      },
    },
    {
      id: 'positive',
      data: { type: 'rule', in: 'sales', at: 'a3', kind: 'validation', range: 'B2:B3', op: 'greaterThanOrEqual', value: 0 },
    },
  ],
]
export const guide = `Build a workbook a finance team can audit. Put sources, dates, units and editable inputs together in an assumptions block. Keep calculations separate and reference inputs by name. Never invent numbers, fill missing figures with zero, or type a calculated result. Ask for missing evidence. Start with one header row, units in headers, one type per column, one record per row. Freeze the header. Keep merges out of data. Give totals their own row with SUM, outside any chart. Use a single restrained accent, readable contrast, explicit number formats and enough width. Only add a chart to answer a question. Its title states the finding.

Read the outline first. Reuse an empty sheet by setting its name. Root types are sheet and style. All others below use in = sheet id. Give each new item a unique id. Use set on existing items. Read check and inspect the drawing before handing back.

sheet has name (unique, 31 characters), locale (en-US or id-ID), color, frozenRows, frozenColumns, widths {A:140}, heights {"1":32} in px, hiddenRows [3], hiddenColumns ["B"], gridlines, merges ["A1:B1"], columns {A:"styleId"}. sort {column:"B",descending:true} and filter {column:"A",text:"paid"} are views with optional range, first row is header.

To write a rectangle create a fresh range with start and rows. It disappears immediately into sparse block items. Each entry is text, number, boolean, formula starting with =, null to clear or {v:12.5,s:"usd"} or {f:"=SUM(B2:B6)",s:"usd"}. Use {v:"=literal"} for literal text. Formula names are English and use commas, dates are Excel serials, percentages are fractions. Use $ to lock references and single quotes for sheet names with spaces. Never write a cached result. To change a single cell you can also set {"cells/B7":12} on its existing block. Blocks hold cells keyed by A1 in tiles of 64 rows and 32 columns starting A1, AG1, A65 and so on. Dense tiles also accept start at the tile origin, rows as a matrix up to 64 × 32 and cells:{} for overrides. Use cells/A1 with {} to clear a matrix entry. Only occupied tiles need items. A million cells across ten columns take 1,563 blocks. The 64-row height keeps a normal edit small, and the 32-column boundary keeps wide sheets within the item size limit. Split large pastes under the item limit. Use the outline for calculated samples, then look_at_file with a sheet, chart, table or named range item id for displayed values.

style optional fields are format (general, number, integer, money, percent, date, text), code (Excel format), font, size, bold, italic, underline, strike, color, fill, borders with top/right/bottom/left colours, align (left, center, right), wrap. Colours are #rrggbb.

Sheet state can be hidden or veryHidden. Protection keeps Excel settings and password metadata. Cell styles can set locked:false to allow entry on a protected sheet.
Sheet print settings include orientation, paperSize (Excel code), margins in inches, fitToPage, fitToWidth, fitToHeight, repeatRows ("1:2"), area (ranges), oddHeader and oddFooter (Excel codes).
Cell objects can have a note {text, author?} and link (http://, https://, mailto:, or a workbook cell such as 'Sheet 2'!A1).
table has name, range, header (default true), total (last row is totals), types keyed by actual column letters (text, number, money, percent, date, checkbox, choice, link), choices {D:[{label:"Paid",color:"#c9eddc"}]}. name defines a workbook name and range. Use simple descriptive identifiers without spaces. chart has range including category and series headers, anchor, title, kind (bar, column, line, area, pie, donut, scatter, combined), optional width, height, colors, grouping (clustered, stacked, percentStacked), axisTitles {category,value}, legend (bottom, top, left, right, topRight, none), labels {showVal,showCatName,showSerName,showPercent}, and columnSeries for combined charts. rule has range, kind (format with style id s, or validation), op (greaterThan, lessThan, equal, notEqual, greaterThanOrEqual, lessThanOrEqual, between with end, contains, list with choices) and value. Format rules also accept colorScale with stops {type,value?,color}, dataBar with bar {min,max,color,negativeColor?,showValue?}, top with rank, bottom and percent, duplicates, unique, contains (text in value), and date with period. Threshold types are min, max, num, percent, percentile and formula.

Three successive example edit lists using illustrative data only.

${examples.map((list) => JSON.stringify(list, (key, value) => (key === 'at' ? undefined : value))).join('\n\n')}`
