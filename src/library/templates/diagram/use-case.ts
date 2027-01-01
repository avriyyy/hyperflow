import { map } from '../map'

export default map('use-case', 'Use case diagram', 'kasus penggunaan aktor', 'Map actions for a reader and a librarian.', 'Reading room', '#864428', ({ node, link }) => {
  const a = node('Reader',0,120,'actor',110,120), b = node('Librarian',610,120,'actor',110,120)
  const shared = node('Find a title',250,132,'ellipse',220,96)
  for(const n of [a,b]) link(n,shared,'',{line:'straight',end:'none'})
  link(a,node('Reserve book',250,0,'ellipse',220,96),'',{line:'straight',end:'none'})
  link(b,node('Add a copy',250,264,'ellipse',220,96),'',{line:'straight',end:'none'})
})
