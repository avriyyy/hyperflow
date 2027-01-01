import { deck } from '../deck'

export default deck(
  "review",
  "Product design review",
  "Planning",
  "tinjauan desain aplikasi produk",
  "Choose a booking interaction and plan a usability check.",
  "e6edf8 1e304e 164f92 98b7cd",
  "Inter",
  22,
  [
    "cover|Reserve a desk|Reviewing the seat picker before launch|DESIGN REVIEW    /    SPRINT 8",
    "pair|Which comes first?|Location first~A floor map helps regular visitors find a favorite seat.|Time first~Visitors with fixed schedules see only desks that are free.",
    "matrix|Four states to prototype|Available~Show the desk and its distance from the lift.|Held~Keep the countdown beside the desk number.|Booked~Offer the nearest open time.|Offline~Preserve the selected day and retry.",
    "metric|Most sessions start with a time|Participants mentioned an appointment or a class before describing a preferred location.|7 of 9|Sample moderated sessions, June 3–5.|7 chose time first|2 chose place first|9 sessions",
    "quote|“I already know when my train leaves.”|One visitor spent half the test scanning desks that were busy before departure. Let the time limit the choices.",
    "idea|Show available desks first|Keep the chosen time above the floor map. A visitor can adjust it without losing their place.",
    "steps|Test the revised flow|Prompt~Reserve a quiet desk after lunch.|Observe~Record changes to time and floor.|Review~Count reservations completed without help.",
    "table|What counts as a successful test?|Moderators mark each task separately and note any prompt. Thresholds apply to five new visitors.|Task,Target,Limit;Find time,5 of 5,30 seconds;Choose seat,4 of 5,1 minute;Change day,4 of 5,1 minute",
    "close|Ship the time-first prototype|Recruit five new visitors for Thursday. Bring recordings to the next review."
  ]
)
