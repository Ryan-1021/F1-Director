/*
 * node director/session-strip-label.test.js
 * 场次条 #ssSession：环节名与 SessionStatus 用空格拼接；单层分隔线。不进 share/web。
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

var app = fs.readFileSync(path.join(__dirname, 'director-app.js'), 'utf8');
var html = fs.readFileSync(path.join(__dirname, 'director.html'), 'utf8');
var css = fs.readFileSync(path.join(__dirname, 'director.css'), 'utf8');
var fn = extractFunction(app, 'updateSessionStrip');
assert(fn.indexOf("session + ' ' + status") >= 0, 'joins session and status with space');
assert(fn.indexOf("session + ' · ' + status") < 0, 'session label no middle dot');
assert(html.indexOf('ss-laps') !== -1 && html.indexOf('ss-clock') !== -1, 'flat laps/clock markup');
assert(css.indexOf('.session-strip .ss-chip') === -1, 'no inner session chip pills');
assert(css.indexOf('.session-strip .ss-sep') !== -1 && css.indexOf('var(--border-hi)') !== -1,
  'session uses vertical dividers');

function makeDom() {
  var nodes = {};
  function node(id) {
  var el = {
    id: id,
    textContent: '',
    _title: '',
    hidden: false,
    alt: '',
    src: null,
    classList: {
      toggle: function (cls, on) {
        if (cls === 'empty') el._empty = on;
      }
    },
    getAttribute: function () { return null; },
    setAttribute: function () {},
    removeAttribute: function () {},
    get title() { return el._title; },
    set title(v) {
      if (id === 'sessionStrip') el._titleAssignCount = (el._titleAssignCount || 0) + 1;
      el._title = v;
    }
  };
    return el;
  }
  return {
    nodes: nodes,
    document: {
      getElementById: function (id) {
        if (!nodes[id]) nodes[id] = node(id);
        return nodes[id];
      }
    }
  };
}

function runStrip(race, opts) {
  var dom = makeDom();
  var ctx = {
    document: dom.document,
    latestState: { race: race || {} },
    inferCountryCode: function () { return ''; },
    flagImgUrl: function () { return ''; }
  };
  vm.createContext(ctx);
  var calls = opts && opts.twice ? '\nupdateSessionStrip();\nupdateSessionStrip();' : '\nupdateSessionStrip();';
  vm.runInContext(fn + calls, ctx);
  var strip = dom.nodes.sessionStrip;
  return {
    sessionLabel: dom.nodes.ssSession ? dom.nodes.ssSession.textContent : '',
    stripTitle: strip ? strip.title : '',
    stripTitleAssignCount: strip ? strip._titleAssignCount || 0 : 0
  };
}

assert(runStrip({ session: 'Race', status: 'Finalised' }).sessionLabel === 'Race Finalised',
  'both session and status');
assert(runStrip({ session: 'Qualifying', status: '' }).sessionLabel === 'Qualifying',
  'session only');
assert(runStrip({ session: '', status: 'Started' }).sessionLabel === 'Started',
  'status only');
assert(runStrip({ session: '', status: '' }).sessionLabel === '—',
  'neither uses placeholder');

assert(
  fn.indexOf("'剩 ' + remaining") < 0,
  'strip title builder does not include remaining clock'
);

var abu = runStrip({
  meeting: 'Abu Dhabi Grand Prix',
  circuit: 'Yas Marina Circuit',
  session: 'Practice 2',
  status: 'Started',
  remaining: '00:47:05',
  lap: 0,
  totalLaps: 0
});
assert(
  abu.stripTitle === 'Abu Dhabi Grand Prix · Yas Marina Circuit',
  'strip title is meeting and circuit only'
);
assert(abu.stripTitle.indexOf('剩') < 0, 'strip title has no remaining prefix');
assert(abu.stripTitle.indexOf('Practice 2') < 0, 'strip title has no session');
assert(
  runStrip({ meeting: 'Monaco Grand Prix' }).stripTitle === 'Monaco Grand Prix',
  'strip title meeting only'
);
assert(
  runStrip({ circuit: 'Circuit de Monaco' }).stripTitle === 'Circuit de Monaco',
  'strip title circuit only'
);
assert(
  runStrip({}).stripTitle === '场次状态（来自 Director）',
  'strip title fallback when meeting and circuit empty'
);

var tickGuard = runStrip(
  {
    meeting: 'Abu Dhabi Grand Prix',
    circuit: 'Yas Marina Circuit',
    session: 'Practice 2',
    status: 'Started',
    remaining: '00:47:05',
    lap: 0,
    totalLaps: 0
  },
  { twice: true }
);
assert(tickGuard.stripTitleAssignCount === 1, 'unchanged strip title is not reassigned on second tick');

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('ok');