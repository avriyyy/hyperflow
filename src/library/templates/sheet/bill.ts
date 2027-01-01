import { book } from '../book'

export default book(
  "bill",
  "Invoice calculator",
  "Business",
  "faktur tagihan pembayaran",
  "Multiply billable quantities by unit rates and total the invoice.",
  "#723b2b",
  "bar",
  "Item|USD due|Quantity|USD per unit",
  "=C?*D?",
  [
    [
      "Layout",
      6.0,
      65.0
    ],
    [
      "Proofread",
      3.0,
      45.0
    ],
    [
      "Print",
      120.0,
      2.0
    ],
    [
      "Delivery",
      2.0,
      25.0
    ],
    [
      "Index",
      1,
      25
    ],
    [
      "Cover",
      2,
      27
    ],
    [
      "Copy edit",
      3,
      29
    ],
    [
      "Binding",
      4,
      31
    ],
    [
      "Packing",
      1,
      33
    ],
    [
      "Folding",
      2,
      35
    ],
    [
      "Lettering",
      3,
      37
    ],
    [
      "Scan",
      4,
      39
    ],
    [
      "Proof",
      1,
      41
    ],
    [
      "Maps",
      2,
      43
    ],
    [
      "Retouch",
      3,
      45
    ]
  ],
  "Amount due|SUM",
  "USD due / Item"
)
