import { canvas } from '../canvas'

export default canvas('resume', 'One-page resume', 'cv daftar riwayat hidup kerja', 'Lay out a designer’s experience and portfolio links.', 'f3f3ed 1c2a39 244c80 f0b249', 'Space Grotesk', ({ page, text, box }) => {
  page('Resume',1000,1414)
  text('Mika Fern',64,68,876,100,700)
  text('Exhibition designer     /     mika@example.org',68,234,870,32)
  for(const [i,s] of ['Experience','Projects','Education','Tools'].entries()) {
    const y=360+250*i
    box(68,y,864,3)
    text(s,68,y+48,280,35,700,'mark')
    text(['East Yard Studio    /    2023–26','A river in print    /    2025','Spatial design    /    2022','Drawing and prototyping'][i],358,y+48,590,30,700)
    text(['Planned exhibits and prepared\ninstallation drawings for six shows.','Designed a modular display for\na traveling map collection.','BA, Wharf School of Art\nFinal project on visitor routes.','Scale models, drafting, signage\nand accessible print layouts.'][i],358,y+117,588,28)
  }
})
