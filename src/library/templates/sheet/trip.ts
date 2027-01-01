import { book } from '../book'

export default book(
  "trip",
  "Trip expenses",
  "Planning",
  "perjalanan liburan biaya",
  "Split each shared expense among the travelers who took part.",
  "#8a3820",
  "column",
  "Expense|USD each|USD paid|Travelers",
  "=C?/D?",
  [
    [
      "Train",
      180.0,
      3.0
    ],
    [
      "Guesthouse",
      270.0,
      3.0
    ],
    [
      "Ferry",
      48.0,
      2.0
    ],
    [
      "Museum",
      24.0,
      2.0
    ],
    [
      "Dinner",
      93.0,
      3.0
    ],
    [
      "Parking",
      25,
      2
    ],
    [
      "Souvenirs",
      28,
      3
    ],
    [
      "Boat ride",
      31,
      4
    ],
    [
      "Laundry",
      34,
      2
    ],
    [
      "Bike rental",
      37,
      3
    ],
    [
      "Lunch",
      40,
      4
    ],
    [
      "Museum",
      43,
      2
    ],
    [
      "Tour",
      46,
      3
    ],
    [
      "Tickets",
      49,
      4
    ],
    [
      "Bus",
      52,
      2
    ],
    [
      "Tolls",
      55,
      3
    ]
  ],
  "All activities|SUM",
  "USD each / Expense"
)
