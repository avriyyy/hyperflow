import { map } from '../map'

export default map('journey', 'Customer journey', 'perjalanan pelanggan layanan', 'Find friction and an intervention at each pickup step.', 'Click and collect', '#245a52', ({ node, link }) => {
  const steps = ['Find a title','Reserve','Collect'].map((s,i) => node(s,270*i,0,'rectangle',210))
  link(steps[0],steps[1]); link(steps[1],steps[2])
  steps.forEach((n,i) => {
    const gap = node(['Unclear stock','Missing deadline','Long queue'][i],270*i,150,'note',210,90)
    link(n,gap); link(gap,node(['Show live count','Text due date','Open fast desk'][i],270*i,315,'rounded',210))
  })
})
