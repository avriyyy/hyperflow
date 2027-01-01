import { book } from '../book'

export default book(
  "break-even",
  "Contribution analysis",
  "Business",
  "laba margin impas penjualan",
  "Find how much each product contributes toward fixed costs.",
  "#713848",
  "column",
  "Product|Margin USD|Price USD|Cost USD|Units",
  "=(C?-D?)*E?",
  [
    [
      "Field pad",
      14.0,
      6.0,
      48.0
    ],
    [
      "Notebook",
      18.0,
      9.0,
      65.0
    ],
    [
      "Postcard",
      3.0,
      1.0,
      124.0
    ],
    [
      "Wall planner",
      23.0,
      12.0,
      38.0
    ],
    [
      "Planners",
      5,
      3,
      23
    ],
    [
      "Pencils",
      6,
      4,
      24
    ],
    [
      "Postcards",
      7,
      5,
      25
    ],
    [
      "Prints",
      8,
      6,
      26
    ],
    [
      "Folders",
      9,
      7,
      27
    ],
    [
      "Clips",
      10,
      8,
      28
    ],
    [
      "Erasers",
      11,
      9,
      29
    ],
    [
      "Stamps",
      12,
      10,
      30
    ],
    [
      "Pads",
      13,
      11,
      31
    ],
    [
      "Markers",
      14,
      12,
      32
    ],
    [
      "Envelopes",
      15,
      13,
      33
    ]
  ],
  "Contribution|SUM",
  "Margin USD / Product"
)
