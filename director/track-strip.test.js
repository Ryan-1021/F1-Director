/*
 * node director/track-strip.test.js
 * 旗语条 #trackStrip：单层胶囊，旗色涂在 strip 上。不进 share/web。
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
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      continue;
    }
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

assert(html.indexOf('tsChip') === -1, 'no inner ts-chip element');
assert(css.indexOf('.track-strip .ts-chip') === -1, 'no inner track chip styles');

var updateTrackStrip = extractFunction(app, 'updateTrackStrip');
var trackArgb = extractFunction(app, 'trackArgb');
assert(updateTrackStrip.indexOf('strip.style.background') !== -1, 'flag color on strip');
assert(updateTrackStrip.indexOf('tsChip') === -1, 'updateTrackStrip does not use tsChip');

function makeDom() {
  var nodes = {};
  function el(id) {
    nodes[id] = {
      id: id,
      textContent: '',
      hidden: false,
      _title: '',
      style: {},
      classList: {
        _map: {},
        toggle: function (cls, on) {
          nodes[id].classList._map[cls] = !!on;
        }
      }
    };
    return nodes[id];
  }
  el('trackStrip');
  el('tsLabel');
  el('tsDot');
  return {
    nodes: nodes,
    document: {
      getElementById: function (id) {
        return nodes[id] || null;
      }
    }
  };
}

function runTrack(state) {
  var dom = makeDom();
  var ctx = {
    document: dom.document,
    latestState: state
  };
  vm.createContext(ctx);
  vm.runInContext(trackArgb + '\n' + updateTrackStrip + '\nupdateTrackStrip();', ctx);
  return dom.nodes;
}

var empty = runTrack({});
assert(empty.trackStrip.classList._map.empty === true, 'empty class when no track');
assert(empty.tsLabel.textContent === '—', 'empty label placeholder');

var filled = runTrack({
  track: {
    label: 'Track Status',
    color: 4278255360 // ARGB green-ish
  }
});
assert(filled.trackStrip.classList._map.filled === true, 'filled when track data');
assert(filled.tsLabel.textContent === 'Track Status', 'uses official label');
assert(filled.trackStrip.style.background !== '', 'strip gets background color');
assert(
  filled.trackStrip.style.background.indexOf('rgba(') === 0,
  'background is rgba from trackArgb'
);

var blankLabel = runTrack({ track: { color: 4278255360 } });
assert(blankLabel.tsLabel.textContent === '状态', 'fallback label when empty string');

if (failed) {
  console.error('\n' + failed + ' failed');
  process.exit(1);
}
console.log('OK track-strip');