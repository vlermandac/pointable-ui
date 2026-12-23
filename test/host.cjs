// The real MCP server and a stand-in for the T3 app around its sheets, see host.html.
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { cli, path } = require('./sandbox.cjs');

// Speaks to the server as Claude Code does inside T3.
function agent({ name = 'claude-code', thread = 'thread-1', node = [] } = {}) {
  const waiting = new Map();
  let child,
    next = 0;
  const rpc = (method, params = {}) =>
    new Promise((done, fail) => {
      if (!child) return fail(Error('session-stopped'));
      waiting.set(++next, { done, fail });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: next, method, params }) + '\n');
    });
  const self = {
    rpc,
    async wake() {
      child = spawn('node', [...node, cli, 'mcp'], { env: { ...process.env, T3CODE_THREAD_ID: thread }, stdio: ['pipe', 'pipe', 'inherit'] });
      createInterface({ input: child.stdout }).on('line', (line) => {
        const m = JSON.parse(line);
        const call = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) call.fail(Object.assign(Error(m.error.message), { code: m.error.code }));
        else call.done(m.result);
      });
      return rpc('initialize', { protocolVersion: '2025-11-25', clientInfo: { name, version: '1' }, capabilities: {} });
    },
    // T3 stops the session two minutes after the last answer, and this server with it.
    sleep() {
      child?.kill();
      child = null;
    },
    call: (tool, args = {}) => rpc('tools/call', { name: tool, arguments: args }),
    async show(args) {
      const result = await self.call('show', args);
      if (result.isError) throw Error(result.content[0].text);
      const { contents } = await rpc('resources/read', { uri: 'ui://marks/sheet' });
      return { result, revision: result.structuredContent?.revision, html: contents[0].text };
    },
  };
  return self;
}

// Opens a sheet inside the stand-in. Returns what the reader and the agent can see.
// platform is "web" or "phone", which stands for the iPhone app.
async function inChat(page, server, sheet, { ready = '#dock #status:not(:empty)', ...options } = {}) {
  await page.exposeFunction('hostTool', ({ name, arguments: args }) => server.call(name, args));
  await page.goto('file://' + path.join(__dirname, 'host.html'));
  await page.evaluate((given) => hostStart(given), { platform: 'web', html: sheet.html, result: sheet.result, ...options });
  const frame = page.frameLocator('iframe');
  await frame.locator(ready).waitFor({ state: 'attached' });
  const log = () => page.evaluate(() => hostLog);
  return {
    frame,
    log,
    // Sharing waits for a pause between taps.
    async until(check) {
      for (let i = 0; i < 300; i++) {
        const now = await log();
        if (check(now)) return now;
        await page.waitForTimeout(50);
      }
      throw Error('Never happened: ' + check + '\n' + JSON.stringify(await log(), null, 1));
    },
  };
}

module.exports = { agent, inChat };
