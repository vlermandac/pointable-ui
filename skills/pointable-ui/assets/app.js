// Runs instead of the plain page when a host shows the sheet as an MCP App. A tap then reaches the
// agent with the user's next message, and nothing needs to be copied.
function connect(sheets) {
  const waiting = new Map();
  let next = 0,
    opened,
    context = {};
  const post = (message) => parent.postMessage({ jsonrpc: '2.0', ...message }, '*');
  const notify = (method, params = {}) => post({ method, params });
  const request = (method, params) =>
    new Promise((done, fail) => {
      waiting.set(++next, { done, fail });
      post({ id: next, method, params });
    });
  // In full screen T3's iPhone app lays the page out behind its title bar and reports no inset. The page is
  // then as tall as the screen, except for the strip at the bottom. If T3 corrects either, this adds nothing.
  function clear() {
    const wide = innerWidth > innerHeight,
      tall = Math[wide ? 'min' : 'max'](screen.width, screen.height);
    const behind = context.platform === 'mobile' && context.displayMode === 'fullscreen' && tall - innerHeight < 50;
    const bar = context.safeAreaInsets?.top || (behind ? (tall < 500 ? 60 : 116) : 0);
    document.documentElement.style.setProperty('--bar', bar + 'px');
  }
  addEventListener('resize', clear);
  function adopt(update) {
    const before = context.displayMode;
    context = { ...context, ...update };
    const root = document.documentElement;
    if (context.theme) root.style.colorScheme = context.theme;
    for (const [name, value] of Object.entries(update.styles?.variables ?? {})) root.style.setProperty(name, value);
    root.dataset.mode = context.displayMode ?? 'inline';
    clear();
    if (context.displayMode !== before) window.sheet?.resized();
  }
  // A reply that scrolls away and back reloads this page, and so does full screen in the phone app.
  const remember = (args) =>
    request('tools/call', { name: 'sheet_state', arguments: args }).then((r) => {
      if (r.isError) throw Error('Not kept');
      return r.structuredContent?.state ?? null;
    });
  function open(result) {
    if (opened) return;
    opened = true;
    const { revision, view } = result?.structuredContent ?? {};
    // Without a result this can only be the newest sheet. With one, no other sheet takes its place.
    const sheet = result ? sheets.find((s) => s.revision === revision) : sheets.at(-1);
    if (!sheet) {
      document.querySelector('main').textContent = revision
        ? 'This sheet did not load. Ask to see ' + revision + ' again.'
        : result?.isError
          ? 'This sheet could not be built.'
          : 'This sheet is too large to show here.';
      return;
    }
    const modes = context.availableDisplayModes ?? [];
    window.sheet = viewer(document.querySelector('main'), sheet, {
      share: (text) => request('ui/update-model-context', { content: text ? [{ type: 'text', text }] : [] }),
      async send(text) {
        const reply = await request('ui/message', { role: 'user', content: [{ type: 'text', text }] });
        if (reply?.isError) throw Error('Not sent');
      },
      // Both need the agent's session, which T3 stops two minutes after its last answer.
      save: (state) => remember({ view, state }).then(() => true, () => false),
      load: () => remember({ view }),
      expand: modes.includes('fullscreen') && (() => show('fullscreen')),
      close: () => show('inline'),
      // The phone app shows at most 420 px of a reply and opens full screen as a new page.
      limit: () => (context.displayMode === 'fullscreen' ? Infinity : (context.containerDimensions?.maxHeight ?? Infinity)),
      reopens: context.platform === 'mobile',
    });
  }
  function show(mode) {
    // T3 grants full screen only to the frame that holds the focus. Safari does not move it on a tap.
    document.querySelector('main').focus({ preventScroll: true });
    return request('ui/request-display-mode', { mode }).then((r) => {
      adopt({ displayMode: r.mode });
      return r.mode;
    });
  }
  addEventListener('message', ({ data: m, source }) => {
    if (source !== parent || m?.jsonrpc !== '2.0') return;
    if (!m.method) {
      const call = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) call?.fail(Error(m.error.message));
      else call?.done(m.result);
    } else if (m.method === 'ui/notifications/tool-result') open(m.params ?? {});
    else if (m.method === 'ui/notifications/host-context-changed') adopt(m.params ?? {});
    else if (m.method === 'ui/resource-teardown') Promise.resolve(window.sheet?.flush()).finally(() => post({ id: m.id, result: {} }));
    else if (m.id !== undefined) post({ id: m.id, result: {} });
  });
  request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: 'pointable-ui', version: '1' },
    appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
  }).then(({ hostContext = {} }) => {
    adopt(hostContext);
    notify('ui/notifications/initialized');
    // The result says which showing this is. Without it the sheet still opens, but keeps nothing.
    setTimeout(() => open(), 3000);
    new ResizeObserver(() =>
      notify('ui/notifications/size-changed', { height: Math.ceil(document.documentElement.getBoundingClientRect().height) }),
    ).observe(document.documentElement);
  });
}
