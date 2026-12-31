/** The logo from the film. The last three letters of the name are three little people, one a step taller than the next. */

const INK = '#202b2b'
const PEOPLE = [
  { x: 1095, top: 0, colour: '#137767', eyes: [1091, 1117], mouth: 1095 },
  { x: 1191, top: -46, colour: '#F4B63A', eyes: [1178, 1204], mouth: 1182 },
  { x: 1287, top: -104, colour: '#EE6C4D', eyes: [1265, 1291], mouth: 1269 },
]

/** The name. The letters take the colour of the text around them, and the three people keep their own. */
export function Wordmark({ height = 40 }: { height?: number }) {
  return <svg className="wordmark-art" height={height} viewBox="-24 -222 1378 486" role="img" aria-label="chomiii">
    <g fill="none" stroke="currentColor" strokeWidth="62" strokeLinecap="round" strokeLinejoin="round">
      <path d="M186.1 60.4A89 89 0 1 0 186.1 179.6" />
      <path d="M279 -72V209M279 103A72 72 0 0 1 423 103V209" />
      <path d="M505 120A89 89 0 1 1 683 120A89 89 0 1 1 505 120Z" />
      <path d="M769 31V209M769 91A60 60 0 0 1 889 91V209M889 91A60 60 0 0 1 1009 91V209" />
    </g>
    {PEOPLE.map(({ x, top, colour, eyes, mouth }) => <g key={x}>
      <rect x={x - 31} y={top} width="62" height={240 - top} rx="31" fill={colour} />
      <circle cx={x} cy={top - 55} r="43" fill={colour} />
      {eyes.map(eye => <ellipse key={eye} cx={eye} cy={top - 53} rx="6.4" ry="8.8" fill={INK} />)}
      <path d={`M${mouth} ${top - 38}q9 9.5 18 0`} fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
    </g>)}
  </svg>
}
