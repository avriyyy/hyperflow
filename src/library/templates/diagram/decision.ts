import { map } from '../map'

export default map('decision', 'Decision tree', 'pohon keputusan pilihan', 'Decide when to repair, replace or inspect a bicycle wheel.', 'Wheel inspection', '#813d45', ({ node, link }) => {
  const a=node('Bent rim?',260,0,'diamond',220,118), b=node('Cracked?',90,216,'diamond',220,118)
  link(a,b,'Yes'); link(a,node('Check spokes',470,238),'No')
  link(b,node('Replace rim',0,426),'Yes'); link(b,node('True wheel',254,426),'No')
})
