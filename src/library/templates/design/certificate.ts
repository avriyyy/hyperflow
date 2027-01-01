import { canvas } from '../canvas'

export default canvas('certificate', 'Certificate', 'sertifikat penghargaan', 'Recognize workshop completion with two sign-off lines.', 'fcf6e8 1a342c 245945 e4b05f', 'Playfair Display', ({ page, text, box, dot }) => {
  page('Certificate',1500,1060)
  text('SOUTH BANK SCHOOL    /    PRINT ARTS',96,94,1190,32)
  dot(1210,84,174,'second'); dot(1246,120,102)
  text('Certificate of completion',88,276,1330,86,700)
  text('Presented to',96,446,1190,38)
  text('Ira Willow',90,534,1300,107,700,'mark')
  text('For completing 24 hours of letterpress practice on June 6, 2026.',96,703,1330,36)
  for(const [i,s] of ['Course lead','Workshop director'].entries()) {
    box(96+i*688,904,562,2,'ink')
    text(s,96+i*688,933,572,28)
  }
})
