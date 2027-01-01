import { book } from '../book'

export default book(
  "survey",
  "Survey results",
  "Research",
  "survei kuesioner hasil responden",
  "Compare response shares across pickup preferences.",
  "#803843",
  "bar",
  "Pickup time|Share %|Responses",
  "=C?/SUM($C$2:$C$!)",
  [
    [
      "07:00",
      8
    ],
    [
      "08:00",
      15
    ],
    [
      "09:00",
      22
    ],
    [
      "10:00",
      29
    ],
    [
      "11:00",
      36
    ],
    [
      "12:00",
      14
    ],
    [
      "13:00",
      21
    ],
    [
      "14:00",
      28
    ],
    [
      "15:00",
      35
    ],
    [
      "16:00",
      13
    ],
    [
      "17:00",
      20
    ],
    [
      "18:00",
      27
    ],
    [
      "19:00",
      34
    ],
    [
      "20:00",
      12
    ],
    [
      "21:00",
      19
    ]
  ],
  "Total share|SUM",
  "Share % / Pickup time"
)
