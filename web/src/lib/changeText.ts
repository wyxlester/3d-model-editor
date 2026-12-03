// Version summaries the server writes as spec keys ("AI edit: params.hull_color"), in plain words.
// Done at display time so versions already stored read well too. Pure, unit tested.
import { partLabel } from './parts';

const WHO: [prefix: string, plain: string][] = [['AI edit: ', 'AI changed '], ['Edited in Inspect: ', 'You changed ']];

const words = (s: string) => s.replace(/_/g, ' ').replace(/\bcolor\b/g, 'colour');

function thing(key: string): string {
  const [head, ...rest] = key.split('.');
  if (head === 'custom_ops') return 'extra details';
  if (head === 'overrides' && rest.length) return [partLabel(rest[0]), ...rest.slice(1).map(words)].join(' ');
  if (head === 'joint_limits' && rest.length) return `${partLabel(rest[0])} movement limits`;
  return (head === 'params' && rest.length ? rest : [head, ...rest]).map(words).join(' ');
}

export function plainSummary(summary: string): string {
  const who = WHO.find(([prefix]) => summary.startsWith(prefix));
  if (!who) return summary;
  let keys = summary.slice(who[0].length);
  const more = / and (\d+) more$/.exec(keys);
  if (more) keys = keys.slice(0, more.index);
  const things = [...new Set(keys.split(', ').map(thing))];
  const last = more ? `${more[1]} more` : things.length > 1 ? things.pop() : undefined;
  return who[1] + things.join(', ') + (last ? ` and ${last}` : '');
}
