import { map } from '../map'

export default map('swot', 'SWOT analysis', 'analisis kekuatan peluang risiko', 'Assess a weekend bakery stall before booking it.', 'Market stall', '#32554a', ({ node }) => {
  for (const [i,v] of ['Strengths: loyal buyers, low costs','Weaknesses: one oven, short shelf life','Opportunities: commuters','Threats: rain, rising stall fees'].entries())
    node(v,i%2*355,Math.floor(i/2)*186,'note',328,160,{size:17,role:i%2?'Process':'Accent'})
})
