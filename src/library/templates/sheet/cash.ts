import { book } from '../book'

export default book(
  "cash",
  "Buku kas",
  "Business",
  "id cash book keuangan harian",
  "Carry a running balance in thousands of rupiah.",
  "#284876",
  "area",
  "Transaksi|Saldo (ribu)|Masuk|Keluar",
  "=B@+C?-D?",
  [
    [
      "Saldo awal",
      800.0,
      0.0
    ],
    [
      "Beli kain",
      0.0,
      320.0
    ],
    [
      "Pesanan A",
      450.0,
      0.0
    ],
    [
      "Ongkir",
      0.0,
      48.0
    ],
    [
      "Pesanan B",
      280.0,
      0.0
    ],
    [
      "Sewa",
      0.0,
      150.0
    ],
    [
      "Beli pita",
      0,
      35
    ],
    [
      "Pesanan C",
      350,
      0
    ],
    [
      "Upah",
      0,
      47
    ],
    [
      "Air",
      0,
      53
    ],
    [
      "Listrik",
      0,
      59
    ],
    [
      "Pesanan D",
      350,
      0
    ],
    [
      "Kurir",
      0,
      71
    ],
    [
      "Tinta",
      0,
      77
    ],
    [
      "Pesanan E",
      350,
      0
    ],
    [
      "Lem",
      0,
      89
    ]
  ],
  "Saldo tertinggi|MAX",
  "Saldo (ribu) / Transaksi"
)
