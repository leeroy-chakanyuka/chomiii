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

const CREAM = '#f0f8f2'
const DEEP = '#105244'
const CROWD = [
  { x: 256, y: 132, turn: 0, about: '256 212', eyes: [231, 281], mouth: 237 },
  { x: 104, y: 254, turn: -5, about: '104 334', eyes: [91, 141], mouth: 97 },
  { x: 408, y: 230, turn: 5, about: '408 310', eyes: [371, 421], mouth: 377 },
]

/** The app's badge: the same three people on a green tile. For the places too small for the name. */
export function Mark({ size = 32 }: { size?: number }) {
  return <svg className="mark-art" width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
    <clipPath id="mark-tile"><rect width="512" height="512" rx="116" /></clipPath>
    <rect width="512" height="512" rx="116" fill="#137767" />
    <g clipPath="url(#mark-tile)">
      {CROWD.map(({ x, y, turn, about, eyes, mouth }) => <g key={x} transform={`rotate(${turn} ${about})`}>
        <rect x={x - 69} y={y + 94} width="138" height="460" rx="69" fill={CREAM} />
        <circle cx={x} cy={y} r="80" fill={CREAM} />
        {eyes.map(eye => <ellipse key={eye} cx={eye} cy={y - 4} rx="11.5" ry="16" fill={DEEP} />)}
        <path d={`M${mouth} ${y + 26}q19 20 38 0`} fill="none" stroke={DEEP} strokeWidth="10" strokeLinecap="round" />
      </g>)}
    </g>
  </svg>
}
