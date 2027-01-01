import { map } from '../map'

export default map('sitemap', 'Website sitemap', 'peta situs web navigasi', 'Organize a museum site around three visitor needs.', 'Pier museum', '#664134', ({ node, link }) => {
  const home = node('Museum home',270,0,'rectangle')
  for (const [i,label] of ['Visit','Collection','Learn'].entries()) {
    const sub = node(label,270*i,160)
    link(home,sub); link(sub,node(['Hours and tickets','Object index','School visits'][i],270*i,315,'document'))
  }
})
