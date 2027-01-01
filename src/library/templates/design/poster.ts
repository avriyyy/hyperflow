import { canvas } from '../canvas'

export default canvas('poster', 'Concert poster', 'poster musik acara', 'Set a bold concert bill in three inks.', 'f9cb72 202129 a92c1b e57736', 'Space Grotesk', ({ page, text, box, dot }) => {
  page('Night stage',1000,1400)
  text('South Yard     /     August 16     /     8 pm',60,58,900,34)
  text('Brass\nafter dark',52,160,930,146,700)
  for(let i=0;i<6;i++) dot(76+i*66,560+i*66,820-i*132,i%2?'paper':'mark')
  box(0,1120,1000,280,'ink')
  text('Copper Choir    +    Tide Line',60,1174,900,48,700,'paper')
  text('Warehouse B, Pier Street    /    Doors at 7',60,1294,900,32,400,'paper')
})
