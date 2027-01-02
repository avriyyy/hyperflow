# Document

Use Document for reports, letters and other writing that needs a page size, margins, headings and page numbers. Text flows onto the next page as you write.

For a longer project, start with [reports and theses](/docs/document-academic), [reusable formats](/docs/document-templates) or [linked citations](/docs/document-citations).

## Write and format a page

1. Choose **Document** on Home or in a project. Click in the page and type the title.
2. Choose a style under **Paragraph style**. Use the same heading style for sections at the same level.
3. Select words and press [[Ctrl B]] for bold, [[Ctrl I]] for italic or [[Ctrl U]] for underline. Press [[Ctrl Home]] or [[Ctrl End]] to jump to the first or last text block.
4. Open **Properties** in the column on the right. Under **Page setup**, choose the paper size, orientation and margins. Use **Headers and footers** for text that repeats across pages.

To see more at once, hold [[Ctrl]] and scroll, or choose the percentage at the bottom right. Zoomed out far enough, two or more pages stand side by side. Double-click a page in the overview to return to a single page. In the single-page view, the ruler stays below the toolbar as you scroll. Drag its top handles to change the margins or its lower handles to indent the paragraph.

If a heading ends up alone at the bottom of a page, click in it and turn on **Keep with next** under **Paragraph**. To start a heading on a fresh page, turn on **Page break before**.

## Adjust line and paragraph spacing

Click in a paragraph or select several paragraphs. In the toolbar, click the number beside the up and down arrows, just after alignment. The number shows the current spacing. To change **1.5** to **1.3**, click **1.5** and choose **1.3**. For a custom value, open **Line spacing options**.

- **Multiple** sets a proportion of the normal line height. Enter **1.25** for 25% more space than single spacing.
- **At least** sets a minimum in points. The line grows to fit larger text.
- **Exactly** sets a fixed height in points. If tall characters overlap, increase the height or use **At least**.

**Before paragraph** and **After paragraph** control the gaps between paragraphs. To keep rows of a list together, turn on **Skip spacing between paragraphs of the same style**. You can also change spacing in **Properties → Format → Paragraph**.

## Insert source code

Choose **Insert → Code**, enter the file name and paste the source without line numbers. The file extension selects the syntax colors. A long line wraps under its code. Its number stays in a separate column, and the file name repeats on each page.

For firmware in a Circuit file, ask the agent to insert the sketch from that file. For older code written as a series of code paragraphs, click a line, choose **Format as code** in Properties, check the preview and select **Apply**. Undo restores the original paragraphs.

## Leave places to fill in

A cover or a form has parts that differ each time: the title, the course, the names. Make those parts fields. Everything around them stays as it is, and what you type takes the font, size and position that the field already has.

1. Select the words that change, or click where they belong, and choose **Insert**, then **Field**.
2. To choose the exact name, type a field such as `{{Title}}` directly in the text. Using the same name twice fills both places.
3. Click a field and type. [[Tab]] goes to the next one and [[Shift Tab]] to the one before.

**Properties → Fields** lists the placeholders under **Fill in**, so you can also fill them like a form. If a document has dots, `[Name]` or similar gaps, **Make them fields** turns them into fields at once. Delete the words of a field and it asks for them again.

In a numbered list with fields, press [[Enter]] at the end of a line to add another line with the same format, for example for the next member of a group.

Your agent can do all of this too.

```
Turn this cover into one I can fill in. Then fill in the course and today's year.
```

A Word download keeps the fields as content controls.

## Set up sections and page numbers

Choose **Insert**, then **Section break** to start a new section on the next page. Click in that section to set its orientation, margins and columns in **Properties**.

Under **Headers and footers**, type `{page}` for the current page number, `{pages}` for the total pages in the file, or `{chapter}` for the current level-one heading. Turn on **Different first page** to give the section a separate first header and footer.

For a cover with Roman-numbered front matter and chapters beginning at page 1, turn off **Show page numbers** on the cover. Insert a section break for the front matter, turn on page numbers, choose **Lower roman**, and restart at 1. Insert another section break for the chapters and restart at 1 in **Decimal**.

## Cite sources

Open **Insert**, then **Sources** to add references by hand, paste BibTeX or RIS, or look up a DOI with Crossref. Review the imported details and choose a citation style. The source list shows which entries still need a citation.

Click where the citation belongs and choose **Insert**, then **Citation**. Select one or more sources and enter a page or range if you are citing a specific passage. Turn on **Narrative citation** to include the author in the sentence. Insert a **Bibliography** to list the works cited in the document.

## Add equations

Choose **Insert**, then **Equation**. Enter LaTeX and check the preview. Use the buttons for common pieces such as fractions, roots and sums. Place the equation in a paragraph or on a line of its own. Turn on **Number equation** to put its number at the right. Click a displayed equation to edit it in **Properties**. Word downloads keep equations editable.

## Add captions and cross-references

Click a figure, table, or equation and add a **Caption** in **Properties**. Choose **Document** numbering for a single sequence or **Chapter** numbering for labels such as Figure 2.1. The document language controls the label words. Use the **Appendix** paragraph style for lettered appendices.

Use **Insert**, then **Cross-reference** to cite a heading, figure, table, or equation elsewhere in the document. Choose its label, title, or page number. The reference updates when the target moves or its number changes.

Insert a **Table of contents**, **List of figures**, or **List of tables**. In **Properties**, set the heading depth for the contents or turn dot leaders on and off. In Word, update the fields after repagination. PDF downloads include heading bookmarks and links to items in the document.

## Navigate and check your length

Open **Outline** to jump to a heading. The status bar shows the word count, the number of words selected, and an estimated reading time. On a phone, open **Outline** to see those counts.

## Reuse a format

Choose **Borrow format from Word or PDF** and pick a file as a reference. A PDF has no styles, so its paper, margins, fonts, indents, line spacing, numbering and the places of its pictures are measured on the pages. To compare two documents already in Hyperflow, ask an agent to read their formats and suggest the changes needed to match the reference. Open **Comments and history** to accept or dismiss suggestions.

An agent can also revise individual paragraphs, add a table or check the page containing a particular heading. Tell it which sections to leave alone.

## Open and download

Home opens Word (`.docx`), PDF, Markdown (`.md`) and plain text (`.txt`). Inside a document, choose **Insert**, then **Insert document** to bring in the same formats. A PDF that holds only pictures of pages has no words to open.

**Download** offers PDF, Word, Markdown and plain text. Choose PDF to send the pages exactly as you see them, or Word to keep the page layout and go on writing. Markdown drops page setup and named style definitions. When you open Markdown, image addresses become alternative text. Plain text keeps words and line breaks.
