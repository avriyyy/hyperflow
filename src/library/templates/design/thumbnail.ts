import { canvas } from '../canvas'

export default canvas('thumbnail', 'Video thumbnail', 'sampul video gambar mini', 'Show the subject of a pottery tutorial at small sizes.', 'f8d2a3 382119 9b3922 d96a37', 'DM Sans', ({ page, text, box }) => {
  page('Pottery lesson',1280,720)
  text('CLAY ROOM    /    LESSON 4',64,70,770,30,600)
  text('Throw a\nbowl',54,205,778,140,700)
  box(812,275,392,292,'mark',144)
  box(802,240,412,132,'second',66)
  box(846,268,324,70,'ink',35)
  box(910,552,196,37,'mark',12)
})
