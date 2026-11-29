/*
 * node director/web-override/trackmap-estimate.test.js
 * 计时估计与 SVG 轮廓采样的自检。不进 share/web。
 */
'use strict';

var fs = require('fs');
var path = require('path');
var E = require('./trackmap-estimate.js');

var failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed++;
    console.error('FAIL ' + msg);
  }
}
function near(a, b, tol, msg) {
  assert(Math.abs(a - b) <= tol, msg + ' got ' + a + ' expected ' + b);
}

assert(E.sessionUsesTimeGaps('Race') === true, 'race gaps');
assert(E.sessionUsesTimeGaps('Sprint') === true, 'sprint gaps');
assert(E.sessionUsesTimeGaps('Sprint Qualifying') === false, 'sprint quali not gaps');
assert(E.sessionUsesTimeGaps('Qualifying') === false, 'quali');
assert(E.sessionUsesTimeGaps('Practice 1') === false, 'fp');

assert(E.parseGap('LEADER').kind === 'leader', 'leader');
assert(E.parseGap('+1.250').kind === 'time' && E.parseGap('+1.250').seconds === 1.25, 'gap sec');
assert(E.parseGap('1:02.500').seconds === 62.5, 'gap clock');
assert(E.parseGap('+1 LAP').kind === 'laps', 'one lap');
assert(E.parseGap('2 LAPS').kind === 'laps', 'two laps');
assert(E.parseGap('IN PIT').kind === 'pit', 'pit gap');
assert(E.paceScale('Safety Car') === 0.4, 'sc');
assert(E.paceScale('Virtual Safety Car') === 0.6, 'vsc');
assert(E.paceScale('Red Flag') === 0, 'red');
assert(E.paceScale('绿灯') === 1, 'green');

var s2 = E.progressFromTiming({
  sectors: [
    { value: '28.100', segments: [2049, 2049, 2048, 2048, 2051, 2048, 2048, 2048] },
    { value: '', segments: [2048, 2049, 2051, 2048, 0, 0, 0, 0] },
    { value: '', segments: [0, 0, 0, 0] }
  ]
});
assert(s2.sector === 1 && s2.exact && s2.doneSegs === 4, 's2 segments ' + JSON.stringify(s2));
near(s2.frac, (1 + 4 / 8) / 3, 0.001, 's2 frac matches lit mini-sectors');
assert(s2.cap > s2.frac, 'cap still lets the dot move');
assert(s2.cap - s2.frac < (1 / 8) / 3, 'cap does not cross the next mini-sector');

var aged = E.progressFromTiming({
  sectors: [
    { value: '28.100', segments: [0, 0, 0, 0] },
    { value: '', segments: [0, 0, 0, 0, 0, 0] },
    { value: '', segments: [] }
  ]
});
assert(aged.sector === 1 && aged.exact === false, 'aged segments are a floor');
near(aged.frac, 1 / 3 + 0.01, 0.03, 'aged floor');

var doneLap = E.progressFromTiming({
  sectors: [
    { value: '28.1', segments: [2048] },
    { value: '30.2', segments: [2048] },
    { value: '29.4', segments: [2048] }
  ]
});
assert(doneLap.freshLap && doneLap.exact && doneLap.frac < 0.05, 'fresh lap near line');

// 上一圈的赛段时间还在，但本圈迷你赛段只点亮了一截：跟格子走，不要拉回起点。
var stale = E.progressFromTiming({
  sectors: [
    { value: '28.100', segments: [2048, 2048, 2048, 2048] },
    { value: '31.200', segments: [2048, 2064, 0, 0, 0] },
    { value: '29.400', segments: [2048, 2049, 2051] }
  ]
});
assert(stale.freshLap === false, 'stale times are not a new lap');
assert(stale.sector === 1 && stale.exact && stale.doneSegs === 2, 'follow partial strip ' + JSON.stringify(stale));
near(stale.frac, (1 + 2 / 5) / 3, 0.001, 'frac at lit S2 edge');

var newLap = E.progressFromTiming({
  sectors: [
    { value: '28.100', segments: [2048, 2049, 0, 0] },
    { value: '31.200', segments: [2048, 2048, 2048] },
    { value: '29.400', segments: [2051, 2048] }
  ]
});
assert(newLap.freshLap === false && newLap.sector === 0 && newLap.doneSegs === 2, 'new lap follows S1 strip');
near(newLap.frac, (2 / 4) / 3, 0.001, 'S1 lit edge');

var enterS3 = E.progressFromTiming({
  sectors: [
    { value: '28.1', segments: [2048, 2048] },
    { value: '30.2', segments: [2048, 2048, 2048] },
    { value: '29.4', segments: [0, 0, 0, 0] }
  ]
});
assert(enterS3.freshLap === false && enterS3.sector === 2 && enterS3.exact === false,
  'S3 reset is not the start line ' + JSON.stringify(enterS3));
near(enterS3.frac, (2 + 0.03) / 3, 0.01, 'S3 entrance floor');

function s2Car(s2segs) {
  return {
    number: 1, tla: 'VER', position: 1, gap: 'LEADER',
    sectors: [
      { value: '28.100', segments: [2048, 2048, 2048, 2048, 2048, 2048, 2048, 2048] },
      { value: '', segments: s2segs },
      { value: '', segments: [0, 0, 0, 0] }
    ]
  };
}

// 前缀断开：前面已灰、后面仍亮。不能按残留格子 exact 回拉。
var holed = E.progressFromTiming(s2Car([0, 0, 2048, 2048, 2048, 0, 0, 0]));
assert(holed.sector === 1 && holed.exact === false, 'holed S2 is a floor ' + JSON.stringify(holed));
assert(holed.hole === true, 'holed S2 reports hole');
assert(holed.doneSegs === 0, 'holes do not count residual lit cells as doneSegs');
near(holed.frac, 1 / 3 + 0.01, 0.03, 'holed S2 uses sector floor');
assert(holed.frac < 1 / 3 + 3 / 8 / 3 - 0.02, 'holed S2 does not exact-pull from residual cells');

var midHole = E.progressFromTiming(s2Car([2048, 2048, 0, 2048, 2048, 0, 0, 0]));
assert(midHole.sector === 1 && midHole.exact === false, 'broken prefix is not exact ' + JSON.stringify(midHole));
assert(midHole.hole === true, 'gap after a prefix is a hole');
near(midHole.frac, 1 / 3 + 0.01, 0.03, 'broken prefix uses sector floor not residual cells');

var lit4 = E.progressFromTiming(s2Car([2048, 2048, 2048, 2048, 0, 0, 0, 0]));
assert(lit4.sector === 1 && lit4.exact && lit4.doneSegs === 4, 'contiguous prefix of 4 is exact');
var faded3 = E.progressFromTiming(s2Car([2048, 2048, 2048, 0, 0, 0, 0, 0]));
assert(faded3.exact && faded3.doneSegs === 3, 'shortened contiguous prefix is still a snapshot of 3');
assert(faded3.frac < lit4.frac, 'raw frac drops when the prefix shortens');
var keptFade = E.ratchetLapProgress(lit4, faded3, false);
assert(keptFade.exact === false && keptFade.doneSegs === 4, 'same-lap ratchet keeps doneSegs');
near(keptFade.frac, lit4.frac, 1e-9, 'same-lap ratchet keeps measured frac');
var lapReset = E.ratchetLapProgress(lit4, newLap, false);
assert(lapReset.sector === 0 && lapReset.doneSegs === 2, 'sector wrap to S1 is a lap reset ' + JSON.stringify(lapReset));

var quali = E.planField([
  { number: 1, tla: 'VER', position: 1, gap: '+0.200', sectors: [{ value: '', segments: [] }, {}, {}] },
  { number: 44, tla: 'HAM', position: 2, gap: '+0.800', inPit: true, sectors: [{}, {}, {}] }
], 'Qualifying', 'Started');
assert(quali.raceGaps === false, 'quali plan');
assert(quali.cars[1].pit === true && quali.cars[1].mode === 'pit', 'quali pit');
assert(quali.cars[0].mode === 'grid', 'no sector yet is grid ' + quali.cars[0].mode);

var race = E.planField([
  {
    number: 1, tla: 'VER', position: 1, gap: 'LEADER', bestLap: '1:30.000',
    sectors: [
      { value: '30.000', segments: [2048, 2048, 2048] },
      { value: '', segments: [2048, 0, 0] },
      { value: '', segments: [] }
    ]
  },
  {
    number: 16, tla: 'LEC', position: 2, gap: '+1.500', bestLap: '1:30.200',
    sectors: [
      { value: '30.100', segments: [] },
      { value: '', segments: [] },
      { value: '', segments: [] }
    ]
  },
  {
    number: 55, tla: 'SAI', position: 3, gap: '+1 LAP', bestLap: '1:31.000',
    sectors: [
      { value: '30.000', segments: [2048, 2048] },
      { value: '31.000', segments: [2048] },
      { value: '', segments: [0, 0] }
    ]
  }
], 'Race', 'Green');
assert(race.raceGaps === true, 'race gaps on');
near(race.lapSeconds, 90, 0.01, 'ref lap');
assert(race.cars[1].mode === 'floor' || race.cars[1].mode === 'sector',
  'lec own-sector window ' + race.cars[1].mode);
assert(race.cars[1].frac <= race.cars[1].cap + 1e-9, 'lec clamped to own cap');
assert(race.cars[1].doneSegs === 0, 'lec has not lit S2 minis');
assert(race.cars[1].frac < race.cars[0].frac + 0.05, 'lec not gap-pulled level with leader');
assert(race.cars[2].mode !== 'gap', 'lapped car not gap ' + race.cars[2].mode);
assert(race.cars[2].sector === undefined || race.cars[2].mode === 'sector' || race.cars[2].mode === 'floor', 'sai own sectors');

function crashS2Segs(done) {
  var segs = [];
  var i;
  for (i = 0; i < 8; i++) segs.push(i < done ? 2048 : 0);
  return [
    { value: '30.000', segments: [2048, 2048, 2048] },
    { value: '32.000', segments: segs },
    { value: '', segments: [0, 0, 0, 0] }
  ];
}

// 撞车：差距仍显示，本车赛段不更新 → 留在本格，不跟 gap 走、也不 stale-freeze。
var crashLeader0 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 12, bestLap: '1:30.000',
  sectors: crashS2Segs(4)
};
var crashPer0 = {
  number: 11, tla: 'PER', position: 4, gap: '+8.500', numberOfLaps: 12, bestLap: '1:31.000',
  sectors: crashS2Segs(2), stopped: false
};
var crashPlan0 = E.planField([crashLeader0, crashPer0], 'Race', 'Green');
assert(crashPlan0.cars[1].mode === 'sector', 'pre-crash PER uses own-sector window');
near(crashPlan0.cars[1].frac, (1 + 2 / 8) / 3, 0.02, 'pre-crash PER at S2 mini edge');

var crashLeader1 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 12, bestLap: '1:30.000',
  sectors: crashS2Segs(6)
};
var crashPer1 = {
  number: 11, tla: 'PER', position: 4, gap: '+8.500', numberOfLaps: 12, bestLap: '1:31.000',
  sectors: crashS2Segs(2), stopped: false
};
var crashPlan1 = E.planField([crashLeader1, crashPer1], 'Race', 'Green', null, crashPlan0);
assert(!crashPlan1.cars[1].hold && crashPlan1.cars[1].mode === 'sector',
  'one-frame sector lag still own-sector, no stale-freeze');

var crashLeader2 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 12, bestLap: '1:30.000',
  sectors: crashS2Segs(7)
};
var crashPer2 = {
  number: 11, tla: 'PER', position: 4, gap: '+8.500', numberOfLaps: 12, bestLap: '1:31.000',
  sectors: crashS2Segs(2), stopped: false
};
var crashPlan2 = E.planField([crashLeader2, crashPer2], 'Race', 'Green', null, crashPlan1);
assert(!crashPlan2.cars[1].hold && crashPlan2.cars[1].mode === 'sector',
  'stale sectors do not hard-freeze PER');
near(crashPlan2.cars[1].frac, (1 + 2 / 8) / 3, 0.02, 'PER stays at S2 mini-sector edge');
var crashFollowGap = E.wrap01(crashPlan2.cars[0].frac - 8.5 / 90);
assert(Math.abs(crashPlan2.cars[1].frac - crashFollowGap) > 0.02, 'PER does not trail leader gap');

var crashSt = null;
var crashPrevShown = null;
for (var crashT = 0; crashT <= 3000; crashT += 500) {
  crashSt = E.stepMotion(crashSt, crashPlan2.cars[1].frac, crashPlan2.cars[1].cap, crashT, 90000, false, {
    exact: crashPlan2.cars[1].exact, lapScale: crashPlan2.cars[1].lapScale,
    sector: crashPlan2.cars[1].sector, doneSegs: crashPlan2.cars[1].doneSegs
  });
  var crashShown = E.sampleMotion(crashSt, crashT, 90000, false);
  assert(!crashSt.hold, 'stale-gap follower keeps cruising, not hold at ' + crashT);
  if (crashPrevShown != null) {
    assert(E.wrapDelta(crashShown - crashPrevShown) > -0.001,
      'stale-sector follower advances at ' + crashT);
  }
  crashPrevShown = crashShown;
}

// 领头刚亮新格、跟车赛段晚一拍：仍 gap，不回拽。
var lagLeader0 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 8, bestLap: '1:30.000',
  sectors: crashS2Segs(4)
};
var lagFollow0 = {
  number: 16, tla: 'LEC', position: 2, gap: '+1.800', numberOfLaps: 8, bestLap: '1:30.200',
  sectors: crashS2Segs(3)
};
var lagPlan0 = E.planField([lagLeader0, lagFollow0], 'Race', 'Green');
var lagLeader1 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 8, bestLap: '1:30.000',
  sectors: crashS2Segs(6)
};
var lagFollow1 = {
  number: 16, tla: 'LEC', position: 2, gap: '+1.800', numberOfLaps: 8, bestLap: '1:30.200',
  sectors: crashS2Segs(3)
};
var lagPlan1 = E.planField([lagLeader1, lagFollow1], 'Race', 'Green', null, lagPlan0);
assert((lagPlan1.cars[1].mode === 'sector' || lagPlan1.cars[1].mode === 'floor') && !lagPlan1.cars[1].hold,
  'leader mini tick without follower hard-freeze');
var lagSt = null;
var lagPrevShown = null;
for (var lagT = 0; lagT <= 3000; lagT += 500) {
  lagSt = E.stepMotion(lagSt, lagPlan1.cars[1].frac, lagPlan1.cars[1].cap, lagT, 90000, false, {
    exact: true, lapScale: lagPlan1.cars[1].lapScale
  });
  var lagShown = E.sampleMotion(lagSt, lagT, 90000, false);
  assert(lagSt.easeTo == null, 'unsynced follower has no backward ease at ' + lagT);
  if (lagPrevShown != null) {
    assert(E.wrapDelta(lagShown - lagPrevShown) > -0.001,
      'unsynced follower does not snap back at ' + lagT + ' from ' + lagPrevShown);
  }
  lagPrevShown = lagShown;
}

// hold 解除：进行中的后向 ease 不继续拉回。
var releaseHold = E.stepMotion(null, 0.40, 0.44, 0, 90000, false, { exact: true });
E.rebaseMotion(releaseHold, 0.48, 0);
releaseHold = E.stepMotion(releaseHold, 0.40, 0.44, 100, 90000, false, { exact: true, hold: true });
assert(releaseHold.easeTo != null, 'precondition: stop hold starts ease');
var releaseMid = E.sampleMotion(releaseHold, 200, 90000, false);
releaseHold = E.stepMotion(releaseHold, 0.55, 0.58, 200, 90000, false, { exact: true, hold: false });
assert(releaseHold.easeTo == null, 'hold end clears in-flight rearward ease');
var releaseShown = E.sampleMotion(releaseHold, 300, 90000, false);
assert(releaseShown + 1e-6 >= releaseMid - 0.02, 'after hold end dot chases forward not backward');

// 领跑多一圈、事故车圈数不变 → 同样冻住。
var lapLeader0 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 20, bestLap: '1:30.000',
  sectors: crashS2Segs(8)
};
var lapPer0 = {
  number: 11, tla: 'PER', position: 4, gap: '+25.000', numberOfLaps: 19, bestLap: '1:31.000',
  sectors: crashS2Segs(2), stopped: false
};
var lapPlan0 = E.planField([lapLeader0, lapPer0], 'Race', 'Green');
var lapLeader1 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 21, bestLap: '1:30.000',
  sectors: crashS2Segs(2)
};
var lapPer1 = {
  number: 11, tla: 'PER', position: 4, gap: '+25.000', numberOfLaps: 19, bestLap: '1:31.000',
  sectors: crashS2Segs(2), stopped: false
};
var lapPlan1 = E.planField([lapLeader1, lapPer1], 'Race', 'Green', null, lapPlan0);
assert(lapPlan1.cars[1].hold === true, 'lap stall holds PER');

// 正常跟差距的车：赛段还在走，仍用 gap。
var normLeader0 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 5, bestLap: '1:30.000',
  sectors: crashS2Segs(3)
};
var normLec0 = {
  number: 16, tla: 'LEC', position: 2, gap: '+1.200', numberOfLaps: 5, bestLap: '1:30.200',
  sectors: crashS2Segs(2)
};
var normPlan0 = E.planField([normLeader0, normLec0], 'Race', 'Green');
var normLeader1 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 5, bestLap: '1:30.000',
  sectors: crashS2Segs(5)
};
var normLec1 = {
  number: 16, tla: 'LEC', position: 2, gap: '+1.400', numberOfLaps: 5, bestLap: '1:30.200',
  sectors: crashS2Segs(3)
};
var normPlan1 = E.planField([normLeader1, normLec1], 'Race', 'Green', null, normPlan0);
assert((normPlan1.cars[1].mode === 'sector' || normPlan1.cars[1].mode === 'floor') && !normPlan1.cars[1].hold,
  'LEC still own-sector');
assert(normPlan1.cars[1].frac <= normPlan1.cars[1].cap + 1e-9, 'LEC within sector cap');
assert(normPlan1.cars[1].doneSegs >= 3, 'LEC own minis advanced');

// 未标 Started 时停车仍 hold（非绿旗全速判定）。
assert(E.planField([
  { number: 11, tla: 'PER', position: 4, gap: '+12.000', stopped: true, bestLap: '1:31.000', sectors: crashS2Segs(3) },
  { number: 1, tla: 'VER', position: 1, gap: 'LEADER', bestLap: '1:30.000', sectors: crashS2Segs(4) }
], 'Race', 'Green').cars[0].hold === true, 'explicit stopped still hold');

var greenRun = 'Started Race Green';
var outLeader0 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 30, bestLap: '1:30.000',
  sectors: crashS2Segs(4)
};
var outLin0 = {
  number: 11, tla: 'PER', position: 8, gap: '', numberOfLaps: 29, stopped: true,
  bestLap: '1:31.000', sectors: crashS2Segs(2)
};
var outPlan0 = E.planField([outLeader0, outLin0], 'Race', greenRun);
assert(outPlan0.cars[1].hold === true && !outPlan0.cars[1].hide, 'first tick stopped green may hold');

var outLeader1 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 30, bestLap: '1:30.000',
  sectors: crashS2Segs(6)
};
var outLin1 = {
  number: 11, tla: 'PER', position: 8, gap: '—', numberOfLaps: 29, stopped: true,
  bestLap: '1:31.000', sectors: crashS2Segs(2)
};
var outPlan1 = E.planField([outLeader1, outLin1], 'Race', greenRun, null, outPlan0);
assert(outPlan1.cars[1].hide === true && !outPlan1.cars[1].hold, 'green stopped empty gap hides marker');
assert(!outPlan1.cars[0].hide, 'leader still visible');

// 领先进度本帧未变时仍保持 hide（修复 PER/LIN 闪一下又回来的 flicker）。
var outLeader2 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 30, bestLap: '1:30.000',
  sectors: crashS2Segs(6)
};
var outLin2 = {
  number: 11, tla: 'PER', position: 8, gap: '—', numberOfLaps: 29, stopped: true,
  bestLap: '1:31.000', sectors: crashS2Segs(2)
};
var outPlan2 = E.planField([outLeader2, outLin2], 'Race', greenRun, null, outPlan1);
assert(outPlan2.cars[1].hide === true && !outPlan2.cars[1].hold, 'sticky hide when leader timing unchanged');

// holdField：绿旗 sticky 隐藏的停车点在 Finalised 仍隐藏；正常完赛照开仍显示。
var finLeader0 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 58, bestLap: '1:30.000',
  sectors: crashS2Segs(4)
};
var finLin0 = {
  number: 14, tla: 'LIN', position: 20, gap: '', numberOfLaps: 19, stopped: true,
  bestLap: '1:31.000', sectors: crashS2Segs(2)
};
var finGreen0 = E.planField([finLeader0, finLin0], 'Race', greenRun);
var finLeader1 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 58, bestLap: '1:30.000',
  sectors: crashS2Segs(6)
};
var finLin1 = {
  number: 14, tla: 'LIN', position: 20, gap: '—', numberOfLaps: 19, stopped: true,
  bestLap: '1:31.000', sectors: crashS2Segs(2)
};
var finGreen1 = E.planField([finLeader1, finLin1], 'Race', greenRun, null, finGreen0);
assert(finGreen1.cars[1].hide === true, 'precheck LIN hidden under green sticky');
var finLeader2 = Object.assign({}, finLeader1, { sectors: crashS2Segs(6) });
var finLin2 = Object.assign({}, finLin1, { sectors: crashS2Segs(2) });
var finPlanGreen = E.planField([finLeader2, finLin2], 'Race', greenRun, null, finGreen1);
assert(finPlanGreen.cars[1].hide === true, 'sticky hide before finalised');
var finPlanFinalised = E.planField([finLeader2, finLin2], 'Race', 'Finalised Race', null, finPlanGreen);
assert(finPlanFinalised.holdField === true, 'finalised sets holdField');
assert(finPlanFinalised.cars[0].hide === false && !finPlanFinalised.cars[0].pit,
  'visible finisher stays on map not inPit');
assert(finPlanFinalised.cars[1].hide === true && !finPlanFinalised.cars[1].hold,
  'stopped sticky hide survives session end');

var finRefreshLin = {
  number: 14, tla: 'LIN', position: 20, gap: '—', numberOfLaps: 19, stopped: true,
  inPit: false, bestLap: '1:31.000', sectors: crashS2Segs(2)
};
var finRefreshLeader = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 58, bestLap: '1:30.000',
  sectors: crashS2Segs(6)
};
var finRefreshPlan = E.planField([finRefreshLeader, finRefreshLin], 'Race', 'Finalised Race');
assert(finRefreshPlan.cars[1].hide === true, 'refresh after finalised hides stopped cleared-gap car');
assert(finRefreshPlan.cars[1].pit === false, 'session end does not fake inPit for stopped');

var racing = E.planField([normLeader1, normLec1], 'Race', greenRun, null, normPlan0);
assert(!racing.cars[0].hide && !racing.cars[1].hide, 'circulating cars stay visible');

var scRun = 'Started Race Safety Car';
var scLeader0 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 12, bestLap: '1:30.000',
  sectors: crashS2Segs(3)
};
var scPer0 = {
  number: 11, tla: 'PER', position: 4, gap: '', numberOfLaps: 12, stopped: true,
  bestLap: '1:31.000', sectors: crashS2Segs(2)
};
var scPlan0 = E.planField([scLeader0, scPer0], 'Race', scRun);
var scLeader1 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 12, bestLap: '1:30.000',
  sectors: crashS2Segs(5)
};
var scPer1 = {
  number: 11, tla: 'PER', position: 4, gap: '', numberOfLaps: 12, stopped: true,
  bestLap: '1:31.000', sectors: crashS2Segs(2)
};
var scPlan1 = E.planField([scLeader1, scPer1], 'Race', scRun, null, scPlan0);
assert(!scPlan1.cars[1].hide && scPlan1.cars[1].hold === true, 'under SC stopped stays on outline');

var scEndLeader = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 12, bestLap: '1:30.000',
  sectors: crashS2Segs(5)
};
var scEndPer = {
  number: 11, tla: 'PER', position: 4, gap: '', numberOfLaps: 12, stopped: true,
  bestLap: '1:31.000', sectors: crashS2Segs(2)
};
var scEndPlan = E.planField([scEndLeader, scEndPer], 'Race', 'Finalised Race', null, scPlan1);
assert(scEndPlan.holdField === true, 'SC field finalised hold');
assert(!scEndPlan.cars[1].hide && scEndPlan.cars[1].hold === true,
  'SC outline stopped stays visible when session ends');

// 正赛 / 冲刺 Inactive 无计时时 standby；Started 或迷你赛段更新时仍跟计时。
var preGridCars = [
  { number: 1, tla: 'VER', position: 1, gap: 'LEADER', sectors: [{ value: '', segments: [] }, {}, {}] },
  { number: 16, tla: 'LEC', position: 2, gap: '+0.000', sectors: [{}, {}, {}] }
];
var preInactive = E.planField(preGridCars, 'Race', 'Inactive Race');
assert(preInactive.standby === true && preInactive.cars[0].mode === 'grid', 'inactive empty timing is standby grid');
var preSt = E.stepMotion(null, preInactive.cars[0].frac, preInactive.cars[0].cap, 0, 90000, true, { exact: false });
preSt = E.stepMotion(preSt, preInactive.cars[0].frac, preInactive.cars[0].cap, 5000, 90000, true, { exact: false });
near(E.sampleMotion(preSt, 15000, 90000, true), preInactive.cars[0].frac, 1e-9, 'standby frozen motion');

var formationCar = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER',
  sectors: [
    { value: '', segments: [2048, 2048, 0, 0, 0, 0, 0, 0] },
    { value: '', segments: [] },
    { value: '', segments: [] }
  ]
};
var formation = E.planField([formationCar], 'Race', 'Started Race');
assert(formation.standby === false, 'started formation not standby');
var formSt = E.stepMotion(null, formation.cars[0].frac, formation.cars[0].cap, 0, 90000, false, { exact: formation.cars[0].exact });
formSt = E.stepMotion(formSt, formation.cars[0].frac, formation.cars[0].cap, 1000, 90000, false, { exact: formation.cars[0].exact });
assert(E.sampleMotion(formSt, 4000, 90000, false) > formation.cars[0].frac + 0.001, 'formation lap still integrates');
assert(E.planField([formationCar], 'Race', 'Inactive Race').standby === false, 'inactive with mini-sectors still live');
assert(E.planField(preGridCars, 'Race', 'Red Flag Inactive Race').pace === 0, 'red flag plan pace');

// 场次结束：冻结估计时钟，完赛车不冒充 inPit；轮廓上的点仍按完赛瞬间位置。
var postRaceCar = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 58, bestLap: '1:30.000',
  inPit: false,
  sectors: [
    { value: '28.1', segments: [2048, 2048, 2048] },
    { value: '30.2', segments: [2048, 2048, 2048, 2048, 2048, 2048, 2048, 2048] },
    { value: '29.4', segments: [2048, 2048, 2048, 2048] }
  ]
};
assert(E.sessionLifecyclePhase('Finalised Race') === 'finalised', 'finalised phase');
assert(E.sessionLifecyclePhase('Finished Race') === 'finished', 'finished phase');
assert(E.sessionLifecyclePhase('Ends Sprint') === 'ends', 'ends phase');
var finalisedPlan = E.planField([postRaceCar], 'Race', 'Finalised Race');
assert(finalisedPlan.holdField === true, 'finalised race holds field');
assert(finalisedPlan.cars[0].pit === false, 'finished leader not forced into pit');
var finishedPlan = E.planField([postRaceCar], 'Race', 'Finished Race');
assert(finishedPlan.holdField === true, 'finished race holds field');
var endsPlan = E.planField([postRaceCar], 'Sprint', 'Ends Sprint');
assert(endsPlan.holdField === true, 'ends sprint holds field');
assert(E.planField([postRaceCar], 'Qualifying', 'Finalised Qualifying').holdField === false,
  'quali finalised does not hold field');

// 练习 / 排位：进行中停车 hold；结束后隐藏（gap 可非空）；新场次恢复显示。
var fpLeader = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', bestLap: '1:28.000',
  sectors: crashS2Segs(5)
};
var fpHamStopped = {
  number: 44, tla: 'HAM', position: 8, gap: '+2.100', stopped: true, bestLap: '1:29.000',
  sectors: crashS2Segs(2)
};
var fpLive = E.planField([fpLeader, fpHamStopped], 'Practice 2', 'Started Practice 2');
assert(fpLive.cars[1].hold === true && !fpLive.cars[1].hide, 'practice live stopped holds on outline');
var fpEnded = E.planField([fpLeader, fpHamStopped], 'Practice 2', 'Finished Practice 2');
assert(fpEnded.cars[1].hide === true && !fpEnded.cars[1].hold,
  'practice finished hides stopped even with gap');
assert(fpEnded.cars[1].pit === false, 'practice finished stopped not inPit');
var qualEnded = E.planField([fpLeader, fpHamStopped], 'Qualifying', 'Finalised Qualifying');
assert(qualEnded.cars[1].hide === true, 'quali finalised hides stopped on track');
var fpHamPit = Object.assign({}, fpHamStopped, { inPit: true, gap: 'IN PIT' });
var fpEndedPit = E.planField([fpLeader, fpHamPit], 'Practice 2', 'Ends Practice 2');
assert(fpEndedPit.cars[1].pit === true && !fpEndedPit.cars[1].hide,
  'ended session stopped in pit stays pit not outline-hide');
var fpNewSession = E.planField([fpLeader, fpHamStopped], 'Practice 3', 'Started Practice 3',
  null, fpEnded);
assert(fpNewSession.cars[1].hold === true && !fpNewSession.cars[1].hide,
  'new practice session shows stopped again');

var endSt = E.stepMotion(null, finalisedPlan.cars[0].frac, finalisedPlan.cars[0].cap, 0, 90000, true,
  { exact: finalisedPlan.cars[0].exact });
endSt = E.stepMotion(endSt, finalisedPlan.cars[0].frac, finalisedPlan.cars[0].cap, 2000, 90000, true,
  { exact: finalisedPlan.cars[0].exact });
var endLater = E.sampleMotion(endSt, 15000, 90000, true);
near(endLater, endSt.anchor, 1e-9, 'session-end frozen motion');

// 方格旗 in-lap：计时仍在走时别冻；停住后才冻。
var cheqLeader0 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', numberOfLaps: 57, bestLap: '1:30.000',
  sectors: crashS2Segs(3)
};
var cheqP2 = {
  number: 16, tla: 'LEC', position: 2, gap: '+1.200', numberOfLaps: 57, bestLap: '1:31.000',
  sectors: crashS2Segs(2)
};
var cheqPlan0 = E.planField([cheqLeader0, cheqP2], 'Race', 'Started Race CHEQUERED');
var cheqLeader1 = Object.assign({}, cheqLeader0, { sectors: crashS2Segs(5) });
var cheqPlan1 = E.planField([cheqLeader1, cheqP2], 'Race', 'Started Race CHEQUERED', null, cheqPlan0);
assert(cheqPlan1.holdField === false, 'chequered in-lap still advancing does not hold');
var cheqPlanStall = E.planField([cheqLeader1, cheqP2], 'Race', 'Started Race CHEQUERED', null, cheqPlan1);
assert(cheqPlanStall.holdField === true, 'chequered with stalled timing holds field');

// 运动：目标不变时继续往前走，不要被每秒的重复测量拉回。
var st = E.stepMotion(null, 0.2, 0.33, 0, 90000, false, { exact: true });
st = E.stepMotion(st, 0.2, 0.33, 1000, 90000, false, { exact: true });
var moved = E.sampleMotion(st, 3000, 90000, false);
near(moved, 0.2 + 3 / 90, 0.012, 'integrates across unchanged targets');

// 迷你赛段褪色：不要把车拉回赛段起点。
st = E.stepMotion(null, 0.5, 0.6, 0, 90000, false, { exact: true });
var mid = E.sampleMotion(st, 2000, 90000, false);
st = E.stepMotion(st, 0.34, 0.66, 2000, 90000, false, { exact: false });
var kept = E.sampleMotion(st, 2000, 90000, false);
assert(kept > 0.45, 'aged segments do not rewind ' + kept + ' from ' + mid);

// 进站冻在当前进度。
st = E.stepMotion(null, 0.42, 0.55, 0, 90000, false, { exact: true });
st = E.stepMotion(st, 0.99, 0.99, 1000, 90000, false, { exact: true, pit: true });
var parked = E.sampleMotion(st, 8000, 90000, false);
near(parked, 0.42 + 1 / 90, 0.02, 'pit holds entry frac');
assert(st.pit === true, 'pit flag');

// 迷你赛段向前跳一格时，同一时刻不要瞬移，沿弧线滑过去。
var glide = E.stepMotion(null, 0.2, 0.28, 5000, 90000, false, { exact: true });
glide = E.stepMotion(glide, 0.24, 0.32, 5000, 90000, false, { exact: true });
var atTick = E.sampleMotion(glide, 5000, 90000, false);
near(atTick, 0.2, 0.005, 'mini-sector tick does not jump');
var midGlide = E.sampleMotion(glide, 5180, 90000, false);
assert(midGlide > 0.205 && midGlide < 0.235, 'glides toward new mini-sector ' + midGlide);

var scaled = E.stepMotion(null, 0.4, 0.5, 0, 90000, false, { exact: true, lapScale: 1 });
var midScale = E.sampleMotion(scaled, 3000, 90000, false);
scaled = E.stepMotion(scaled, 0.4, 0.5, 3000, 90000, false, { exact: true, lapScale: 1.3 });
var heldScale = E.sampleMotion(scaled, 3000, 90000, false);
near(heldScale, midScale, 0.002, 'lap scale change does not jump');

var slow = E.planField([{
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', lastLap: '1:40.000', bestLap: '1:30.000',
  sectors: [
    { value: '', segments: [2048, 0, 0] },
    { value: '', segments: [] },
    { value: '', segments: [] }
  ]
}], 'Practice 3', 'Started');
near(slow.cars[0].lapScale, 100 / 90, 0.02, 'coast at own last lap');
near(slow.cars[0].frac, (1 / 3) / 3, 0.001, 'practice frac follows first lit mini-sector');

var onLine = E.packOffset(0, false);
assert(onLine.n === 0 && onLine.t === 0, 'first car sits on the arc');
var bunched = E.packOffset(5, false);
assert(bunched.n === 0 && bunched.t === 0, 'bunched on-track cars share the centerline');
var pit0 = E.packOffset(0, true);
assert(pit0.n > 0 && pit0.n <= 16 && pit0.t === 0, 'pit car is a small inward offset');
var midLap = E.stepMotion(null, 0.4, 0.5, 0, 90000, false, { exact: true });
midLap = E.stepMotion(midLap, 0.01, 0.1, 2000, 90000, false, { exact: true, freshLap: true });
var stayed = E.sampleMotion(midLap, 2000, 90000, false);
assert(stayed > 0.35, 'full strips mid-lap do not snap to the line ' + stayed);

var fin = E.stepMotion(null, 0.96, 0.99, 0, 90000, false, { exact: true });
fin = E.stepMotion(fin, 0.01, 0.1, 1000, 90000, false, { exact: true, freshLap: true });
var crossing = E.sampleMotion(fin, 1000, 90000, false);
assert(crossing > 0.9, 'finish stays near the line at the tick ' + crossing);
var crossed = E.sampleMotion(fin, 1700, 90000, false);
assert(crossed < 0.08, 'finish eases across the line ' + crossed);

near(E.ratchetCap(0.50, 0.425, false), 0.50, 1e-9, 'ratchet keeps previous on tighten');
near(E.ratchetCap(0.50, 0.55, false), 0.55, 1e-9, 'ratchet takes a forward cap');
near(E.ratchetCap(0.50, 0.30, false), 0.30, 1e-9, 'ratchet allows a large rewind');
near(E.ratchetCap(0.95, 0.08, false), 0.08, 1e-9, 'ratchet rolls forward through S/F');
near(E.ratchetCap(0.10, 0.99, false), 0.10, 1e-9, 'ratchet ignores a backward wrap flicker');
near(E.ratchetCap(0.50, 0.40, true), 0.40, 1e-9, 'ratchet reset allows a lower cap');
assert(E.ratchetCap(0.50, null, false) === 0.50, 'null measurement keeps previous cap');

// 外推超前后，新采样略落后或把 cap 收紧：这一拍不能沿轮廓回退。
var coast = E.stepMotion(null, 0.40, 0.50, 0, 90000, false, { exact: true });
var coastShown = E.sampleMotion(coast, 3000, 90000, false);
assert(coastShown > 0.42, 'precondition: coasted past the tighter cap ' + coastShown);
coast = E.stepMotion(coast, 0.41, 0.425, 3000, 90000, false, { exact: true });
near(coast.cap, 0.50, 0.001, 'tighter measurement does not lower the ratcheted cap');
var heldCoast = E.sampleMotion(coast, 3000, 90000, false);
assert(heldCoast + 1e-6 >= coastShown, 'tighter cap does not yank ' + heldCoast + ' from ' + coastShown);
var heldLater = E.sampleMotion(coast, 3600, 90000, false);
assert(E.wrapDelta(heldLater - heldCoast) > 0.001, 'leftover cap room still moves forward ' + heldLater + ' from ' + heldCoast);
assert(heldLater < heldCoast + 0.6 / 90 + 0.002, 'does not jump past lap pace after tighten');

// 同一采样反复进来时，车仍应停在官方 cap 附近，不能一层层 bleed 出去。
var pinned = E.stepMotion(null, 0.20, 0.22, 0, 90000, false, { exact: true });
var pinT;
for (pinT = 1000; pinT <= 8000; pinT += 1000) {
  pinned = E.stepMotion(pinned, 0.20, 0.22, pinT, 90000, false, { exact: true });
}
var pinShown = E.sampleMotion(pinned, 8000, 90000, false);
assert(pinShown < 0.22 + E.HOLD_BACK,
  'repeated samples stay inside HOLD_BACK ' + pinShown);
assert(pinShown > 0.20 + 8 / 90 - 0.025,
  'kept ~1× cruise for 8s at pinned cap ' + pinShown);
assert(pinned.coasting === false, 'waiting at cap does not enter deep coast');

// 迷你赛段褪了再点亮：exact 目标回到旧格子，cap 收紧，也不回退。
var fade = E.stepMotion(null, 0.50, 0.515, 0, 90000, false, { exact: true });
var fadeMid = E.sampleMotion(fade, 2000, 90000, false);
fade = E.stepMotion(fade, 0.343, 0.40, 2000, 90000, false, { exact: false });
var fadeFloor = E.sampleMotion(fade, 2000, 90000, false);
assert(fadeFloor + 1e-6 >= fadeMid, 'faded strips keep the coasted dot ' + fadeFloor);
var fadeLater = E.sampleMotion(fade, 4000, 90000, false);
fade = E.stepMotion(fade, 0.50, 0.515, 4000, 90000, false, { exact: true });
var fadeBack = E.sampleMotion(fade, 4000, 90000, false);
assert(fadeBack + 1e-6 >= fadeLater, 'restored mini-sectors do not yank ' + fadeBack + ' from ' + fadeLater);

function stepFromProg(st, prog, now) {
  return E.stepMotion(st, prog.frac, prog.cap, now, 90000, false, {
    exact: prog.exact,
    sector: prog.sector,
    doneSegs: prog.doneSegs,
    freshLap: prog.freshLap
  });
}

// 前缀 4→3 仍 exact：同圈棘轮，画面不回退。
var prefix4 = E.progressFromTiming(s2Car([2048, 2048, 2048, 2048, 0, 0, 0, 0]));
var prefixSt = stepFromProg(null, prefix4, 0);
var prefixShown = E.sampleMotion(prefixSt, 400, 90000, false);
var prefix3 = E.progressFromTiming(s2Car([2048, 2048, 2048, 0, 0, 0, 0, 0]));
assert(prefix3.exact && prefix3.doneSegs === 3 && prefix3.frac < prefix4.frac, 'raw 4→3 still exact');
prefixSt = stepFromProg(prefixSt, prefix3, 400);
var prefixKept = E.sampleMotion(prefixSt, 400, 90000, false);
assert(prefixKept + 1e-6 >= prefixShown, 'fading prefix 4→3 does not rewind display ' + prefixKept + ' from ' + prefixShown);
assert(prefixSt.doneSegs === 4, 'motion keeps ratcheted doneSegs after 4→3');
assert(prefixSt.easeTo == null, '4→3 fade does not start a HOLD_BACK ease');

// 前缀缩短超过 HOLD_BACK（7→1）也不回退。
var prefix7 = E.progressFromTiming(s2Car([2048, 2048, 2048, 2048, 2048, 2048, 2048, 0]));
var holdSt = stepFromProg(null, prefix7, 0);
var holdShown = E.sampleMotion(holdSt, 200, 90000, false);
var prefix1 = E.progressFromTiming(s2Car([2048, 0, 0, 0, 0, 0, 0, 0]));
assert(prefix1.exact && prefix1.doneSegs === 1, 'raw 7→1 still exact');
assert(prefix7.frac - prefix1.frac > E.HOLD_BACK, '7→1 drop exceeds HOLD_BACK');
holdSt = stepFromProg(holdSt, prefix1, 200);
var holdKept = E.sampleMotion(holdSt, 200, 90000, false);
assert(holdKept + 1e-6 >= holdShown, 'prefix fade beyond HOLD_BACK does not rewind ' + holdKept);
assert(holdSt.easeTo == null, 'prefix fade does not ease back to the shortened cell');
assert(holdSt.doneSegs === 7, 'doneSegs ratchet survives a HOLD_BACK-sized fade');

// 空洞：exact false，残留亮格不拉画面。
var holeProg = E.progressFromTiming(s2Car([0, 0, 2048, 2048, 2048, 0, 0, 0]));
assert(holeProg.exact === false && holeProg.hole, 'live hole snapshot is not exact');
var holeSt = stepFromProg(null, prefix4, 0);
var holeShown = E.sampleMotion(holeSt, 300, 90000, false);
holeSt = stepFromProg(holeSt, holeProg, 300);
var holeKept = E.sampleMotion(holeSt, 300, 90000, false);
assert(holeKept + 1e-6 >= holeShown, 'holed leftover cells do not exact-rewind ' + holeKept);
assert(holeSt.easeTo == null, 'hole floor does not HOLD_BACK ease');
assert(E.wrapDelta(holeKept - holeProg.frac) > 0.05, 'display stays ahead of the hole floor');

// 换圈 / 进站仍允许不连续。
var rollSt = stepFromProg(null, prefix4, 0);
E.sampleMotion(rollSt, 500, 90000, false);
rollSt = stepFromProg(rollSt, newLap, 500);
assert(rollSt.easeTo != null || E.wrapDelta(newLap.frac - prefix4.frac) > -E.HOLD_BACK,
  'lap sector wrap may ease or jump');
var rollMid = E.sampleMotion(rollSt, 900, 90000, false);
assert(rollMid < prefix4.frac - 0.05, 'lap rollover is allowed to leave S2 ' + rollMid);

var pitJump = stepFromProg(null, prefix4, 0);
var pitBefore2 = E.sampleMotion(pitJump, 400, 90000, false);
pitJump = E.stepMotion(pitJump, 0.90, 0.95, 400, 90000, false, {
  exact: true, pit: true, sector: prefix4.sector, doneSegs: prefix4.doneSegs
});
near(E.sampleMotion(pitJump, 400, 90000, false), pitBefore2, 0.002, 'pit still freezes on fade-aware flags');
assert(pitJump.pit === true, 'pit flag still sticks');

var fadePlan0 = E.planField([s2Car([2048, 2048, 2048, 2048, 0, 0, 0, 0])], 'Practice 1', 'Started');
var fadePlan1 = E.planField([s2Car([2048, 2048, 2048, 0, 0, 0, 0, 0])], 'Practice 1', 'Started', null, fadePlan0);
near(fadePlan1.cars[0].frac, fadePlan0.cars[0].frac, 1e-9, 'planField same-lap ratchet keeps leader frac');
assert(fadePlan1.cars[0].exact === false, 'planField faded prefix is no longer exact');
assert(fadePlan1.cars[0].doneSegs === 4, 'planField keeps doneSegs');

var raceLead4 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', bestLap: '1:30.000',
  sectors: [
    { value: '30.000', segments: [2048, 2048, 2048] },
    { value: '', segments: [2048, 2048, 2048, 2048, 0, 0, 0, 0] },
    { value: '', segments: [] }
  ]
};
var raceLead3 = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', bestLap: '1:30.000',
  sectors: [
    { value: '30.000', segments: [2048, 2048, 2048] },
    { value: '', segments: [2048, 2048, 2048, 0, 0, 0, 0, 0] },
    { value: '', segments: [] }
  ]
};
function raceGapCar(gap) {
  return {
    number: 16, tla: 'LEC', position: 2, gap: gap, bestLap: '1:30.200',
    sectors: [{ value: '30.100', segments: [] }, { value: '', segments: [] }, { value: '', segments: [] }]
  };
}
var raceFade0 = E.planField([raceLead4, raceGapCar('+1.500')], 'Race', 'Green');
var raceFade1 = E.planField([raceLead3, raceGapCar('+1.500')], 'Race', 'Green', null, raceFade0);
near(raceFade1.cars[0].frac, raceFade0.cars[0].frac, 1e-9, 'race leader prefix fade does not drop frac');
near(raceFade1.cars[1].frac, raceFade0.cars[1].frac, 1e-9, 'race follower keeps ratcheted own-sector frac');

// 同格三车：interval 拉开，不叠在同一点。
function packS2(done) {
  var segs = [];
  var i;
  for (i = 0; i < 8; i++) segs.push(i < done ? 2048 : 0);
  return [
    { value: '30.000', segments: [2048, 2048, 2048] },
    { value: '31.000', segments: segs },
    { value: '', segments: [0, 0, 0, 0] }
  ];
}
var packPlan = E.planField([
  { number: 1, tla: 'VER', position: 1, gap: 'LEADER', bestLap: '1:30.000', sectors: packS2(6) },
  { number: 16, tla: 'LEC', position: 2, gap: '+2.000', interval: '+1.200', bestLap: '1:30.200', sectors: packS2(4) },
  { number: 44, tla: 'HAM', position: 3, gap: '+3.500', interval: '+1.500', bestLap: '1:30.400', sectors: packS2(4) }
], 'Race', 'Green');
assert(packPlan.cars[1].frac < packPlan.cars[0].frac - 0.005, 'P2 behind P1 after clamp');
assert(packPlan.cars[2].frac < packPlan.cars[1].frac - 0.0001, 'P3 behind P2 after clamp');
assert(Math.abs(packPlan.cars[1].frac - packPlan.cars[2].frac) > 0.0005, 'pack not stacked');
assert(packPlan.cars[1].frac <= packPlan.cars[1].cap + 1e-9, 'P2 respects cap');
assert(packPlan.cars[1].frac >= (1 + 4 / 8) / 3 - 0.001, 'P2 not before own mini floor');
assert(packPlan.cars[2].frac <= packPlan.cars[2].cap + 1e-9, 'P3 not beyond own cap');

// interval 不能把车推过赛段上限（想象中的下一格）。
var tightCapLead = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', bestLap: '1:30.000', sectors: packS2(8)
};
var tightCapFollow = {
  number: 16, tla: 'LEC', position: 2, gap: '+0.200', interval: '+0.050', bestLap: '1:30.200',
  sectors: packS2(2)
};
var tightPlan = E.planField([tightCapLead, tightCapFollow], 'Race', 'Green');
assert(tightPlan.cars[1].frac <= tightPlan.cars[1].cap + 1e-9, 'interval clamped at sector cap');
assert(tightPlan.cars[1].frac < tightPlan.cars[0].frac - 0.001, 'cannot jump into leader next cell');

// interval 不能把车拉回上一格下限之下。
var tightFloorFollow = {
  number: 16, tla: 'LEC', position: 2, gap: '+8.000', interval: '+7.000', bestLap: '1:30.200',
  sectors: packS2(5)
};
var tightFloorPlan = E.planField([
  { number: 1, tla: 'VER', position: 1, gap: 'LEADER', bestLap: '1:30.000', sectors: packS2(8) },
  tightFloorFollow
], 'Race', 'Green');
var tightOwnFloor = (1 + 5 / 8) / 3;
assert(tightFloorPlan.cars[1].frac + 1e-9 >= tightOwnFloor - 0.001,
  'huge interval does not pull below own mini floor');

assert(quali.raceGaps === false && quali.cars[0].mode === 'grid',
  'quali placement unchanged');

// 赛段 stale 不触发后向 ease（只有真后撤才 ease）。
var staleEaseSt = E.stepMotion(null, 0.42, 0.44, 0, 90000, false, {
  exact: true, sector: 1, doneSegs: 2
});
E.rebaseMotion(staleEaseSt, 0.43, 0);
staleEaseSt = E.stepMotion(staleEaseSt, 0.42, 0.44, 100, 90000, false, {
  exact: true, sector: 1, doneSegs: 2
});
assert(staleEaseSt.easeTo == null, 'stale sector target does not rearward ease');

// 正赛差距在 1s 一拍里抖动：外推点不能跟着 cap 往回夹。
function gapCar(gap) {
  return {
    number: 16, tla: 'LEC', position: 2, gap: gap, bestLap: '1:30.200',
    sectors: [{ value: '30.100', segments: [] }, { value: '', segments: [] }, { value: '', segments: [] }]
  };
}
var gapLeader = {
  number: 1, tla: 'VER', position: 1, gap: 'LEADER', bestLap: '1:30.000',
  sectors: [
    { value: '30.000', segments: [2048, 2048, 2048] },
    { value: '', segments: [2048, 2048, 2048, 2048, 0, 0, 0, 0] },
    { value: '', segments: [] }
  ]
};
var gapSt = null;
var gapPrev = null;
var gapTicks = ['+1.500', '+1.520', '+1.480', '+1.600', '+1.550', '+1.700'];
for (var gi = 0; gi < gapTicks.length; gi++) {
  var gapNow = gi * 1000;
  var gapPlan = E.planField([gapLeader, gapCar(gapTicks[gi])], 'Race', 'Green');
  var gapP = gapPlan.cars[1];
  gapSt = E.stepMotion(gapSt, gapP.frac, gapP.cap, gapNow, 90000, false, { exact: gapP.exact, lapScale: gapP.lapScale });
  var gapShown = E.sampleMotion(gapSt, gapNow, 90000, false);
  if (gapPrev != null) {
    assert(E.wrapDelta(gapShown - gapPrev) > -0.001,
      'gap tick ' + gapTicks[gi] + ' rolled back ' + gapShown + ' from ' + gapPrev);
  }
  gapPrev = gapShown;
}

// 迟到格更新：画面超前但目标并未真后撤一大截时，不回退、柔和减速前行。
var lateBatch = E.stepMotion(null, 0.50, 0.52, 0, 90000, false, { exact: true });
for (var lbT = 1000; lbT <= 6000; lbT += 1000) {
  lateBatch = E.stepMotion(lateBatch, 0.50, 0.52, lbT, 90000, false, { exact: true });
}
var lateBefore = E.sampleMotion(lateBatch, 6000, 90000, false);
lateBatch = E.stepMotion(lateBatch, 0.38, 0.40, 6000, 90000, false, { exact: true });
var lateTick = E.sampleMotion(lateBatch, 6000, 90000, false);
assert(lateBatch.easeTo == null, 'late batch behind paint does not start a backward ease');
assert(lateTick + 1e-6 >= lateBefore, 'late batch does not yank ' + lateTick + ' from ' + lateBefore);
var latePrev = lateTick;
var lateSlowSum = 0;
var lateSlowN = 0;
for (var lb = 6016; lb <= 7500; lb += 16) {
  var latePos = E.sampleMotion(lateBatch, lb, 90000, false);
  var lateStep = E.wrapDelta(latePos - latePrev);
  assert(lateStep >= -1e-9, 'late-batch coast rolled back at ' + lb);
  lateSlowSum += lateStep;
  lateSlowN++;
  latePrev = latePos;
}
var lateVisX = lateSlowN ? lateSlowSum / ((lateSlowN * 16) / 90000) : 0;
assert(lateVisX > 0.28 && lateVisX < 1.05,
  'late batch soft-decelerates forward visX=' + lateVisX);

// 超过约 0.12 圈的后撤仍然沿短弧收回（重置 / 大幅跳数）。
var rewind = E.stepMotion(null, 0.55, 0.62, 0, 90000, false, { exact: true });
rewind = E.stepMotion(rewind, 0.30, 0.36, 1000, 90000, false, { exact: true });
var rewindMid = E.sampleMotion(rewind, 1400, 90000, false);
assert(rewindMid < 0.52 && rewindMid > 0.30, 'large rearward sample still eases back ' + rewindMid);
var rewindEnd = E.sampleMotion(rewind, 2000, 90000, false);
near(rewindEnd, 0.30, 0.02, 'large rearward ease lands on the new sample');
near(rewind.cap, 0.36, 0.001, 'large rewind is allowed to lower the cap');

// 画面已经超过本拍测量 cap：不钉死，按衰减速度继续往前蹭。
var crawl = E.stepMotion(null, 0.40, null, 0, 90000, false, { exact: true });
var crawlShown = E.sampleMotion(crawl, 5000, 90000, false);
assert(crawlShown > 0.45, 'precondition: unbounded coast is ahead of a later cap ' + crawlShown);
crawl = E.stepMotion(crawl, 0.41, 0.43, 5000, 90000, false, { exact: true });
var crawlHeld = E.sampleMotion(crawl, 5000, 90000, false);
assert(crawlHeld + 1e-6 >= crawlShown, 'late cap behind paint does not yank ' + crawlHeld);
assert(crawl.coasting === true, 'enters coast when measurement sits slightly behind paint');
var crawlLater = E.sampleMotion(crawl, 6200, 90000, false);
assert(crawlLater > crawlHeld + 0.0004, 'coasts forward instead of freezing ' + crawlLater + ' from ' + crawlHeld);
assert(crawlLater < crawlHeld + 1200 / 90000, 'coast is slower than full lap pace ' + crawlLater);
var crawlLater2 = E.sampleMotion(crawl, 7400, 90000, false);
assert(crawlLater2 > crawlLater, 'coast keeps crawling on the next tick ' + crawlLater2);
assert(E.wrapDelta(crawlLater2 - crawlLater) <= E.wrapDelta(crawlLater - crawlHeld) + 1e-6,
  'coast speed decays ' + crawlLater2 + ' vs ' + crawlLater + ' vs ' + crawlHeld);

// 停车 / 进站仍冻住，不走 coast。
var stopped = E.stepMotion(null, 0.40, 0.42, 0, 90000, false, { exact: true });
stopped = E.stepMotion(stopped, 0.40, 0.42, 2000, 90000, false, { exact: true, hold: true });
var stoppedAt = E.sampleMotion(stopped, 2000, 90000, false);
var stoppedLater = E.sampleMotion(stopped, 8000, 90000, false);
near(stoppedLater, stoppedAt, 0.0005, 'hold still freezes');
assert(stopped.coasting === false, 'hold does not coast');

// 等下一格时已经巡航超前：停车应 ease 回最后一格，而不是冻在超前点。
var holdCruise = E.stepMotion(null, 0.40, 0.44, 0, 90000, false, { exact: true });
E.rebaseMotion(holdCruise, 0.48, 0);
holdCruise.cap = 0.44;
holdCruise = E.stepMotion(holdCruise, 0.40, 0.44, 100, 90000, false, { exact: true, hold: true });
assert(holdCruise.easeTo != null, 'hold starts ease when already ahead of last mini');
near(holdCruise.easeTo, 0.44, 0.015, 'hold ease target is last mini cap');
var holdEased = E.sampleMotion(holdCruise, 4000, 90000, false);
near(holdEased, 0.44, 0.015, 'hold ease lands on last mini');
near(E.sampleMotion(holdCruise, 12000, 90000, false), 0.44, 0.015, 'hold stays at last mini');

// 迷你赛段 2052：stopped 标志还没来时也应 hold，cap 不留给巡航。
function crashS1Segs2052(done) {
  var segs = [];
  var i;
  for (i = 0; i < 9; i++) {
    if (i < done - 1) segs.push(2048);
    else if (i === done - 1) segs.push(2052);
    else segs.push(0);
  }
  return [
    { value: '28.000', segments: segs },
    { value: '', segments: [0, 0, 0, 0] },
    { value: '', segments: [0, 0, 0, 0] }
  ];
}
var mini2052Car = {
  number: 44, tla: 'HAM', position: 5, gap: '', stopped: false,
  sectors: crashS1Segs2052(5)
};
var mini2052Prog = E.progressFromTiming(mini2052Car, null);
assert(Math.abs(mini2052Prog.cap - mini2052Prog.frac) < 0.0001,
  '2052 pins cap to last mini ' + mini2052Prog.frac + ' vs ' + mini2052Prog.cap);
var mini2052Plan = E.planField([mini2052Car], 'Practice 2', 'Green');
assert(mini2052Plan.cars[0].hold === true, '2052 hold before stopped=true');

function miniSegs2052(len, done) {
  var segs = [];
  var i;
  for (i = 0; i < len; i++) {
    if (i < done - 1) segs.push(2048);
    else if (i === done - 1) segs.push(2052);
    else segs.push(0);
  }
  return segs;
}

function allLitMinis(len) {
  var segs = [];
  var i;
  for (i = 0; i < len; i++) segs.push(2049);
  return segs;
}

// S2 末尾 2052：S1 全亮时不应只看 S1。
var mini2052S2Car = {
  number: 44, tla: 'HAM', position: 5, gap: '', stopped: false,
  sectors: [
    { value: '28.000', segments: allLitMinis(9) },
    { value: '30.000', segments: miniSegs2052(8, 4) },
    { value: '', segments: [0, 0, 0, 0] }
  ]
};
var mini2052S2Prog = E.progressFromTiming(mini2052S2Car, null);
assert(mini2052S2Prog.sector === 1, 'S2 2052 progress in sector 1');
assert(Math.abs(mini2052S2Prog.cap - mini2052S2Prog.frac) < 0.0001,
  'S2 2052 pins cap ' + mini2052S2Prog.frac + ' vs ' + mini2052S2Prog.cap);
assert(E.planField([mini2052S2Car], 'Practice 2', 'Green').cars[0].hold === true,
  'S2 2052 hold before stopped=true');

// S3 末尾 2052：前两段全亮。
var mini2052S3Car = {
  number: 44, tla: 'HAM', position: 5, gap: '', stopped: false,
  sectors: [
    { value: '28.000', segments: allLitMinis(9) },
    { value: '30.000', segments: allLitMinis(8) },
    { value: '31.000', segments: miniSegs2052(6, 3) }
  ]
};
var mini2052S3Prog = E.progressFromTiming(mini2052S3Car, null);
assert(mini2052S3Prog.sector === 2, 'S3 2052 progress in sector 2');
assert(Math.abs(mini2052S3Prog.cap - mini2052S3Prog.frac) < 0.0001,
  'S3 2052 pins cap ' + mini2052S3Prog.frac + ' vs ' + mini2052S3Prog.cap);
assert(E.planField([mini2052S3Car], 'Practice 2', 'Green').cars[0].hold === true,
  'S3 2052 hold before stopped=true');

// 回归：S1 有亮格、S2 才是 2052 时不能误用 S1 最后一格（非 2052）。
var mini2052S1MaskCar = {
  number: 44, tla: 'HAM', position: 5, gap: '', stopped: false,
  sectors: [
    { value: '28.000', segments: allLitMinis(9) },
    { value: '30.000', segments: miniSegs2052(8, 5) },
    { value: '', segments: [0, 0, 0, 0] }
  ]
};
assert(E.planField([mini2052S1MaskCar], 'Practice 2', 'Green').cars[0].hold === true,
  'S2 2052 not masked by lit S1');

// Scheme 3：belief 前跳时画面不瞬移，沿圈加速度限制追上。
var leap = E.stepMotion(null, 0.20, 0.28, 0, 90000, false, { exact: true });
leap = E.stepMotion(leap, 0.20, 0.28, 3000, 90000, false, { exact: true });
var leapShown = E.sampleMotion(leap, 3000, 90000, false);
leap = E.stepMotion(leap, 0.38, 0.46, 3000, 90000, false, { exact: true });
var leapTick = E.sampleMotion(leap, 3000, 90000, false);
assert(Math.abs(leapTick - leapShown) < 0.004, 'sector jump does not teleport on the same tick ' + leapTick + ' from ' + leapShown);
assert(E.wrapDelta(leapTick - leapShown) >= -1e-9, 'same-tick sector jump stays monotonic');
var leapPrev = leapTick;
var leapT;
var leapPrevX = (leap.vel || 0) * 90000;
var leapMaxDropX = 0;
for (leapT = 3016; leapT <= 5000; leapT += 16) {
  var leapFrame = E.sampleMotion(leap, leapT, 90000, false);
  var leapStep = E.wrapDelta(leapFrame - leapPrev);
  assert(leapStep >= -1e-9, 'chase rolled back at ' + leapT + ' ' + leapFrame);
  assert(leapStep < 0.006, 'single 16ms frame teleported at ' + leapT + ' d=' + leapStep);
  var leapX = (leap.vel || 0) * 90000;
  if (leapPrevX - leapX > leapMaxDropX) leapMaxDropX = leapPrevX - leapX;
  if (leapT === 3400) {
    assert(leapFrame > leapTick + 0.004, 'starts catching the sector jump within 400ms ' + leapFrame);
    assert(leapFrame < leapTick + 0.10, '400ms does not cover the whole 0.18 jump ' + leapFrame);
  }
  leapPrevX = leapX;
  leapPrev = leapFrame;
}
assert(leapMaxDropX < 2.2, 'chase landing slammed from high speed dropX=' + leapMaxDropX);
var leapCaught = E.sampleMotion(leap, 6500, 90000, false);
assert(E.wrapDelta(leap.belief - leapCaught) < 0.015, 'caught belief within ~3.5s ' + leapCaught + ' vs ' + leap.belief);
assert(E.wrapDelta(leapCaught - leapTick) > 0.10, 'actually closed the sector jump ' + leapCaught);
var leapCruisePrev = leapCaught;
var leapCruiseX = 1 / 90000;
for (var leapCruiseT = 6516; leapCruiseT <= 8500; leapCruiseT += 16) {
  var leapCruisePos = E.sampleMotion(leap, leapCruiseT, 90000, false);
  var leapCruiseStep = E.wrapDelta(leapCruisePos - leapCruisePrev);
  assert(leapCruiseStep >= -1e-9, 'post-catch rolled back at ' + leapCruiseT);
  assert(leapCruiseStep < 0.006, 'post-catch frame teleported at ' + leapCruiseT + ' d=' + leapCruiseStep);
  var leapVisX = (leapCruiseStep / 16) / leapCruiseX;
  var leapVelX = (leap.vel || 0) / leapCruiseX;
  assert(leapVelX > 0.7, 'after catching a sector jump, vel collapsed at ' + leapCruiseT + ' velX=' + leapVelX);
  assert(leapVisX > 0.45, 'after catching a sector jump, visual speed near 0 at ' + leapCruiseT + ' visX=' + leapVisX);
  leapCruisePrev = leapCruisePos;
}

var miniCruise = E.stepMotion(null, 0.20, 0.22, 0, 90000, false, { exact: true });
var miniPrev = E.sampleMotion(miniCruise, 0, 90000, false);
var miniNow = 0;
var miniFracs = [0.22, 0.24, 0.26, 0.28, 0.30, 0.32];
var miniCaps = [0.24, 0.26, 0.28, 0.30, 0.32, 0.34];
for (var mi = 0; mi < miniFracs.length; mi++) {
  var mt;
  for (mt = miniNow + 16; mt < miniNow + 2000; mt += 16) {
    var miniPos = E.sampleMotion(miniCruise, mt, 90000, false);
    var miniStep = E.wrapDelta(miniPos - miniPrev);
    assert(miniStep >= -1e-9, 'mini-sector between steps rolled back at ' + mt);
    assert(miniStep < 0.006, 'mini-sector between steps teleported at ' + mt + ' d=' + miniStep);
    if (mt > miniNow + 480) {
      var miniVisX = (miniStep / 16) / leapCruiseX;
      var miniVelX = (miniCruise.vel || 0) / leapCruiseX;
      assert(miniVelX > 0.7, 'mini-sector between steps vel collapsed at ' + mt + ' velX=' + miniVelX);
      assert(miniVisX > 0.45, 'mini-sector between steps parked at ' + mt + ' visX=' + miniVisX);
    }
    miniPrev = miniPos;
  }
  miniNow += 2000;
  miniCruise = E.stepMotion(miniCruise, miniFracs[mi], miniCaps[mi], miniNow, 90000, false, { exact: true });
  var miniTick = E.sampleMotion(miniCruise, miniNow, 90000, false);
  var miniJump = E.wrapDelta(miniTick - miniPrev);
  assert(miniJump >= -1e-9, 'mini-sector tick rolled back d=' + miniJump);
  assert(Math.abs(miniJump) < 0.006, 'mini-sector tick teleported d=' + miniJump);
  miniPrev = miniTick;
}

// 圣保罗 S2 ~4.7s / FP1 ~6s：卡在 cap 上应保持 ~1×，不能掉到 0.12× 再 vmax 补上。
function assertHoldCruise(st, t0, t1, lapMs, label) {
  var x1 = 1 / lapMs;
  var prev = E.sampleMotion(st, t0, lapMs, false);
  var t;
  for (t = t0 + 16; t <= t1; t += 16) {
    var pos = E.sampleMotion(st, t, lapMs, false);
    var step = E.wrapDelta(pos - prev);
    assert(step >= -1e-9, label + ' rolled back at ' + t);
    assert(step < 0.006, label + ' frame teleported at ' + t + ' d=' + step);
    if (t > t0 + 480) {
      var visX = (step / 16) / x1;
      var velX = (st.vel || 0) / x1;
      assert(st.coasting === false, label + ' entered coast at ' + t);
      assert(velX > 0.7, label + ' vel collapsed at ' + t + ' velX=' + velX);
      assert(visX > 0.5, label + ' dropped toward 0.12× at ' + t + ' visX=' + visX);
      assert(visX < 2.5, label + ' visX spiked while waiting at cap at ' + t + ' visX=' + visX);
    }
    prev = pos;
  }
  return prev;
}

var s2Wait = E.stepMotion(null, 0.20, 0.22, 0, 90000, false, { exact: true });
var s2Held = assertHoldCruise(s2Wait, 0, 4700, 90000, 'S2 4.7s wait');
assert(s2Wait.coasting === false, 'S2 wait never entered coast');
near(s2Held, 0.20 + 4700 / 90000, 0.025, 'S2 wait stayed near 1×');
assert(s2Held < 0.22 + E.HOLD_BACK, 'S2 wait stayed inside HOLD_BACK ' + s2Held);

s2Wait = E.stepMotion(s2Wait, 0.28, 0.36, 4700, 90000, false, { exact: true });
var s2Tick = E.sampleMotion(s2Wait, 4700, 90000, false);
assert(Math.abs(s2Tick - s2Held) < 0.004, 'S2 next tick does not teleport ' + s2Tick + ' from ' + s2Held);
var s2Prev = s2Tick;
var s2CatchN = 0;
var s2CatchT;
for (s2CatchT = 4716; s2CatchT <= 6500; s2CatchT += 16) {
  var s2Pos = E.sampleMotion(s2Wait, s2CatchT, 90000, false);
  var s2Step = E.wrapDelta(s2Pos - s2Prev);
  assert(s2Step >= -1e-9, 'S2 catch rolled back at ' + s2CatchT);
  assert(s2Step < 0.006, 'S2 catch frame teleported at ' + s2CatchT + ' d=' + s2Step);
  s2Prev = s2Pos;
  s2CatchN++;
}
assert(s2CatchN > 10, 'S2 catch-up took more than one frame');
assert(E.wrapDelta(s2Wait.belief - s2Prev) < 0.02, 'S2 catch landed near belief ' + s2Prev + ' vs ' + s2Wait.belief);

var fpWait = E.stepMotion(null, 0.20, 0.22, 0, 90000, false, { exact: true });
var fpHeld = assertHoldCruise(fpWait, 0, 6000, 90000, 'FP1 6s wait');
assert(fpWait.coasting === false, 'FP1 wait never entered coast');
near(fpHeld, 0.20 + 6000 / 90000, 0.03, 'FP1 wait stayed near 1×');
assert(fpHeld < 0.22 + E.HOLD_BACK, 'FP1 wait stayed inside HOLD_BACK ' + fpHeld);

var s2Pit = E.stepMotion(null, 0.20, 0.22, 0, 90000, false, { exact: true });
assertHoldCruise(s2Pit, 0, 4700, 90000, 'S2 wait before pit');
s2Pit = E.stepMotion(s2Pit, 0.90, 0.95, 4700, 90000, false, { exact: true, pit: true });
var s2PitAt = E.sampleMotion(s2Pit, 4700, 90000, false);
var s2PitLater = E.sampleMotion(s2Pit, 9000, 90000, false);
near(s2PitLater, s2PitAt, 0.0005, 'pit still freezes after a long cap wait');
assert(s2Pit.coasting === false, 'pit does not coast');

var tiny = E.stepMotion(null, 0.30, 0.42, 0, 90000, false, { exact: true });
tiny = E.stepMotion(tiny, 0.312, 0.43, 0, 90000, false, { exact: true });
var tiny0 = E.sampleMotion(tiny, 0, 90000, false);
near(tiny0, 0.30, 0.004, 'tiny update does not jump on the tick');
var tiny400 = E.sampleMotion(tiny, 400, 90000, false);
assert(E.wrapDelta(tiny400 - tiny0) > 0.004, 'small update still moves by 400ms ' + tiny400);
assert(E.wrapDelta(tiny.belief - tiny400) < 0.004, 'small update caught by 400ms ' + tiny400 + ' vs ' + tiny.belief);

var capLeap = E.stepMotion(null, 0.20, 0.22, 0, 90000, false, { exact: true });
var capT;
for (capT = 1000; capT <= 6000; capT += 1000) {
  capLeap = E.stepMotion(capLeap, 0.20, 0.22, capT, 90000, false, { exact: true });
}
var capHeld = E.sampleMotion(capLeap, 6000, 90000, false);
capLeap = E.stepMotion(capLeap, 0.20, 0.40, 6000, 90000, false, { exact: true });
var capTick = E.sampleMotion(capLeap, 6000, 90000, false);
assert(Math.abs(capTick - capHeld) < 0.003, 'cap leap does not teleport on the same tick ' + capTick);
var capLater = E.sampleMotion(capLeap, 6360, 90000, false);
assert(E.wrapDelta(capLater - capTick) > 0.001, 'cap leap starts chasing ' + capLater);
assert(E.wrapDelta(capLater - capTick) < 0.05, 'cap leap chase is accel-limited ' + capLater);

assert(E.paceFactorAt(null, 0.2) === 1, 'no outline keeps 1× pace');
assert(E.paceFactorAt({ pts: [], total: 0 }, 0.5) === 1, 'empty arc keeps 1× pace');
assert(E.PACE_STRAIGHT === 1.15, 'straight ratio is 1.15×');
assert(E.PACE_CORNER === 0.55, 'corner ratio is 0.55×');
assert(E.PACE_K_LO === 10, 'turn-rate lo is 10');
assert(E.PACE_K_HI === 48, 'turn-rate hi is 48');

var paceSq = E.buildArc([
  { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }
]);
assert(paceSq.pace && paceSq.pace.factor && paceSq.pace.n >= 32, 'buildArc attaches a pace profile');
var sqCorner = E.paceFactorAt(paceSq, 0);
var sqStraight = E.paceFactorAt(paceSq, 0.125);
assert(sqCorner < sqStraight, 'high-turn square corner is slower than a side ' + sqCorner + ' vs ' + sqStraight);
near(sqCorner, E.PACE_CORNER, 0.06, 'square corner hits the corner ratio');
near(sqStraight, E.PACE_STRAIGHT, 0.06, 'square side hits the straight ratio');
var sqBlend = E.paceFactorAt(paceSq, 0.012);
assert(sqBlend > sqCorner && sqBlend < sqStraight,
  'transition blend sits between corner and straight ' + sqBlend);

function cruiseVisX(arc, frac, cap, t0, t1) {
  var st = E.stepMotion(null, frac, cap, 0, 90000, false, { exact: true, arc: arc });
  var prev = E.sampleMotion(st, t0, 90000, false, arc);
  var t;
  var sum = 0;
  var n = 0;
  for (t = t0 + 16; t <= t1; t += 16) {
    var pos = E.sampleMotion(st, t, 90000, false, arc);
    sum += E.wrapDelta(pos - prev);
    n++;
    prev = pos;
  }
  var visX = n ? sum / ((n * 16) / 90000) : 0;
  return { st: st, visX: visX };
}

var sqFreeC = cruiseVisX(paceSq, 0, 0.20, 200, 1200);
var sqFreeS = cruiseVisX(paceSq, 0.125, 0.32, 200, 1200);
assert(sqFreeC.visX < sqFreeS.visX * 0.7,
  'chase reference pace is lower in a corner than on a straight ' + sqFreeC.visX + ' vs ' + sqFreeS.visX);
assert(sqFreeC.visX > 0.30 && sqFreeC.visX < 0.70, 'corner chase stays in the corner band visX=' + sqFreeC.visX);
assert(sqFreeS.visX > 0.95 && sqFreeS.visX < 1.35, 'straight chase stays in the 1.15× band visX=' + sqFreeS.visX);

var sqPinC = cruiseVisX(paceSq, 0, 0.004, 400, 1400);
var sqPinS = cruiseVisX(paceSq, 0.125, 0.129, 400, 1400);
assert(sqPinC.st.coasting === false && sqPinS.st.coasting === false,
  'curvature cruise at a pinned cap is not deep coast');
assert(sqPinC.visX < sqPinS.visX * 0.7,
  'pinned-cap hold-cruise still uses the curvature factor ' + sqPinC.visX + ' vs ' + sqPinS.visX);
assert(sqPinC.visX > 0.30 && sqPinC.visX < 0.70, 'pinned corner visX=' + sqPinC.visX);
assert(sqPinS.visX > 0.90 && sqPinS.visX < 1.40, 'pinned straight visX=' + sqPinS.visX);

var leapC = E.stepMotion(null, 0.0, 0.02, 0, 90000, false, { exact: true, arc: paceSq });
leapC = E.stepMotion(leapC, 0.16, 0.22, 300, 90000, false, { exact: true, arc: paceSq });
var leapC0 = E.sampleMotion(leapC, 300, 90000, false, paceSq);
assert(Math.abs(leapC0 - 0) < 0.006, 'corner sector jump does not teleport on tick');
var leapC1 = E.sampleMotion(leapC, 1300, 90000, false, paceSq);
var leapCD = E.wrapDelta(leapC1 - leapC0);
assert(leapCD > 0.008 && leapCD < 0.045,
  'corner catch-up is accel-limited and gentler than 8× ' + leapCD);

var leapS = E.stepMotion(null, 0.125, 0.13, 0, 90000, false, { exact: true, arc: paceSq });
leapS = E.stepMotion(leapS, 0.28, 0.34, 300, 90000, false, { exact: true, arc: paceSq });
var leapS0 = E.sampleMotion(leapS, 300, 90000, false, paceSq);
var leapS1 = E.sampleMotion(leapS, 1300, 90000, false, paceSq);
var leapSD = E.wrapDelta(leapS1 - leapS0);
assert(leapSD > leapCD + 0.01,
  'straight catch-up lifts above corner for the same 1s window ' + leapSD + ' vs ' + leapCD);
assert(leapSD < 0.14, 'straight catch-up is still a modest lift, not 8× ref sprint ' + leapSD);

// 回贴 / 大后撤 / HOLD_BACK：有轮廓时行为与 #34 相同，不走曲率物理。
var rewindArc = E.stepMotion(null, 0.55, 0.62, 0, 90000, false, { exact: true, arc: paceSq });
rewindArc = E.stepMotion(rewindArc, 0.30, 0.36, 1000, 90000, false, { exact: true, arc: paceSq });
assert(rewindArc.easeTo != null && rewindArc.easeTo === 0.30, 'bigRewind still eases with an outline');
var rewindArcMid = E.sampleMotion(rewindArc, 1400, 90000, false, paceSq);
assert(rewindArcMid < 0.52 && rewindArcMid > 0.30, 'large rearward sample still eases back with arc ' + rewindArcMid);
var rewindArcEnd = E.sampleMotion(rewindArc, 2000, 90000, false, paceSq);
near(rewindArcEnd, 0.30, 0.02, 'large rearward ease still lands on the new sample with arc');
near(rewindArc.cap, 0.36, 0.001, 'large rewind still lowers the cap with arc');

var holdSnap = E.stepMotion(null, 0.30, 0.90, 0, 90000, false, { exact: true, arc: paceSq });
holdSnap.display = 0.50;
holdSnap.belief = 0.30;
holdSnap.anchor = 0.30;
holdSnap.at = 0;
holdSnap.seen = 0;
holdSnap.vel = 1 / 90000;
holdSnap.coasting = false;
var holdOvershoot0 = E.sampleMotion(holdSnap, 16, 90000, false, paceSq);
assert(holdOvershoot0 + 1e-6 >= 0.50, 'cruise overshoot does not snap back with arc ' + holdOvershoot0);
var holdOvershoot1 = E.sampleMotion(holdSnap, 2000, 90000, false, paceSq);
assert(holdOvershoot1 > holdOvershoot0 + 0.0002, 'overshoot coasts forward ' + holdOvershoot1);
assert(holdOvershoot1 < 0.50 + 2000 / 90000, 'overshoot slows below full cruise ' + holdOvershoot1);

var appChaseSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
assert(appChaseSrc.indexOf('plan.holdField') >= 0, 'app freezes when session holdField');
assert(appChaseSrc.indexOf('arc: TRACKMAP.arc') >= 0, 'app passes the outline arc into stepMotion');
assert(appChaseSrc.indexOf('sampleMotion(st, now, lapMs, frozen, TRACKMAP.arc)') >= 0,
  'app samples chase with the outline arc');
assert(appChaseSrc.indexOf('sector: p.sector') >= 0 && appChaseSrc.indexOf('doneSegs: p.doneSegs') >= 0,
  'app passes sector/doneSegs into stepMotion for the same-lap ratchet');
assert(appChaseSrc.indexOf('phase && phase.sectors, TRACKMAP.planMeta') >= 0,
  'app feeds the previous plan into planField');

// 重置仍允许不连续：进站冻住；过起终点数值可回绕（沿圈仍向前）。
var pitReset = E.stepMotion(null, 0.44, 0.55, 0, 90000, false, { exact: true });
var pitBefore = E.sampleMotion(pitReset, 1500, 90000, false);
pitReset = E.stepMotion(pitReset, 0.90, 0.95, 1500, 90000, false, { exact: true, pit: true });
var pitAt = E.sampleMotion(pitReset, 1500, 90000, false);
near(pitAt, pitBefore, 0.002, 'pit entry freezes instead of chasing the pit sample');
var pitLater = E.sampleMotion(pitReset, 8000, 90000, false);
near(pitLater, pitAt, 0.0005, 'pit stays frozen; chase does not keep sliding');

var sf = E.stepMotion(null, 0.97, 0.995, 0, 90000, false, { exact: true });
sf = E.stepMotion(sf, 0.02, 0.12, 500, 90000, false, { exact: true, freshLap: true });
var sfTick = E.sampleMotion(sf, 500, 90000, false);
assert(sfTick > 0.9, 'S/F tick stays near the line ' + sfTick);
var sfPrev = sfTick;
var sfN = 0;
for (var sfT = 516; sfT <= 1400; sfT += 16) {
  var sfNow = E.sampleMotion(sf, sfT, 90000, false);
  var sfStep = E.wrapDelta(sfNow - sfPrev);
  assert(sfStep >= -1e-9, 'S/F chase rolled back at ' + sfT + ' ' + sfNow);
  assert(sfStep < 0.006, 'S/F single frame teleported at ' + sfT + ' d=' + sfStep);
  sfPrev = sfNow;
  sfN++;
}
assert(sfPrev < 0.12, 'S/F chase wraps across the line ' + sfPrev);
assert(sfN > 10, 'S/F catch-up took more than one frame');

var wrapCap = E.stepMotion(null, 0.90, 0.95, 0, 90000, false, { exact: true });
wrapCap = E.stepMotion(wrapCap, 0.91, 0.08, 400, 90000, false, { exact: true });
near(wrapCap.cap, 0.08, 0.001, 'cap rolls forward through the start/finish');

var flickerCap = E.stepMotion(null, 0.05, 0.10, 0, 90000, false, { exact: true });
flickerCap = E.stepMotion(flickerCap, 0.05, 0.99, 400, 90000, false, { exact: true });
near(flickerCap.cap, 0.10, 0.001, 'cap flicker back across S/F does not rewind the bound');

for (var slot = 0; slot < 16; slot++) {
  var pack = E.packOffset(slot, false);
  var pitPack = E.packOffset(slot, true);
  assert(pack.n === 0 && pack.t === 0, 'on-track pack stays on the centerline ' + slot);
  assert(Math.abs(pitPack.n) <= 28 && Math.abs(pitPack.t) <= 22, 'pit pack stays beside the line ' + slot);
}

var flag = E.finishGrid({ x: 80, y: 40 }, 0, 2, 4, 6, 2);
assert(flag.length === 12, 'finish grid count');
var lightN = 0;
var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
for (var fi = 0; fi < flag.length; fi++) {
  if (flag[fi].light) lightN++;
  assert(flag[fi].light !== flag[(fi + 1) % flag.length].light || fi % 6 === 5, 'row alternates');
  for (var fk = 0; fk < flag[fi].pts.length; fk++) {
    var fp = flag[fi].pts[fk];
    if (fp.x < minX) minX = fp.x;
    if (fp.x > maxX) maxX = fp.x;
    if (fp.y < minY) minY = fp.y;
    if (fp.y > maxY) maxY = fp.y;
  }
}
assert(lightN === 6, 'half the finish squares are light');
near((minX + maxX) / 2, 80, 0.01, 'finish centered on x');
near((minY + maxY) / 2, 40, 0.01, 'finish centered on y');
near(maxY - minY, 8, 0.01, 'two cells along the tangent');
near(maxX - minX, 24, 0.01, 'six cells across the track');
assert(flag[0].light === true && flag[1].light === false, 'checker starts light');

var head = E.directionArrow({ x: 40, y: 20 }, 2, 0, 10, 6);
assert(head.pts.length === 3, 'direction arrow is a triangle');
assert(head.tip.x > 40, 'arrow tip is ahead along +x');
near(head.tip.y, 20, 0.01, 'arrow tip stays on the tangent');
var headSpan = Math.hypot(head.pts[1].x - head.pts[2].x, head.pts[1].y - head.pts[2].y);
near(headSpan, 6, 0.05, 'arrow base spans the requested width');
var headDot = (head.tip.x - 40) * 2 + (head.tip.y - 20) * 0;
assert(headDot > 0, 'arrow points along the supplied tangent');

var styleSrc = fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8');
assert(styleSrc.indexOf('.tm-dir-arrow') >= 0, 'css paints the direction arrow');
assert(styleSrc.indexOf('html[data-theme="day"] .tm-dir-arrow') >= 0, 'day theme restyles the arrow');
assert(/\.b-trackmap \.tm-wrap\s*\{[^}]*background:\s*var\(--ring-bg\)/.test(styleSrc),
  'night trackmap floor uses --ring-bg');
assert(/html\[data-theme="day"\] \.b-trackmap \.tm-wrap\s*\{[^}]*background:\s*#d5dee9/.test(styleSrc),
  'day trackmap floor stays #d5dee9');

var squarePts = [
  { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }
];
var squareArc = E.buildArc(squarePts);
function idMap(x, y) { return { x: x, y: y }; }
var squareCue = E.directionCue(squareArc, idMap, { minDist: 8, length: 4, width: 3, maxFrac: 0.2 });
assert(squareCue && squareCue.frac > 0 && squareCue.frac <= 0.2, 'cue sits shortly after progress 0');
assert(squareCue.origin.x > squarePts[0].x + 4, 'cue walks along the first edge');
near(squareCue.origin.y, 0, 0.4, 'cue without strokeW stays on the first edge');
assert(squareCue.tip.x > squareCue.origin.x, 'square cue points toward the next corner');
assert(E.directionCue(null, idMap) == null, 'missing arc yields no cue');

near(E.directionOutset(8, 6.4), 8 * 0.5 + 2 + 6.4 * 0.48, 0.01, 'outset is half stroke + 2px + ~half arrow');
assert(E.directionOutset(3, 4) >= 6, 'outset has a floor');
assert(E.directionOutset(20, 12) <= 14, 'outset has a ceiling');
var squareOut = E.directionCue(squareArc, idMap, {
  minDist: 8, length: 4, width: 3, maxFrac: 0.2, strokeW: 8, centroid: { x: 5, y: 5 }
});
var squareOutset = E.directionOutset(8, 3);
near(squareOut.outset, squareOutset, 0.01, 'square reports the computed outset');
near(squareOut.origin.x, squareOut.onTrack.x, 0.2, 'outset is purely lateral');
assert(squareOut.origin.y < squareOut.onTrack.y - 4, 'square cue sits outside the loop');
var squareAway = (squareOut.origin.x - 5) * squareOut.outward.x + (squareOut.origin.y - 5) * squareOut.outward.y;
assert(squareAway > 0, 'outward normal points away from the centroid');

var turned = E.orientClosedOutline(squarePts, 0.25, false);
near(turned[0].x, 10, 0.05, 'quarter turn starts at the next corner x');
near(turned[0].y, 0, 0.05, 'quarter turn starts at the next corner y');
var backed = E.orientClosedOutline(squarePts, 0, true);
near(backed[0].x, 0, 0.01, 'reverse keeps the start x');
near(backed[0].y, 0, 0.01, 'reverse keeps the start y');
near(backed[1].x, 0, 0.05, 'reverse walks back along the last edge x');
near(backed[1].y, 10, 0.05, 'reverse walks back along the last edge y');

var miniCar = {
  sectors: [
    { value: '28.1', segments: [2048, 2048, 0, 0] },
    { value: '', segments: [0, 0, 0, 0] },
    { value: '', segments: [] }
  ]
};
var austinPhase = (function () {
  var src = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  var block = src.split("'circuits/austin-1.svg'")[1].split('}')[0];
  var sectors = /sectors:\s*\[\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\]/.exec(block);
  return {
    offset: +/offset:\s*([0-9.]+)/.exec(block)[1],
    reverse: /reverse:\s*true/.test(block),
    sectors: [+sectors[1], +sectors[2]]
  };
})();
var evenMini = E.progressFromTiming(miniCar);
var austinMini = E.progressFromTiming(miniCar, austinPhase.sectors);
near(evenMini.frac, 0.5 / 3, 0.001, 'default S1 is still a third');
near(austinMini.frac, austinPhase.sectors[0] * 0.5, 0.001, 'Austin S1 uses the sector end');
assert(austinPhase.sectors[0] > 0.2 && austinPhase.sectors[0] < 0.45, 'Austin S1 ends before the back straight');
assert(austinPhase.sectors[1] > 0.6 && austinPhase.sectors[1] < 0.85, 'Austin S2 ends after Turn 12');

var austinSvg = fs.readFileSync(path.join(__dirname, 'circuits', 'austin-1.svg'), 'utf8');
var austinRaw = E.outlineFromSvg(austinSvg, 4);
function austinResample(pts, n) {
  var work = pts.slice();
  if (Math.hypot(work[0].x - work[work.length - 1].x, work[0].y - work[work.length - 1].y) < 1) work.pop();
  var cum = [0];
  var total = 0;
  var i;
  for (i = 1; i < work.length; i++) {
    total += Math.hypot(work[i].x - work[i - 1].x, work[i].y - work[i - 1].y);
    cum.push(total);
  }
  var close = Math.hypot(work[work.length - 1].x - work[0].x, work[work.length - 1].y - work[0].y);
  var per = total + close;
  var samples = [];
  for (var k = 0; k < n; k++) {
    var d = (k / n) * per;
    var a, b, segStart, segLen;
    if (d <= total) {
      var j = 1;
      while (j < cum.length && cum[j] < d) j++;
      if (j >= work.length) j = work.length - 1;
      a = work[j - 1];
      b = work[j];
      segStart = cum[j - 1];
      segLen = cum[j] - cum[j - 1];
    } else {
      a = work[work.length - 1];
      b = work[0];
      segStart = total;
      segLen = close;
    }
    var u = segLen > 1e-9 ? (d - segStart) / segLen : 0;
    samples.push({
      f: k / n,
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
      h: Math.atan2(b.y - a.y, b.x - a.x)
    });
  }
  return samples;
}
function austinAngDiff(a, b) {
  var d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
function austinStraights(samples) {
  var runs = [];
  var run = null;
  for (var k = 1; k < samples.length; k++) {
    var straight = Math.abs(austinAngDiff(samples[k - 1].h, samples[k].h)) < 0.07;
    if (straight) {
      if (!run) run = { f0: samples[k - 1].f, f1: samples[k].f };
      run.f1 = samples[k].f;
    } else if (run) {
      runs.push(run);
      run = null;
    }
  }
  if (run) runs.push(run);
  return runs.filter(function (r) { return r.f1 - r.f0 > 0.08; })
    .sort(function (a, b) { return (b.f1 - b.f0) - (a.f1 - a.f0); });
}
var austinSamples = austinResample(austinRaw, 200);
var austinRuns = austinStraights(austinSamples);
assert(austinRuns.length >= 2, 'Austin has a back straight and a pit straight ' + JSON.stringify(austinRuns));
var austinBack = austinRuns[0];
var austinPit = austinRuns[1];
assert(austinBack.f0 < 0.03, 'longest straight is the T11–T12 straight off the file start ' + austinBack.f0);
assert(austinPhase.reverse === false, 'Austin racing direction matches the SVG, reverse stays false');
assert(austinPhase.offset > austinBack.f1 + 0.15, 'timing line is not on the T11 back straight ' + austinPhase.offset);
var pitSpan = austinPit.f1 - austinPit.f0;
var alongPit = (austinPhase.offset - austinPit.f0) / pitSpan;
assert(alongPit > -0.05 && alongPit < 0.4,
  'timing line is on the T20 side of the pit straight ' + alongPit + ' ' + JSON.stringify(austinPit));
var austinArc = E.buildArc(austinRaw);
var austinSf = E.pointOnArc(austinArc, austinPhase.offset);
var austinT11 = E.pointOnArc(austinArc, 0);
function hyp(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
assert(hyp(austinSf, austinT11) > 80, 'Austin timing line is not Turn 11');
var austinOriented = E.orientClosedOutline(austinRaw, austinPhase.offset, austinPhase.reverse);
var austinZero = E.pointOnArc(E.buildArc(austinOriented), 0);
near(austinZero.x, austinSf.x, 1.5, 'progress 0 sits on the Austin timing line');
near(austinZero.y, austinSf.y, 1.5, 'progress 0 y');
var austinAhead = E.pointOnArc(E.buildArc(austinOriented), 0.04);
var austinT1 = E.pointOnArc(austinArc, austinPit.f1);
assert(hyp(austinAhead, austinT1) < hyp(austinZero, austinT1), 'racing direction leaves the line toward Turn 1');
var austinCue = E.directionCue(E.buildArc(austinOriented), function (x, y) { return { x: x, y: y }; }, {
  minDist: 12, length: 8, width: 6, maxFrac: 0.05
});
assert(austinCue && austinCue.frac > 0.002 && austinCue.frac < 0.05, 'Austin cue is shortly after S/F');
assert(hyp(austinCue.origin, austinT1) < hyp(austinZero, austinT1), 'Austin arrow leaves the line toward Turn 1');
assert(hyp(austinCue.tip, austinT1) < hyp(austinCue.origin, austinT1), 'Austin arrow tip is further toward Turn 1');
var austinPaceArc = E.buildArc(austinOriented);
assert(E.paceFactorAt(austinPaceArc, 0.25) < E.paceFactorAt(austinPaceArc, 0.58),
  'Austin schematic esses are slower than the back straight');

var appSrc = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
assert(appSrc.indexOf('multiviewer.app') < 0, 'runtime does not call MultiViewer');
assert(appSrc.indexOf('openf1') < 0 && appSrc.indexOf('OpenF1') < 0, 'runtime does not call OpenF1');
assert(appSrc.indexOf('flagSectorRanges') >= 0, 'app slices flags with flagSectorRanges');
assert(appSrc.indexOf('marshalSectors') < 0, 'runtime does not read MultiViewer marshalSectors');
assert(appSrc.indexOf('tm-pit-count') >= 0, 'app paints a pit count');
assert(appSrc.indexOf('data-tip') >= 0 && appSrc.indexOf('进站中的车数') >= 0, 'app wires a pit-count tooltip');
assert(appSrc.indexOf('tabindex') >= 0, 'pit badge is focusable');
assert(appSrc.indexOf('bay.slots') < 0, 'app no longer paints pit-bay car slots');
assert(appSrc.indexOf('makePitBayLayer()') >= 0, 'pit badge is a wrap overlay');
assert(appSrc.indexOf('paintTrackmapDir') >= 0, 'app paints a race-direction cue');
assert(appSrc.indexOf('tm-dir-arrow') >= 0, 'app uses the direction-arrow class');
assert(appSrc.indexOf('比赛方向') >= 0, 'direction cue has a Chinese title');
assert(appSrc.indexOf('directionOutset') >= 0 && appSrc.indexOf('screenCentroid') >= 0,
  'app offsets the cue along the outward normal');
assert(appSrc.indexOf('applyTrackmapAutoOrient') >= 0, 'app applies per-circuit auto-orient');
assert(appSrc.indexOf('computeFitBounds') >= 0, 'app rotate-then-fits before scale');
assert(appSrc.indexOf('TM_CAR_DOT_R') >= 0 && appSrc.indexOf('6.5') >= 0, 'app uses fixed 6.5px car dots');
assert(appSrc.indexOf('syncMarkerDotRadii') >= 0, 'app refreshes dot radii on view rebuild');
assert(appSrc.indexOf('trackmapDotRadius') < 0, 'app does not scale dot radius with stroke (Option A reverted)');
assert(appSrc.indexOf('viewRotDeg = wrapTrackmapRot(TRACKMAP.baseRotDeg)') >= 0,
  'reset restores the auto default, not hard 0');
assert(appSrc.indexOf('TRACKMAP.viewRotDeg = 0') < 0, 'reset does not force 0°');
assert(appSrc.indexOf('var CIRCUIT_VIEW_ROT') >= 0, 'app has official Track-icon view rotations');
assert(appSrc.indexOf('officialViewRotDeg') >= 0, 'app looks up official default rotation');
assert(appSrc.indexOf('if (official != null) return official') >= 0,
  'official Track-icon rotation overrides autoOrient when present');
var phaseSrc = appSrc.split('var CIRCUIT_PHASE')[1].split('function circuitPhase')[0];
var viewRotSrc = appSrc.split('var CIRCUIT_VIEW_ROT')[1].split('function officialViewRotDeg')[0];
var svgSrc = appSrc.split('var CIRCUIT_SVG')[1].split('};')[0];
function parsePhases(block) {
  var re = /'(circuits\/[^']+\.svg)'\s*:\s*\{([^}]+)\}/g;
  var out = {};
  var m;
  while ((m = re.exec(block))) {
    var body = m[2];
    var sectors = /sectors:\s*\[\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\]/.exec(body);
    var fc = /flagCount:\s*(\d+)/.exec(body);
    var fb = /flagBounds:\s*\[([^\]]*)\]/.exec(body);
    out[m[1]] = {
      offset: +/offset:\s*([0-9.]+)/.exec(body)[1],
      reverse: /reverse:\s*true/.test(body),
      sectors: sectors ? [+sectors[1], +sectors[2]] : null,
      flagCount: fc ? +fc[1] : null,
      flagBounds: fb ? fb[1].split(',').map(function (s) { return +s.trim(); }).filter(function (x) { return isFinite(x); }) : null
    };
  }
  return out;
}
var phases = parsePhases(phaseSrc);
function parseViewRots(block) {
  var re = /'(circuits\/[^']+\.svg)'\s*:\s*(-?\d+)/g;
  var out = {};
  var m;
  while ((m = re.exec(block))) out[m[1]] = +m[2];
  return out;
}
var viewRots = parseViewRots(viewRotSrc);
var svgTargets = {};
var svgRe = /'(circuits\/[^']+\.svg)'/g;
var sm;
while ((sm = svgRe.exec(svgSrc))) svgTargets[sm[1]] = true;
var svgKeys = Object.keys(svgTargets);
assert(svgKeys.length >= 26, 'circuit svg map ' + svgKeys.length);
assert(phases['circuits/bahrain-1.svg'], 'Bahrain GP outline is calibrated');
assert(svgTargets['circuits/bahrain-1.svg'], 'Bahrain GP is a known circuit');
svgKeys.forEach(function (rel) {
  assert(phases[rel], 'missing phase ' + rel);
});
function nearestFrac(pts, q) {
  var best = Infinity;
  var bestF = 0;
  var cum = [0];
  var total = 0;
  var i;
  for (i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    cum.push(total);
  }
  var close = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  var per = total + close;
  function consider(ax, ay, bx, by, segStart, segLen) {
    var vx = bx - ax;
    var vy = by - ay;
    var len2 = vx * vx + vy * vy;
    var u = 0;
    if (len2 > 1e-12) {
      u = ((q.x - ax) * vx + (q.y - ay) * vy) / len2;
      if (u < 0) u = 0;
      if (u > 1) u = 1;
    }
    var d = Math.hypot(q.x - (ax + vx * u), q.y - (ay + vy * u));
    if (d < best) {
      best = d;
      bestF = per > 0 ? (segStart + segLen * u) / per : 0;
    }
  }
  for (i = 1; i < pts.length; i++) {
    consider(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, cum[i - 1], cum[i] - cum[i - 1]);
  }
  consider(pts[pts.length - 1].x, pts[pts.length - 1].y, pts[0].x, pts[0].y, total, close);
  return { frac: bestF, dist: best, per: per };
}
function flipY(pts) {
  var out = [];
  for (var i = 0; i < pts.length; i++) out.push({ x: pts[i].x, y: -pts[i].y });
  return out;
}
Object.keys(phases).forEach(function (rel) {
  var phase = phases[rel];
  assert(phase.offset >= 0 && phase.offset < 1, rel + ' offset ' + phase.offset);
  if (phase.sectors) {
    assert(phase.sectors[0] > 0.05 && phase.sectors[0] < phase.sectors[1] && phase.sectors[1] < 0.95,
      rel + ' sectors ' + phase.sectors);
  }
  var text = fs.readFileSync(path.join(__dirname, rel), 'utf8');
  var raw = flipY(E.outlineFromSvg(text, 4));
  var oriented = E.orientClosedOutline(raw, phase.offset, phase.reverse);
  var zero = E.pointOnArc(E.buildArc(oriented), 0);
  var hit = nearestFrac(raw, zero);
  assert(hit.dist < 1.5, rel + ' finish leaves the polyline ' + hit.dist);
  var along = phase.reverse ? (1 - hit.frac) % 1 : hit.frac;
  var delta = along - phase.offset;
  if (delta > 0.5) delta -= 1;
  if (delta < -0.5) delta += 1;
  assert(Math.abs(delta) < 0.012, rel + ' progress 0 fraction ' + along + ' vs ' + phase.offset);
});
var monzaPhase = phases['circuits/monza-7.svg'];
var monacoPhase = phases['circuits/monaco-6.svg'];
var shanghaiPhase = phases['circuits/shanghai-1.svg'];
near(monzaPhase.offset, 0.692, 0.0001, 'Monza offset');
assert(monzaPhase.reverse === false && monzaPhase.sectors[0] === 0.33 && monzaPhase.sectors[1] === 0.644, 'Monza sectors');
near(monacoPhase.offset, 0.335, 0.0001, 'Monaco offset');
near(E.progressFromTiming(miniCar, monacoPhase.sectors).frac, monacoPhase.sectors[0] * 0.5, 0.001, 'Monaco S1 uses the sector end');
near(E.progressFromTiming(miniCar, monzaPhase.sectors).frac, monzaPhase.sectors[0] * 0.5, 0.001, 'Monza S1 uses the sector end');
assert(shanghaiPhase.reverse === true, 'Shanghai file direction is opposite the race');
assert(phases['circuits/austin-1.svg'].offset === 0.522, 'Austin hand offset stays');
assert(phases['circuits/madring-1.svg'].offset === 0.612, 'Madring FIA proportion offset');
assert(phases['circuits/istanbul-1.svg'].flagBounds == null, 'Istanbul flags stay equal-arc');
assert(phases['circuits/madring-1.svg'].sectors == null, 'Madring timing sectors stay empty');
var madringRaw = E.outlineFromSvg(
  fs.readFileSync(path.join(__dirname, 'circuits/madring-1.svg'), 'utf8'), 4);
assert(madringRaw.length >= 400, 'Madring Q/q path samples the full outline, got ' + madringRaw.length);
function assertFlagPhase(rel, count) {
  var phase = phases[rel];
  assert(phase && phase.flagCount === count, rel + ' flagCount ' + (phase && phase.flagCount));
  assert(phase.flagBounds && (phase.flagBounds.length === count || phase.flagBounds.length === count - 1),
    rel + ' flagBounds length ' + (phase.flagBounds && phase.flagBounds.length));
  var ranges = E.flagSectorRanges(count, phase);
  assert(ranges && ranges.length === count, rel + ' ranges ' + (ranges && ranges.length));
  var i;
  for (i = 0; i < count; i++) {
    assert(ranges[i] && ranges[i].length >= 1, rel + ' sector ' + (i + 1) + ' empty');
    var p;
    for (p = 0; p < ranges[i].length; p++) {
      assert(ranges[i][p][1] > ranges[i][p][0], rel + ' sector ' + (i + 1) + ' inverted');
    }
  }
  var miss = E.flagSectorRanges(count + 3, phase);
  near(miss[0][0][0], 0, 1e-9, rel + ' count mismatch start');
  near(miss[0][0][1], 1 / (count + 3), 1e-9, rel + ' count mismatch falls back to equal-arc');
}
var flagged = Object.keys(phases).filter(function (rel) {
  return phases[rel].flagBounds && phases[rel].flagBounds.length;
});
assert(flagged.length >= 20, 'calibrated flag circuits ' + flagged.length);
flagged.forEach(function (rel) {
  assertFlagPhase(rel, phases[rel].flagCount);
});
var ilgPhase = phases['circuits/interlagos-2.svg'];
assert(ilgPhase.offset === 0.205 && ilgPhase.reverse === false, 'Interlagos S/F phase stays');
assert(ilgPhase.sectors == null, 'Interlagos timing sectors stay empty');
assert(ilgPhase.flagBounds.length === 15, 'Interlagos keeps n-1 interior cuts');
var ilgRanges = E.flagSectorRanges(16, ilgPhase);
near(ilgRanges[8][0][0], 0.5248, 0.00015, 'Interlagos sector 9 start');
near(ilgRanges[8][0][1], 0.5673, 0.00015, 'Interlagos sector 9/10 cut');
near(ilgRanges[9][0][1], 0.6213, 0.00015, 'Interlagos sector 10 end');
var ilgOrientedFlags = E.orientClosedOutline(
  flipY(E.outlineFromSvg(fs.readFileSync(path.join(__dirname, 'circuits/interlagos-2.svg'), 'utf8'), 4)),
  ilgPhase.offset, ilgPhase.reverse
);
var ilgArcFlags = E.buildArc(ilgOrientedFlags);
var ilgSec9 = E.sliceArc(ilgArcFlags, ilgRanges[8][0][0], ilgRanges[8][0][1]);
var ilgEq9 = E.sliceArc(ilgArcFlags, 8 / 16, 9 / 16);
assert(ilgSec9.length >= 2, 'Interlagos sector 9 slices the outline');
assert(Math.abs(ilgSec9[0].x - ilgEq9[0].x) + Math.abs(ilgSec9[0].y - ilgEq9[0].y) > 1,
  'Interlagos sector 9 is not the equal-arc slice');
assert(phases['circuits/spielberg-3.svg'].flagBounds == null, 'Spielberg flags stay equal-arc');
assert(phases['circuits/baku-1.svg'].flagBounds == null, 'Baku flags stay equal-arc');
var spielEq = E.flagSectorRanges(16, phases['circuits/spielberg-3.svg']);
near(spielEq[8][0][0], 0.5, 1e-9, 'Spielberg fallback sector 9 start');
near(spielEq[8][0][1], 0.5625, 1e-9, 'Spielberg fallback sector 9 end');
var silPhase = phases['circuits/silverstone-8.svg'];
assert(silPhase.sectors && silPhase.sectors[0] === 0.309, 'Silverstone timing sectors unchanged');
assert(silPhase.flagCount === 16 && silPhase.flagBounds.length === 15, 'Silverstone n-1 flag bounds');
var melPhase = phases['circuits/melbourne-2.svg'];
assert(melPhase.flagCount === 20 && melPhase.flagBounds.length === 20, 'Melbourne n-start flag bounds');
var melRanges = E.flagSectorRanges(20, melPhase);
assert(melRanges[0].length === 2, 'Melbourne sector 1 wraps past S/F');
near(melRanges[0][0][0], 0.9482, 0.0002, 'Melbourne wrap first half');
near(melRanges[0][1][1], 0.0218, 0.0002, 'Melbourne wrap second half');
var shanghaiRaw = flipY(E.outlineFromSvg(fs.readFileSync(path.join(__dirname, 'circuits/shanghai-1.svg'), 'utf8'), 4));
var shanghaiOriented = E.orientClosedOutline(shanghaiRaw, shanghaiPhase.offset, shanghaiPhase.reverse);
var shanghaiZero = E.pointOnArc(E.buildArc(shanghaiOriented), 0);
var shanghaiAhead = E.pointOnArc(E.buildArc(shanghaiOriented), 0.04);
var shanghaiCue = E.directionCue(E.buildArc(shanghaiOriented), function (x, y) { return { x: x, y: y }; }, {
  minDist: 12, length: 8, width: 6, maxFrac: 0.05
});
assert(shanghaiCue && shanghaiCue.frac > 0.002 && shanghaiCue.frac < 0.05, 'Shanghai cue is shortly after S/F');
assert(hyp(shanghaiCue.origin, shanghaiAhead) < hyp(shanghaiZero, shanghaiAhead),
  'Shanghai reverse still places the arrow along race direction');
assert(hyp(shanghaiCue.tip, shanghaiAhead) < hyp(shanghaiCue.origin, shanghaiAhead),
  'Shanghai arrow tip follows the oriented tangent');

// 弧长：中点大致在线段中间。
var arc = E.buildArc([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
var midPt = E.pointOnArc(arc, 0.5);
near(midPt.x, 10, 0.2, 'arc mid x');
near(midPt.y, 0, 0.6, 'arc mid y');
var endPt = E.pointOnArc(arc, 0);
near(endPt.x, 0, 0.01, 'arc start');

var dir = path.join(__dirname, 'circuits');
var files = fs.readdirSync(dir).filter(function (f) { return f.endsWith('.svg'); });
assert(files.length >= 20, 'circuit svgs present');
files.forEach(function (f) {
  var text = fs.readFileSync(path.join(dir, f), 'utf8');
  var pts = E.outlineFromSvg(text, 4);
  assert(pts.length >= 80, f + ' points ' + pts.length);
  var a = pts[0];
  var b = pts[pts.length - 1];
  var dx = a.x - b.x;
  var dy = a.y - b.y;
  var close = Math.sqrt(dx * dx + dy * dy);
  var built = E.buildArc(pts);
  assert(built.total > 100, f + ' length');
  assert(close < built.total * 0.08, f + ' not closed dist ' + close.toFixed(1) + ' / ' + built.total.toFixed(1));
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (var i = 0; i < pts.length; i++) {
    if (pts[i].x < minX) minX = pts[i].x;
    if (pts[i].y < minY) minY = pts[i].y;
    if (pts[i].x > maxX) maxX = pts[i].x;
    if (pts[i].y > maxY) maxY = pts[i].y;
  }
  assert(maxX - minX > 40 && maxY - minY > 40, f + ' bbox');
  assert(isFinite(minX) && isFinite(maxY), f + ' finite');
});

near(E.rotatePoint(1, 0, 90).x, 0, 1e-12, 'rotate +90 x');
near(E.rotatePoint(1, 0, 90).y, 1, 1e-12, 'rotate +90 y');
near(E.rotatePoint(0, 1, 90).x, -1, 1e-12, 'rotate +90 of +y');
near(E.rotatePoint(0, 1, 90).y, 0, 1e-12, 'rotate +90 of +y → x');
assert(E.AUTO_ORIENT_HW === 1.2, 'portrait threshold is H/W 1.20');
assert(E.autoOrientDeg([
  { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 12 }, { x: 0, y: 12 }
]) === 90, 'H/W 1.20 defaults +90');
assert(E.autoOrientDeg([
  { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 11.9 }, { x: 0, y: 11.9 }
]) === 0, 'just under 1.20 stays 0');
assert(E.autoOrientDeg([
  { x: 0, y: 0 }, { x: 13, y: 0 }, { x: 13, y: 10 }, { x: 0, y: 10 }
]) === 0, 'landscape stays 0');

var expect90 = {
  'circuits/catalunya-6.svg': true,
  'circuits/interlagos-2.svg': true,
  'circuits/melbourne-2.svg': true,
  'circuits/monaco-6.svg': true,
  'circuits/montreal-6.svg': true,
  'circuits/monza-7.svg': true,
  'circuits/silverstone-8.svg': true,
  'circuits/spa-francorchamps-4.svg': true,
  'circuits/yas-marina-2.svg': true
};
var got90 = 0;
svgKeys.forEach(function (rel) {
  var orientPts = flipY(E.outlineFromSvg(fs.readFileSync(path.join(__dirname, rel), 'utf8'), 4));
  var deg = E.autoOrientDeg(orientPts);
  if (expect90[rel]) {
    assert(deg === 90, rel + ' should auto-orient +90, got ' + deg);
    got90++;
  } else {
    assert(deg === 0, rel + ' should stay 0°, got ' + deg);
  }
});
assert(got90 === 9, 'nine portrait circuits auto-orient +90, got ' + got90);

var officialViewRot = {
  'circuits/baku-1.svg': 338,
  'circuits/catalunya-6.svg': 302,
  'circuits/hungaroring-3.svg': 33,
  'circuits/interlagos-2.svg': 286,
  'circuits/melbourne-2.svg': 46,
  'circuits/mexico-city-3.svg': 33,
  'circuits/monaco-6.svg': 339,
  'circuits/montreal-6.svg': 230,
  'circuits/shanghai-1.svg': 336,
  'circuits/spielberg-3.svg': 20,
  'circuits/suzuka-2.svg': 233,
  'circuits/yas-marina-2.svg': 261,
  'circuits/portimao-1.svg': 344,
  'circuits/istanbul-1.svg': 344
};
assert(Object.keys(viewRots).length === 14, 'exactly 14 official view-rot overrides, got ' + Object.keys(viewRots).length);
Object.keys(officialViewRot).forEach(function (rel) {
  assert(viewRots[rel] === officialViewRot[rel],
    rel + ' official default ' + viewRots[rel] + ' vs ' + officialViewRot[rel]);
  assert(svgTargets[rel], rel + ' is a mapped circuit');
});
svgKeys.forEach(function (rel) {
  if (officialViewRot[rel]) return;
  assert(viewRots[rel] == null, rel + ' stays on autoOrient, got override ' + viewRots[rel]);
});
function defaultViewRotDeg(rel, pts) {
  if (viewRots[rel] != null) return ((viewRots[rel] % 360) + 360) % 360;
  return E.autoOrientDeg(pts);
}
assert(viewRots['circuits/interlagos-2.svg'] === 286, 'Interlagos default is official 286°');
assert(viewRots['circuits/suzuka-2.svg'] === 233, 'Suzuka default is official 233°');
assert(viewRots['circuits/monaco-6.svg'] === 339, 'Monaco default is official 339°');
assert(viewRots['circuits/miami-1.svg'] == null, 'Miami has no official override');

var square = E.buildArc([
  { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }
]);
var q2 = E.sliceArc(square, 0.25, 0.5);
assert(q2.length >= 2, 'slice has ends');
near(q2[0].x, 100, 0.2, 'slice start x');
near(q2[0].y, 0, 0.2, 'slice start y');
near(q2[q2.length - 1].x, 100, 0.2, 'slice end x');
near(q2[q2.length - 1].y, 100, 0.2, 'slice end y');
var qlen = 0;
for (var qi = 1; qi < q2.length; qi++) {
  var qdx = q2[qi].x - q2[qi - 1].x;
  var qdy = q2[qi].y - q2[qi - 1].y;
  qlen += Math.sqrt(qdx * qdx + qdy * qdy);
}
near(qlen, 100, 1, 'slice is one side');
var whole = E.sliceArc(square, 0, 1);
near(whole[0].x, 0, 0.1, 'whole start');
near(whole[whole.length - 1].x, 0, 0.1, 'whole end x');
near(whole[whole.length - 1].y, 0, 0.1, 'whole end does not wrap early');

var eqMids = [0.125, 0.375, 0.625, 0.875];
var eqStarts = E.flagBoundsFromMids(eqMids);
assert(eqStarts && eqStarts.length === 4, 'equal mids make 4 starts');
near(eqStarts[0], 0, 1e-9, 'equal start 1 at S/F');
near(eqStarts[1], 0.25, 1e-9, 'equal start 2');
near(eqStarts[2], 0.5, 1e-9, 'equal start 3');
near(eqStarts[3], 0.75, 1e-9, 'equal start 4');
var snapped = E.flagBoundsForPhase(eqStarts);
assert(snapped && snapped.length === 3, 'near-S/F start snaps to n-1 interiors');
near(snapped[0], 0.25, 1e-9, 'snapped first interior');
assert(E.flagBoundsFromMids([0.1, 0.8, 0.3]) == null, 'out-of-order mids rejected');
assert(E.flagSectorRanges(0, null) == null, 'no ranges when count is 0');
var eqRanges = E.flagSectorRanges(4, null);
assert(eqRanges && eqRanges.length === 4, 'equal-arc 4 sectors');
near(eqRanges[0][0][0], 0, 1e-9, 'equal-arc starts at 0');
near(eqRanges[0][0][1], 0.25, 1e-9, 'equal-arc first cut');
near(eqRanges[3][0][1], 1, 1e-9, 'equal-arc ends at 1');
var realRanges = E.flagSectorRanges(4, { flagCount: 4, flagBounds: [0.2, 0.55, 0.8] });
near(realRanges[0][0][1], 0.2, 1e-9, 'calibrated first cut');
near(realRanges[1][0][1], 0.55, 1e-9, 'calibrated mid cut');
var mismatchRanges = E.flagSectorRanges(16, { flagCount: 16, flagBounds: [0.2, 0.55, 0.8] });
near(mismatchRanges[0][0][1], 1 / 16, 1e-9, 'wrong bound length falls back to equal-arc');
var countMismatch = E.flagSectorRanges(19, { flagCount: 16, flagBounds: [0.2, 0.55, 0.8] });
near(countMismatch[1][0][1], 2 / 19, 1e-9, 'ring.count mismatch falls back to equal-arc');
var badRanges = E.flagSectorRanges(4, { flagCount: 4, flagBounds: [0.8, 0.2, 0.9] });
near(badRanges[0][0][1], 0.25, 1e-9, 'unsorted interiors fall back to equal-arc');
var wrapPhase = { flagCount: 4, flagBounds: [0.9, 0.96, 0.08, 0.45] };
var wrapRanges = E.flagSectorRanges(4, wrapPhase);
assert(wrapRanges[1].length === 2, 'wrapping sector splits at S/F');
near(wrapRanges[1][0][0], 0.96, 1e-9, 'wrap first half start');
near(wrapRanges[1][0][1], 1, 1e-9, 'wrap first half end');
near(wrapRanges[1][1][0], 0, 1e-9, 'wrap second half start');
near(wrapRanges[1][1][1], 0.08, 1e-9, 'wrap second half end');
assert(wrapRanges[0].length === 1 && wrapRanges[2].length === 1, 'non-wrap sectors stay one piece');

var localY = E.marshalFlagPlan({
  level: 2, globalLevel: 2, yellowSectors: [10, '3'], doubleYellowSectors: [3]
}, 19);
assert(localY.full === '', 'local yellow is not full course');
assert(localY.sectors.length === 2, 'two flagged sectors');
assert(localY.sectors[0].sec === 3 && localY.sectors[0].kind === 'doubleYellow', 'double yellow wins');
assert(localY.sectors[1].sec === 10 && localY.sectors[1].kind === 'yellow', 'sector 10 yellow');

var scLocal = E.marshalFlagPlan({
  level: 5, globalLevel: 5, yellowSectors: [10], doubleYellowSectors: []
}, 19);
assert(scLocal.full === 'sc' && scLocal.sectors.length === 1, 'SC plus local yellow');

var red = E.marshalFlagPlan({
  level: 6, globalLevel: 6, yellowSectors: [10], doubleYellowSectors: [2]
}, 19);
assert(red.full === 'red' && red.sectors.length === 0, 'red flag clears stretches');

var vsc = E.marshalFlagPlan({ level: 4, globalLevel: 4, yellowSectors: [] }, 19);
assert(vsc.full === 'vsc' && vsc.sectors.length === 0, 'vsc full lap');

var bareYellow = E.marshalFlagPlan({ level: 2, globalLevel: 2, yellowSectors: [] }, 19);
assert(bareYellow.full === 'yellow' && bareYellow.sectors.length === 0, 'yellow with no sector list');

var squareScreen = [
  { x: 40, y: 200 }, { x: 360, y: 200 }, { x: 360, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 200 }
];
var pitBox = { x: 80, y: 80, w: 40, h: 30 };
near(E.minDistRectToPolyline(pitBox, squareScreen), 40, 0.6, 'infield rect clears the bottom edge');
var onLine = { x: 30, y: 190, w: 30, h: 20 };
assert(E.minDistRectToPolyline(onLine, squareScreen) <= 0, 'rect on the outline reports overlap');
near(E.minDistPointToPolyline(200, 200, squareScreen), 0, 0.01, 'point on polyline');
near(E.minDistPointToPolyline(200, 188, squareScreen), 12, 0.01, 'point above bottom edge');

var nrm = E.inwardNormal(1, 0, { x: 200, y: 200 }, { x: 200, y: 120 });
near(nrm.x, 0, 0.01, 'inward x is toward centroid');
assert(nrm.y < 0, 'inward y points up the page toward centroid ' + nrm.y);

var sized0 = E.pitBaySize(0, 1.05);
var sized = E.pitBaySize(5, 1.05);
var sized20 = E.pitBaySize(20, 1.05);
assert(sized0.n === 0 && sized.n === 5 && sized20.n === 20, 'count badge keeps the pit headcount');
assert(!sized.cols && !sized.rows, 'count badge has no car grid');
assert(sized.width < 70 && sized.height < 40, 'default-zoom count badge stays compact');
assert(Math.abs(sized.width - sized0.width) < 1, '0 and single-digit counts share a size');
assert(sized20.width > sized.width && sized20.width < 80, 'two-digit count is only slightly wider');
assert(sized20.height === sized.height, 'count height does not grow with N');

var emptyLane = E.pitLanePaint([
  { number: '1', tla: 'VER', pit: false },
  { number: '16', tla: 'LEC', pit: false }
]);
assert(emptyLane.pitCount === 0 && emptyLane.showBay === false, '0 pit cars hide the badge');
assert(emptyLane.onTrack.length === 2 && emptyLane.inPit.length === 0, 'racing cars stay on the outline');

var mixedLane = E.pitLanePaint([
  { number: '1', tla: 'VER', pit: false },
  { number: '44', tla: 'HAM', pit: true },
  { number: '16', tla: 'LEC', pit: true },
  { number: '55', tla: 'SAI', hide: true, pit: true },
  { number: '4', tla: 'NOR', pit: false }
]);
assert(mixedLane.pitCount === 2 && mixedLane.showBay === true, 'N pit cars feed the count badge');
assert(mixedLane.onTrack.map(function (c) { return c.number; }).join(',') === '1,4',
  'outline keeps only racing cars');
assert(mixedLane.inPit.every(function (c) { return c.pit && !c.hide; }), 'hidden pit cars do not count');

var pitPlan = E.planField([
  { number: 1, tla: 'VER', position: 1, gap: 'LEADER', sectors: [{}, {}, {}] },
  { number: 44, tla: 'HAM', position: 2, inPit: true, gap: 'IN PIT', sectors: [{}, {}, {}] },
  { number: 16, tla: 'LEC', position: 3, gap: 'PIT', sectors: [{}, {}, {}] },
  { number: 55, tla: 'SAI', position: 4, pitOut: true, gap: '+1.200',
    sectors: [{ value: '', segments: [0, 0, 0] }, { value: '', segments: [] }, { value: '', segments: [] }] }
], 'Qualifying', 'Started');
var pitPaint = E.pitLanePaint(pitPlan.cars);
assert(pitPlan.cars[1].pit && pitPlan.cars[2].pit, 'inPit / PIT gap stay in the count');
assert(pitPlan.cars[3].pit === false && pitPlan.cars[3].outlap === true, 'pitOut is not inPit');
assert(pitPaint.pitCount === 2, 'count badge is 2');
assert(pitPaint.onTrack.map(function (c) { return c.number; }).join(',') === '1,55',
  'outline is leader + pitOut only');

var leftPits = E.stepMotion(null, 0.42, 0.55, 0, 90000, false, { exact: true, pit: true });
assert(leftPits.pit === true, 'entered pits');
leftPits = E.stepMotion(leftPits, 0.05, 0.12, 2000, 90000, false, { exact: true, pit: false, outlap: true });
assert(leftPits.pit === false, 'pitOut clears the pit flag so the dot can return to the outline');

assert(E.pitBayTip && E.pitBayTip.indexOf('进站') >= 0, 'shared Chinese tooltip copy');
assert(E.pitBayInset === 8, 'default panel inset is 8px');

var sigSquare = E.screenOutlineSig(squareScreen);
assert(sigSquare.indexOf('5:') === 0, 'outline sig includes point count');
assert(E.screenOutlineSig(squareScreen) === sigSquare, 'outline sig is stable');
assert(E.screenOutlineSig([]) === '0', 'empty outline sig');

var cacheBase = {
  viewKey: '420|280|1.05|0|0|90|512|circuits/austin-1.svg',
  viewW: 420,
  viewH: 280,
  strokeW: 8,
  zoom: 1.05,
  outline: squareScreen,
  carCount: 4
};
var cacheKeyA = E.pitBayLayoutCacheKey(cacheBase);
var cacheKeyB = E.pitBayLayoutCacheKey(cacheBase);
assert(cacheKeyA === cacheKeyB, 'pit bay layout cache key is stable');
assert(E.pitBayLayoutCacheKey(Object.assign({}, cacheBase, { carCount: 5 })) !== cacheKeyA,
  'pit count change invalidates layout cache');
assert(E.pitBayLayoutCacheKey(Object.assign({}, cacheBase, { carCount: 10 })) !== cacheKeyA,
  'two-digit pit count invalidates layout cache');
assert(E.pitBayLayoutCacheKey(Object.assign({}, cacheBase, { viewW: 438 })) !== cacheKeyA,
  'viewport width invalidates layout cache');
assert(E.pitBayLayoutCacheKey(Object.assign({}, cacheBase, { zoom: 1.2 })) !== cacheKeyA,
  'zoom invalidates layout cache');
assert(E.pitBayLayoutCacheKey(Object.assign({}, cacheBase, { strokeW: 10 })) !== cacheKeyA,
  'stroke width invalidates layout cache');
var shiftedOutline = squareScreen.map(function (p) { return { x: p.x + 12, y: p.y }; });
assert(E.pitBayLayoutCacheKey(Object.assign({}, cacheBase, { outline: shiftedOutline })) !== cacheKeyA,
  'screen outline shift invalidates layout cache');

assert(appSrc.indexOf('resolvePitBayLayout') >= 0, 'app resolves pit bay layout through a cache');
assert(appSrc.indexOf('pitBayLayoutCacheKey') >= 0, 'app keys pit bay layout cache');
assert(appSrc.indexOf('pitBayLayoutKey') >= 0, 'app stores pit bay layout cache state');
assert(/updateMarkerTransforms[\s\S]*resolvePitBayLayout/.test(appSrc),
  'rAF marker pass reuses cached pit bay layout');

var bay0 = E.placePitBay({
  outline: squareScreen,
  strokeW: 8,
  viewW: 400,
  viewH: 240,
  zoom: 1.05,
  carCount: 0
});
assert(bay0.count === 0, 'placed badge reports 0');
assert(bay0.corner === 'top-left', 'zero-count layout still names the corner');
assert(!bay0.slots || bay0.slots.length === 0, 'count badge has no car slots');

var bay = E.placePitBay({
  outline: squareScreen,
  strokeW: 8,
  viewW: 400,
  viewH: 240,
  zoom: 1.05,
  carCount: 4
});
assert(bay.count === 4, 'placed badge reports N');
assert(!bay.slots || bay.slots.length === 0, 'N-count badge still has no car slots');
assert(isFinite(bay.countPos.x) && bay.countPos.x > bay.badge.x, 'count sits beside P');
assert(bay.corner === 'top-left', 'badge is pinned to the viewport corner');
assert(bay.tip === E.pitBayTip, 'layout carries the tooltip');
near(bay.x, E.pitBayInset, 0.6, 'square bay x is the panel inset');
near(bay.y, E.pitBayInset, 0.6, 'square bay y is the panel inset');
assert(bay.minClear === 4, 'minClear is half the stroke (no grey-line overlap)');
assert(bay.clearance >= bay.minClear, 'square top-left clears the stroke ' + bay.clearance);
assert(bay.x + bay.width < 80, 'top-left badge stays in the left gutter');
assert(bay.y + bay.height < 48, 'top-left badge stays in the top gutter');

var padded = E.placePitBay({
  outline: squareScreen,
  strokeW: 8,
  viewW: 400,
  viewH: 240,
  zoom: 1.05,
  carCount: 3,
  inset: 14
});
assert(padded.corner === 'top-left', 'custom inset stays top-left');
near(padded.x, 14, 0.6, 'honors a larger top-left inset x');
near(padded.y, 14, 0.6, 'honors a larger top-left inset y');

function trackStrokeW(zoom) {
  var z = Number(zoom);
  if (!(z > 0)) z = 1.05;
  return Math.max(4, Math.min(12, 5 + Math.sqrt(z) * 3));
}

var lwDefault = trackStrokeW(1.05);
near(lwDefault, 8.074, 0.02, 'default zoom outline stroke width');
var dotConst = /var TM_CAR_DOT_R = ([0-9.]+)/.exec(appSrc);
assert(dotConst && +dotConst[1] === 6.5, 'car dot radius is fixed at 6.5px (legacy size)');

function mapOutlineToView(pts, w, h, zoom, rotDeg) {
  if (rotDeg == null) rotDeg = E.autoOrientDeg(pts);
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  var i;
  for (i = 0; i < pts.length; i++) {
    var rp = E.rotatePoint(pts[i].x, pts[i].y, rotDeg);
    if (rp.x < minX) minX = rp.x;
    if (rp.y < minY) minY = rp.y;
    if (rp.x > maxX) maxX = rp.x;
    if (rp.y > maxY) maxY = rp.y;
  }
  var padX = (maxX - minX) * 0.06 || 1;
  var padY = (maxY - minY) * 0.06 || 1;
  minX -= padX; minY -= padY; maxX += padX; maxY += padY;
  var bw = maxX - minX;
  var bh = maxY - minY;
  var z = Number(zoom);
  if (!(z > 0)) z = 1.05;
  var scale = Math.min(w / bw, h / bh) * 0.92 * z;
  var ox = (w - bw * scale) / 2;
  var oy = (h - bh * scale) / 2;
  function mapPoint(x, y) {
    var p = E.rotatePoint(x, y, rotDeg);
    return { x: ox + (p.x - minX) * scale, y: oy + (maxY - p.y) * scale };
  }
  var screen = [];
  var sx = 0, sy = 0;
  for (i = 0; i < pts.length; i++) {
    screen.push(mapPoint(pts[i].x, pts[i].y));
    sx += pts[i].x;
    sy += pts[i].y;
  }
  var p0 = E.pointOnArc(E.buildArc(pts), 0);
  var sc = mapPoint(p0.x, p0.y);
  var ahead = mapPoint(p0.x + p0.tx, p0.y + p0.ty);
  return {
    outline: screen,
    origin: sc,
    tx: ahead.x - sc.x,
    ty: ahead.y - sc.y,
    centroid: mapPoint(sx / pts.length, sy / pts.length),
    strokeW: trackStrokeW(z),
    map: mapPoint
  };
}

function fittedSpan(pts, w, h, zoom, rotDeg) {
  var view = mapOutlineToView(pts, w, h, zoom, rotDeg);
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (var i = 0; i < view.outline.length; i++) {
    var sp = view.outline[i];
    if (sp.x < minX) minX = sp.x;
    if (sp.y < minY) minY = sp.y;
    if (sp.x > maxX) maxX = sp.x;
    if (sp.y > maxY) maxY = sp.y;
  }
  return { w: maxX - minX, h: maxY - minY };
}

var interlagosPts = flipY(E.outlineFromSvg(
  fs.readFileSync(path.join(__dirname, 'circuits/interlagos-2.svg'), 'utf8'), 4));
assert(E.autoOrientDeg(interlagosPts) === 90, 'Interlagos is portrait');
assert(defaultViewRotDeg('circuits/interlagos-2.svg', interlagosPts) === 286,
  'Interlagos default view uses official 286°, not auto 90°');
var inter0 = fittedSpan(interlagosPts, 420, 240, 1.05, 0);
var inter90 = fittedSpan(interlagosPts, 420, 240, 1.05, 90);
var interOff = fittedSpan(interlagosPts, 420, 240, 1.05, 286);
assert(inter90.w > inter0.w * 1.15, 'rotate-then-fit refills Interlagos width ' +
  inter0.w.toFixed(1) + ' → ' + inter90.w.toFixed(1));
assert(inter90.w > inter90.h, 'Interlagos long axis is horizontal after +90');
assert(interOff.w > inter0.w * 1.15, 'official 286° still rotate-then-fits Interlagos width');
assert(interOff.w > interOff.h, 'Interlagos long axis stays horizontal at official 286°');
var suzukaPts = flipY(E.outlineFromSvg(
  fs.readFileSync(path.join(__dirname, 'circuits/suzuka-2.svg'), 'utf8'), 4));
assert(E.autoOrientDeg(suzukaPts) === 0, 'Suzuka autoOrient stays landscape 0°');
assert(defaultViewRotDeg('circuits/suzuka-2.svg', suzukaPts) === 233,
  'Suzuka default view uses official 233°');
var monacoPts = flipY(E.outlineFromSvg(
  fs.readFileSync(path.join(__dirname, 'circuits/monaco-6.svg'), 'utf8'), 4));
assert(E.autoOrientDeg(monacoPts) === 90, 'Monaco autoOrient is portrait +90');
assert(defaultViewRotDeg('circuits/monaco-6.svg', monacoPts) === 339,
  'Monaco default view uses official 339°');
var miamiPts = flipY(E.outlineFromSvg(
  fs.readFileSync(path.join(__dirname, 'circuits/miami-1.svg'), 'utf8'), 4));
assert(E.autoOrientDeg(miamiPts) === 0, 'Miami stays 0');
assert(defaultViewRotDeg('circuits/miami-1.svg', miamiPts) === 0,
  'Miami default stays on autoOrient 0°');
var miami0 = fittedSpan(miamiPts, 420, 240, 1.05, 0);
assert(miami0.w > miami0.h, 'landscape Miami already fills horizontally');

var austinFlipped = E.orientClosedOutline(flipY(austinRaw), austinPhase.offset, austinPhase.reverse);
var austinView = mapOutlineToView(austinFlipped, 420, 280, 1.05);
var austinBay = E.placePitBay({
  outline: austinView.outline,
  strokeW: austinView.strokeW,
  viewW: 420,
  viewH: 280,
  zoom: 1.05,
  carCount: 6
});
assert(austinBay.count === 6, 'Austin badge shows six in the pits');
assert(austinBay.corner === 'top-left', 'Austin badge is top-left');
near(austinBay.x, E.pitBayInset, 0.6, 'Austin x is the panel inset');
near(austinBay.y, E.pitBayInset, 0.6, 'Austin y is the panel inset');
assert(austinBay.clearance >= austinBay.minClear,
  'Austin default view bay clears the outline by ' + austinBay.clearance.toFixed(1) +
  ' (need ' + austinBay.minClear + ')');
assert(!austinBay.slots || austinBay.slots.length === 0, 'Austin badge has no car dots');

var austinCell = Math.max(2.2, Math.min(3.4, austinView.strokeW * 0.42));
var austinLen = Math.max(6.6, Math.min(10.2, austinView.strokeW * 1.12));
var austinWidth = Math.max(5.1, Math.min(8.0, austinView.strokeW * 0.84));
var austinMin = austinCell * 2 + austinView.strokeW * 0.72 + austinLen * 0.42;
var austinScreenCue = E.directionCue(E.buildArc(austinFlipped), austinView.map, {
  minDist: austinMin, length: austinLen, width: austinWidth, maxFrac: 0.05,
  strokeW: austinView.strokeW, centroid: austinView.centroid
});
assert(austinScreenCue && austinScreenCue.pts.length === 3, 'Austin default view has a direction cue');
assert(austinScreenCue.frac > 0.002 && austinScreenCue.frac < 0.05, 'Austin screen cue stays near S/F');
var austinAlong = Math.hypot(austinScreenCue.onTrack.x - austinView.origin.x, austinScreenCue.onTrack.y - austinView.origin.y);
assert(austinAlong + 0.4 >= austinMin * 0.85, 'Austin cue clears the finish flag gap ' + austinAlong.toFixed(1));
var austinTipDir = (austinScreenCue.tip.x - austinScreenCue.origin.x) * austinView.tx +
  (austinScreenCue.tip.y - austinScreenCue.origin.y) * austinView.ty;
assert(austinTipDir > 0, 'Austin screen arrow follows the mapped race tangent');
near(austinScreenCue.outset, E.directionOutset(austinView.strokeW, austinWidth), 0.05, 'Austin uses the shared outset');
var austinOff = Math.hypot(austinScreenCue.origin.x - austinScreenCue.onTrack.x, austinScreenCue.origin.y - austinScreenCue.onTrack.y);
near(austinOff, austinScreenCue.outset, 0.2, 'Austin arrow center is the outset off the stroke');
assert(E.minDistPointToPolyline(austinScreenCue.origin.x, austinScreenCue.origin.y, austinView.outline) >
  austinView.strokeW / 2,
  'Austin arrow sits outside the grey stroke');
var austinAway = (austinScreenCue.origin.x - austinView.centroid.x) * austinScreenCue.outward.x +
  (austinScreenCue.origin.y - austinView.centroid.y) * austinScreenCue.outward.y;
assert(austinAway > 0, 'Austin outward normal points away from the infield');

var views = [
  { w: 420, h: 280, zoom: 1.05, label: 'preview' },
  { w: 438, h: 298, zoom: 1.05, label: 'default-panel' }
];
var usedRels = {};
svgKeys.forEach(function (rel) { usedRels[rel] = true; });
files.forEach(function (f) {
  var rel = 'circuits/' + f;
  if (!usedRels[rel] && f !== 'marina-bay.svg') return;
  var text = fs.readFileSync(path.join(dir, f), 'utf8');
  var phase = phases[rel] || { offset: 0, reverse: false };
  var oriented = E.orientClosedOutline(flipY(E.outlineFromSvg(text, 4)), phase.offset, phase.reverse);
  views.forEach(function (vp) {
    var view = mapOutlineToView(oriented, vp.w, vp.h, vp.zoom);
    var laid = E.placePitBay({
      outline: view.outline,
      strokeW: view.strokeW,
      viewW: vp.w,
      viewH: vp.h,
      zoom: vp.zoom,
      carCount: 8
    });
    assert(laid.corner === 'top-left', f + ' ' + vp.label + ' stays top-left');
    assert(laid.x <= E.pitBayInset + 20 && laid.y <= E.pitBayInset + 20,
      f + ' ' + vp.label + ' stays in the top-left gutter ' + laid.x + ',' + laid.y);
    assert(laid.clearance >= laid.minClear,
      f + ' ' + vp.label + ' pit badge overlaps outline (clearance ' +
      laid.clearance.toFixed(2) + ', need ' + laid.minClear.toFixed(2) + ')');
    var cueLen = Math.max(6.6, Math.min(10.2, view.strokeW * 1.12));
    var orientedArc = E.buildArc(oriented);
    var cueW = Math.max(5.1, Math.min(8.0, view.strokeW * 0.84));
    var cue = E.directionCue(orientedArc, view.map, {
      minDist: Math.max(2.2, Math.min(3.4, view.strokeW * 0.42)) * 2 + view.strokeW * 0.72 + cueLen * 0.42,
      length: cueLen,
      width: cueW,
      strokeW: view.strokeW,
      centroid: view.centroid,
      maxFrac: 0.05
    });
    assert(cue && cue.pts && cue.pts.length === 3, f + ' ' + vp.label + ' has a direction cue');
    assert(cue.frac > 0 && cue.frac <= 0.05, f + ' ' + vp.label + ' cue frac ' + cue.frac);
    var localDot = (cue.tip.x - cue.origin.x) * cue.tx + (cue.tip.y - cue.origin.y) * cue.ty;
    assert(localDot > 0, f + ' ' + vp.label + ' arrow follows its local race tangent');
    var pAhead = E.pointOnArc(orientedArc, 0.04);
    var pBack = E.pointOnArc(orientedArc, 0.96);
    var sAhead = view.map(pAhead.x, pAhead.y);
    var sBack = view.map(pBack.x, pBack.y);
    assert(Math.hypot(cue.onTrack.x - sAhead.x, cue.onTrack.y - sAhead.y) <
      Math.hypot(cue.onTrack.x - sBack.x, cue.onTrack.y - sBack.y),
      f + ' ' + vp.label + ' cue is on the race-direction side of S/F');
    var off = Math.hypot(cue.origin.x - cue.onTrack.x, cue.origin.y - cue.onTrack.y);
    near(off, cue.outset, 0.35, f + ' ' + vp.label + ' lateral offset');
    assert(E.minDistPointToPolyline(cue.origin.x, cue.origin.y, view.outline) > view.strokeW / 2 - 0.2,
      f + ' ' + vp.label + ' arrow overlaps the grey stroke');
    var away = (cue.origin.x - view.centroid.x) * cue.outward.x +
      (cue.origin.y - view.centroid.y) * cue.outward.y;
    assert(away > 0, f + ' ' + vp.label + ' points away from the infield');
  });
});

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('ok ' + files.length + ' circuits');
