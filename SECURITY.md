# Security

Pointable UI is a local program that your agent starts. This page says what it does on your computer, so that you or your agent can check it before running it.

## In short

- **No network of its own.** No tracking, no updates, no accounts, no keys. The exception is a web page you ask to show, see below.
- **No open ports.** The MCP server speaks over standard input and output. The browser is driven over a pipe.
- **No npm dependencies and no install scripts.** The only package in `package.json` is for the tests.
- **No special rights.** It runs as you and never asks for more.

## What it reads

The files your agent names, with your own permissions, like any other tool of the agent. For a PDF compiled with SyncTeX, it also reads the `.tex` files that the PDF lists. For a notebook or a document, it reads the images it uses, only from the same folder and below. A `.json` file that describes pages can name any other file, and that file is read too: only show one that you or your agent wrote.

From the environment it reads `POINTABLE_UI_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, `PATH`, `CHROME_BIN`, `T3CODE_HOME` and `T3CODE_THREAD_ID`.

## What it writes

- **Sheets**, in `~/.local/share/pointable-ui` (or `$POINTABLE_UI_HOME`). The folder is created so that only your user can open it. A sheet **keeps a copy of the files it shows**, so its marks still work after the original changes. Nothing is deleted by itself: delete a sheet by deleting its folder.
- **Temporary folders**, deleted when each step ends. An empty one can stay behind when no browser is found.

It never changes the files it shows. A sheet is a normal file, so whoever you send it to can see everything in it.

## What it runs

| Program | For |
|---|---|
| `magick` | Reading, cropping and resizing images. The format is fixed from the first bytes of the file, so ImageMagick never picks a decoder by itself |
| `ffmpeg`, `ffprobe` | Sound, video and frames |
| `pdfinfo`, `pdftotext`, `pdftoppm`, `synctex` | PDFs |
| `python3 -I`, `pandoc`, `rsvg-convert` | Formatting notebooks and documents |
| Chromium, Chrome, Brave or Edge | Capturing web pages, and checking how a sheet looks |

They start directly with a list of arguments. There is one `sh -c`, in `scripts/pdf.mjs`: a fixed line that joins `pdftoppm` and `magick`, where file names go in as arguments and never as code.

Notebooks are never executed. Only their saved outputs are shown.

## The browser

It starts with a new, empty profile that is deleted afterwards, so it has none of your cookies, sessions or passwords. Its own sandbox stays on. To check a sheet, it runs with every network name and address blocked.

**Showing a web page is the exception.** When you ask for a URL or an HTML file, the page opens in that browser with network access, and its scripts run as in any browser visit. The scripts of an HTML file can also load other scripts from your disk. Only show pages you would open yourself.

## Inside a sheet

- A content policy stops a sheet from loading files or fetching addresses: `default-src 'none'`. It is a second barrier, because a policy does not cover everything a script can do, such as opening another page.
- Text from your files is always added as text, never as HTML, so nothing in them runs in a sheet.
- What you mark goes to one place, the chat, through the app that shows the sheet.
- The words in a document may try to give orders to your agent. The skill says that only your words are a request and that the text inside a sheet is content. As with any file an agent reads, this lowers the risk but does not remove it.

## Code from others

`assets/vendor/dagre.min.js` is the unchanged file of [`@dagrejs/dagre` 3.1.5](https://www.npmjs.com/package/@dagrejs/dagre/v/3.1.5). It is the only minified code. To compare it:

```bash
curl -s https://registry.npmjs.org/@dagrejs/dagre/-/dagre-3.1.5.tgz | tar -xzO package/dist/dagre.min.js | sha256sum
sha256sum skills/pointable-ui/assets/vendor/dagre.min.js
# 29084a30f9d1d5824566d24bdf78f7ae6ab46aa617af9be01401330ddd293809
```

## Check it yourself

```bash
cd skills/pointable-ui
grep -rnE "child_process|execFile|spawn|subprocess" scripts      # everything that starts a program
grep -rnE "fetch\(|node:https?|node:net|WebSocket|XMLHttpRequest" scripts assets --exclude-dir=vendor   # nothing
grep -rnE "innerHTML|insertAdjacentHTML|eval\(|new Function" scripts assets --exclude-dir=vendor        # nothing
```

`test/security.test.cjs` tests what this page says about the network.

## Report a problem

Use **Security → Report a vulnerability** in this repository. Please do not open a public issue for it.
