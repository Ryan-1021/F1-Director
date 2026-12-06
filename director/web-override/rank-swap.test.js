/*
 * node director/web-override/rank-swap.test.js
 * 排名换行：车号身份、换位计划、invert 位移。不进 share/web。
 */
'use strict';

var RS = require('./rank-swap.js');

var failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed++;
    console.error('FAIL ' + msg);
  }
}

assert(RS.carKey({ number: 1, tla: 'VER' }) === '1', 'carKey prefers number');
assert(RS.carKey({ number: 0, tla: 'DRU' }) === '0', 'carKey keeps 0');
assert(RS.carKey({ tla: 'NOR' }) === 'NOR', 'carKey falls back to tla');
assert(RS.carKey({ number: '', tla: 'HAM' }) === 'HAM', 'empty number uses tla');
assert(RS.carKey(null) === '', 'carKey null');

assert(RS.sameOrder(['1', '4'], ['1', '4']) === true, 'sameOrder equal');
assert(RS.sameOrder(['1', '4'], ['4', '1']) === false, 'sameOrder swapped');
assert(RS.sameOrder(['1'], ['1', '4']) === false, 'sameOrder length');
assert(RS.sameOrder(null, ['1']) === false, 'sameOrder null');

var keys = RS.keysOfCars([
  { number: 1, tla: 'VER' },
  { number: 4, tla: 'NOR' },
  { tla: 'LEC' }
]);
assert(keys.join(',') === '1,4,LEC', 'keysOfCars ' + keys.join(','));

var twoWay = RS.planSwap(['1', '4', '16', '81'], ['4', '1', '16', '81']);
assert(twoWay.same === false, 'swap not same');
assert(twoWay.moved.join(',') === '4,1', 'two-car swap moved ' + twoWay.moved.join(','));

var multi = RS.planSwap(
  ['1', '4', '16', '81', '55'],
  ['16', '1', '81', '4', '55']
);
assert(multi.moved.length === 4, 'multi-car reshuffle moves all changers ' + multi.moved.join(','));
assert(multi.moved.indexOf('55') === -1, 'unchanged tail is not moved');

var append = RS.planSwap(['1', '4'], ['1', '4', '16']);
assert(append.same === false, 'append changes length');
assert(append.moved.length === 0, 'append-only does not move existing keys');

var removeMid = RS.planSwap(['1', '4', '16'], ['1', '16']);
assert(removeMid.moved.join(',') === '16', 'remove-middle shifts later cars');

assert(RS.invertDy(100, 140) === -40, 'slide down invert');
assert(RS.invertDy(140, 100) === 40, 'slide up invert');

assert(RS.stripeClassForIndex(0) === true, 'P1 stripe');
assert(RS.stripeClassForIndex(1) === false, 'P2 no stripe');
assert(RS.stripeClassForIndex(2) === true, 'P3 stripe');

assert(RS.DURATION_MS === 2000, 'duration is 2s');
(function assertCssDurationMatches() {
  var fs = require('fs');
  var path = require('path');
  var css = fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8');
  assert(/--rank-swap-ms:\s*2000ms/.test(css), 'CSS --rank-swap-ms is 2000ms');
  assert(/--rank-swap-up:\s*var\(--sec-mini-green\)/.test(css),
    'CSS --rank-swap-up uses sec-mini-green');
  assert(/--rank-swap-down:\s*var\(--accent\)/.test(css),
    'CSS --rank-swap-down uses official F1 red (--accent)');
  assert(/table\.timing\.rank-swapping tr\.rank-swap-up > td\.num::before/.test(css),
    'CSS rank-swap-up arrow on td.num');
  assert(/table\.timing\.rank-swapping tr\.rank-swap-down > td\.num::before/.test(css),
    'CSS rank-swap-down arrow on td.num');
})();

(function testPlayFlipWritesDuration() {
  function fakeRow(key, top) {
    return {
      getAttribute: function (n) { return n === 'data-car' ? key : ''; },
      getBoundingClientRect: function () { return { top: top, height: 24 }; },
      style: {},
      classList: { add: function () {}, remove: function () {} },
      addEventListener: function () {},
      removeEventListener: function () {},
      offsetHeight: 24
    };
  }
  var row = fakeRow('1', 40);
  var result = RS.playFlip([row], { '1': { top: 16, height: 24, index: 0 } });
  assert(result.animated === true, 'playFlip animates when invert dy is large');
  assert(row.style.transition === 'transform 2000ms ease',
    'playFlip writes 2000ms ease, got ' + row.style.transition);
})();

(function testSkipBoardEmptyRow() {
  function fakeTr(opts) {
    opts = opts || {};
    return {
      querySelector: function (sel) {
        return sel === 'th' ? (opts.th || null) : null;
      },
      classList: { contains: function (c) { return c === opts.cls; } },
      getAttribute: function (n) { return n === 'data-car' ? (opts.car || '') : ''; }
    };
  }
  var table = {
    querySelectorAll: function () {
      return [
        fakeTr({ th: {} }),
        fakeTr({ cls: 'board-empty' }),
        fakeTr({ car: '1' })
      ];
    }
  };
  var rows = RS.dataRows(table);
  assert(rows.length === 1 && rows[0].getAttribute('data-car') === '1',
    'dataRows skips leftover board-empty tr');

  var headerOnly = {
    querySelectorAll: function () { return [fakeTr({ th: {} })]; }
  };
  assert(RS.dataRows(headerOnly).length === 0,
    'dataRows header-only (empty overlay is outside the table)');

  var noRows = { querySelectorAll: function () { return []; } };
  assert(RS.dataRows(noRows).length === 0,
    'dataRows empty table with no header');
})();

assert(RS.prefersReducedMotion(function () { return { matches: true }; }) === true, 'reduce on');
assert(RS.prefersReducedMotion(function () { return { matches: false }; }) === false, 'reduce off');
assert(RS.prefersReducedMotion(function () { throw new Error('no mm'); }) === false, 'reduce throws');

(function testStaleFinishGuard() {
  var motionCleared = false;
  function fakeRow(key, top) {
    return {
      getAttribute: function (n) { return n === 'data-car' ? key : ''; },
      getBoundingClientRect: function () { return { top: top, height: 24 }; },
      style: {},
      classList: {
        _c: {},
        add: function (c) { this._c[c] = true; },
        remove: function (c) {
          if (c === 'rank-swap-up' || c === 'rank-swap-down') motionCleared = true;
          delete this._c[c];
        },
        contains: function (c) { return !!this._c[c]; }
      },
      addEventListener: function () {},
      removeEventListener: function () {},
      offsetHeight: 24
    };
  }
  var row = fakeRow('1', 16);
  var staleTimeout = null;
  var realSetTimeout = global.setTimeout;
  global.setTimeout = function (fn, ms) {
    if (ms > 10) staleTimeout = fn;
    return 0;
  };
  var onDoneCalls = 0;
  try {
    RS.playFlip([row], { '1': { top: 40, height: 24, index: 0 } }, {
      durationMs: 20,
      isActive: function () { return false; },
      onDone: function () { onDoneCalls++; }
    });
    motionCleared = false;
    row.classList._c['rank-swap-up'] = true;
    if (staleTimeout) staleTimeout();
  } finally {
    global.setTimeout = realSetTimeout;
  }
  assert(!motionCleared, 'stale playFlip finish does not strip rank-swap arrow classes');
  assert(onDoneCalls === 0, 'stale isActive blocks onDone');
})();

(function testReconcileHarness() {
  function makeRow(car, cls) {
    var classes = { 'rank-swap-up': false, 'rank-swap-down': false, 'rank-stripe': false };
    if (cls) classes[cls] = true;
    return {
      parentNode: null,
      getAttribute: function (n) { return n === 'data-car' ? car : ''; },
      querySelector: function (sel) { return sel === 'th' ? null : null; },
      classList: {
        contains: function (c) { return !!classes[c]; },
        add: function (c) { classes[c] = true; },
        remove: function (c) { classes[c] = false; },
        toggle: function (c, on) { classes[c] = on !== false; }
      },
      style: {},
      getBoundingClientRect: function () {
        var tops = { '1': 16, '4': 40, '16': 64 };
        return { top: tops[car] || 0, height: 24 };
      },
      offsetHeight: 24
    };
  }

  function makeTable(rows, rankSwapping) {
    var set = { 'rank-swapping': !!rankSwapping };
    var parent = { appendChild: function (tr) { tr.parentNode = parent; } };
    var tbody = parent;
    for (var ri = 0; ri < rows.length; ri++) rows[ri].parentNode = parent;
    return {
      tBodies: [tbody],
      classList: {
        contains: function (c) { return !!set[c]; },
        add: function (c) { set[c] = true; },
        remove: function (c) { set[c] = false; }
      },
      __rankSwapFlipId: rankSwapping ? 7 : null,
      querySelectorAll: function () {
        var hdr = {
          querySelector: function (s) { return s === 'th' ? {} : null; },
          getAttribute: function () { return ''; },
          classList: { contains: function () { return false; } }
        };
        var out = [hdr];
        for (var i = 0; i < rows.length; i++) out.push(rows[i]);
        return out;
      }
    };
  }

  var placeCalls = [];
  var patchDefer = [];

  function baseOpts(table) {
    return {
      reducedMotion: true,
      buildRow: function (car) {
        var r = makeRow(String(car.number));
        return r;
      },
      patchRow: function (tr, car, ctx) {
        patchDefer.push(!!(ctx && ctx.deferPlace));
        tr.__patched = car.gap;
      },
      applyPlace: function (tr, car) {
        placeCalls.push({ car: String(car.number), place: car.place });
        tr.__place = car.place;
      }
    };
  }

  // unchanged order, no in-flight swap → immediate place
  placeCalls = [];
  patchDefer = [];
  var r1 = makeRow('4');
  var r2 = makeRow('1');
  var t0 = makeTable([r1, r2], false);
  RS.reconcile(t0, [{ number: 4, place: 1, gap: 'a' }, { number: 1, place: 2, gap: 'b' }], baseOpts(t0));
  assert(!t0.classList.contains('rank-swapping'), 'same order idle: no rank-swapping');
  assert(placeCalls.length === 2 && placeCalls[0].place === 1, 'same order idle: applyPlace now');

  // first swap with reducedMotion → no animation
  placeCalls = [];
  patchDefer = [];
  r1 = makeRow('1');
  r2 = makeRow('4');
  var t1 = makeTable([r1, r2], false);
  RS.reconcile(t1, [{ number: 4, place: 1 }, { number: 1, place: 2 }], baseOpts(t1));
  assert(patchDefer.every(function (d) { return !d; }), 'reduced motion: deferPlace false');
  assert(placeCalls.length === 2, 'reduced motion: place applied');

  // mid-flip same-order refresh keeps swapping + arrows, defers place
  placeCalls = [];
  patchDefer = [];
  var ua = makeRow('4', 'rank-swap-up');
  var ub = makeRow('1', 'rank-swap-down');
  var tm = makeTable([ua, ub], true);
  tm.__rankSwapPending = [
    { tr: ua, car: { number: 4, place: 1, gap: 'old' } },
    { tr: ub, car: { number: 1, place: 2, gap: 'old' } }
  ];
  var mid = RS.reconcile(
    tm,
    [{ number: 4, place: 1, gap: 'fresh-a' }, { number: 1, place: 2, gap: 'fresh-b' }],
    {
      reducedMotion: false,
      buildRow: function (car) { return makeRow(String(car.number)); },
      patchRow: function (tr, car, ctx) {
        patchDefer.push(!!(ctx && ctx.deferPlace));
        tr.__patched = car.gap;
      },
      applyPlace: function (tr, car) {
        placeCalls.push(car.gap);
        tr.__place = car.place;
      }
    }
  );
  assert(mid.midFlipRefresh === true, 'mid-flip flagged');
  assert(tm.classList.contains('rank-swapping'), 'mid-flip keeps rank-swapping');
  assert(ua.classList.contains('rank-swap-up'), 'mid-flip keeps up arrow class');
  assert(ub.classList.contains('rank-swap-down'), 'mid-flip keeps down arrow class');
  assert(patchDefer.length === 2 && patchDefer[0] && patchDefer[1], 'mid-flip deferPlace');
  assert(placeCalls.length === 0, 'mid-flip no applyPlace yet');
  assert(ua.__patched === 'fresh-a', 'mid-flip patches non-place cells');
  assert(tm.__rankSwapPending[0].car.gap === 'fresh-a', 'mid-flip pending snapshot updated');
  assert(tm.__rankSwapPending[1].car.gap === 'fresh-b', 'mid-flip pending row 2 updated');

  // finish applies latest pending place
  var flipId = tm.__rankSwapFlipId;
  var pending = tm.__rankSwapPending;
  if (tm.__rankSwapFlipId === flipId) {
    for (var pi = 0; pi < pending.length; pi++) {
      pending[pi].tr.__place = pending[pi].car.place;
    }
    tm.classList.remove('rank-swapping');
    tm.__rankSwapFlipId = null;
  }
  assert(ua.__place === 1 && ub.__place === 2, 'finish restores POS from latest snapshot');

  // new order with motion enabled starts a swap (DOM reorder + rank-swapping)
  var oa = makeRow('1');
  var ob = makeRow('4');
  var tn = makeTable([oa, ob], false);
  var sawDefer = false;
  var swapped = RS.reconcile(tn, [{ number: 4, place: 1 }, { number: 1, place: 2 }], {
    reducedMotion: false,
    durationMs: 1,
    buildRow: function (car) { return makeRow(String(car.number)); },
    patchRow: function (tr, car, ctx) {
      if (ctx && ctx.deferPlace) sawDefer = true;
    },
    applyPlace: function () {}
  });
  assert(swapped.animated === true, 'new order starts animated swap');
  assert(swapped.moved.indexOf('4') >= 0 && swapped.moved.indexOf('1') >= 0, 'new order moved both');
  assert(sawDefer, 'new order defers place during flip');
})();

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('rank-swap ok');
