import { canvas } from '../canvas'

export default canvas('app-screens', 'Mobile app screens', 'aplikasi ponsel reservasi', 'Design a seat picker and a matching booking receipt.', 'f5f6ef 162d37 1a6266 f0bb65', 'Inter', ({ page, text, box, dot }) => {
  page('Pick a seat',390,844)
  text('Reading room',26,56,340,19,600)
  text('Choose a desk',26,124,350,36,700)
  text('Thursday, June 18    ·    2–4 pm',26,189,340,18)
  box(26,264,338,6,'mark')
  for(let i=0;i<12;i++) {
    const x=26+i%3*118,y=304+Math.floor(i/3)*82
    box(x,y,98,62,i===7?'second':'ink',6)
    text('D'+(i+1),x+27,y+17,68,22,600,i===7?'ink':'paper')
  }
  box(26,720,338,68,'mark',8)
  text('Reserve D8',118,740,220,20,600,'paper')
  page('Receipt',390,844)
  text('Reservation',28,58,334,22,600)
  dot(28,157,88)
  dot(50,179,44,'paper')
  text('Desk D8',24,296,346,68,700)
  text('East wall, by the window',28,406,334,22)
  box(28,497,334,2,'ink')
  text('Thursday, June 18\n2–4 pm',28,540,330,27,600)
  text('Your code    /    W8K2',28,742,334,20,600)
})
