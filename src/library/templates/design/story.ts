import { canvas } from '../canvas'

export default canvas('story', 'Vertical story', 'cerita sosial promo', 'Announce the next edition of a walking tour.', '172e37 fef6dc f3ac62 439689', 'Albert Sans', ({ page, text, box, dot }) => {
  page('Walk announcement',1080,1920)
  text('CITY WALKS    /    SATURDAY',90,184,900,40)
  dot(92,362,632)
  for(let i=0;i<5;i++) box(92,674+i*72,896,36,'paper')
  text('Meet at\nsunrise.',76,1070,946,166,700)
  text('East bridge    /    5:40 am',90,1582,910,56)
})
