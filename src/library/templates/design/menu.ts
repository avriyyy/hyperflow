import { canvas } from '../canvas'

export default canvas('menu', 'Cafe menu', 'menu makanan minuman kafe', 'Price a small lunch menu with ingredient descriptions.', 'fbf0dd 32271f 8e351e c59452', 'Playfair Display', ({ page, text, box }) => {
  page('Lunch',920,1300)
  text('Fig & Farro',52,65,812,100,700)
  text('MIDDAY    /    TUESDAY TO FRIDAY    /    USD',58,217,820,26)
  for(const [i,s] of ['Roast squash','Green farro','Tomato toast','Citrus cake','Mint tea'].entries()) {
    const y=326+i*178
    box(58,y,804,2,'second')
    text(s,56,y+26,640,54,700,'mark')
    text(['12','14','9','7','4'][i],778,y+36,84,40)
    text(['Sage, pepitas and cultured cream','Peas, basil and preserved lemon','Sourdough with whipped feta','Orange syrup and almonds','Fresh leaves and honey'][i],58,y+110,806,30)
  }
})
