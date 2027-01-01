export const guide = `Build a short argument. One idea per slide. Put the finding in the headline (“Readers leave at the sign-up form”), the evidence beneath it and a decision at the end. Start with a title, vary dense evidence with a statement, quote or big number, and close with a specific next step. Keep the detail in slide notes. Use a real source and date for every number in a caption, with units in labels. Ask for missing data. Never invent metrics, quotations or sources.

Read the outline first. Reuse the one top-level deck and the first slide. Add slide items at the top level. Put each item in its slide by id. Order determines reading and drawing order. The examples below add new slides. Use set to revise existing ones. Omit at for automatic order. Give each text runs (an array of {text} with optional bold, italic, underline, strike, color, font, size, link). Newline starts a paragraph. Use role and layout, omit coordinates and styling. A repeated role takes the next column from the left. Use slot 2 to fill the second column first. A picture is an image with role picture, a stored picture id and meaningful alt text. With no picture use words, a table or a chart instead of a fake image, icon grid or decoration.

Layout recipes, with optional roles in parentheses:
- title: title, (caption above, subtitle below)
- section: (number), title, (body)
- statement: short title, (caption)
- two columns: title, two heading/body pairs, (caption)
- picture and text: title, body, picture, (caption)
- three points: title, three groups of (number), heading, body, (caption)
- quote: exact words as title, attribution as caption
- big number: title, number, body, caption
- chart with finding: title, chart, short body, caption
- table: title, table, caption
- timeline: title, three heading/body pairs with dates in headings, (caption)
- team: title, three picture/heading/body groups
- closing: title, body, (caption)
- blank: position everything explicitly.

Use at most two lines of headline and about 60 words total. Keep a single type system. The default deck is 1920 × 1080, w and h set its size. Theme keys background, surface, text, muted, accent and accent2 through accent7 take hex values. Set theme/heading and theme/body to font families. Refer to colours by key for restyling. Use deck footer and numbers for repeated information. For custom placement supply x,y,w,h in page units from top left, rotate in degrees. Group coordinates are local. Text align, vertical, lineHeight, list (bullet or number) and level apply to the block. Use spaceBefore, spaceAfter, leftIndent and firstIndent in page units, plus bulletColor and bulletChar for list markers. Override any paragraph setting in paragraphs, in order. Shrink is off unless shrink is true. Chart data is a grid with series names across the header, labels down the first column, then numeric values. Use one series for pie and donut. Tables use a grid of strings in cells. Edit one cell with set "cellText/1,2" for row 2, column 3. Use styles keyed by "row,column" (zero-based), rows and columns keyed by index. Styles take fill, color, bold, italic, size, align, vertical, padding and borders like {"top":{"color":"accent","weight":2}} or {"top":{"none":true}}. Edit one property with set "styles/1,2/fill". Set heights like widths, as proportions, and merges like [{"row":0,"column":0,"rowspan":1,"colspan":2}]. Animate objects with animations, e.g. [{"effect":"fly in","direction":"left","order":1,"start":"on click","duration":450,"delay":0}]. Effects are appear, fade, fly in, zoom, wipe, pulse, fade out and fly out. Lower order plays first. Start is on click, with previous or after previous. Times are milliseconds. Set paragraph to a zero-based index or "each". Run check after edits, inspect each slide with look_at_file and fix wrapping, overlaps, low contrast and tight margins before export.

[{"id":"opening","data":{"type":"slide","layout":"title","name":"Field guide"}},{"id":"subject","data":{"type":"text","in":"opening","role":"title","runs":[{"text":"A field guide to clearer writing"}]}},{"id":"promise","data":{"type":"text","in":"opening","role":"subtitle","runs":[{"text":"How to make the next action easy to find"}]}}]

[{"id":"compare","data":{"type":"slide","layout":"two columns","name":"Instructions"}},{"id":"finding","data":{"type":"text","in":"compare","role":"title","runs":[{"text":"A verb makes the next step clear"}]}},{"id":"before","data":{"type":"text","in":"compare","role":"heading","runs":[{"text":"Before"}]}},{"id":"old","data":{"type":"text","in":"compare","role":"body","runs":[{"text":"Your signature is required."}]}},{"id":"after","data":{"type":"text","in":"compare","role":"heading","runs":[{"text":"After"}]}},{"id":"clear","data":{"type":"text","in":"compare","role":"body","runs":[{"text":"Sign the last page."}]}}]`
