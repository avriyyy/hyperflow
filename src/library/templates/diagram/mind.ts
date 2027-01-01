import { map } from '../map'

export default map('mind', 'Mind map', 'peta pikiran ide curah gagasan', 'Explore four branches of a festival plan.', 'River festival', '#99364a', ({ node, link }) => {
  const root = node('River festival', 320, 185, 'ellipse', 200, 110)
  for (const [i, text] of ['Site access','Local food','Stage program','River walks'].entries()) {
    const x = i % 2 ? 640 : 0, y = i < 2 ? 90 : 320
    const n = node(text,x,y)
    link(root,n,'',{ line:'curved', end:'none' })
    link(n,node(['Ramp survey','Vendor permits','Choir rehearsal','Trail guides'][i], x, y + (i < 2 ? -124 : 124), 'text'),'',{ end:'none' })
  }
})
