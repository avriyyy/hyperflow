import { canvas } from '../canvas'

export default canvas('flyer', 'Workshop flyer', 'selebaran lokakarya', 'Promote a hands-on workshop with date, price and contact.', 'edf1f8 193155 224e9b f6a85b', 'Space Grotesk', ({ page, text, box }) => {
  page('Riso workshop',960,1320)
  text('INK ROOM    /    PUBLIC CLASSES',58,54,856,29,600)
  text('Two colors.\nOne poster.',52,146,880,119,700)
  for(let i=0;i<6;i++) box(62+i*140,522-(i%3)*52,118,314+(i%3)*52,i%2?'second':'mark',59)
  text('May 16, 10 am–1 pm',56,922,862,59,700)
  text('Bring a sketch. We supply paper and ink.\nStudio 3    /    $24 including materials',60,1040,850,36)
  text('Reserve    print@example.org',60,1212,840,36,700)
})
