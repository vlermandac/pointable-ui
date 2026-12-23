import { readdirSync, readFileSync } from 'node:fs';

const folder = new URL('../references/kinds/', import.meta.url);
const read = (name) => readFileSync(new URL(name + '.md', folder), 'utf8');
const topics = () =>
  readdirSync(folder).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort();

// The first line of each file is also its entry in the list, so the two cannot disagree.
export function help(kinds) {
  const names = topics(),
    asked = String(kinds ?? '').toLowerCase().match(/[\w-]+/g);
  if (asked) {
    const unknown = asked.find((name) => !names.includes(name));
    if (unknown) throw Error('No help for “' + unknown + '”. Topics: ' + names.join(', '));
    return asked.map(read).join('\n');
  }
  const list = names.map((name) => '- ' + /^# (.+)/.exec(read(name))[1]).join('\n');
  return readFileSync(new URL('../inputs.md', folder), 'utf8').replace('<!--kinds-->', list);
}
