import { map } from '../map'

export default map('org', 'Organization chart', 'struktur organisasi tim', 'Show a field team and its reporting lines.', 'Estuary survey', '#285889', ({ node, link }) => {
  const lead = node('Survey director', 300, 0, 'rectangle')
  const lab = node('Lab lead', 100, 165), field = node('Field lead', 500, 165)
  link(lead,lab); link(lead,field)
  link(lab,node('Water testing', 0, 330)); link(lab,node('Soil testing', 200, 330))
  link(field,node('Mapping', 400, 330)); link(field,node('Sampling', 600, 330))
})
