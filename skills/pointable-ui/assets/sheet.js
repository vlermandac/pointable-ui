// One review inside its <main>. `host` exists only inside an MCP App, where a selection reaches the
// agent with the user's next message. Everywhere else the user copies its ID.
function viewer(main, { revision, sheets, links, comparisons }, host) {
  const $ = (id) => main.querySelector('#' + id);
  const { encode, decode, pixels, cell, col, time } = codec();
  const stage = $('stage'),
    box = $('box'),
    photo = $('photo'),
    data = $('data'),
    media = $('media'),
    linked = $('linked'),
    menu = $('cards'),
    pages = $('pages'),
    bubble = $('bubble'),
    note = $('note'),
    field = $('id'),
    status = $('status'),
    dock = $('dock');
  const clamp = (v, max = 1) => Math.max(0, Math.min(max, v));
  const phone = () => matchMedia('(max-width: 575px)').matches;
  const touch = () => matchMedia('(pointer: coarse)').matches;
  // The chat is only in reach while the sheet is part of a reply.
  const full = () => document.documentElement.dataset.mode === 'fullscreen';
  // While the keyboard is open, the iPhone app puts its message box over the reply. Typing waits for full screen.
  const covered = () => !!host?.reopens && !full();
  let shared = '', // What the agent can already read
    sharing,
    failed = false,
    writing = false,
    selection = null,
    current,
    page,
    drag,
    player,
    anchor,
    stopAt,
    clip, // The video page
    plotToken = null,
    // What the current page adds: evidence and an extra action for a mark, and settings to restore.
    hooks = {};
  const kept = new Map(); // id → { index, mark, note }, in the order the user added them
  const savedPages = new Map();
  const names = sheets.map((p) => p.title);
  const firstVariant = comparisons ? 1 : 0;
  const parameter = sheets[firstVariant].parameter;
  let variant = firstVariant,
    showingDiff = false;

  // `what` is a tag with its classes, such as 'button.nbControl.nbPin'.
  function add(parent, what, text) {
    const [tag, ...names] = what.split('.');
    const el = document.createElement(tag);
    if (names.length) el.className = names.join(' ');
    if (text != null) el.textContent = text;
    parent.append(el);
    return el;
  }
  function set(node, attrs) {
    for (const [key, v] of Object.entries(attrs)) if (v != null) node.setAttribute(key, v);
  }
  function svg(parent, tag, attrs, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    set(node, attrs);
    if (text != null) node.textContent = text;
    parent.append(node);
    return node;
  }
  // An image far down a long page loads when it is reached.
  const savedImage = (parent, { alt, type, image }, label) =>
    Object.assign(add(parent, 'img'), { loading: 'lazy', decoding: 'async', alt: alt || label, src: 'data:' + type + ';base64,' + image });
  function chip(parent, { tag, tone }) {
    if (!tag) return;
    const el = add(parent, 'span.tag', tag);
    if (tone) el.dataset.tone = tone;
    return el;
  }
  const say = (text) => (status.textContent = text ?? '');
  const put = (el, [x, y, u, v]) =>
    Object.assign(el.style, { left: x * 100 + '%', top: y * 100 + '%', width: (u - x) * 100 + '%', height: (v - y) * 100 + '%' });

  // ---- Moving between results ----
  const parameterText = (i) => {
    const { value, unit } = sheets[i].parameter;
    return String(value) + (unit ? ' ' + unit : '');
  };
  const previewLimit = 120;
  let graphemes;
  function preview(text, limit) {
    if (text.length <= limit) return text;
    if (!limit) return '';
    graphemes ??= new Intl.Segmenter();
    const end = graphemes.segment(text).containing(limit).index;
    return text.slice(0, end) + '…';
  }
  function viewLabel(i, limit) {
    const p = sheets[i];
    const role = p.role === 'original' ? 'Original' : p.role === 'revised' ? 'Revised' : '';
    const evidence = p.evidence === 'simulated' ? 'Simulated' : '';
    const title = sheets.length > 1 && !p.role && !p.parameter ? p.title : '';
    const setting = p.parameter && preview(parameterText(i), Math.max(limit, previewLimit));
    return [role, preview(title, limit), evidence, setting].filter(Boolean).join(' · ');
  }
  // A few choices are all visible as tabs. A slider pays off once there is a range to sweep.
  const settings = sheets.length - firstVariant;
  const slider = parameter && typeof parameter.value === 'number' && settings > 3;
  const tabNames = sheets.slice(firstVariant).map((p, i) => (parameter ? parameterText(i + firstVariant) : p.title));
  const useTabs =
    !slider && settings > 1 && (parameter || !comparisons) && settings < 7 && tabNames.join('').length < 80;
  if (useTabs && parameter) add($('tabs'), 'span', parameter.label);
  const tabs = useTabs
    ? tabNames.map((name, i) => {
        const b = add($('tabs'), 'button', name);
        b.onclick = () => switchView(i + firstVariant, showingDiff);
        return b;
      })
    : [];
  function showControls() {
    $('tabs').hidden = !useTabs;
    tabs.forEach((b, i) => b.setAttribute('aria-pressed', i + firstVariant === current));
    menu.closest('nav').hidden = sheets.length === 1 || useTabs || !!comparisons || !!slider;
    $('revisionTabs').hidden = !comparisons;
    if (comparisons)
      for (const id of ['changes', 'original', 'revised'])
        $(id).setAttribute(
          'aria-pressed',
          id === (showingDiff ? 'changes' : current === 0 ? 'original' : 'revised'),
        );
    $('parameter').hidden = !slider || !page.parameter;
    if ($('parameter').hidden) return;
    const input = $('setting');
    input.min = firstVariant;
    input.max = sheets.length - 1;
    input.value = current;
    input.setAttribute('aria-valuetext', parameterText(current));
    $('paramName').textContent = page.parameter.label;
    $('paramValue').textContent = parameterText(current);
    $('minValue').textContent = parameterText(firstVariant);
    $('maxValue').textContent = parameterText(sheets.length - 1);
    $('snapCount').textContent = settings + ' saved settings';
  }
  function switchView(i, diff = false) {
    if (i !== current || diff !== showingDiff) go(i, undefined, diff);
  }
  $('changes').onclick = () => switchView(variant, true);
  $('original').onclick = () => switchView(0);
  $('revised').onclick = () => switchView(variant);
  $('setting').oninput = (e) => switchView(e.target.valueAsNumber, showingDiff);
  const choices = sheets.map((_, i) => {
    const choice = add(pages, 'button', i + 1 + ' · ' + names[i]);
    choice.onclick = () => {
      pages.close();
      if (i !== current) go(i);
    };
    return choice;
  });
  // The modal receives the dismissing tap, even over the image or a control.
  menu.onclick = () => {
    const { left, bottom, width } = menu.getBoundingClientRect(),
      top = bottom + 4;
    Object.assign(pages.style, { left: left + 'px', top: top + 'px', width: width + 'px', maxHeight: 'calc(100vh - ' + (top + 8) + 'px)' });
    // A reply is as tall as the open page. Make room for the list.
    if (host && !full()) main.style.minHeight = Math.min(420, top + 20 + choices.length * 44) + 'px';
    pages.showModal();
    choices[current].focus({ preventScroll: true });
    pages.scrollTop = choices[current].offsetTop - (pages.clientHeight - choices[current].offsetHeight) / 2;
  };
  pages.onclose = () => (main.style.minHeight = '');
  pages.onclick = (e) => {
    if (e.target === pages) pages.close();
  };
  pages.onkeydown = (e) => {
    const index = choices.indexOf(e.target);
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: choices.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    choices[next]?.focus();
  };
  $('prev').onclick = () => go(current - 1);
  $('next').onclick = () => go(current + 1);

  // ---- Selecting ----
  const idOf = (index, mark) => revision + '-' + ((mark.source ?? index) + 1) + mark.code;
  function describe(index, mark, limit = Infinity) {
    const label = viewLabel(mark.source ?? index, limit);
    if (!limit) return label;
    // Keep room for later lines, such as the settings below an explorer result.
    const summary = mark.summary.split('\n').filter(Boolean).map((line) => preview(line, limit)).join(' · ');
    return [label, preview(summary, 3 * limit)].filter(Boolean).join(' · ');
  }
  function select(mark) {
    selection = mark;
    const id = mark ? idOf(current, mark) : '';
    const again = id && id === field.value; // One tap on an image can arrive twice.
    field.value = id;
    if (!again) above = undefined;
    box.hidden = !mark?.rect || !!mark.whole;
    if (mark?.rect) put(box, mark.rect);
    if (drag) return;
    if (!linked.hidden) updateLinked(mark);
    for (const b of targets()) {
      const code = b.dataset.code;
      const on = mark?.spans
        ? mark.spans.some(
            (s) =>
              s.n === Number(b.dataset.n) &&
              !s.output &&
              Number(b.dataset.line) >= s.first &&
              Number(b.dataset.line) <= s.last,
          ) || mark.code === '.' + code
        : mark?.bounds
          ? inside(code, mark.bounds)
          : mark?.plot
            ? mark.plot === code
            : mark?.code === '.' + code;
      b.setAttribute(
        'aria-pressed',
        !!on && (showingDiff ? mark.source === Number(b.dataset.source) : mark.source == null),
      );
    }
    hooks.mark?.(mark);
    clip?.mark(mark);
    listMarks();
    // What to do next is worth its space once.
    if (!mark) say(hint());
    else if (!again) say(guided ? '' : nextStep());
    if (mark) guided = true;
    openBubble();
    share();
  }
  // A mark that is adjusted has another ID, and keeps its note and its place in the list.
  function change(mark) {
    const before = field.value,
      id = idOf(current, mark);
    if (kept.has(before) && id !== before) {
      const entries = [...kept].filter(([k]) => k !== id);
      kept.clear();
      for (const [k, entry] of entries) k === before ? kept.set(id, { ...entry, mark }) : kept.set(k, entry);
    }
    select(mark);
  }
  let guided = false;
  function nextStep() {
    if (!host) return 'Copy the ID and paste it in the chat with your request.';
    if (full()) return 'The agent sees what is marked here. Send a note, or go back and write in the chat.';
    return 'The agent sees what is marked here. Write your request in the chat.';
  }
  const targets = () => (stage.hidden ? data : stage).querySelectorAll('[data-code]');
  function inside(code, [r, c, s, d]) {
    const at = /^[A-Z]+[1-9]\d*$/.test(code) && cell(code);
    return at && at[0] >= r && at[0] <= s && at[1] >= c && at[1] <= d;
  }
  // The next step is written where the user is looking: beside the selection, or under the result.
  function closeBubble() {
    note.blur();
    compact(false);
    bubble.hidden = true;
    writing = false;
    part();
    main.style.minHeight = main.style.paddingBottom = $('kept').style.marginTop = '';
    dock.append(status);
  }
  function openBubble() {
    if (!selection) return closeBubble();
    bubble.hidden = false;
    bubble.append(status);
    const id = field.value;
    $('summary').textContent = selection.summary;
    field.textContent = id;
    note.value = kept.get(id)?.note ?? '';
    const evidence = hooks.detail?.(selection) ?? [];
    $('detail').hidden = !evidence.length;
    $('detail').replaceChildren();
    for (const [label, text, code] of evidence) {
      const row = add($('detail'), 'div');
      if (label) add(row, 'small', label);
      add(row, code ? 'pre' : 'div', text);
    }
    const extra = hooks.extra?.(selection);
    $('more').hidden = !extra;
    if (extra) {
      $('more').textContent = extra.label;
      $('more').onclick = extra.run;
    }
    const { actions } = sheets[selection.source ?? current];
    $('quick').hidden = !actions;
    $('quick').replaceChildren();
    $('quick').classList.toggle('primary', page.kind === 'choices');
    for (const text of actions ?? []) {
      const b = add($('quick'), 'button', text);
      b.setAttribute('aria-pressed', note.value === text);
      b.onclick = () => {
        note.value = text;
        // Picking one option ends the task. Reviewing a list goes on.
        if (page.kind !== 'choices') $('addMark').click();
        else if (host) $('send').click();
        else copyOne();
      };
    }
    $('copy').hidden = field.hidden = !!host && !failed;
    bubbleActions();
    place();
  }
  function bubbleActions() {
    const text = note.value.trim();
    if (!CSS.supports('field-sizing: content')) {
      note.style.height = '';
      if (text) note.style.height = note.scrollHeight + 2 + 'px';
    }
    // In a reply on a phone, the chat field is right there and space is short. Under a clip it has its own place.
    note.hidden = phone() && !full() && !text && !writing && (!clip || (covered() && asleep));
    note.readOnly = covered();
    $('addNote').hidden = !note.hidden || (covered() && asleep);
    // Under a clip there is one button to send, with every note written so far.
    const several = clip ? noted().length : 0;
    $('send').hidden = !host || !(text || several);
    $('send').textContent = several > 1 ? 'Send ' + several : 'Send';
    $('send').setAttribute('aria-label', several > 1 ? 'Send ' + several + ' notes' : 'Send');
    $('copy').textContent = text ? 'Copy' : 'Copy ID';
  }
  // The keyboard takes half of a phone. While a note on a clip is written, only the picture and the note stay,
  // from the top of the page, so the picture is in sight whatever the keyboard measures.
  let noting = false,
    scrolled = 0;
  function compact(on) {
    if (on === noting) return;
    if (on) {
      scrolled = scrollY;
      say('');
    }
    noting = on;
    main.classList.toggle('noting', on);
    if (!on) $('screen').style.removeProperty('--tall');
    place();
    scrollTo(0, on ? 0 : scrolled);
  }
  note.onfocus = () => clip && phone() && touch() && !note.readOnly && compact(true);
  note.onblur = () => compact(false);
  window.visualViewport?.addEventListener('resize', () => noting && scrollTo(0, 0));
  // Its buttons and the picture work without closing the keyboard, which would move them away from the finger.
  main.addEventListener('mousedown', (e) => noting && e.target !== note && e.target.closest('#bubble, #screen') && e.preventDefault());
  note.onclick = () => covered() && writeInFull();
  async function writeInFull() {
    // Full screen is another copy of this page, which reads the mark from the agent's session.
    if (await save()) return enlarge();
    asleep = true;
    bubbleActions();
    place();
    say(nextStep());
  }
  $('addNote').onclick = () => {
    if (covered()) return writeInFull();
    writing = true;
    bubbleActions();
    note.focus({ preventScroll: true });
    place();
  };
  // Lists and documents open a gap under what was tapped, so the next lines stay in sight.
  let parted;
  function part(el, size) {
    if (parted && parted !== el) parted.style.marginBottom = '';
    parted = el;
    if (el) el.style.marginBottom = size + 'px';
  }
  // Stay beside the tap. The sheet has its full height in a reply, so a fixed bar could be off screen.
  const FIELD = 130; // T3's page writes messages over the last part of the chat.
  let tapY = null,
    taps = 0,
    seen, // The part of the sheet on the screen, which only the browser knows inside a frame
    above; // Decided once per selection, so the bubble does not jump while a note grows
  function place() {
    if (bubble.hidden || main.classList.contains('folded')) return;
    // Under a clip the note has its own place, so nothing covers the strip.
    if (clip) {
      bubble.style.left = bubble.style.top = bubble.style.width = '';
      // What an iPhone leaves between its title bar and its keyboard, less the note.
      if (noting) $('screen').style.setProperty('--tall', Math.max(120, screen.height * 0.39 - bubble.offsetHeight - 14) + 'px');
      return;
    }
    main.style.minHeight = $('kept').style.marginTop = '';
    const frame = main.getBoundingClientRect();
    const anchors = main.querySelectorAll('[data-anchor]');
    const marked = (
      selection.rect
        ? [selection.whole ? stage : box]
        : selection.a != null
          ? [$('mark')]
          : anchors.length
            ? [...anchors]
            : [...main.querySelectorAll('[data-code][aria-pressed="true"], [data-id][aria-pressed="true"]')]
    ).filter((el) => el.getBoundingClientRect().width);
    // Lists and documents answer below the line, like a comment. A figure keeps a small bubble.
    const line = marked.at(-1)?.closest('.item, .nbLine, .nbRendered, .nbOutput, .changeGroup button, .measurements, #linked > button');
    const opens = !(phone() && full()) && !!line && !above;
    // The gap of an earlier mark closes before anything is measured.
    if (!opens || parted !== line) part();
    const boxes = (marked.length ? marked : [stage.hidden ? data : stage]).map((el) => el.getBoundingClientRect());
    const left = Math.min(...boxes.map((r) => r.left)),
      right = Math.max(...boxes.map((r) => r.right)),
      top = Math.min(...boxes.map((r) => r.top)),
      bottom = Math.max(...(opens ? [line.getBoundingClientRect()] : boxes).map((r) => r.bottom));
    bubble.style.width = opens ? 'min(480px, 100%)' : '';
    const { offsetWidth: w, offsetHeight: h } = bubble;
    if (phone() && full()) {
      bubble.style.left = bubble.style.top = bubble.style.width = '';
      // The styles fix it to the bottom of the screen. What was tapped stays above it.
      main.style.paddingBottom = h + 'px';
      const over = Math.min(bottom + 12 - (innerHeight - h), top - 12 - head());
      if (over > 0) scrollBy({ top: over, behavior: 'smooth' });
      return;
    }
    const reach = full() ? innerHeight : Math.min(host?.limit() ?? 620, 620);
    const tall = bottom - top > 260 && tapY > top && tapY < bottom;
    // A figure stays readable while one of its parts is selected, unless the bubble would end up far away.
    let under = hooks.under && hooks.under.getBoundingClientRect().bottom + 6;
    if (under - top + h > reach) under = null;
    let y = (under ?? (tall && !opens ? tapY + 16 : bottom + 8)) - frame.top;
    const high = (tall ? tapY - 16 : top - 8) - h - frame.top;
    if (seen && above === undefined) {
      const hidden = seen.top - frame.top;
      above = y + h > seen.bottom - frame.top - FIELD && high >= (hidden && hidden + 50);
      if (above && opens) return place();
    }
    if (opens) part(line, h + 16);
    const room = Math.max(frame.height, phone() ? reach : 0);
    if (above || (y + h > room && !tall && !under && !opens && high >= 0)) y = high;
    bubble.style.left = opens ? 0 : clamp((left + right) / 2 - frame.left - w / 2, frame.width - w) + 'px';
    bubble.style.top = y + 'px';
    if (y + h > frame.height) main.style.minHeight = y + h + 6 + 'px';
    // The list of marks moves down instead of ending up behind the bubble.
    const list = $('kept').getBoundingClientRect();
    if (list.height && y + h > list.top - frame.top) $('kept').style.marginTop = y + h - (list.top - frame.top) + 20 + 'px';
    const hidden = bubble.getBoundingClientRect().bottom + 8 - innerHeight;
    if (hidden > 0) scrollBy({ top: hidden, behavior: 'smooth' });
  }
  // A notebook scrolls inside its own box in a desktop reply. Everywhere else the page does.
  const scroller = () =>
    data.scrollHeight > data.clientHeight + 1 && getComputedStyle(data).maxHeight !== 'none' ? data : document.scrollingElement;
  // Full screen keeps the page switcher at the top.
  const bar = () => parseFloat(document.documentElement.style.getPropertyValue('--bar')) || 0;
  const head = () => bar() + (full() ? Math.max(...['nav', '#tabs', '#revisionTabs'].map((s) => main.querySelector(s).offsetHeight)) : 0);
  function bring(el, gap) {
    const box = scroller();
    gap += head();
    box.scrollTop += el.getBoundingClientRect().top - (box === data ? data.getBoundingClientRect().top : 0) - gap;
  }
  data.addEventListener('scroll', place, { passive: true });
  addEventListener('resize', () => {
    refit?.();
    place();
  });
  const looking = new IntersectionObserver(([{ intersectionRect }]) => {
    looking.disconnect();
    seen = intersectionRect;
    place();
  });
  document.addEventListener(
    'pointerdown',
    (e) => {
      tapY = e.clientY;
      taps++;
      $('expand').ariaBusy = false;
      seen = null;
      // Only a reply in T3's page needs it. The phone app keeps its field apart.
      if (host && !host.reopens && !full()) looking.observe(main);
    },
    true,
  );

  // ---- Notes and several marks ----
  const noted = () => [...kept].filter(([, m]) => m.note.trim());
  function keep(text) {
    const id = field.value;
    if (!id) return;
    kept.set(id, { index: current, mark: selection, note: text });
  }
  note.oninput = () => {
    if (note.value.trim()) keep(note.value);
    else kept.delete(field.value);
    bubbleActions();
    if (noting) say(''); // Such as a message that was not sent
    listMarks();
    place();
    share();
  };
  $('addMark').onclick = () => {
    keep(note.value);
    select(null);
    say('Marked. Tap the next one.');
  };
  function discard() {
    kept.delete(field.value);
    select(null);
  }
  $('clear').onclick = discard;
  function listMarks() {
    // One mark is already in its bubble. The list starts with the second.
    const alone = !kept.size || (kept.size === 1 && kept.has(field.value));
    clip?.list();
    $('kept').hidden = alone;
    $('list').replaceChildren();
    for (const el of main.querySelectorAll('[data-pin]')) el.removeAttribute('data-pin');
    for (const el of stage.querySelectorAll('.pinned')) el.remove();
    if (alone) return;
    [...kept].forEach(([id, { index, mark, note: text }], i) => {
      const row = add($('list'), 'li'),
        open = add(row, 'button'),
        remove = add(row, 'button', '×');
      open.value = id;
      add(open, 'b', i + 1);
      add(open, 'span', describe(index, mark));
      if (clip) {
        open.setAttribute('aria-label', i + 1 + ' · ' + describe(index, mark) + (text ? ' · ' + text : ''));
        open.setAttribute('aria-pressed', id === field.value);
      }
      if (text) add(open, 'q', text);
      open.onclick = () => (clip && index === current ? clip.pick(mark) : go(index, mark, !!mark.diff));
      remove.setAttribute('aria-label', 'Remove mark ' + (i + 1));
      remove.onclick = () => {
        kept.delete(id);
        if (field.value === id) select(null);
        listMarks();
        share();
      };
      if (clip || index !== current || !!mark.diff !== showingDiff) return;
      if (!mark.rect) {
        const target = [...targets()].find((b) => '.' + b.dataset.code === mark.code || mark.code.startsWith('.' + b.dataset.code + '-'));
        if (target && !(target instanceof SVGElement)) target.dataset.pin = i + 1;
      } else if (mark.plot == plotToken) {
        const pin = add(stage, 'div.pinned');
        pin.dataset.pin = i + 1;
        put(pin, mark.rect);
      }
    });
    $('tally').textContent = kept.size + ' marked';
    $('copyList').hidden = !!host;
    $('copyList').textContent = kept.size > 1 ? 'Copy all ' + kept.size : 'Copy';
    const notes = noted().length;
    $('sendList').hidden = !host || !notes;
    $('sendList').textContent = notes > 1 ? 'Send ' + notes + ' notes' : 'Send note';
    fold();
  }
  $('tally').onclick = () => {
    const open = $('kept').classList.toggle('open');
    $('tally').setAttribute('aria-expanded', open);
  };

  // ---- Reaching the agent ----
  const state = () => ({ index: current, diff: showingDiff, mark: selection, kept: [...kept] });
  const everything = () => {
    const all = new Map(kept);
    if (selection && !all.has(field.value)) all.set(field.value, { index: current, mark: selection, note: '' });
    return all;
  };
  let leaving = []; // IDs on their way in a message
  const contextLimit = 12000;
  const overflow = 'These marks exceed the chat context limit. Remove some marks or use Send to share your notes in full.';
  function context() {
    if (status.textContent === overflow) say('');
    const entries = [...everything()].filter(([id]) => !leaving.includes(id));
    if (!entries.length) return '';
    const titles = names.slice(0, 3).map((name) => preview(name, previewLimit)).join(', ');
    const intro = 'The user marked this in the sheet “' + titles + '”:';
    const help = 'inspect (marks) returns the source, values or image crop behind an ID.';
    // Shrink generated text first. Even without a preview, keep the version and setting if they fit.
    for (const limit of [previewLimit, 32, 0]) {
      const lines = entries.map(([id, { index, mark, note: text }]) => {
        const label = describe(index, mark, limit);
        return '- ' + id + (label ? ' · ' + label : '') + (text ? '\n  Note: ' + text : '');
      }).join('\n');
      if (lines.length > contextLimit) continue;
      const message = [intro, lines, help].join('\n');
      return message.length <= contextLimit ? message : lines;
    }
    const notes = entries.map(([id, { note }]) => id + (note ? '\n' + note : '')).join('\n');
    if (notes.length <= contextLimit) return notes;
    say(overflow);
    let warning = 'Sheet context limit exceeded. Total marks: ' + entries.length + '.';
    if (entries.some(([, entry]) => entry.note)) warning += ' Notes omitted. Ask the user to send them.';
    for (const [id] of entries) {
      if (warning.length + 1 + id.length > contextLimit) break;
      warning += ' ' + id;
    }
    return warning;
  }
  function share() {
    if (!host) return;
    clearTimeout(sharing);
    sharing = setTimeout(flush, 250);
  }
  // The marks from before this page was reloaded. The agent may be asleep, so this is tried again
  // before saving: what was not read yet must not be written over.
  let restoring,
    asleep = false;
  const restore = () =>
    (restoring ??= host.load().then(
      (state) => {
        if (!state) return true;
        const used = touched || selection || kept.size,
          newer = [...kept];
        kept.clear();
        for (const [id, entry] of [...state.kept, ...newer]) kept.set(id, entry);
        if (used) {
          listMarks();
          share();
        } else {
          go(state.index, state.mark ?? undefined, state.diff);
          // Already with the agent. Only a later change is news.
          clearTimeout(sharing);
          shared = context();
        }
        return true;
      },
      () => (restoring = null, false),
    ));
  const save = async () => (await restore()) && host.save(state());
  async function tell() {
    const text = context();
    if (text === shared) return;
    shared = text;
    try {
      await host.share(text);
      failed = false;
    } catch {
      shared = null;
      failed = true;
      if (selection) openBubble();
      say('Could not share this. Copy the ID and paste it in the chat.');
    }
  }
  // Also called when the page is about to close. The phone app reopens it to change its size.
  async function flush() {
    if (!sharing) return;
    clearTimeout(sharing);
    sharing = null;
    const [, saved] = await Promise.all([tell(), save()]);
    asleep = !saved;
    fold();
    if (covered() && selection) {
      bubbleActions();
      place();
    }
  }
  async function send(entries) {
    const text = entries
      .map(([id, { index, mark, note: text }]) => '> ' + describe(index, mark, previewLimit) + ' (' + id + ')\n\n' + text)
      .join('\n\n');
    // The message carries these notes. Shared as well, the agent would read each one twice.
    leaving = entries.map(([id]) => id);
    await tell();
    try {
      await host.send(text);
    } catch {
      leaving = [];
      share();
      return say('Not sent. Your notes are still here.');
    }
    for (const id of leaving) kept.delete(id);
    leaving = [];
    select(null);
    say('Sent.');
    // The answer appears in the chat.
    if (!full()) return;
    await flush();
    host.close();
  }
  $('send').onclick = () => send(clip ? noted() : [[field.value, { index: current, mark: selection, note: note.value }]]);
  $('sendList').onclick = () => send(noted());
  // Some embedded viewers expose no Clipboard API. Selected text can still be copied there.
  function copySelected(text) {
    const area = document.createElement('textarea'),
      before = document.activeElement;
    area.value = text;
    area.readOnly = true; // A phone would open its keyboard.
    area.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(area);
    area.select();
    area.setSelectionRange(0, text.length);
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
      before?.focus({ preventScroll: true });
    }
  }
  async function copy(entries) {
    const text = entries.map(([id, m]) => id + (m.note ? ' ' + m.note.trim() : '')).join('\n');
    if (!text) return;
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      copied = copySelected(text);
    }
    say(copied ? 'Copied. Paste it in the chat.' : 'Could not copy. Check clipboard access.');
  }
  const copyOne = () => copy([[field.value, { note: note.value }]]);
  field.onclick = $('copy').onclick = copyOne;
  $('copyList').onclick = () => copy([...kept]);
  $('expand').hidden = !host?.expand;
  let warned = false;
  $('expand').onclick = async () => {
    // The phone app opens another copy of this page. Marks reach it through the agent, if it is awake.
    if (host.reopens && everything().size && !warned && !(await save())) {
      warned = true;
      return say('Full screen starts without these marks. Tap again to open it.');
    }
    await enlarge();
  };
  async function enlarge() {
    // T3 refuses for five seconds after a touch elsewhere on its page, such as the scroll that led here.
    // This tap stays valid for as long, so asking again is enough. Another tap calls it off.
    const tap = taps,
      end = Date.now() + 5200;
    $('expand').ariaBusy = true;
    let opened;
    while (!(opened = (await host.expand()) === 'fullscreen') && tap === taps && Date.now() < end)
      await new Promise((ok) => setTimeout(ok, 250));
    if (tap !== taps) return;
    $('expand').ariaBusy = false;
    if (!opened) say('Tap full screen once more.');
    else if (!selection) say(hint());
  }

  // ---- Fitting a reply on a phone ----
  // A long sheet would trap the thumb that scrolls the chat. It shows its beginning and opens whole.
  // Once the reader is using it, nothing covers it anymore.
  let touched = false;
  // Changing the page is not reading it yet: the reply keeps its size.
  const switches = '#open, nav, #tabs, #revisionTabs, #parameter, #pages';
  document.addEventListener('pointerdown', (e) => (touched ||= main.contains(e.target) && !e.target.closest(switches)), true);
  function fold() {
    const limit = host?.limit() ?? Infinity;
    const long = phone() && !touched && dock.offsetTop > limit * 1.25;
    main.style.setProperty('--fold', Math.min(limit, 560) + 'px');
    main.classList.toggle('folded', long);
    $('open').hidden = !long;
    // The phone app opens another copy of this page. Only the agent can tell it which page was open.
    const restarts = host?.reopens && asleep && current !== start;
    $('open').firstChild.textContent =
      (host?.expand ? 'Open full screen' : 'See all') + (kept.size ? ' · ' + kept.size + ' marked' : '') + (restarts ? ', from the start' : '');
  }
  if (host) {
    new ResizeObserver(fold).observe(main);
    // Something to scroll to, in the little window a reply gets.
    const edge = () => main.classList.toggle('below', !full() && scrollY + innerHeight < document.documentElement.scrollHeight - 12);
    addEventListener('scroll', edge, { passive: true });
    addEventListener('resize', edge);
    new ResizeObserver(edge).observe(document.documentElement);
  }
  $('open').onclick = async () => {
    if (host.expand && (await host.expand()) === 'fullscreen') return;
    touched = true;
    fold();
    place();
  };

  // Only a tap that starts and ends on the background clears the selection.
  const outside = (el) =>
    el &&
    !pages.open &&
    !el.closest('#stage, #data, #media, #nbBar, #linked, #dock, #parameter, #bubble, button, input, select, dialog');
  let outsideTap;
  document.addEventListener('pointerdown', (e) => {
    outsideTap = main.isConnected && selection && e.isPrimary && e.button === 0 && outside(e.target) ? e : null;
  });
  document.addEventListener('pointercancel', () => (outsideTap = null));
  document.addEventListener('pointerup', (e) => {
    const start = outsideTap;
    outsideTap = null;
    if (start?.pointerId !== e.pointerId) return;
    if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 8) return;
    if (outside(document.elementFromPoint(e.clientX, e.clientY))) select(null);
  });
  main.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !selection || pages.open) return;
    drag = null;
    select(null);
  });

  // ---- Images, crops and web components ----
  const cropKeys = stage.getAttribute('aria-label');
  function mountTargets() {
    stage.querySelectorAll('.target').forEach((b) => b.remove());
    const elements = page.selection === 'elements';
    stage.classList.toggle('elements', elements);
    stage.tabIndex = elements ? -1 : 0;
    stage.setAttribute('aria-label', elements ? page.title : cropKeys);
    if (!page.zones) return;
    // Keep keyboard order from the source. Smaller nested controls win pointer hits.
    const size = ([x, y, u, v]) => (u - x) * (v - y);
    const areas = page.zones.map(size).sort((a, b) => b - a);
    page.zones.forEach((zone, i) => {
      const b = add(stage, 'button.target');
      b.dataset.code = i + 1;
      b.setAttribute('aria-label', zoneLabel(i));
      put(b, zone);
      b.style.zIndex = areas.indexOf(size(zone)) + 1;
      b.onclick = () => selectZone(i);
    });
  }
  const zoneLabel = (i) => page.labels?.[i] || 'Area ' + (i + 1);
  const selectZone = (i) => select({ code: '.' + (i + 1), summary: zoneLabel(i) });
  function show(rect) {
    const zone = plotToken ? -1 : page.zones.indexOf(rect);
    if (zone >= 0) {
      if (!drag) return selectZone(zone);
      return select({ rect, code: '.' + (zone + 1), summary: zoneLabel(zone) });
    }
    const code = encode(rect);
    rect = decode(code);
    const [x, y, u, v] = pixels(rect, page.width ?? photo.naturalWidth, page.height ?? photo.naturalHeight);
    const summary = 'Area · ' + (u - x) + ' × ' + (v - y) + ' px';
    select(plotToken ? { plot: plotToken, rect, code: '.' + plotToken + '-' + code, summary } : { rect, code: '-' + code, summary });
  }
  function point(e) {
    const r = stage.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
  }
  function area(e) {
    const [x, y] = drag.start,
      [u, v] = point(e);
    const r = stage.getBoundingClientRect();
    const tap = Math.hypot((x - u) * r.width, (y - v) * r.height) < 6;
    if (tap && !plotToken) {
      const size = ([a, b, c, d]) => (c - a) * (d - b);
      const hit = page.zones
        ?.filter(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d)
        .sort((a, b) => size(a) - size(b))[0];
      if (hit) return hit;
    }
    // A plain tap marks a comfortable square around the point.
    const w = tap ? Math.min(1, 90 / r.width) : Math.max(0.015, Math.abs(x - u)),
      h = tap ? Math.min(1, 90 / r.height) : Math.max(0.009, Math.abs(y - v));
    const a = clamp((x + u - w) / 2, 1 - w),
      b = clamp((y + v - h) / 2, 1 - h);
    return [a, b, a + w, b + h];
  }
  // On a touch screen a swipe scrolls, so a crop starts by holding still. A plot was opened
  // to be cropped: there every drag does, except a vertical one in a reply, which scrolls the chat.
  const holds = (e) => e.pointerType === 'touch' && !plotToken;
  stage.addEventListener(
    'touchmove',
    (e) => {
      if (drag?.owned && e.touches.length === 1 && e.cancelable) e.preventDefault();
    },
    { passive: false },
  );
  stage.oncontextmenu = (e) => drag && e.preventDefault();
  stage.onpointerdown = (e) => {
    if (page.selection === 'elements' || e.button !== 0) return;
    // A second finger zooms.
    if (drag && !e.isPrimary) drag.swiped = !drag.crops;
    if (drag || !e.isPrimary) return;
    stage.setPointerCapture(e.pointerId);
    const crops = !holds(e);
    const mine = (drag = { pointer: e.pointerId, start: point(e), x: e.clientX, y: e.clientY, before: selection, crops, owned: crops && !(host && !full()) });
    if (!crops)
      setTimeout(() => {
        if (drag !== mine || mine.swiped) return;
        mine.crops = mine.owned = mine.moved = true;
        closeBubble();
        show(area(e));
      }, 400);
  };
  stage.onpointermove = (e) => {
    if (e.pointerId !== drag?.pointer) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    if (!drag.crops) return void (drag.swiped = true);
    drag.moved = true;
    closeBubble();
    show(area(e));
  };
  stage.onpointerup = (e) => {
    if (e.pointerId !== drag?.pointer) return;
    const rect = area(e),
      { swiped } = drag;
    drag = null;
    if (!swiped) show(rect);
  };
  stage.onlostpointercapture = stage.onpointercancel = (e) => {
    if (e.pointerId !== drag?.pointer) return;
    const { before, moved } = drag;
    drag = null;
    if (moved) select(before);
  };
  stage.onkeydown = (e) => {
    if (page.selection === 'elements' || e.target !== stage) return;
    if (e.key === 'Enter' && selection) {
      e.preventDefault();
      if (host) note.focus();
      else copyOne();
      return;
    }
    if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    let [x, y, u, v] = selection?.rect || [0.33, 0.47, 0.67, 0.53];
    const dx = (e.key === 'ArrowRight') * 0.01 - (e.key === 'ArrowLeft') * 0.01,
      dy = (e.key === 'ArrowDown') * 0.006 - (e.key === 'ArrowUp') * 0.006;
    if (e.shiftKey) {
      u = Math.max(x + 0.015, clamp(u + dx));
      v = Math.max(y + 0.009, clamp(v + dy));
    } else {
      const w = u - x,
        h = v - y;
      x = clamp(x + dx, 1 - w);
      y = clamp(y + dy, 1 - h);
      u = x + w;
      v = y + h;
    }
    show([x, y, u, v]);
  };
  photo.onload = place;
  // A reply shows a picture whole. Full screen on a phone fills the width, and a tall page scrolls.
  let refit;
  function fit(width, height, tall, most = width) {
    const wide = phone() && (full() || !host);
    const limit = wide ? Infinity : full() ? Math.max(tall, innerHeight - bar() - 150) : tall;
    const size = Math.min(most, (width / height) * limit);
    stage.style.maxWidth = size < Infinity ? size + 'px' : '';
    refit = () => fit(width, height, tall, most);
  }

  // Saved notebook plots open in the same cropping stage.
  let plotTop = 0;
  function openPlot(token) {
    const target = data.querySelector('.nbImage[data-code="' + token + '"]'),
      src = target.querySelector('img');
    plotTop = scroller().scrollTop;
    plotToken = token;
    $('plotName').textContent = 'Cell ' + target.dataset.n + ' · ' + target.querySelector('small').textContent;
    $('plotTools').hidden = stage.hidden = false;
    $('nbBar').hidden = $('nbTools').hidden = data.hidden = true;
    photo.alt = src.alt;
    photo.hidden = false;
    photo.src = src.src;
    photo.decode().then(() => fit(photo.naturalWidth, photo.naturalHeight, phone() ? 420 : 610), () => {}).then(place);
    say(hint());
    stage.focus({ preventScroll: true });
    document.scrollingElement.scrollTop = 0;
  }
  function leavePlot() {
    if (!plotToken) return;
    drag = null;
    plotToken = null;
    $('plotTools').hidden = stage.hidden = photo.hidden = true;
    $('nbBar').hidden = $('nbTools').hidden = data.hidden = false;
    if (page.document) $('nbBar').hidden = $('nbTools').hidden = true;
    scroller().scrollTop = plotTop;
  }
  $('exitPlot').onclick = () => {
    const token = plotToken;
    leavePlot();
    select(null);
    data.querySelector('.nbImage[data-code="' + token + '"]')?.focus({ preventScroll: true });
  };

  // ---- Tables, steps, lists and options ----
  const plain = (v) => (v && typeof v === 'object' ? v.text : (v ?? '—'));
  // Whole numbers stay exact. Others keep six digits, or two decimals when that says more.
  const rounded = (v) =>
    Number.isInteger(v) ? v : Number(v.toPrecision(Math.max(6, String(Math.trunc(Math.abs(v))).length + 2)));
  const grouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 20, useGrouping: 'min2' });
  function amount(v, unit = '') {
    const n = rounded(Math.abs(v)),
      sign = v < 0 ? '−' : '',
      size = n && n < 1e-6 ? String(n) : grouped.format(n);
    if (/^[$€£¥]$/.test(unit)) return sign + unit + size;
    return sign + size + (/^[%°×]/.test(unit) || !unit ? unit : ' ' + unit);
  }
  function table(parent = data) {
    const [y, x] = cell(page.start);
    const most = Math.max(20, Math.floor(6000 / page.columns.length));
    const cut = page.rows.length > most ? 'Rows ' + y + '–' + (y + most - 1) + ' of ' + (y + page.rows.length - 1) + '.' : page.cut;
    if (cut) add(parent, 'p.cut', cut);
    const wrap = add(parent, 'div.tableWrap');
    wrap.addEventListener('scroll', place, { passive: true });
    const t = add(wrap, 'table.table'),
      head = add(t, 'tr');
    if (page.grid) add(head, 'th', '');
    const numeric = page.columns.map((_, j) => page.rows.every((r) => r[j] == null || typeof r[j] === 'number'));
    page.columns.forEach((name, j) => {
      const th = add(head, 'th', (page.grid ? col(x + j) + ' · ' : '') + name);
      th.classList.toggle('number', numeric[j]);
      th.classList.toggle('key', !j);
    });
    let extending;
    function mark(r, c, s, d) {
      const single = r === s && c === d;
      const code = col(c) + r + (single ? '' : '-' + col(d) + s);
      const value = page.rows[r - y][c - x];
      const row = page.rows[r - y][0];
      select({
        code: '.' + code,
        bounds: [r, c, s, d],
        summary: single
          ? page.columns[c - x] + '\n' + (c > x ? plain(row) + ' · ' : '') + plain(value)
          : code.replace('-', ':') + '\n' + (s - r + 1) + ' rows × ' + (d - c + 1) + ' columns',
      });
    }
    page.rows.slice(0, most).forEach((row, i) => {
      const tr = add(t, 'tr');
      if (page.grid) add(tr, 'th', i + y);
      row.forEach((v, j) => {
        const b = add(add(tr, 'td'), 'button');
        if (v && typeof v === 'object') chip(b, { tag: v.text, tone: v.tone });
        // Separators would turn the date 20240115 of a file into something else.
        else b.textContent = typeof v !== 'number' ? plain(v) : page.grid ? rounded(v) : amount(v);
        b.className = numeric[j] ? 'number' : '';
        b.dataset.code = col(x + j) + (i + y);
        b.setAttribute('aria-label', page.columns[j] + ' · ' + plain(v));
        b.onclick = (e) => {
          const from = extending ?? (e.shiftKey && selection?.bounds) ?? [y + i, x + j];
          extending = null;
          const [a, h] = from || [y + i, x + j];
          mark(Math.min(a, y + i), Math.min(h, x + j), Math.max(a, y + i), Math.max(h, x + j));
        };
      });
    });
    return (m) =>
      m.bounds && {
        label: 'Extend',
        run: () => {
          extending = m.bounds;
          closeBubble();
          say('Tap the opposite corner of the range.');
        },
      };
  }
  function evidence({ command, output }) {
    return [
      command && ['Command', command, true],
      output && [page.evidence === 'simulated' ? 'Simulated output' : 'Output', output, true],
    ].filter(Boolean);
  }
  function items() {
    const chart = page.kind === 'chart',
      flow = page.kind === 'flow';
    const values = page.items.map((x) => x.value);
    const min = chart ? Math.min(0, ...values) : 0;
    const span = chart ? Math.max(0, ...values) - min : 0;
    page.items.forEach((item, i) => {
      if (item.group && item.group !== page.items[i - 1]?.group) add(data, 'h2', item.group);
      if (flow && i) add(data, 'span.step', '↓' + (item.via ? ' ' + item.via : ''));
      const b = add(data, 'button.item');
      b.dataset.code = String(i + 1);
      const value = chart ? amount(item.value, page.unit) : '';
      const line = add(b, 'span.line');
      add(line, 'span', (flow ? i + 1 + ' · ' : '') + item.label);
      if (chart) add(line, 'strong.value', value);
      chip(line, item);
      if (chart) {
        const bar = add(b, 'span.bar');
        const fill = add(bar, 'i');
        fill.style.width = (Math.abs(item.value) / (span || 1)) * 100 + '%';
        fill.style.marginLeft = ((Math.min(0, item.value) - min) / (span || 1)) * 100 + '%';
      }
      if (item.detail) add(b, 'small', item.detail);
      if (item.command) add(b, 'code', item.command);
      b.onclick = () => select({ code: '.' + (i + 1), summary: item.label + (value ? '\n' + value : '') });
    });
    // The command is already on the item. Its output opens beside the selection.
    return {
      detail: (mark) => (mark.source == null ? evidence({ output: page.items[Number(mark.code.slice(1)) - 1].output }) : []),
    };
  }
  function options() {
    const grid = add(data, 'div.options');
    page.options.forEach((option, i) => {
      const b = add(grid, 'button.option');
      b.dataset.code = String(i + 1);
      const img = add(b, 'img');
      img.src = option.src;
      img.alt = '';
      img.onload = place;
      const line = add(b, 'span.line');
      add(line, 'strong', option.label);
      chip(line, option);
      if (option.detail) add(b, 'small', option.detail);
      b.onclick = () => select({ code: '.' + (i + 1), summary: option.label });
    });
    return {
      extra(mark) {
        const card = grid.children[Number(mark.code.slice(1)) - 1];
        const large = card.classList.contains('large');
        return {
          label: large ? 'Smaller' : 'Enlarge',
          run() {
            for (const other of grid.children) other.classList.toggle('large', other === card && !large);
            openBubble();
          },
        };
      },
    };
  }

  // Keep the chart mounted. A detail mark belongs to its original page.
  function updateLinked(mark) {
    const row = mark?.row ?? (mark ? Number(mark.code.slice(1)) - 1 : Number(linked.dataset.row || 0));
    for (const b of data.querySelectorAll('[data-code]'))
      b.classList.toggle('related', Number(b.dataset.code) === row + 1);
    if (linked.dataset.row !== String(row)) {
      linked.dataset.row = row;
      linked.replaceChildren();
      const label = page.items[row].label;
      add(linked, 'h3', label);
      links.forEach((mapping, i) => {
        const source = i + 1,
          view = sheets[source],
          n = mapping[row];
        add(linked, 'p', view.title);
        function control(parent, code, summary) {
          const b = add(parent, 'button');
          b.dataset.id = source + code;
          b.onclick = () => select({ source, row, code, summary: label + '\n' + summary });
          return b;
        }
        if (view.kind === 'table') {
          const [y, x] = cell(view.start);
          const group = add(linked, 'div.measurements');
          view.rows[n].forEach((value, j) => {
            const title = view.columns[j],
              text = plain(value);
            const b = control(group, '.' + col(x + j) + (y + n), title + ' · ' + text);
            add(b, 'small', title);
            add(b, 'strong', text);
          });
          return;
        }
        const item = view.items[n];
        const title = (view.kind === 'flow' ? n + 1 + ' · ' : '') + item.label;
        const value = view.kind === 'chart' ? ' · ' + item.value + (view.unit ? ' ' + view.unit : '') : '';
        const b = control(linked, '.' + (n + 1), title + value);
        add(b, 'strong', title + value);
        if (item.detail) add(b, 'small', item.detail);
      });
    }
    for (const b of linked.querySelectorAll('button'))
      b.setAttribute('aria-pressed', mark?.source != null && b.dataset.id === mark.source + mark.code);
  }

  // ---- Notebook versions ----
  function renderChanges() {
    const groups = comparisons[current - 1];
    add(
      data,
      'p',
      groups.length ? '− Original  ·  + Revised  ·  Saved outputs' : 'No differences in visible cells and outputs.',
    ).id = 'changesNote';
    for (const group of groups) {
      const cells = [sheets[0].cells[group.a], page.cells[group.b]];
      const [before, after] = cells;
      const section = add(data, 'section.changeGroup');
      const heading = !before
        ? 'Cell ' + after.n + ' added'
        : !after
          ? 'Cell ' + before.n + ' removed'
          : 'Cell ' + before.n + (before.n === after.n ? '' : ' → ' + after.n);
      add(
        section,
        'h3',
        [heading, group.moved && 'Moved', group.type && 'Type changed'].filter(Boolean).join(' · '),
      );
      function button(side, suffix, label, same = false) {
        const source = side ? current : 0;
        const c = cells[side],
          code = 'C' + c.n + suffix;
        const b = add(section, 'button');
        b.dataset.code = code;
        b.dataset.source = source;
        b.dataset.side = side;
        const summary = 'Cell ' + c.n + ' · ' + label;
        if (same) b.className = 'sameResult';
        add(b, 'small', (same ? '= Revised · ' : side ? '+ ' : '− ') + summary);
        b.setAttribute('aria-description', side ? 'Revised' : 'Original');
        b.onclick = () => select({ source, code: '.' + code, summary, diff: true });
        return b;
      }
      if (group.moved || group.type)
        cells.forEach((c, side) => {
          const b = button(side, '', { code: 'Code', markdown: 'Markdown', raw: 'Raw' }[c.type]);
          add(b, 'code', c.lines[0] || 'Empty cell');
        });
      for (const [side, i] of group.lines) {
        const b = button(side, 'L' + (i + 1), 'Line ' + (i + 1));
        b.className = 'diffLine';
        b.firstChild.textContent = (side ? '+ ' : '− ') + (i + 1);
        b.setAttribute('aria-description', (side ? 'Revised' : 'Original') + ' · Line ' + (i + 1));
        add(b, 'code', cells[side].lines[i] || ' ');
      }
      for (const [side, tag, i, same] of group.results) {
        const o = (tag === 'O' ? cells[side].outputs : cells[side].images)[i];
        const label = (tag === 'O' ? 'Output ' : 'Image ') + (i + 1);
        const b = button(side, tag + (i + 1), label, same);
        if (o.image) savedImage(b, o, label);
        else add(b, 'code', o.type === 'table' ? [...o.headers, ...o.rows].map((row) => row.join('  ·  ')).join('\n') : o.text.trimEnd());
      }
    }
  }

  // ---- Notebooks and documents ----
  function notebook() {
    const range = $('nbRange');
    const line = (n) => n + (page.first ?? 1) - 1;
    $('nbName').textContent =
      sheets.length === 1 ? page.title : 'Cells ' + page.cells[0].n + '–' + page.cells.at(-1).n;
    function toggle(on) {
      if (on)
        for (const button of data.querySelectorAll('.nbSwitch'))
          if (button.textContent === 'Source') button.click();
      anchor = null;
      range.setAttribute('aria-pressed', on);
      range.textContent = on ? 'Cancel range' : 'Mark range';
      select(null);
      say(on ? 'Select the first line or cell heading.' : hint());
    }
    range.setAttribute('aria-pressed', false);
    range.textContent = 'Mark range';
    range.onclick = () => toggle(range.getAttribute('aria-pressed') !== 'true');
    let extending;
    function target(parent, c, first = 0, output = 0, suffix = '', label = '', last = first) {
      const b = add(parent, 'button');
      const code = 'C' + c.n + (suffix || (first ? 'L' + first : output ? 'O' + output : ''));
      b.dataset.code = code;
      b.dataset.n = c.n;
      b.dataset.line = first;
      b.onclick = () => {
        let token = last > first ? code + '-C' + c.n + 'L' + last : code;
        if (range.getAttribute('aria-pressed') === 'true') {
          if (output || suffix) return say('Cancel the range to select one output.');
          if (!anchor) {
            anchor = { n: c.n, line: first, code };
            b.setAttribute('aria-pressed', true);
            range.textContent = 'From ' + code + ' · Cancel';
            return say('Select the end of the range.');
          }
          if (anchor.code !== code) {
            const backwards = anchor.n > c.n || (anchor.n === c.n && anchor.line > first);
            token =
              anchor.n === c.n && (!anchor.line || !first)
                ? 'C' + c.n
                : backwards
                  ? code + '-' + anchor.code
                  : anchor.code + '-' + code;
          }
          toggle(false);
        } else if (extending && first && !suffix) {
          const [a, z] = extending;
          token = 'C' + c.n + 'L' + Math.min(a, first) + '-C' + c.n + 'L' + Math.max(z, last);
        }
        extending = null;
        const spans = segment(page.cells, token);
        const a = spans[0],
          z = spans.at(-1);
        const at = a.first === z.last ? 'Line ' + line(a.first) : 'Lines ' + line(a.first) + '–' + line(z.last);
        const words = page.cells[a.n - page.cells[0].n].lines[a.first - 1]?.replace(/^[\s#>*-]+/, '').trim();
        const lines = at + (token.includes('L') && words ? '\n' + (words.length > 70 ? words.slice(0, 69) + '…' : words) : '');
        const summary =
          label ||
          (page.document
            ? lines
            : output
              ? 'Cell ' + c.n + ' · Output ' + output
              : spans.length > 1
                ? 'Cell ' + a.n + ', line ' + a.first + '\n→ Cell ' + z.n + ', line ' + z.last
                : 'Cell ' + c.n + ' · ' + (token.includes('L') ? lines : 'Full'));
        select({ code: '.' + token, summary, spans });
      };
      return b;
    }
    const index = $('nbIndex'),
      practice = $('practice'),
      compare = $('compare');
    index.replaceChildren();
    add(index, 'option', 'Go to cell…').value = '';
    const sections = add(index, 'optgroup');
    sections.label = 'Sections';
    const entries = add(index, 'optgroup');
    entries.label = 'Cells';
    const blocks = new Map(),
      pins = new Set();
    let comparing = false,
      practicing = false;
    function toolbar() {
      index.hidden = range.disabled = comparing;
      compare.hidden = pins.size < 2;
      compare.textContent = comparing ? 'Back' : 'Compare';
      compare.setAttribute('aria-pressed', comparing);
      practice.hidden = comparing || !page.cells.some((c) => c.type === 'code');
      practice.textContent = practicing ? 'Show code and outputs' : 'Hide code and outputs';
      practice.setAttribute('aria-pressed', practicing);
    }
    toolbar();
    index.onchange = () => {
      if (!index.value) return;
      const [cellNo, at] = index.value.split(':').map(Number);
      let block = blocks.get(cellNo);
      if (at) {
        const candidates = block.querySelectorAll('[data-line="' + at + '"]');
        block = [...candidates].find((b) => b.getClientRects().length) || block;
      }
      bring(block, scroller() === data ? 4 : $('nbBar').offsetHeight + 12);
      index.value = '';
    };
    compare.onclick = () => {
      comparing = !comparing;
      toggle(false);
      toolbar();
      for (const [n, block] of blocks) {
        block.hidden = comparing && !pins.has(n);
        const source = block.querySelector('.nbScroll');
        if (source && block.querySelector('.nbReveal')) source.hidden = comparing;
        for (const control of block.querySelectorAll('.nbPin,.nbReveal')) control.hidden = comparing;
        const reveal = block.querySelector('.nbReveal');
        if (reveal)
          block.querySelector('.nbBody').hidden = !comparing && reveal.getAttribute('aria-expanded') === 'false';
      }
      data.scrollTop = 0;
      $('nbBar').scrollIntoView({ block: 'nearest' });
    };
    practice.onclick = () => {
      practicing = !practicing;
      toolbar();
      toggle(false);
      for (const reveal of data.querySelectorAll('.nbReveal'))
        if (reveal.getAttribute('aria-expanded') === String(practicing)) reveal.click();
      for (const opt of index.options) {
        if (!opt.value || opt.value.includes(':')) continue;
        const c = page.cells[Number(opt.value) - page.cells[0].n];
        if (c.type !== 'code') continue;
        opt.textContent = c.n + ' · ' + (practicing ? 'Code' : c.lines[0].slice(0, 55) || 'Code');
      }
    };
    function plot(parent, c, o, i, figure = false) {
      const container = add(parent, 'div.nbPlot');
      const label = (figure ? 'Image ' : 'Output ') + i;
      const b = target(container, c, 0, i, figure ? 'I' + i : '', (page.document ? '' : 'Cell ' + c.n + ' · ') + label);
      b.className = 'nbOutput nbImage';
      add(b, 'small', label);
      const img = savedImage(b, o, label);
      const zoom = add(container, 'button.nbControl', 'Zoom in');
      if (o.type !== 'image/gif') {
        const cut = add(container, 'button.cutPlot', 'Crop');
        cut.onclick = () => {
          toggle(false);
          openPlot(b.dataset.code);
        };
        img.addEventListener('error', () => (cut.disabled = true));
      }
      zoom.onclick = () => {
        zoom.textContent = b.classList.toggle('zoom') ? 'Zoom out' : 'Zoom in';
      };
    }
    function frame(parent, c, o, i) {
      const wrap = add(parent, 'div.nbScroll');
      const t = add(wrap, 'table.nbTable');
      const head = add(t, 'thead');
      for (const labels of o.headers) {
        const tr = add(head, 'tr');
        add(tr, 'th', '#');
        for (const h of labels) add(tr, 'th', h);
      }
      const body = add(t, 'tbody');
      o.rows.forEach((row, j) => {
        const tr = add(body, 'tr');
        const base = 'O' + i + 'R' + (j + 1);
        const label = 'Cell ' + c.n + ' · Output ' + i + ' · Row ' + (j + 1);
        const rowBtn = target(add(tr, 'td'), c, 0, i, base, label + '\n' + row.join(' · '));
        rowBtn.textContent = j + 1;
        rowBtn.setAttribute('aria-label', 'Mark row ' + (j + 1));
        row.forEach((v, k) => {
          const name =
            o.headers
              .map((h) => h[k])
              .filter(Boolean)
              .join(' / ') || 'Column ' + (k + 1);
          const entry = target(add(tr, 'td'), c, 0, i, base + 'V' + (k + 1), label + '\n' + name + ' · ' + v);
          entry.textContent = v;
          entry.setAttribute('aria-label', label + ' · ' + name + ' · ' + v);
        });
      });
    }
    function renderNode(parent, node, figures, math = false) {
      if (typeof node === 'string') {
        parent.append(document.createTextNode(node));
        return;
      }
      if (node.figure) {
        figures.push(node.figure);
        return;
      }
      math = math || node.tag === 'math';
      const el = math
        ? document.createElementNS('http://www.w3.org/1998/Math/MathML', node.tag)
        : document.createElement(node.tag);
      for (const [key, value] of Object.entries(node.attrs || {})) el.setAttribute(key, value);
      parent.append(el);
      for (const child of node.children) renderNode(el, child, figures, math);
    }
    for (const c of page.cells) {
      const block = add(data, 'div.nbCell');
      blocks.set(c.n, block);
      const top = add(block, 'div.nbTop');
      const header = target(top, c);
      header.className = 'nbHead';
      const type = { code: 'Code', markdown: 'Markdown', raw: 'Raw' }[c.type];
      header.textContent = 'Cell ' + c.n + ' · ' + type;
      if (c.type === 'markdown') {
        const titles = c.blocks?.filter((b) => /^h[1-6]$/.test(b.tag)) ?? [];
        for (const h of titles) {
          const title = c.lines[(h.first || 1) - 1]?.replace(/^#+\s*/, '');
          if (title) add(sections, 'option', title.slice(0, 72)).value = c.n + ':' + (h.first || 1);
        }
        let fence;
        if (!c.blocks?.length)
          c.lines.forEach((text, i) => {
            const marker = /^ {0,3}(`{3,}|~{3,})/.exec(text)?.[1];
            if (fence) {
              if (marker?.startsWith(fence) && text.trim() === marker) fence = null;
              return;
            }
            if (marker) {
              fence = marker;
              return;
            }
            const match = /^#{1,6}\s+(.+)$/.exec(text);
            if (match) add(sections, 'option', match[1].slice(0, 72)).value = c.n + ':' + (i + 1);
          });
      }
      add(entries, 'option', c.n + ' · ' + (c.lines[0].replace(/^#+\s*/, '').slice(0, 55) || type)).value = c.n;
      add(header, 'span', c.type === 'code' ? 'In [' + (c.execution ?? ' ') + ']' : '');
      for (const [i, other] of sheets.entries()) {
        if (other.kind === 'guide')
          other.steps.forEach(({ notebook: a }, n) => {
            if (a?.page !== current + 1 || a.cell !== c.n) return;
            const b = add(block, 'button.expBack', 'Step ' + (n + 1) + ' · ' + other.steps[n].label + ' →');
            b.onclick = () => {
              const old = savedPages.get(i)?.view;
              if (old?.step === n + 1) return go(i);
              const state = old?.state ?? other.initial;
              go(i, {
                code: '.D' + (n + 1) + 'S' + state,
                view: { step: n + 1, state },
                summary: other.steps[n].label,
              });
            };
          });
        if (other.notebook?.page === current + 1 && other.notebook.cell === c.n) {
          const jump = add(block, 'button.expBack', 'Explore · ' + other.title + ' →');
          jump.onclick = () => go(i);
        }
      }
      const body = add(block, 'div.nbBody');
      const scroll = add(body, 'div.nbScroll');
      const source = add(scroll, 'div.nbSource');
      if (c.type === 'code') {
        const reveal = add(top, 'button.nbControl.nbReveal', 'Hide');
        reveal.setAttribute('aria-expanded', true);
        reveal.onclick = () => {
          body.hidden = !body.hidden;
          reveal.textContent = body.hidden ? 'Show' : 'Hide';
          reveal.setAttribute('aria-expanded', !body.hidden);
          if (
            body.hidden &&
            (selection?.spans?.some((s) => s.n === c.n) || selection?.plot?.startsWith('C' + c.n + 'O'))
          )
            select(null);
        };
        if (c.outputs.length) {
          const pin = add(top, 'button.nbControl.nbPin', 'Pin');
          pin.onclick = () => {
            if (pins.has(c.n)) pins.delete(c.n);
            else pins.add(c.n);
            pin.textContent = pins.has(c.n) ? 'Unpin' : 'Pin';
            pin.setAttribute('aria-pressed', pins.has(c.n));
            toolbar();
            say(pins.size === 1 ? 'Pin another cell to compare outputs.' : hint());
          };
        }
      }
      c.lines.forEach((text, i) => {
        const b = target(source, c, i + 1);
        b.className = 'nbLine' + (c.type === 'code' ? ' nbCode' : '');
        add(b, 'span', line(i + 1));
        const code = add(b, c.type === 'code' ? 'code' : 'div');
        if (c.tokens?.[i])
          for (const [kind, part] of c.tokens[i]) add(code, 'span.tok-' + kind, part);
        else code.textContent = text;
      });
      if (c.blocks?.length) {
        const formatted = add(body, 'div');
        const swap = add(top, 'button.nbControl.nbSwitch', 'Source');
        scroll.hidden = true;
        swap.onclick = () => {
          scroll.hidden = !scroll.hidden;
          formatted.hidden = !scroll.hidden;
          swap.textContent = scroll.hidden ? 'Source' : 'Preview';
          place();
        };
        for (const node of c.blocks) {
          const first = Math.min(node.first || 1, c.lines.length),
            last = Math.min(node.last || first, c.lines.length);
          const b = target(formatted, c, first, 0, '', '', last);
          b.className = 'nbRendered';
          const figures = [];
          renderNode(b, node, figures);
          if (!b.textContent.trim() && figures.length) b.remove();
          for (const n of figures) plot(formatted, c, c.images[n - 1], n, true);
        }
      }
      c.outputs.forEach((o, i) => {
        if (o.image) {
          plot(body, c, o, i + 1);
          return;
        }
        let parent = body;
        if (o.type === 'error' || o.text?.split('\n').length > 8 || o.text?.length > 600) {
          parent = add(body, 'details');
          add(parent, 'summary', 'Output ' + (i + 1) + ' · ' + o.type + ' · Details');
        }
        const b = target(parent, c, 0, i + 1);
        b.className = 'nbOutput' + (o.type === 'error' ? ' nbError' : '');
        add(b, 'small', 'Output ' + (i + 1) + ' · ' + (o.type === 'table' ? 'Table' : o.type));
        if (o.type === 'table') frame(parent, c, o, i + 1);
        else b.append(document.createTextNode(o.text.trimEnd()));
      });
    }
    if (!sections.children.length) sections.remove();
    else index.options[0].textContent = 'Go to section or cell…';
    if (!page.document) return {};
    return {
      extra: (mark) =>
        mark.spans?.[0].first && {
          label: 'Extend',
          run() {
            extending = [mark.spans[0].first, mark.spans.at(-1).last];
            closeBubble();
            say('Tap the last line of the passage.');
          },
        },
    };
  }

  // ---- Audio and video ----
  function interval() {
    const a = Math.round($('from').valueAsNumber * 1000),
      b = Math.round($('to').valueAsNumber * 1000);
    if (!(a >= 0 && b > a && b <= page.duration)) {
      $('error').textContent = 'Choose a range between 0 and ' + page.duration / 1000 + ' s.';
      return;
    }
    $('error').textContent = '';
    return {
      a,
      b,
      code: '.' + a.toString(36).toUpperCase() + '-' + b.toString(36).toUpperCase(),
      summary: time(a) + ' – ' + time(b),
    };
  }
  function playback(mark) {
    player = media.querySelector(page.kind);
    // iOS draws its own audio player without its buttons there. The wave and “Play range” do the same.
    player.hidden = !!host?.reopens && !!page.wave;
    const mine = player;
    $('screen').hidden = page.kind !== 'video';
    for (const el of media.querySelectorAll('.times, .actions')) el.hidden = page.kind === 'video';
    // A picture of the clip is on the page, so load enough to show it.
    if (page.kind === 'video') player.preload = 'auto';
    player.src = page.src;
    $('error').textContent = '';
    // iOS can drop a clip it had loaded, as after a while in the background. Load it again where it was.
    let loaded = false,
      at = 0,
      retried = -Infinity;
    function reload() {
      if (player !== mine || !mine.error) return;
      $('error').textContent = '';
      retried = performance.now();
      mine.src = page.src;
    }
    player.onloadeddata = () => {
      loaded = true;
    };
    player.onloadedmetadata = () => {
      if (at) mine.currentTime = at;
    };
    player.onerror = () => {
      mine.pause();
      label?.();
      if (!loaded) $('error').textContent = 'Unsupported media format.';
      else if (document.hidden) document.addEventListener('visibilitychange', reload, { once: true });
      else if (performance.now() - retried > 5000) reload();
      else $('error').textContent = 'The player stopped. Tap play to try again.';
    };
    let label;
    if (page.kind === 'video') {
      selection = null; // Of the page before
      const marks = () => [...kept.values()].map(({ index, mark }, i) => ({ index, mark, n: i + 1 })).filter(({ index }) => index === current);
      clip = renderClip({ video: player, page, screen: $('screen'), add, select, change, marks, getMark: () => selection, encode, decode, time, reload });
      if (mark) clip.show(mark);
      return { hint: clip.hint };
    }
    const wave = page.wave && waveform(player, page.wave, $('from'), $('to'));
    player.ontimeupdate = player.onseeking = () => {
      if (player !== mine) return;
      if (player.readyState && !player.error) at = player.currentTime;
      if (stopAt != null && !player.seeking && player.currentTime >= stopAt) {
        player.pause();
        stopAt = null;
      }
      wave?.seek();
    };
    // Players report their time a few times a second at best. While it plays, follow it on every frame.
    let following;
    function follow() {
      cancelAnimationFrame(following);
      if (player !== mine || mine.paused) return;
      following = requestAnimationFrame(follow);
      mine.ontimeupdate();
    }
    $('from').value = (mark?.a ?? 0) / 1000;
    $('to').value = (mark?.b ?? page.duration) / 1000;
    for (const [button, key] of [
      ['in', 'from'],
      ['out', 'to'],
    ]) {
      $(key).max = page.duration / 1000;
      $(key).readOnly = covered();
      $(key).onclick = () => covered() && say('Open full screen to type a time.');
      $(key).oninput = () => {
        wave?.draw();
        stopAt = null;
        select(null);
      };
      $(button).onclick = () => {
        $(key).value = Math.min(page.duration, Math.round(player.currentTime * 1000)) / 1000;
        $(key).oninput();
      };
    }
    wave?.draw();
    label = () => ($('listen').textContent = !player || player.paused ? 'Play range' : 'Pause');
    player.onpause = label;
    player.onplay = () => {
      label();
      follow();
    };
    label();
    $('listen').onclick = async () => {
      if (!player.paused) return player.pause();
      const clip = interval();
      if (!clip) return;
      const [a, b] = [clip.a / 1000, clip.b / 1000];
      if (player.error) {
        at = a;
        reload();
      }
      const now = player.currentTime;
      // After a pause it goes on from there.
      if (stopAt !== b || now < a || now >= b) player.currentTime = a;
      stopAt = b;
      try {
        await player.play();
      } catch {
        $('error').textContent = 'Could not play this clip.';
      }
    };
    $('mark').onclick = () => {
      const clip = interval();
      if (clip) select(clip);
    };
    return {};
  }

  // ---- Opening a page ----
  // Page navigation restores local view settings. A jump to a mark opens the target directly,
  // even if the user had collapsed its cell before leaving.
  const stateKey = (i, diff) => (diff ? 'diff' + i : i);
  function savePage(openToken) {
    const top = openToken ? plotTop : scroller().scrollTop;
    const state = { openToken, mark: selection, top, left: data.scrollLeft, view: hooks.state?.() };
    if (!showingDiff && page.kind === 'notebook') {
      state.hidden = $('practice').getAttribute('aria-pressed') === 'true';
      state.compare = $('compare').getAttribute('aria-pressed') === 'true';
      state.toggles = [...data.querySelectorAll('.nbControl')].map((b) => {
        if (b.matches('.nbReveal')) return (b.getAttribute('aria-expanded') === 'false') !== state.hidden;
        if (b.matches('.nbPin')) return b.getAttribute('aria-pressed') === 'true';
        if (b.matches('.nbSwitch')) return !b.closest('.nbCell').querySelector('.nbScroll').hidden;
        return b.previousElementSibling?.matches('.zoom');
      });
      state.details = [...data.querySelectorAll('details')].map((d) => d.open);
      state.offsets = [...data.querySelectorAll('.nbScroll')].map((el) => el.scrollLeft);
    }
    savedPages.set(stateKey(current, showingDiff), state);
  }
  function restoreNotebook(state) {
    if (state.hidden) $('practice').click();
    data.querySelectorAll('.nbControl').forEach((b, i) => {
      if (state.toggles[i]) b.click();
    });
    data.querySelectorAll('details').forEach((d, i) => (d.open = state.details[i]));
    if (state.compare) $('compare').click();
    data.querySelectorAll('.nbScroll').forEach((el, i) => (el.scrollLeft = state.offsets[i]));
  }
  function hint() {
    if (plotToken) return 'Drag across the plot to crop it.';
    if (showingDiff) return 'Tap a line or output to mark it in that version.';
    if (hooks.hint) return hooks.hint;
    if (!linked.hidden) return 'Tap a bar to see its data. Mark any value or step.';
    return {
      image: page.selection === 'elements' ? 'Tap a component.' : (page.zones?.length ? 'Tap a detail, or ' : touch() ? 'Tap a spot, or ' : '') + (touch() ? 'hold and drag to crop.' : page.zones?.length ? 'drag to crop.' : 'Drag to crop an area.'),
      table: 'Tap a value.',
      guide: 'Tap the title to mark this step.',
      explorer: 'Tap a result to follow it. The vertical line shows the starting value.',
      chart: 'Tap a bar.',
      diagram: 'Tap a step or an arrow for its details.',
      flow: 'Tap a step.',
      items: 'Tap an item.',
      choices: 'Tap the one you prefer.',
      notebook: page.document ? 'Tap a line or paragraph.' : 'Tap a cell, line or output.',
      audio: 'Drag across the wave or set the start and end, then mark the range.',
    }[page.kind];
  }
  function go(i, mark, diff = !!mark?.diff) {
    const openToken = plotToken;
    if (current != null) savePage(openToken);
    leavePlot();
    clip?.dispose();
    clip = null;
    hooks = {};
    showingDiff = diff;
    if (i >= firstVariant) variant = i;
    const previous = mark === undefined && savedPages.get(stateKey(i, diff));
    mark ??= previous?.mark ?? null;
    linked.hidden = !links || i !== 0;
    drag = anchor = stopAt = null;
    if (player) {
      player.pause();
      player.hidden = true;
      player.onerror = player.onloadeddata = player.onloadedmetadata = player.ontimeupdate = player.onplay = player.onpause = player.onseeking = null;
      media.querySelector('.wave')?.remove();
      player.removeAttribute('src');
      player.load();
      player = null;
    }
    choices[current]?.removeAttribute('aria-current');
    current = i;
    page = sheets[i];
    choices[i].setAttribute('aria-current', 'page');
    $('pageName').textContent = choices[i].textContent;
    $('prev').disabled = i === 0;
    $('next').disabled = i === sheets.length - 1;
    showControls();
    const { context, evidence: source, conclusion } = page;
    // The title is the heading unless a tab, menu or toolbar already shows it.
    const titled = sheets.length === 1 && !(page.kind === 'notebook' && !page.document);
    const question = page.question ?? (titled ? page.title : '');
    $('intro').hidden = !question && !context && !source;
    $('question').textContent = question;
    $('context').textContent = context ?? '';
    $('context').hidden = !context;
    $('evidence').textContent = source === 'simulated' ? 'Simulated' : 'Observed';
    $('evidence').className = source ?? '';
    $('evidence').hidden = !source;
    $('conclusion').textContent = conclusion ?? '';
    $('conclusion').hidden = !conclusion;
    const isImage = page.kind === 'image';
    stage.hidden = photo.hidden = !isImage;
    media.hidden = !page.duration;
    main.classList.toggle('clip', page.kind === 'video');
    data.hidden = isImage || !!page.duration;
    data.replaceChildren();
    data.scrollTop = 0;
    data.className = [
      { diagram: 'diagram', guide: 'guided', explorer: 'exploring', notebook: 'notebook' }[page.kind],
      page.document && 'document',
      !linked.hidden && 'overview',
    ]
      .filter(Boolean)
      .join(' ');
    $('nbBar').hidden = $('nbTools').hidden = showingDiff || page.kind !== 'notebook' || !!page.document;
    mountTargets();
    const tools = { page, data, add, set, svg, select, chip, amount, evidence, table, place, go, sheets, say };
    const draw = {
      diagram: () => renderDiagram(tools),
      guide: () => renderGuide(tools),
      explorer: () => renderExplorer(tools),
      choices: options,
      table: () => ({ extra: table() }),
      chart: () => (page.items ? items() : renderChart(tools)),
      notebook: () => (showingDiff ? renderChanges() : notebook()),
    }[page.kind];
    tools.getMark = () => selection;
    tools.saved = previous?.view ?? mark?.view;
    if (isImage) {
      photo.alt = page.title;
      photo.src = page.src;
      refit = null;
      if (page.selection === 'elements' || page.shown) stage.style.maxWidth = (page.shown ?? page.width) + 'px';
      else fit(page.width, page.height, phone() ? 520 : 720);
    } else if (page.duration) hooks = playback(mark ?? undefined);
    else hooks = (draw ?? items)() ?? {};
    if (previous?.toggles) restoreNotebook(previous);
    const reopen = previous ? previous.openToken : mark?.plot;
    if (reopen) openPlot(reopen);
    select(mark);
    if (reopen) plotTop = previous?.top ?? 0;
    else if (previous) {
      scroller().scrollTop = previous.top;
      data.scrollLeft = previous.left;
    } else if (mark) reveal(mark);
    else document.scrollingElement.scrollTop = 0;
    place();
  }
  function reveal(mark) {
    if (mark.spans) {
      const match = data.querySelector('[data-code="' + mark.code.slice(1).split('-')[0] + '"]');
      const detail = match?.closest('details');
      if (detail) detail.open = true;
      if (match?.closest('.nbSource')?.parentElement.hidden && !match.closest('.nbCell').querySelector('.nbRendered[aria-pressed=true]'))
        match.closest('.nbCell').querySelector('.nbSwitch')?.click();
    }
    const first = [...data.querySelectorAll('[data-code][aria-pressed=true]')].find((b) => b.getClientRects().length);
    if (!first) return;
    const { top, bottom } = first.getBoundingClientRect();
    const box = scroller() === data ? data.getBoundingClientRect() : { top: head(), bottom: innerHeight };
    if (top < box.top || bottom > box.bottom) bring(first, 36);
  }

  // When the first page is a web capture, a phone starts with the one made for phones.
  const small = phone() ? sheets.findIndex((p) => p.selection !== 'elements' || p.shown < 500) : -1;
  const start = sheets[small]?.selection === 'elements' ? small : firstVariant;
  go(start, undefined, !!comparisons);
  if (host) restore();
  return {
    flush,
    // The reply became full screen, or went back.
    resized() {
      touched = false;
      seen = above = undefined;
      refit?.();
      fold();
      if (selection && status.textContent && status.textContent !== overflow) say(nextStep());
      if (selection) openBubble();
      place();
    },
    // `check` walks the same pages a reader would.
    switchView,
    go,
    sheets,
    select,
    get id() {
      return field.value;
    },
  };
}
