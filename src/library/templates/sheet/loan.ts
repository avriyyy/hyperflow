import { book } from '../book'

export default book(
  "loan",
  "Loan schedule",
  "Planning",
  "pinjaman angsuran cicilan bunga",
  "Model equal principal installments with monthly interest on opening balances.",
  "#463758",
  "line",
  "Month|Payment USD|Opening USD|Monthly rate|Principal USD",
  "=C?*D?+E?",
  [
    [
      "Jul 2025",
      9000,
      0.01,
      500.0
    ],
    [
      "Aug 2025",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Sep 2025",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Oct 2025",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Nov 2025",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Dec 2025",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Jan 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Feb 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Mar 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Apr 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "May 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Jun 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Jul 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Aug 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Sep 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Oct 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Nov 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ],
    [
      "Dec 2026",
      "=C@-E@",
      "=$D$2",
      "=$E$2"
    ]
  ],
  "Total paid|SUM",
  "Payment USD / Month"
)
