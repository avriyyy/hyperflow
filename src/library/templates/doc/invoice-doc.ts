import { paper } from '../paper'

export default paper(
  "invoice-doc",
  "Service invoice",
  "Business",
  "tagihan faktur pembayaran",
  "Bill for completed work and document the balance due.",
  "#6a3223",
  36,
  [
    "*PIER TYPE OFFICE   /   accounts@example.org",
    "!Invoice PT-128",
    ">USD 882 due September 30, 2026",
    "-",
    "Issued September 16, 2026 to Lantern House, attention Studio Operations. Purchase order LH-47.",
    "|Service|Units|Amount (USD);Typesetting|12 h × 55|660;Proofs|3 × 60|180;Subtotal||840;Tax (5%)||42;Paid||0;Balance||882",
    ":Billing period September 1–15. Tax shown at an illustrative rate of 5%.",
    "#Payment reference",
    "Include PT-128 on the transfer and send confirmation to accounts@example.org. Use the payment instructions agreed in the purchase order.",
    "+Remittance details",
    "Payee   Pier Type Office     /     Currency   USD",
    "Transfer by the payment portal listed on purchase order LH-47. Select the project “Fall reader” and retain the receipt number for reconciliation.",
    "+Questions about a line item",
    "Send the service date and proof number within seven days. We will match each query to the signed production log."
  ]
)
