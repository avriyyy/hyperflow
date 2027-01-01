import { book } from '../book'

export default book(
  "stock",
  "Stock ledger",
  "Operations",
  "stok persediaan gudang",
  "Reconcile opening units, receipts and issues.",
  "#255c49",
  "column",
  "Supply|On hand|Opening|Received|Issued",
  "=C?+D?-E?",
  [
    [
      "A4 paper",
      12.0,
      24.0,
      11.0
    ],
    [
      "Blue ink",
      8.0,
      10.0,
      9.0
    ],
    [
      "Covers",
      40.0,
      20.0,
      18.0
    ],
    [
      "Thread",
      16.0,
      0.0,
      13.0
    ],
    [
      "Labels",
      22.0,
      18.0,
      21.0
    ],
    [
      "Tape",
      6,
      10,
      14
    ],
    [
      "Glue",
      7,
      10,
      13
    ],
    [
      "Wire",
      8,
      10,
      12
    ],
    [
      "Brushes",
      9,
      10,
      11
    ],
    [
      "Varnish",
      10,
      10,
      10
    ],
    [
      "Black ink",
      11,
      10,
      9
    ],
    [
      "Linen",
      12,
      10,
      8
    ],
    [
      "Sponges",
      13,
      10,
      7
    ],
    [
      "Clips",
      14,
      10,
      6
    ],
    [
      "Sleeves",
      15,
      10,
      5
    ]
  ],
  "Units left|SUM",
  "On hand / Supply"
)
