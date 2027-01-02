# Formulas and data checks

Build a calculation you can test by changing one input. Keep the source values, units and assumptions visible so someone else can follow the result.

## Calculate a small order

Copy these three rows and paste them into A1. The columns are separated by tabs. Check that the first quantity is in B2 and the first unit cost is in C2.

```
Item	Qty	Price
Sensor	3	10
Cable	4	2
```

Type Total in D1. Enter the formulas below. Formulas start with `=`. Use English function names and separate arguments with commas.

| Cell | Formula | Result |
| --- | --- | --- |
| D2 | `=B2*C2` | 30 |
| D3 | `=B3*C3` | 8 |
| D4 | `=SUM(D2:D3)` | 38 |

Change B2 to 4 and check that D4 becomes 48. Press [[Ctrl Z]] to undo the test. Select the cost and total columns and use **Number format** for a consistent display.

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
