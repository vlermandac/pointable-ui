import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withBrowser } from './browser.mjs';
import { limit } from './tools.mjs';

const TALL = 3000;
// Three pages are captured at a time. A check keeps a browser of its own meanwhile, so it never waits here.
const turn = limit(3);
const inBrowser = (...job) => turn(() => withBrowser(...job));
const named = (width) => (width < 600 ? 'Phone' : width < 1000 ? 'Tablet' : 'Desktop');

// Runs in the captured page. Finds what a person would point at and how the agent can find it again.
function findElements(rootSelector, tall, limit) {
  const root = rootSelector ? document.querySelector(rootSelector) : document.documentElement;
  if (!root) throw Error('Nothing matches ' + rootSelector);
  const page = root.getBoundingClientRect();
  const frame = {
    x: page.left + scrollX,
    y: page.top + scrollY,
    width: Math.min(page.width, document.documentElement.scrollWidth),
    height: Math.min(tall, Math.max(page.height, rootSelector ? 0 : document.documentElement.scrollHeight)),
  };
  const roles = {
    A: 'Link', BUTTON: 'Button', SUMMARY: 'Button', INPUT: 'Field', TEXTAREA: 'Field', SELECT: 'Field',
    IMG: 'Image', PICTURE: 'Image', SVG: 'Icon', VIDEO: 'Video', CANVAS: 'Canvas', TABLE: 'Table', NAV: 'Navigation',
    HEADER: 'Header', FOOTER: 'Footer', MAIN: 'Main', FORM: 'Form', ASIDE: 'Sidebar', SECTION: 'Section',
    ARTICLE: 'Card', DIALOG: 'Dialog', LI: 'Item', LABEL: 'Label',
  };
  const acts = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=switch],[role=checkbox],[role=menuitem],[onclick]';
  const solid = (c) => !/^(transparent|rgba\(.*, 0\))$/.test(c);
  function visible(el, r) {
    const inside = r.right > page.left && r.bottom > page.top && r.top < page.top + frame.height && r.left < page.right;
    return inside && r.width >= 6 && r.height >= 6 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  const said = (el) => {
    const by = el.getAttribute('aria-labelledby');
    const label =
      el.getAttribute('aria-label') ||
      (by && document.getElementById(by)?.innerText) ||
      el.labels?.[0]?.innerText ||
      el.alt || el.placeholder ||
      (el.type === 'submit' && el.value) ||
      el.innerText || el.title || el.name || '';
    return label.replace(/\s+/g, ' ').trim();
  };
  // Prefer what the source code also contains: ids, test ids and names. Fall back to a position.
  function selector(el) {
    const unique = (s) => {
      try {
        return document.querySelectorAll(s).length === 1 && s;
      } catch {
        return false;
      }
    };
    const stable = (node) => {
      if (node.id && !/\d{3}|[:]/.test(node.id) && unique('#' + CSS.escape(node.id))) return '#' + CSS.escape(node.id);
      for (const name of ['data-testid', 'data-test', 'data-slot', 'name', 'aria-label']) {
        const v = node.getAttribute(name);
        const s = v && node.localName + '[' + name + '=' + JSON.stringify(v) + ']';
        if (s && unique(s)) return s;
      }
    };
    const path = [];
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const found = stable(node);
      if (found) return [found, ...path].join(' > ');
      const same = [...(node.parentElement?.children ?? [])].filter((s) => s.localName === node.localName);
      path.unshift(node.localName + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(node) + 1) + ')' : ''));
      const short = path.join(' > ');
      if (path.length > 1 && unique(short)) return short;
    }
    return path.join(' > ');
  }
  // Development builds of React keep the component on the element.
  function component(el) {
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    for (let fiber = el[key]; fiber; fiber = fiber.return) {
      const name = fiber.type?.displayName || fiber.type?.name;
      if (typeof fiber.type === 'function' && name?.length > 2) return name;
    }
  }
  const found = [];
  const area = (r) => r.width * r.height;
  function walk(el, parent) {
    for (const child of el.children) {
      const tag = child.tagName.toUpperCase();
      if (['SCRIPT', 'STYLE', 'BR', 'NOSCRIPT', 'TEMPLATE', 'OPTION'].includes(tag)) continue;
      const r = child.getBoundingClientRect(),
        style = getComputedStyle(child);
      const action = child.matches(acts);
      const words = [...child.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
      const box =
        (solid(style.backgroundColor) && style.backgroundColor !== getComputedStyle(el).backgroundColor) ||
        style.backgroundImage !== 'none' || style.boxShadow !== 'none' ||
        (parseFloat(style.borderTopWidth) > 0 && solid(style.borderTopColor));
      const marked = child.hasAttribute('data-testid') || child.hasAttribute('data-slot');
      const known = tag in roles || /^H[1-6]$/.test(tag);
      const text = words && (style.display !== 'inline' || !parent?.words);
      let item = parent;
      // Inside a button, its label and icon are the button.
      const wanted = action || ((known || text || box || marked) && !parent?.action);
      const same = parent && Math.abs(area(parent.r) - area(r)) < area(r) * 0.03;
      if (wanted && visible(child, r)) {
        const role = action && !(tag in roles) ? 'Button' : (roles[tag] ?? (/^H\d/.test(tag) ? 'Heading' : words ? 'Text' : 'Box'));
        const next = { el: child, r, role, action, words };
        // Two nested boxes of one size look like one thing. Keep whichever says more about it.
        if (!same || area(r) > frame.width * frame.height * 0.95) found.push((item = next));
        else if (action || (known && !parent.action)) Object.assign(parent, next);
      }
      if (tag !== 'SVG') walk(child, item);
    }
  }
  walk(root === document.documentElement ? document.body : root, null);
  // A short page leaves an empty screen below it. Nothing there can be marked.
  const content = Math.max(...found.map(({ r }) => r.bottom - page.top)) + 24;
  if (found.length && !rootSelector) frame.height = Math.min(frame.height, Math.max(content, 80));
  const refs = new Set();
  const elements = found.slice(0, limit).flatMap(({ el, r, role }) => {
    const x = Math.max(0, r.left - page.left), y = Math.max(0, r.top - page.top);
    const rect = [x / frame.width, y / frame.height,
      Math.min(1, (r.right - page.left) / frame.width), Math.min(1, (r.bottom - page.top) / frame.height)];
    const ref = selector(el);
    if (refs.has(ref) || rect[0] >= rect[2] || rect[1] >= rect[3]) return [];
    refs.add(ref);
    const words = said(el);
    const heading = ['Main', 'Section', 'Card', 'Box', 'Form', 'Sidebar', 'Header', 'Dialog'].includes(role) && el.querySelector('h1,h2,h3,h4,legend');
    const name = heading ? heading.innerText.replace(/\s+/g, ' ').trim() : words;
    const hint = { tag: el.localName, class: String(el.getAttribute('class') ?? '').slice(0, 160) || undefined, component: component(el) };
    return [{ rect, ref, label: name ? role + ' · ' + (name.length > 60 ? name.slice(0, 58).trimEnd() + '…' : name) : role, text: words.slice(0, 400) || undefined, hint }];
  });
  return { frame, elements, title: document.title, height: Math.max(page.height, rootSelector ? 0 : document.documentElement.scrollHeight) };
}

// Few sites draw with WebGL. The capture notices and starts again with it.
const noticeWebgl = `{
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...options) {
    const context = get.call(this, type, ...options);
    if (!context && /webgl/.test(type)) window.wantsWebgl = true;
    return context;
  };
}`;

export async function captureWeb(p, { base, scratch }, webgl = false) {
  const address = p.url ?? p.file;
  if (typeof address !== 'string' || !address.trim()) throw Error('url must name a page or a local HTML file');
  const local = !/^https?:/.test(address);
  const file = local && resolve(base, address);
  if (local && !existsSync(file)) throw Error('no such file: ' + file);
  const url = local ? pathToFileURL(file).href : address;
  const widths = [p.widths ?? [1280, 390]].flat();
  if (!widths.length || widths.length > 4 || !widths.every((w) => Number.isInteger(w) && w >= 240 && w <= 2560))
    throw Error('widths takes up to four pixel widths between 240 and 2560');
  let missing = false;
  const pages = await inBrowser(({ open }) =>
    Promise.all(
      widths.map(async (width, i) => {
        const scale = width < 600 ? 2 : 1;
        const page = await open({ width, height: width < 600 ? 844 : 900, scale, dark: p.theme === 'dark', script: webgl ? undefined : noticeWebgl });
        await page.goto(url);
        await page.evaluate(
          async (wait) => {
            await document.fonts.ready;
            // Reach lazy images, then return to where the reader starts.
            for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 9000); y += innerHeight) {
              scrollTo(0, y);
              await new Promise(requestAnimationFrame);
            }
            scrollTo(0, 0);
            const limit = Date.now() + 10000;
            while (typeof wait === 'string' && !document.querySelector(wait)) {
              if (Date.now() > limit) throw Error('Waited 10 s for ' + wait);
              await new Promise((done) => setTimeout(done, 50));
            }
            await new Promise((done) => setTimeout(done, typeof wait === 'number' ? Math.min(wait, 10000) : 100));
          },
          p.wait ?? 0,
        );
        if (!webgl && (await page.evaluate(() => window.wantsWebgl))) return (missing = true);
        const tall = p.full ? 12000 : TALL;
        const { frame, elements, title, height } = await page.evaluate(findElements, p.selector ?? null, tall, 300);
        if (!elements.length) throw Error('found no visible elements at ' + width + ' px');
        const target = join(scratch, 'web-' + i + '-' + width + '.png');
        writeFileSync(target, await page.screenshot(frame));
        const same = widths.filter((w) => named(w) === named(width)).length > 1;
        const { widths: _, url: __, theme, wait, selector, full, ...rest } = p;
        return {
          ...rest,
          kind: 'image',
          selection: 'elements',
          title: widths.length === 1 ? (p.title ?? (title || address)) : named(width) + (same ? ' ' + width : ''),
          origin: p.origin ?? (local ? file : address),
          file: target,
          shown: Math.round(frame.width),
          capture: {
            url: local ? file : address, width, theme, selector,
            errors: page.errors.length ? page.errors.slice(0, 5) : undefined,
            cut: height > tall ? 'Shows the first ' + tall + ' of ' + Math.round(height) + ' px. Set full to capture more.' : undefined,
          },
          zones: elements,
        };
      }),
    ),
    { webgl, network: true },
  );
  return missing ? captureWeb(p, { base, scratch }, true) : pages;
}
