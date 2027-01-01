import { map } from '../map'

export default map('gantt', 'Gantt timeline', 'jadwal proyek linimasa', 'Coordinate a four-week exhibition installation.', 'Gallery fit-out', '#315c7a', ({ node, link }) => {
  for (let i=0;i<4;i++) node('Week '+(i+1),i*190,0,'text',178,48)
  const a=node('Survey',0,80,'rectangle',178,54)
  const b=node('Fabricate frames',190,166,'rectangle',368,54,{role:'Process'})
  const c=node('Hang work',570,252,'rectangle',178,54)
  link(a,b); link(b,c)
})
