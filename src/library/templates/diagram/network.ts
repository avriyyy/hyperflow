import { map } from '../map'

export default map('network', 'Network map', 'jaringan server komputer', 'Document the route from public entry to storage.', 'Library network', '#2c4775', ({ node, link }) => {
  const edge = node('Internet',250,0,'cloud',220,108), gateway = node('Gateway',268,190,'hexagon')
  const publicSite = node('Catalog',60,360), staff = node('Staff portal',480,360)
  link(edge,gateway); link(gateway,publicSite); link(gateway,staff)
  link(publicSite,node('Search index',60,505,'cylinder',182,100)); link(staff,node('Loan records',480,505,'cylinder',182,100))
})
