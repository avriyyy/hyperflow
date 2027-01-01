import { map } from '../map'

export default map('uml', 'UML class diagram', 'kelas objek perangkat lunak', 'Separate catalog responsibilities from concrete media types.', 'Archive objects', '#413a73', ({ link, table }) => {
  const media = table('Media',190,0,['+ title|string','+ duration()|int','+ play()|void'])
  const audio = table('Audio',0,230,['+ channels|int','+ mix()|void'])
  const film = table('Film',380,230,['+ width|int','+ height|int','+ frame()|Image'])
  link(audio,media,'',{end:'inheritance'}); link(film,media,'',{end:'inheritance'})
})
