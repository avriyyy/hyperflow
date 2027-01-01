import { map } from '../map'

export default map('erd', 'Entity relationship diagram', 'basis data relasi tabel erd', 'Model a library loan using primary and foreign keys.', 'Lending records', '#195f58', ({ link, table }) => {
  const reader = table('Reader',0,0,['id|int|PK','email|text','joined|date'])
  const loan = table('Loan',360,60,['id|int|PK','reader_id|int|FK','copy_id|int|FK','due|date'])
  const book = table('Copy',720,120,['id|int|PK','isbn|text','shelf|text'])
  for (const [i, from] of [reader,book].entries()) link(from,loan,'',{ from:{id:from,row:0},to:{id:loan,row:i+1}, start:'one',end:'zeroMany' })
})
