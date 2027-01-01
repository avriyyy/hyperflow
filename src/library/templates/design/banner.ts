import { canvas } from '../canvas'

export default canvas('banner', 'Channel banner', 'spanduk kanal sampul', 'Introduce an audio series with a measured sound wave.', '292327 f8eadd e99962 d04c36', 'Albert Sans', ({ page, text, box }) => {
  page('Audio channel',1800,600)
  text('Field frequency',76,134,1130,124,700)
  text('Listening to city life     /     New on Fridays',82,361,1140,44)
  for(let i=0;i<13;i++) {
    const height=90+Math.abs(Math.sin(i*0.72))*320
    box(1200+i*40,300-height/2,21,height,i%3?'mark':'second',10)
  }
})
