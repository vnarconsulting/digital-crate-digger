/* Writes apps-script/Code.gs, the one file that gets pasted into Google Apps Script. */
const fs = require('fs'), path = require('path');
const at = f => path.join(__dirname, '..', f);
const core = fs.readFileSync(at('core.js'), 'utf8').replace(/^if \(typeof module.*\n?/m, '');
const code = '/**\n * Digital Crate Digger: the connection between the app and your Music sheet.\n'
  + ' * Made by scripts/build.cjs from core.js and apps-script/main.gs. Change those, not this file.\n */\n\n'
  + core.trim() + '\n\n' + fs.readFileSync(at('apps-script/main.gs'), 'utf8');
if (process.argv[2] === '--check') {
  if (fs.readFileSync(at('apps-script/Code.gs'), 'utf8') !== code) { console.error('Code.gs is out of date. Run: npm run build'); process.exit(1); }
} else fs.writeFileSync(at('apps-script/Code.gs'), code);
