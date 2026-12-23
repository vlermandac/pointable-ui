const part = (name) => document.querySelector('.' + name);
const views = [];
let active;
function visit(i) {
  if (i === active) return;
  const before = views[active];
  before?.root.querySelectorAll('audio, video').forEach((media) => media.pause());
  before?.root.remove();
  active = i;
  const { tip, ask, sheet } = tour[i];
  chips.forEach((b, n) => b.setAttribute('aria-pressed', n === i));
  chips[i].scrollIntoView({ inline: 'center', block: 'nearest' });
  part('tip').textContent = tip;
  part('ask').textContent = 'You could then ask: “' + ask + '”';
  part('advance').textContent = 'Next: ' + tour[(i + 1) % tour.length].label;
  // Each example keeps its marks while the others are open.
  const root = views[i]?.root ?? document.querySelector('template').content.firstElementChild.cloneNode(true);
  part('mount').append(root);
  if (views[i]) views[i].sheet.resized();
  else views[i] = { root, sheet: viewer(root, sheet, null) };
  window.sheet = views[i].sheet;
}
const chips = tour.map(({ label }, i) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => visit(i);
  part('examples').append(b);
  return b;
});
part('advance').onclick = () => {
  visit((active + 1) % tour.length);
  scrollTo(0, 0);
};
visit(0);
