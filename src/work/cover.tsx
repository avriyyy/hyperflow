import { useState } from 'react'
import { fileUrl, type Summary } from '../studio/model'
import { about } from './kinds'

// What a file looks like. Its sign shows until the picture is there.
export function Cover({ file }: { file: Summary }) {
  const [gone, lost] = useState(0)
  const Icon = about(file.kind).icon
  const src = file.drawn ? '/api/cover/' + file.id + '?v=' + file.version : file.cover && fileUrl(file.cover)
  return (
    <span className="w-cover">
      <Icon />
      {src && gone !== file.version && <img src={src} alt="" loading="lazy" decoding="async" onError={() => lost(file.version)} />}
    </span>
  )
}
