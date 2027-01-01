import { map } from '../map'

export default map('sequence', 'UML sequence', 'urutan pesan sistem pemesanan', 'Trace a ticket reservation across three services.', 'Seat request', '#235270', ({ node, link }) => {
  const [a,b,c] = ['Kiosk','Booking','Seat store'].map((v,i) => node(v,i*315,0,'rectangle',172,64,{lifeline:390}))
  link(a,b,'Hold A7',{message:130}); link(b,c,'Check seat',{message:210})
  link(c,b,'Available',{message:290,dash:'dashed'}); link(b,a,'Hold confirmed',{message:370,dash:'dashed'})
})
