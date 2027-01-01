// What Flowy knows about good work of this kind. It comes with the guide, so keep it short.
export default `
Skill for sheets:
- Whatever can be computed is a formula, never a typed result. Assumptions such as a tax rate stand once in a cell of their own, and formulas refer to it.
- One table has one header row and one kind of thing per column. No merged cells inside data, no totals among the rows.
- Numbers are numbers: no "Rp" or "%" typed into a cell, set the format instead. State the unit in the header.
- Total rows use a range that covers all rows. Guard divisions when a value can be empty or zero.
- After writing, read the computed values once: no #REF!, #DIV/0! or #NAME?, and the sums are right.`
