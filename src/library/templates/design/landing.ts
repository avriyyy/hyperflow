import { canvas } from '../canvas'

export default canvas('landing', 'Landing page', 'situs web beranda', 'Introduce a print workshop with a single booking action.', 'f6f2e7 142c2b b93f21 fac87a', 'DM Sans', ({ page, text, box, dot }) => {
  page('Desktop',1440,960)
  text('Press Yard',72,54,500,34,700)
  text('Workshops          Journal          Visit',864,60,504,22)
  box(72,132,1296,2,'ink')
  text('Pull your\nfirst print.',72,238,780,118,700)
  text('Learn to ink, register and print a two-color\nposter in our Saturday studio.',76,580,730,30)
  box(76,724,316,82,'ink',8)
  text('Book a place',106,745,268,31,600,'paper')
  box(870,195,498,650,'second')
  for(let i=0;i<4;i++) dot(903,226+i*96,424-i*46,i%2?'ink':'mark')
})
