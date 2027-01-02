# Formulas and data checks

Build a calculation you can test by changing one input. Keep the source values, units and assumptions visible so someone else can follow the result.

## Calculate a small order

Enter the headings and values in columns A to C. Enter the formulas in D. Formulas start with `=`. Use English function names and separate arguments with commas.

| Row | A · Item | B · Quantity | C · Unit cost | D · Total |
| --- | --- | --- | --- | --- |
| 2 | Sensor | 3 | 10 | `=B2*C2` |
| 3 | Cable | 4 | 2 | `=B3*C3` |
| 4 | Total | | | `=SUM(D2:D3)` |

The two rows should give 30 and 8. The total should be 38. Change B2 to 4 and check that D4 becomes 48. Press [[Ctrl Z]] to undo the test. Select the cost and total columns and use **Number format** for a consistent display.

## Choose the right reference

- `B2` follows the row and column when you copy a formula.
- `$B$2` keeps both fixed. If F1 holds a shared discount, use `=D2*(1-$F$1)` and copy it down. Enter `0.1` in F1 and show it as a percentage to display 10%.
- `$B2` locks only the column. `B$2` locks only the row.
- `='Source data'!B2` reads B2 on a sheet named Source data. Keep the quotes around names with spaces.

## Check the inputs

Give each column one data type. Keep unit labels in the header. Select a consistent range and press [[Ctrl T]] to make a table. When a source value is missing, leave it empty until you know whether it should be zero.

## Trace an unexpected result

Click the result and inspect its formula. Check the first and last referenced cells. A total that includes itself creates a circular reference. A division needs a nonzero denominator. If imported numbers behave like text, check the original decimal separator and any spaces or unit suffixes. A change in display format alone cannot remove those characters.

> Review the formulas on this sheet. Compare the first, middle and last rows. Identify inputs stored as text, missing values and totals that include themselves. Explain proposed changes before editing.

Continue to [charts and spreadsheet files](/docs/sheet-charts).
