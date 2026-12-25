/* A small stand-in for Google's services, so the real Code.gs can be tested here. */
const fs = require('fs'), path = require('path'), vm = require('vm');
module.exports = function google(answer) {
  const cells = {}; // tab name -> rows
  const props = {}, asked = [];
  let uuid = 0;
  const sheet = name => ({
    getLastRow: () => cells[name].length, getMaxRows: () => 1000, insertRowsAfter() {}, setFrozenRows() {},
    getRange: (r, c, n, w) => {
      const range = {
        setNumberFormat: () => range, setFontWeight: () => range,
        setValues: v => {
          if (v.length !== n || v.some(x => x.length !== w)) throw new Error('size does not match');
          v.forEach((row, i) => { while (cells[name].length < r + i) cells[name].push([]); cells[name][r - 1 + i] = row.map(x => { if (typeof x === 'string' && x[0] === '=') throw new Error('formula'); return typeof x === 'string' && x[0] === "'" ? x.slice(1) : x; }); });
          return range;
        },
        getValues: () => cells[name].slice(r - 1, r - 1 + n).map(row => row.slice()),
      };
      return range;
    },
  });
  const book = { getId: () => 'sheet-1', getSheets: () => Object.keys(cells), getSheetByName: n => (cells[n] ? sheet(n) : null), insertSheet: n => { cells[n] = []; return sheet(n); } };
  const respond = q => { asked.push(q.url); const a = answer(q.url, q) || { code: 404 }; return { getResponseCode: () => a.code || 200, getContentText: () => (typeof a.body === 'string' ? a.body : JSON.stringify(a.body || {})), getAllHeaders: () => (a.to ? { Location: a.to } : {}) }; };
  const out = s => ({ text: s, setMimeType() { return this; } });
  const box = {
    SpreadsheetApp: { getActiveSpreadsheet: () => book, openById: () => book, flush() {}, getUi: () => ({ showModalDialog() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: out, MimeType: { JSON: 'json' } },
    HtmlService: { createHtmlOutput: () => ({ setWidth() { return this; }, setHeight() { return this; } }) },
    Utilities: { getUuid: () => 'key-' + ++uuid },
    UrlFetchApp: { fetchAll: list => list.map(respond), fetch: (u, q) => respond(Object.assign({}, q, { url: u })) },
    console,
  };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), box);
  const post = body => JSON.parse(box.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  return { box, cells, props, asked, post, ask: (action, more) => post(Object.assign({ key: props.KEY, action }, more)) };
};
