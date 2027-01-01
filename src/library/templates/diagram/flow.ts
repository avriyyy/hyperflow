import { map } from '../map'

export default map('flow', 'Service flowchart', 'alur proses pengembalian', 'Route returns by receipt status.', 'Book returns', '#216450', ({ node, link }) => {
  const a = node('Scan book', 0, 120, 'ellipse'), b = node('Overdue?', 270, 98, 'diamond', 200, 120)
  const c = node('Print reminder', 580, 0, 'document'), d = node('Shelve book', 580, 240)
  link(a,b); link(b,c,'Yes'); link(b,d,'No'); link(c,d)
})
