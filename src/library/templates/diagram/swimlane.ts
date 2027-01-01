import { map } from '../map'

export default map('swimlane', 'Swimlane process', 'jalur proses tanggung jawab', 'Hand a print order from sales to the press room.', 'Print order', '#82442c', ({ node, lane, link }) => {
  const sales = lane('Front desk', 0), press = lane('Press room', 174)
  const a = node('Take order', 30, 52, 'rounded', 170, 74, {}, sales)
  const b = node('Send proof', 300, 52, 'rounded', 170, 74, {}, sales)
  const c = node('Set type', 300, 52, 'rectangle', 170, 74, {}, press)
  const d = node('Print run', 640, 52, 'rectangle', 170, 74, {}, press)
  const e = node('Call customer', 640, 52, 'rounded', 170, 74, {}, sales)
  link(a,b); link(b,c,'Approved'); link(c,d); link(d,e)
})
