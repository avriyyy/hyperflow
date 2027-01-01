import { useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'

// A silent illustration of the Distance alarm example, using the sketch's threshold and interval.
export default function Try() {
  const [distance, set] = useState(36)
  const alarm = distance < 50
  const Bell = alarm ? Volume2 : VolumeX
  return (
    <div className="try-circuit" data-near={alarm}>
      <svg viewBox="0 0 400 140" role="img" aria-label={`Ultrasonic sensor facing an object ${distance} cm away`}>
        <path d="M69 70H380" stroke="currentColor" opacity=".26" strokeDasharray="3 5" />
        <g fill="#096b8c">
          <rect x="8" y="14" width="53" height="112" rx="7" />
          {[27, 113].map(y => <circle key={y} cx="20" cy={y} r="4" fill="white" />)}
          {[44, 96].map(y => <g key={y}>
            <rect x="28" y={y-20} width="43" height="40" rx="6" fill="#b3c3cc" />
            <path d={`M32 ${y-11}h35`} stroke="#f5fafb" strokeWidth="6" />
            <rect x="67" y={y-20} width="6" height="40" rx="3" fill="#5e727c" />
          </g>)}
        </g>
        <g className="echo" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"
          style={{ animationDuration: (60 + distance * 10) + 'ms' }}>
          {[0, 9, 18].map(x => <path key={x} d={`M${84+x} 54q12 16 0 32`} />)}
        </g>
        <rect x={108+distance*2.08} y="16" width="30" height="108" fill="currentColor" rx="8" />
      </svg>
      <label htmlFor="distance">Distance <output htmlFor="distance">{distance} cm</output></label>
      <input id="distance" type="range" min="5" max="120" value={distance} aria-valuetext={distance + ' cm'} onChange={e => set(Number(e.target.value))} />
      <p><Bell aria-hidden size={18}/>{alarm ? `Alarm every ${60 + distance * 10} ms` : 'Buzzer off'}</p>
    </div>
  )
}
