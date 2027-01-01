import { canvas } from '../canvas'

export default canvas('instagram', 'Instagram post', 'unggahan sosial kotak', 'Announce a seasonal menu with citrus cutouts.', 'fff0d3 27351e c84519 f7b332', 'Playfair Display', ({ page, text, box, dot }) => {
  page('Seasonal special',1080,1080)
  text('SUNDAY TABLE',70,62,800,29,500)
  text('Citrus season',64,144,970,114,700)
  for(const [x,y,d] of [[66,383,480],[510,335,334],[708,601,260]]) {
    dot(x,y,d);dot(x+18,y+18,d-36,'paper');dot(x+32,y+32,d-64,'second')
    box(x+d/2-5,y+26,10,d-52,'paper');box(x+26,y+d/2-5,d-52,10,'paper')
  }
  text('Blood orange tart     /     Served from noon',70,950,966,38)
})
