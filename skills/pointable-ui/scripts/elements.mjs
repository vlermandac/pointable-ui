// Accept an existing Playwright locator so capture uses the app's current state.
export async function captureElements(root, { file, title, origin, targets }) {
  if (!Array.isArray(targets) || !targets.length) throw Error('Provide at least one component');
  await root.scrollIntoViewIfNeeded();
  await root.evaluate(() => document.fonts.ready.then(() => true));
  const measure = () => root.evaluate((container, targets) => {
    const box = container.getBoundingClientRect();
    if (!box.width || !box.height) throw Error('Empty component view');
    return targets.map(({ selector, ref, label }) => {
      const matches = container.querySelectorAll(selector);
      if (matches.length !== 1) throw Error('Expected one element for ' + selector);
      const node = matches[0];
      const { left, top, right, bottom } = node.getBoundingClientRect();
      if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
          right <= left || bottom <= top || left < box.left || top < box.top ||
          right > box.right || bottom > box.bottom) {
        throw Error('Expected a fully visible element inside the capture for ' + selector);
      }
      const rect = [
        (left - box.left) / box.width, (top - box.top) / box.height,
        (right - box.left) / box.width, (bottom - box.top) / box.height,
      ];
      return { rect, ref, label };
    });
  }, targets);
  const zones = await measure();
  await root.screenshot({ path: file, animations: 'disabled', scale: 'css' });
  if (JSON.stringify(zones) !== JSON.stringify(await measure()))
    throw Error('Component layout changed during capture. Wait for the view to settle and retry.');
  return { kind: 'image', selection: 'elements', file, title, origin, zones };
}
