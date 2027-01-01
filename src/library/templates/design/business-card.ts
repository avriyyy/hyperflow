import { canvas } from '../canvas'

export default canvas('business-card', 'Business card', 'kartu nama kontak', 'Create two sides of a small maker’s calling card.', 'e6eddb 17332e 18584b f4b075', 'DM Sans', ({ page, text, box, dot }) => {
  page('Front',1050,600)
  for(let i=0;i<4;i++) dot(52+i*114,58,154,i%2?'mark':'second')
  text('Poppy & Reed',46,338,966,114,700)
  text('Field floristry     /     Weddings and gatherings',54,511,956,34)
  page('Back',1050,600)
  text('Nara Leaf',58,68,920,92,700)
  text('Floral designer',62,199,900,46)
  box(62,324,926,3)
  text('nara@example.org\nStudio 6, East Yard',62,396,904,48)
})
