#!/usr/bin/env node
/* Build helper: node tools/build.js
 * 1. challenges.js         — mirrors challenges.json so index.html also works from file://
 * 2. lucky-dice-standalone.html — one self-contained file (CSS + JS + challenge data inline)
 */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const data = JSON.parse(read('challenges.json'));
const json = JSON.stringify(data);
fs.writeFileSync(path.join(root, 'challenges.js'), '/* Generated from challenges.json by tools/build.js — do not edit. */\nwindow.LD_DATA = ' + json + ';\n');

const safe = (s) => s.replace(/<\/script/gi, '<\\/script');
let html = read('index.html');
html = html
  .replace('<link rel="manifest" href="manifest.webmanifest">\n', '')
  .replace('<link rel="icon" href="icon.svg" type="image/svg+xml">', '<link rel="icon" href="data:image/svg+xml,' + encodeURIComponent(read('icon.svg')) + '">')
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>\n' + read('style.css') + '\n</style>')
  .replace('<script src="challenges.js"></script>', () => '<script>window.LD_STANDALONE = true; window.LD_DATA = ' + safe(json) + ';</script>')
  .replace('<script src="script.js"></script>', () => '<script>\n' + safe(read('script.js')) + '\n</script>');
if (/href="style\.css"|src="script\.js"|src="challenges\.js"/.test(html)) throw new Error('Inline step failed');
fs.writeFileSync(path.join(root, 'lucky-dice-standalone.html'), html);
console.log('cards:', data.cards.length, '· standalone size:', (html.length / 1024).toFixed(0) + ' KB');
