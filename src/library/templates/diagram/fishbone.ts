import { map } from '../map'

export default map('fishbone', 'Fishbone analysis', 'sebab akibat akar masalah ishikawa', 'Group possible causes of late orders around a common outcome.', 'Dispatch delay', '#853e31', ({ node, link }) => {
  const end = node('Late dispatch',720,165,'rectangle',210,90)
  link([0,210],end,'',{line:'straight',weight:3})
  for (const [i,v] of ['Staff: shift gap','Stock: wrong bin','Tools: label jam','Route: missed van'].entries()) {
    const x = i%2*325, y = i<2?0:344
    link(node(v,x,y,'rounded',210),[x+220,210],'',{line:'straight'})
  }
})
