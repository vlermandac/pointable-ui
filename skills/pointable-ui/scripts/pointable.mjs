#!/usr/bin/env node
const usage = `Usage: pointable.mjs <command>
  help [kind ...]                  How to write a sheet, or the fields of some kinds
  check <spec.json | file | URL>   Write the sheet and look at it: its path, problems, and pictures on a phone and a computer
  build <spec.json | file | URL>   Write the sheet and print its path, without looking at it
  inspect <ID> [ID ...]            What marks mean: the source file, the place in it and its value.
                                   "changed": the file was edited since, so the place may have moved
  demo                             Write the tour of examples and print its path
  mcp                              Serve the same actions to agents over stdio
Show a sheet in the reply by its path (html_render in T3). Without a way to show it, give the path.`;
const [action, ...args] = process.argv.slice(2);
const print = (value) => console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
const actions = {
  async build([input]) {
    const { build } = await import('./core.mjs');
    print((await build(input)).file);
  },
  async check([input]) {
    const { check } = await import('./check.mjs');
    const { file, problems, notes, images } = await check(input);
    print({ file, problems, notes, images: images.map((i) => i.file) });
    if (problems.length) process.exitCode = 1;
  },
  async inspect(list) {
    const { inspect } = await import('./core.mjs');
    const found = list.flatMap((s) => s.trim().split(/\s+/)).map((id) => inspect(id));
    print(found.length === 1 ? found[0] : found);
  },
  async help(kinds) {
    const { help } = await import('./help.mjs');
    print(help(kinds));
  },
  async demo() {
    const { buildDemo } = await import('../demo/build.mjs');
    print(await buildDemo());
  },
  async mcp() {
    const { serve } = await import('./mcp.mjs');
    serve();
  },
};
const needsInput = ['build', 'check', 'inspect'].includes(action);
if (!action) print(usage);
else if (!Object.hasOwn(actions, action) || (needsInput && !args.length)) {
  console.error(usage);
  process.exitCode = 1;
} else {
  try {
    await actions[action](args);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
