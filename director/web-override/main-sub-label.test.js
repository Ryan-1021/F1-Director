/*
 * node director/web-override/main-sub-label.test.js
 * 主界面 .m-sub：赛段名与状态用空格拼接，圈数与剩余时间仍用 · 分隔。
 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed++;
    console.error('FAIL ' + msg);
  }
}

function extractFunction(src, name) {
  var start = src.indexOf('function ' + name + '(');
  assert(start >= 0, 'found ' + name);
  if (start < 0) return '';
  var i = src.indexOf('{', start);
  var depth = 0;
  var quote = '';
  for (; i < src.length; i++) {
    var c = src.charAt(i);
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && src.charAt(i + 1) === '/') {
      var nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  assert(false, 'unclosed ' + name);
  return '';
}

var appPath = path.join(__dirname, 'app.js');
var app = fs.readFileSync(appPath, 'utf8');
var fn = extractFunction(app, 'formatMainSub');
var refresh = extractFunction(app, 'refreshMainDesktop');

assert(
  refresh.indexOf('formatMainSub(r)') >= 0,
  'refreshMainDesktop uses formatMainSub'
);
assert(
  app.indexOf("brand.appendChild(el('div', 'm-sub', formatMainSub(r)))") >= 0,
  'renderMain first paint uses formatMainSub'
);
assert(
  app.indexOf("(r.session || '') + ' · ' + (r.status || '')") < 0,
  'no legacy session·status join in app.js'
);

var sandbox = {};
vm.createContext(sandbox);
vm.runInContext(fn + '\nfunction run(r) { return formatMainSub(r); }', sandbox);
function run(r) { return sandbox.run(r); }

assert(
  run({
    session: 'Practice 2',
    status: 'Started',
    lap: 0,
    totalLaps: 0,
    remaining: '00:47:05'
  }) === 'Practice 2 Started · 第 0/0 圈 · 剩 00:47:05',
  'session and status joined with space; lap and remaining keep middots'
);
assert(
  run({ session: 'Race', status: 'Finalised', lap: 52, totalLaps: 57 }) ===
    'Race Finalised · 第 52/57 圈',
  'both session and status without remaining'
);
assert(
  run({ session: 'Qualifying', status: '', lap: 1, totalLaps: 18 }) ===
    'Qualifying · 第 1/18 圈',
  'session only'
);
assert(
  run({ session: '', status: 'Started', lap: 0, totalLaps: 0 }) ===
    'Started · 第 0/0 圈',
  'status only'
);
assert(
  run({ session: '', status: '', lap: 0, totalLaps: 0 }) === ' · 第 0/0 圈',
  'empty session/status still prefixes lap middot'
);

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('ok');