/*
 * node director/weather-strip.test.js
 * Director 顶栏 #weatherStrip：扁平布局、风/气压展示、降雨显隐与 tooltip。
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

assert(html.indexOf('>气温<') !== -1, 'air label 气温');
assert(html.indexOf('>赛道<') !== -1, 'track label 赛道');
assert(html.indexOf('ws-seg') !== -1, 'temps grouped in ws-seg');
assert(html.indexOf('id="wsRain" hidden') !== -1, 'rain chip hidden by default');
assert(
  css.indexOf('.weather-strip .ws-chip.rain-warn .ws-v') !== -1,
  'rain value uses var(--bad) via rain-warn .ws-v'
);
assert(
  css.indexOf('rain-warn:not([hidden])') === -1,
  'no rain highlight box on chip'
);

var formatWind = extractFunction(app, 'formatWeatherWindChip');
var formatPressure = extractFunction(app, 'formatWeatherPressureChip');
var weatherValuesFromState = extractFunction(app, 'weatherValuesFromState');
var windDirCn = extractFunction(app, 'windDirCn');
var formatWeatherTemp = extractFunction(app, 'formatWeatherTemp');
var parseWeatherExtras = extractFunction(app, 'parseWeatherExtras');

var ctx = {
  console: console,
  latestState: null
};
vm.runInNewContext(
  formatWeatherTemp +
    '\n' +
    parseWeatherExtras +
    '\n' +
    windDirCn +
    '\n' +
    weatherValuesFromState +
    '\n' +
    formatWind +
    '\n' +
    formatPressure,
  ctx
);

assert(ctx.formatWeatherWindChip('1.4 m/s · 西南') === '1.4 · 西南', 'wind chip drops m/s');
assert(ctx.formatWeatherWindChip('2 km/h · 北') === '2 · 北', 'wind chip drops km/h');
assert(ctx.formatWeatherPressureChip('1015.0 hPa') === '1015 hPa', 'pressure trims .0');
assert(ctx.formatWeatherPressureChip('1014.3 hPa') === '1014.3 hPa', 'pressure keeps decimals');
assert(ctx.formatWeatherPressureChip('1015') === '1015 hPa', 'pressure adds hPa unit');

var dry = ctx.weatherValuesFromState({
  weather: {
    air: 25.7,
    track: 29.3,
    humidity: '61.1%',
    wind: '1.4',
    windDirection: 225,
    pressure: '1015.0',
    rain: false,
    rainfall: 0
  }
});
assert(dry.raining === false, 'dry state not raining');

var wet = ctx.weatherValuesFromState({
  weather: {
    air: 20,
    track: 22,
    rainfall: 1
  }
});
assert(wet.raining === true, 'wet state raining');
assert(wet.rain === '降雨中', 'wet rain text');

function makeWeatherDom() {
  var nodes = {};
  function chip(id, ws) {
    var vEl = { textContent: '' };
    nodes[id] = {
      id: id,
      hidden: id === 'wsRain',
      _title: '',
      _rainWarn: false,
      querySelector: function (sel) {
        return sel === '.ws-v' ? vEl : null;
      },
      classList: {
        toggle: function (cls, on) {
          if (cls === 'rain-warn') nodes[id]._rainWarn = on;
        }
      },
      get title() {
        return nodes[id]._title;
      },
      set title(t) {
        nodes[id]._title = t;
      }
    };
    return nodes[id];
  }
  ['wsAir', 'wsTrack', 'wsHumidity', 'wsWind', 'wsPressure', 'wsRain'].forEach(function (id) {
    chip(id);
  });
  nodes.weatherStrip = {
    id: 'weatherStrip',
    _empty: false,
    _title: '',
    classList: {
      toggle: function (cls, on) {
        if (cls === 'empty') nodes.weatherStrip._empty = on;
      }
    },
    get title() {
      return nodes.weatherStrip._title;
    },
    set title(t) {
      nodes.weatherStrip._title = t;
    }
  };
  return {
    nodes: nodes,
    document: {
      getElementById: function (id) {
        return nodes[id] || null;
      }
    }
  };
}

var updateWeatherStrip = extractFunction(app, 'updateWeatherStrip');
var setWeatherChip = extractFunction(app, 'setWeatherChip');
var domSandbox = makeWeatherDom();
domSandbox.latestState = {
  weather: {
    air: 25.7,
    track: 29.3,
    humidity: '61.1',
    wind: '1.4',
    windDirection: 225,
    pressure: '1015.0',
    rain: false,
    rainfall: 0
  }
};
vm.runInNewContext(
  formatWeatherTemp +
    '\n' +
    parseWeatherExtras +
    '\n' +
    windDirCn +
    '\n' +
    weatherValuesFromState +
    '\n' +
    formatWind +
    '\n' +
    formatPressure +
    '\n' +
    setWeatherChip +
    '\n' +
    updateWeatherStrip,
  domSandbox
);
domSandbox.updateWeatherStrip();

assert(domSandbox.nodes.wsWind.querySelector('.ws-v').textContent === '1.4 · 西南', 'strip wind display');
assert(
  domSandbox.nodes.wsPressure.querySelector('.ws-v').textContent === '1015 hPa',
  'strip pressure display'
);
assert(domSandbox.nodes.wsRain.hidden === true, 'rain hidden when dry');
assert(domSandbox.nodes.wsAir.title.indexOf('气温') === 0, 'air tooltip');
assert(domSandbox.nodes.wsTrack.title.indexOf('赛道温度') === 0, 'track tooltip');
assert(domSandbox.nodes.wsWind.title.indexOf('m/s') !== -1, 'wind tooltip keeps m/s');

domSandbox.latestState = {
  weather: { air: 20, track: 22, rainfall: 1 }
};
domSandbox.updateWeatherStrip();
assert(domSandbox.nodes.wsRain.hidden === false, 'rain visible when raining');
assert(domSandbox.nodes.wsRain._rainWarn === true, 'rain-warn when raining');

if (failed) {
  console.error('\n' + failed + ' failed');
  process.exit(1);
}
console.log('OK weather-strip (' + (28 - failed) + ' checks)');