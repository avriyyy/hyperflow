import { map } from '../map'

export default map('bpmn', 'Order process', 'proses bisnis bpmn pesanan', 'Model an order with start, exclusive gateway and end events.', 'Counter order', '#246258', ({ node, link }) => {
  const a=node('Start',0,100,'ellipse',94,94), b=node('Check stock',170,109)
  const c=node('In stock?',430,87,'diamond',208,120)
  const d=node('Pack order',730,0), e=node('Offer refund',730,218)
  const f=node('End',1010,100,'ellipse',94,94,{weight:4})
  link(a,b); link(b,c); link(c,d,'Yes'); link(c,e,'No'); link(d,f); link(e,f)
})
