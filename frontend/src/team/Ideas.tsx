import { Icon, type IconName } from './parts'

const IDEAS: { icon: IconName; name: string; ask: string }[] = [
  { icon: 'calendar', name: 'My week', ask: 'What does my week look like?' },
  { icon: 'swap', name: 'Clear my day', ask: 'I’m feeling bad today. Check my calendar and move what you can.' },
  { icon: 'bag', name: 'Compare prices', ask: 'Find me a good kettle and compare three prices.' },
  { icon: 'clock', name: 'Every morning', ask: 'Every weekday at 7, tell me what is on today.' },
]

/** Four things to ask, as tiles: a name to find each by, and under it the words that go into the box to type in. */
export function Ideas({ text = '', onPick }: { /** What is in the box now. A picked idea goes under it, unless that is an idea itself. */ text?: string; onPick: (text: string) => void }) {
  return <ul className="tiles">{IDEAS.map(idea => <li key={idea.name}>
    <button type="button" className="tile" onClick={() => onPick(text.trim() && !IDEAS.some(each => each.ask === text) ? `${text}\n${idea.ask}` : idea.ask)}>
      <Icon name={idea.icon} /><strong>{idea.name}</strong><span>{idea.ask}</span>
    </button>
  </li>)}</ul>
}
