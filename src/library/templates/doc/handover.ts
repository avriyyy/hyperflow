import { paper } from '../paper'

export default paper(
  "handover",
  "Shift handover",
  "Operations",
  "serah terima laporan giliran",
  "Pass unresolved work and escalation details to the next shift.",
  "#443252",
  26,
  [
    "!Night desk handover",
    "*EAST DEPOT   /   MARCH 12   /   22:00–06:00",
    "-",
    "#At a glance",
    "Bay four is closed for a door repair. Direct incoming vans to bay two until maintenance confirms that the door opens fully.",
    "|Time|Open task|Owner;06:15|Check door|Jo;06:30|Call driver|Ari;07:00|Update board|Nell",
    "#Stock to verify",
    "Three blue totes are awaiting a count in rack B. Record discrepancies under intake 328 before moving them to the floor.",
    "#Escalation",
    "If the door remains closed at 07:00, contact the duty lead and move the morning delivery to bay three.",
    "+Calls already made",
    "Maintenance logged the repair under ticket D-82 at 04:40. The dispatcher notified the first two drivers. A third driver has yet to confirm receipt of the revised bay number.",
    "@Outgoing lead|Incoming lead"
  ]
)
