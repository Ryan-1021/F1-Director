/*
 * node director/session-strip-label.test.js
 * 场次条 #ssSession：环节名与 SessionStatus 用 · 拼接显示。不进 share/web。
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
var fn = extractFunction(app, 'updateSessionStrip');
assert(fn.indexOf("session + ' · ' + status") >= 0, 'joins session and status with middle dot');

function makeDom() {
  var nodes = {};
  function node(id) {
  var el = {
    id: id,
    textContent: '',
    title: '',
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
    removeAttribute: function () {}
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

function runStrip(race) {
  var dom = makeDom();
  var ctx = {
    document: dom.document,
    latestState: { race: race || {} },
    inferCountryCode: function () { return ''; },
    flagImgUrl: function () { return ''; }
  };
  vm.createContext(ctx);
  vm.runInContext(fn + '\nupdateSessionStrip();', ctx);
  return dom.nodes.ssSession ? dom.nodes.ssSession.textContent : '';
}

assert(runStrip({ session: 'Race', status: 'Finalised' }) === 'Race · Finalised',
  'both session and status');
assert(runStrip({ session: 'Qualifying', status: '' }) === 'Qualifying',
  'session only');
assert(runStrip({ session: '', status: 'Started' }) === 'Started',
  'status only');
assert(runStrip({ session: '', status: '' }) === '—',
  'neither uses placeholder');

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('ok');