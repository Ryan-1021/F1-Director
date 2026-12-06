/*
 * F1 Director —— 界面逻辑（主界面和独立看板共用这一份）。
 *
 * ## 为什么只有这一份
 * 需求是"网页版显示安卓同款 UI"，而且 Windows 客户端就是把看板拉成独立窗口。
 * 如果 Windows 侧另写一套渲染，就有两份真相，迟早不一致。
 * 所以：数据来自 Java 侧的 F1Feed（安卓同一份源码），几何来自 F1Layout
 * （也是安卓同一份算术），颜色直接下发 TrackState 算好的 ARGB —— 这一层
 * 只负责画。
 */
(function () {

  var STORAGE_THEME = 'f1-director-theme';

  var themeRedrawTimer = null;

  function scheduleThemeCanvasRedraw() {
    if (themeRedrawTimer) clearTimeout(themeRedrawTimer);
    themeRedrawTimer = setTimeout(function () {
      themeRedrawTimer = null;
      // Canvas boards bake day/night colors into pixels; CSS vars alone are not enough.
      try {
        if (typeof repaint === 'function') { repaint(); return; }
      } catch (e) {}
      try {
        var boxes = document.querySelectorAll('.b-trackmap');
        for (var i = 0; i < boxes.length; i++) drawTrackmap(boxes[i]);
      } catch (e2) {}
    }, 0);
  }

  function applyTheme(theme) {
    theme = (theme === 'day') ? 'day' : 'night';
    document.documentElement.setAttribute('data-theme', theme);
    try { resetCarnoColourCache(); } catch (eCarno) { /* carno helpers load later */ }
    try {
      var metas = document.getElementsByName('color-scheme');
      if (metas && metas[0]) {
        metas[0].setAttribute('content', theme === 'day' ? 'light' : 'dark');
      }
    } catch (e) {}
    scheduleThemeCanvasRedraw();
  }

  function loadThemeFromStorage() {
    var saved = 'night';
    var had = false;
    try {
      var v = localStorage.getItem(STORAGE_THEME);
      if (v === 'day' || v === 'night') { saved = v; had = true; }
    } catch (e) {}
    if (!had) {
      try { localStorage.setItem(STORAGE_THEME, 'night'); } catch (e1) {}
    }
    applyTheme(saved);
  }

  // Apply as early as possible to avoid night flash when day is saved.
  loadThemeFromStorage();

  'use strict';

  // ★ 脚本出错必须**看得见**。
  //   这里踩过一次真实的坑：接口全 200、页面顶部也画出来了，但主体一片空白，
  //   而 HTTP 状态码和服务器日志里没有任何异常 —— 因为错在前端。
  //   静默失败是最难查的一类，所以把错误直接糊到页面上、并写进标题。
  window.addEventListener('error', function (ev) {
    var msg = (ev && ev.message) || '未知错误';
    // Chrome/Edge benign: ResizeObserver callback caused layout in the same frame.
    if (/ResizeObserver loop/i.test(msg)) return;
    try {
      document.title = 'JS错误: ' + msg;
      if (document.getElementById('jserr')) { return; }
      var box = document.createElement('div');
      box.id = 'jserr';
      box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;background:#7f1d1d;'
        + 'color:#fff;padding:6px 10px;font-size:12px;z-index:99;font-family:Arial,PingFang SC,Microsoft YaHei,system-ui,sans-serif';
      box.textContent = '界面脚本出错：' + msg;
      (document.body || document.documentElement).appendChild(box);
    } catch (e) { /* 连报错都失败了，只能算了 */ }
  });

  var state = null;
  var es = null;
  var connected = false;
  var lastPush = 0;
  var errNote = '';
  // F1Feed 仅在有意义变更时递增；用于跳过整板重绘，但仍刷新剩余时间与 ago()。
  var lastFeedUpdates = null;

  // 哪些看板已经拉成了独立小窗。★ 以服务器为准，前端不自己记账：
  // 用户可能直接用窗口的 X 关掉，前端根本收不到那个事件。
  var popped = {};

  // 这个页面所在的设备能不能让服务器开/关窗口（服务器按来源是不是回环判断）。
  // 手机上为 false —— 那时显示"收回全部"是在骗人：那些窗口不在这台设备上。
  var canNative = false;

  // 圆环量不到尺寸时允许补几次重绘（见 renderRing）。
  var refitLeft = 3;

  // 手机横屏时右栏显示哪一屏（安卓默认是"赛段状态"，也就是圆环）。
  var mobilePanel = 'ring';
  // 手机状态行上的一句临时提示（比如"全屏没成功"）—— 手机版没有头部，
  // 消息只能挂在这一行上。几秒后自己消失。
  var phoneNotice = '';

  // 手机右栏那条窄框图标 —— 和安卓 RightPanelView 的 MODE_ICONS/MODE_NAMES 一一对应：
  //   0 ◎ 赛段状态(圆环)  1 ◍ 轮胎  2 ≡ 成绩  3 ☂ 天气  4 ⏱ 最快圈  5 ⓘ 环节
  // 用单字符是为了不依赖任何字体资源（安卓那边也是这个理由）。
  var PHONE_MODES = [
    ['ring', '◎', '赛段状态（圆环）'],
    ['tyres', '◍', '轮胎 / 进站'],
    ['timing', '≡', '成绩榜'],
    ['weather', '☂', '天气'],
    ['fastest', '⏱', '最快圈'],
    ['session', 'ⓘ', '环节']
  ];

  // `?once=1` —— 静态快照模式：只拉一次 /api/state 画出来，然后**不挂 SSE**。
  // 两个用处：① 无头浏览器截图/DOM 校验时不会因为挂着长连接而卡住
  //         ② 只想看一眼当前状态、不想维持推流（比如手机省电）也可以用
  var ONCE = /(^|[?&])once=1(&|$)/.test(location.search);

  // ---------------------------------------------------------------
  // 工具
  // ---------------------------------------------------------------

  /** Android 的 ARGB int -> CSS 颜色。 */
  function argb(v) {
    if (v === null || v === undefined) { return '#777'; }
    var n = v >>> 0;
    var a = ((n >>> 24) & 255) / 255;
    var r = (n >>> 16) & 255, g = (n >>> 8) & 255, b = n & 255;
    if (a === 0) { a = 1; }
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined && text !== null) { e.textContent = String(text); }
    return e;
  }

  function clear(node) { while (node.firstChild) { node.removeChild(node.firstChild); } }


  /**
   * Tyre compound → single colored letter (S/M/H/I/W).
   * Prefer English API field (SOFT/MEDIUM/…) over Chinese labels.
   */
  var COMPOUND_LETTER = {
    SOFT: 'S', S: 'S',
    MEDIUM: 'M', M: 'M',
    HARD: 'H', H: 'H',
    INTERMEDIATE: 'I', INTER: 'I', I: 'I',
    WET: 'W', FULLWET: 'W', W: 'W'
  };
  /* Compound colors live in CSS (--comp-S/M/H/…). Do not inline them here:
     HARD is #f0f0f0 and would vanish on day-mode panels. */

  function parseCompoundToken(raw) {
    if (raw == null) return null;
    var s = String(raw).trim();
    if (!s || s === '—' || s === '-') return null;
    var u = s.toUpperCase().replace(/\s+/g, '');
    if (COMPOUND_LETTER[u]) return COMPOUND_LETTER[u];
    // English substrings
    if (/SOFT/.test(u)) return 'S';
    if (/MEDIUM/.test(u)) return 'M';
    if (/HARD/.test(u)) return 'H';
    if (/INTER/.test(u)) return 'I';
    if (/WET/.test(u)) return 'W';
    // Chinese (order: specific before bare 中)
    if (/半雨/.test(s)) return 'I';
    if (/全雨/.test(s)) return 'W';
    if (/软/.test(s)) return 'S';
    if (/硬/.test(s)) return 'H';
    // 中性胎 / 中胎 = Medium (broadcast); bare 中性 from old feed = Intermediate
    if (/中性胎|中胎/.test(s)) return 'M';
    if (s === '中性') return 'I';
    if (s === '中' || /^中$/.test(s)) return 'M';
    if (/雨/.test(s)) return 'W';
    return null;
  }

  function compoundInfo(en, cn) {
    var letter = parseCompoundToken(en) || parseCompoundToken(cn);
    if (!letter) {
      return { letter: '—', key: 'unk' };
    }
    return { letter: letter, key: letter };
  }

  /** Pad tyre lap counts so single digits align under the ones place. */
  function formatTyreLaps(v) {
    if (v == null || v === '') return '\u2014';
    var s = String(v).trim();
    if (!/^\d+$/.test(s)) return s;
    return s.length < 2 ? ('\u2007' + s) : s;
  }

  /** Build a <span class="ttyre comp-S">S</span> badge. Colors from CSS. */
  function compoundBadge(en, cn) {
    var info = compoundInfo(en, cn);
    var span = el('span', 'ttyre' + (info.key ? (' comp-' + info.key) : ' comp-unk'), info.letter);
    span.title = String(en || cn || '').trim() || info.letter;
    return span;
  }


  /** 旗语颜色。★ 这**不是**从安卓下发的（只有聚合色下发），属于待对齐项。 */
  var KIND_COLOR = {
    'RED': '#d32f2f', 'RED_FLAG': '#d32f2f',
    'SC': '#ffb300', 'SAFETY_CAR': '#ffb300',
    'VSC': '#ffd54f', 'VIRTUAL_SC': '#ffd54f', 'VIRTUAL_SAFETY_CAR': '#ffd54f',
    'DOUBLE_YELLOW': '#f9a825', 'DYK': '#f9a825',
    'YELLOW': '#fdd835',
    'GREEN': '#43a047', 'CLEAR': '#43a047',
    'CHEQUERED': '#eeeeee', 'CHEQUERED_FLAG': '#eeeeee',
    'BLUE': '#1e88e5', 'BLACK': '#212121',
    'WHITE': '#fafafa', 'BLACK_WHITE': '#9e9e9e'
  };

  function kindColor(k) {
    if (!k) { return '#546e7a'; }
    if (KIND_COLOR[k]) { return KIND_COLOR[k]; }
    var up = String(k).toUpperCase().replace(/\s+/g, '_');
    if (KIND_COLOR[up]) { return KIND_COLOR[up]; }
    return '#546e7a';
  }

  function fmtClock(ms) {
    if (!ms) { return '—'; }
    var d = new Date(ms);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  /** 相对"多久以前"，比绝对时间有用（数据是 10Hz 推的）。 */
  function ago(ms) {
    if (!ms) { return '—'; }
    var s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 2) { return '刚刚'; }
    if (s < 60) { return s + ' 秒前'; }
    return Math.round(s / 60) + ' 分钟前';
  }

  // ---------------------------------------------------------------
  // 弹出 / 收回独立小窗
  // ---------------------------------------------------------------

  /** 现在渲染的是主界面（而不是某个独立看板页）。 */
  function inMain() { return !!document.getElementById('main'); }

  /**
   * 问服务器：每块看板现在弹出来了没有。
   *
   * 为什么要问：用户可以直接用窗口的 X 关掉小窗，前端收不到通知。
   * 所以按钮上的"已弹出"不能靠前端自己记，只能问出来。
   */
  function refreshPopped() {
    fetch('/api/boards', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var next = {};
        (d.boards || []).forEach(function (b) { if (b.popped) { next[b.id] = true; } });
        var cn = !!d.canNative;
        if (JSON.stringify(next) !== JSON.stringify(popped) || cn !== canNative) {
          popped = next;
          canNative = cn;
          repaint();
        }
      })
      .then(null, function () { /* 问不到就维持现状，别因此报错 */ });
  }

  /**
   * 点一下 → 弹出 / 收回。
   *
   * 是"开原生窗口"还是"开新标签页"由**服务器**决定，前端不猜：
   *   - 本机：服务器能开窗口，就开原生小窗
   *   - 手机 / 局域网设备：服务器没法在手机上开窗口，返回 mode=tab，
   *     这里再 window.open 一个新标签页
   * 猜错的后果是"点了没反应"，那比多一次往返难受得多。
   */
  function popout(id) {
    fetch('/api/popout/' + id, { method: 'POST' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.mode === 'tab' && d.url) {
          var w = window.open(d.url, '_blank');
          if (!w) {
            errNote = '浏览器拦住了弹出窗口，请允许后重试';
            repaint();
          }
          return;
        }
        if (d && d.reason) { errNote = d.reason; }
        popped[id] = !!(d && d.popped);
        repaint();
      })
      .then(null, function (e) {
        errNote = '弹出失败：' + ((e && e.message) || e);
        repaint();
      });
  }

  /** 标题栏右侧的"弹出 / 收回"按钮。 */
  function popButton(id) {
    var on = !!popped[id];
    var b = el('button', 'p-pop' + (on ? ' on' : ''));
    b.type = 'button';
    b.textContent = on ? '收回' : '弹出';
    b.title = on
      ? '收回：关掉这块看板的独立窗口'
      : '把这块看板拉成独立小窗（手机上是新标签页）';
    b.addEventListener('click', function (ev) {
      ev.stopPropagation();   // 免得标题栏再触发一次
      popout(id);
    });
    return b;
  }

  /**
   * 一键收回所有弹出去的小窗。
   *
   * 只在本机显示这个按钮（canNative），因为那些窗口在**服务器这台电脑**上：
   * 手机上是关不掉的，摆个按钮只会让人以为点了没用。
   */
  function closeAllPoppedAction() {
    fetch('/api/popout/all', { method: 'POST' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.error) { errNote = d.error; }
        popped = {};
        repaint();
      })
      .then(null, function (e) {
        errNote = '收回失败：' + ((e && e.message) || e);
        repaint();
      });
  }

  /** 「收回全部 (N)」按钮；没有小窗或不在本机时返回 null。 */
  function popAllButton() {
    var n = 0;
    for (var k in popped) { if (popped[k]) { n++; } }
    if (!n || !canNative) { return null; }
    var b = el('button', 'p-pop p-pop-all');
    b.type = 'button';
    b.textContent = '收回全部 (' + n + ')';
    b.title = '一次关掉所有弹出去的小窗（主界面会留着）';
    b.addEventListener('click', closeAllPoppedAction);
    return b;
  }

  /** 一条面板标题栏。带 data-board 且在主界面时，右侧就有弹出按钮。 */
  function titleRow(text, id) {
    var t = el('div', 'ptitle');
    t.appendChild(el('span', 'ptitle-text', text));
    if (id && inMain()) {
      t.appendChild(popButton(id));
      t.classList.add('p-click');
      t.title = '点标题栏也能把这块看板拉成独立小窗';
      t.addEventListener('click', function (ev) {
        if (ev.target && ev.target.classList
            && ev.target.classList.contains('p-pop')) {
          return;   // 按钮自己处理
        }
        popout(id);
      });
    }
    return t;
  }

  // ---------------------------------------------------------------
  // 各看板渲染
  // ---------------------------------------------------------------

  function renderFlags(box) {
    clear(box);
    var st = state;
    var bar = (st && st.bar) || [];
    var track = (st && st.track) || {};
    var wrap = el('div', 'flags');
    wrap.style.background = argb(track.color);

    if (!bar.length) {
      // ★ 无旗语也要"有东西"：显示一整条绿，写明全畅通和区段范围。
      //   之前这里是"赛道正常（Inactive）"一行字，看板上 2/3 是空白，
      //   看起来像坏了 —— 而且"全部区段都正常"本身就是有用的信息。
      var n = (state && state.ring && state.ring.count) || 0;
      var green = el('div', 'flag-seg');
      green.style.flexGrow = '1';
      green.style.background = kindColor('GREEN');
      green.appendChild(el('div', 'flag-kind',
        n ? ('GREEN  区段 1-' + n) : 'GREEN  全赛道畅通'));
      wrap.appendChild(green);
    } else {
      for (var i = 0; i < bar.length; i++) {
        var seg = bar[i];
        var d = el('div', 'flag-seg');
        // 几何来自 F1Layout（千分比），这里只按容器宽度缩放
        d.style.flexGrow = String(seg.width || 1);
        d.style.background = kindColor(seg.kind);
        var line = seg.kind + (seg.sectors ? ('  区段 ' + seg.sectors) : '');
        d.appendChild(el('div', 'flag-kind', line));
        wrap.appendChild(d);
      }
    }
    box.appendChild(wrap);
  }

  function renderRing(box) {
    clear(box);
    var st = state;
    var ring = (st && st.ring) || { count: 0, starts: [], sweep: 0 };
    var track = (st && st.track) || {};

    // ★ 画布必须是正方形，而且尺寸要用 px 写死。
    //
    //   踩过的坑：原来是 cv.style.width/height = 100%，像素尺寸却取自
    //   box.clientWidth/clientHeight。两者只要不等（盒子有 padding、或者首次
    //   渲染时还没布局、clientWidth 取到 0 走了 320 的回退、又或者用户把窗口
    //   拉大后没有重新测量），CSS 就会把画布**拉伸** —— 圆变成椭圆，
    //   而且拉伸一定糊。
    //   现在：短边 = 边长，画布 px 尺寸 == 像素尺寸/dpr，任何时候都不会被拉伸。
    var avail = Math.min(box.clientWidth || 0, box.clientHeight || 0);
    if (!avail) {
      avail = 320;   // 还没布局就先按 320 画，下一次重绘会纠正过来
      // 但如果这是 ?once=1 快照模式、或者容器还是隐藏的，就没有"下一次"了，
      // 所以主动补一次重绘（有次数上限，避免量不到时无限刷帧）。
      if (refitLeft > 0) {
        refitLeft--;
        if (window.requestAnimationFrame) {
          window.requestAnimationFrame(function () { repaint(); });
        } else {
          setTimeout(function () { repaint(); }, 16);
        }
      }
    } else {
      refitLeft = 3;
    }
    var side = Math.max(80, Math.round(avail));
    var dpr = window.devicePixelRatio || 1;

    var cv = el('canvas', 'ring');
    cv.setAttribute('data-fit', box.clientWidth + 'x' + box.clientHeight);
    cv.style.width = side + 'px';
    cv.style.height = side + 'px';
    cv.width = Math.max(1, Math.round(side * dpr));
    cv.height = Math.max(1, Math.round(side * dpr));
    box.appendChild(cv);

    var g = cv.getContext('2d');
    g.scale(dpr, dpr);
    var cx = side / 2, cy = side / 2;
    var rOut = side * 0.42;
    var rIn = rOut * 0.62;

    var n = ring.count || 0;
    var day = document.documentElement.getAttribute('data-theme') === 'day';
    if (!n) {
      g.fillStyle = day ? '#5b6b7c' : '#546e7a';
      g.font = '600 13px Arial, PingFang SC, Microsoft YaHei, system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText('还没有区段数据', cx, cy);
      return;
    }

    var dy = {}; (track.doubleYellowSectors || []).forEach(function (x) { dy[x] = 1; });
    var ye = {}; (track.yellowSectors || []).forEach(function (x) { ye[x] = 1; });

    for (var i = 0; i < n; i++) {
      // ★ F1Layout 约定：0 度 = 12 点、顺时针。Canvas 的 0 度 = 3 点，
      //   所以这里减 90 —— F1Layout 的注释专门警告过这个 off-by-90。
      var startDeg = (ring.starts[i] !== undefined ? ring.starts[i] : i * (360 / n)) - 90;
      var endDeg = startDeg + (ring.sweep || 360 / n);
      var a0 = startDeg * Math.PI / 180, a1 = endDeg * Math.PI / 180;

      var sec = i + 1;
      var col = '#37474f';
      if (dy[sec]) { col = '#f9a825'; } else if (ye[sec]) { col = '#fdd835'; }
      if (track.level >= 6) { col = '#d32f2f'; }

      g.beginPath();
      g.arc(cx, cy, rOut, a0, a1);
      g.arc(cx, cy, rIn, a1, a0, true);
      g.closePath();
      g.fillStyle = col;
      g.fill();
      g.strokeStyle = day ? '#c5ced9' : '#0d1117';
      g.lineWidth = 1.5;
      g.stroke();

      // 区段号（宽了才画，和 F1Layout.labelFits 一个意思）
      var mid = (a0 + a1) / 2;
      var rl = (rOut + rIn) / 2;
      var lx = cx + Math.cos(mid) * rl, ly = cy + Math.sin(mid) * rl;
      if ((2 * Math.PI * rIn) / n >= 16) {
        // Labels sit on colored sectors (dark/yellow/red); keep light ink.
        g.fillStyle = '#eceff1';
        g.font = '600 11px Arial, PingFang SC, Microsoft YaHei, system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(sec), lx, ly);
      }
    }

    g.fillStyle = argb(track.color);
    g.beginPath();
    g.arc(cx, cy, rIn * 0.92, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = argb(track.textColor);
    g.font = '700 15px Arial, PingFang SC, Microsoft YaHei, system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(track.label || '', cx, cy - 8);
    g.font = '11px Arial, PingFang SC, Microsoft YaHei, system-ui, sans-serif';
    g.fillText(ago(track.updatedAt), cx, cy + 12);
  }

  /** 面板标题。看板页里没有 data-board，自然就不会出现弹出按钮。 */
  function panelTitle(box, text) {
    box.appendChild(titleRow(text, box.getAttribute('data-board')));
  }

  function renderTrack(box) {
    clear(box);
    if (!ONCE) panelTitle(box, '状态');
    var st = state, track = (st && st.track) || {};
    var wrap = el('div', 'track');
    var hero = el('div', 'track-hero');
    hero.appendChild(el('div', 'big', track.label || '—'));
    if (track.detail) { hero.appendChild(el('div', 'sub', track.detail)); }
    wrap.appendChild(hero);
    var kinds = track.kinds || [];
    if (kinds.length) {
      var list = el('div', 'kinds');
      for (var i = 0; i < kinds.length; i++) {
        var chip = el('span', 'chip', kinds[i]);
        chip.style.background = kindColor(kinds[i]);
        list.appendChild(chip);
      }
      wrap.appendChild(list);
    } else {
      wrap.appendChild(el('div', 'sub', '暂无额外旗语状态'));
    }
    box.appendChild(wrap);
  }

  function renderTyres(box) {
    clear(box);
    if (!ONCE) panelTitle(box, '轮胎进站');
    var cars = ((state && state.cars) || []).slice();
    cars.sort(function (a, b) {
      var pa = parseInt(a.position, 10), pb = parseInt(b.position, 10);
      if (!isNaN(pa) && !isNaN(pb) && pa !== pb) return pa - pb;
      if (!isNaN(pa) && isNaN(pb)) return -1;
      if (isNaN(pa) && !isNaN(pb)) return 1;
      return String(a.tla || '').localeCompare(String(b.tla || ''));
    });
    var wrap = el('div', 'tyres');
    for (var i = 0; i < cars.length; i++) {
      var car = cars[i];
      var d = el('div', 'tcell' + (car.inPit ? ' inpits' : '') + (car.retired ? ' retired' : ''));
      d.appendChild(el('span', 'tpos', car.position || '—'));
      d.appendChild(el('span', 'ttla', car.tla || ''));
      d.appendChild(compoundBadge(car.compound, car.compoundCn));
      d.appendChild(el('span', 'tlaps', car.tyreLaps ? (car.tyreLaps + '圈') : '—'));
      if (car.pitStops) { d.appendChild(el('span', 'tpit', 'P' + car.pitStops)); }
      wrap.appendChild(d);
    }
    if (!cars.length) {
      wrap.appendChild(el('div', 'sub', '还没有轮胎 / 进站数据'));
    }
    box.appendChild(wrap);
  }

  // Timing board column picker (persist which columns stay visible).
  var TIMING_COLS_STORAGE = 'f1-timing-columns';
  var TIMING_COLS = [
    { id: 'pos',    cls: 'num',         label: '#', always: true },
    { id: 'who',    cls: 'who',         label: '车手', always: true },
    { id: 'status', cls: 'col-status',  label: '状态', menuLabel: '状态', always: false },
    { id: 'gap',    cls: 'col-gap',     label: '榜首差距', always: false },
    { id: 'int',    cls: 'col-int',     label: '前车差距', always: false },
    { id: 'tyre',   cls: 'col-tyre',    label: '轮胎', always: false },
    { id: 'pit',    cls: 'col-pit',     label: '进站', always: false }
  ];
  var TIMING_COLS_DEFAULT = TIMING_COLS.map(function (c) { return c.id; });
  // Content-ish weights; visible columns are re-normalized to 100% panel width.
  var TIMING_COL_WEIGHTS = {
    pos: 7, who: 20, status: 8, gap: 16, int: 16, tyre: 15, pit: 14
  };
  var TIMING_COLS_VER_KEY = 'f1-timing-columns-v';
  var TIMING_COLS_VER = '3'; // v2: dedicated 状态 (track status) column
  // Survives full table rebuilds on each SSE push so the menu can stay open.
  var timingColsMenuOpen = false;

  function loadTimingColumns() {
    var vis = {};
    var i;
    for (i = 0; i < TIMING_COLS.length; i++) vis[TIMING_COLS[i].id] = true;
    try {
      var raw = localStorage.getItem(TIMING_COLS_STORAGE);
      if (!raw) {
        try { localStorage.setItem(TIMING_COLS_VER_KEY, TIMING_COLS_VER); } catch (e0) {}
        return vis;
      }
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return vis;
      var chosen = {};
      for (i = 0; i < arr.length; i++) chosen[arr[i]] = true;
      for (i = 0; i < TIMING_COLS.length; i++) {
        var c = TIMING_COLS[i];
        vis[c.id] = c.always ? true : !!chosen[c.id];
      }
      // Migrate old separate 圈 (laps) into 轮胎 (tyre).
      if (chosen.laps && !chosen.tyre) vis.tyre = true;
      // Sensible minimum: never hide both 名次 and 车手.
      if (!vis.pos && !vis.who) { vis.pos = true; vis.who = true; }
      // v3+: ensure 状态 column defaults on when prefs version lags.
      try {
        if (localStorage.getItem(TIMING_COLS_VER_KEY) !== TIMING_COLS_VER) {
          vis.status = true;
          localStorage.setItem(TIMING_COLS_VER_KEY, TIMING_COLS_VER);
          // Persist so a refresh does not treat missing id as "user hid it".
          var outMig = [];
          for (var mi = 0; mi < TIMING_COLS.length; mi++) {
            var mc = TIMING_COLS[mi];
            if (mc.always || vis[mc.id]) outMig.push(mc.id);
          }
          localStorage.setItem(TIMING_COLS_STORAGE, JSON.stringify(outMig));
        }
      } catch (eVer) {}
      return vis;
    } catch (e) {
      return vis;
    }
  }

  function saveTimingColumns(vis) {
    var out = [];
    for (var i = 0; i < TIMING_COLS.length; i++) {
      var c = TIMING_COLS[i];
      if (c.always || vis[c.id]) out.push(c.id);
    }
    try { localStorage.setItem(TIMING_COLS_STORAGE, JSON.stringify(out)); } catch (e) {}
  }

  function applyTimingColumnWidths(wrap, vis) {
    if (!wrap) return;
    vis = vis || loadTimingColumns();
    var total = 0;
    var i, c;
    for (i = 0; i < TIMING_COLS.length; i++) {
      c = TIMING_COLS[i];
      if (vis[c.id]) total += TIMING_COL_WEIGHTS[c.id] || 0;
    }
    if (total <= 0) total = 1;
    for (i = 0; i < TIMING_COLS.length; i++) {
      c = TIMING_COLS[i];
      if (vis[c.id]) {
        var pct = (TIMING_COL_WEIGHTS[c.id] || 0) / total * 100;
        wrap.style.setProperty('--w-' + c.id, pct.toFixed(2) + '%');
      } else {
        wrap.style.setProperty('--w-' + c.id, '0%');
      }
    }
  }

  function applyTimingColumnVisibility(wrap) {
    if (!wrap) return;
    var vis = loadTimingColumns();
    for (var i = 0; i < TIMING_COLS.length; i++) {
      var c = TIMING_COLS[i];
      wrap.classList.toggle('hide-' + c.id, !vis[c.id]);
    }
    applyTimingColumnWidths(wrap, vis);
  }

  // Vertical density: scale font / padding / sector bands so rows fill panel height.
  // t=0 minimum readable, t=1 roomy ceiling; then stretch table to absorb leftover.
  // Compact only changes horizontal pad (CSS) — never lowers these vertical ceilings,
  // otherwise shrinking the window width leaves a dead grey gap under the last row.
  function applyBoardDensityScale(wrap, t, isSectors) {
    if (!wrap) return;
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    var minFs = 9;
    var maxFs = isSectors ? 15.5 : 17;
    var minPad = 1;
    var maxPad = isSectors ? 12 : 16;
    var minThPad = 2;
    var maxThPad = 8;
    var minThFs = 8;
    var maxThFs = 12;
    var minMini = 3;
    var maxMini = 10;
    var fs = minFs + (maxFs - minFs) * t;
    var tdPad = minPad + (maxPad - minPad) * t;
    var thPad = minThPad + (maxThPad - minThPad) * t;
    var thFs = minThFs + (maxThFs - minThFs) * t;
    var mini = minMini + (maxMini - minMini) * t;
    // Skip style writes when nothing changed (avoids layout thrash during resize).
    var key = (isSectors ? 's' : 't') + ':' + t.toFixed(3);
    if (wrap.__boardDensityKey === key) return;
    wrap.__boardDensityKey = key;
    wrap.style.setProperty('--board-fs', fs.toFixed(2) + 'px');
    wrap.style.setProperty('--board-th-fs', thFs.toFixed(2) + 'px');
    wrap.style.setProperty('--board-td-pad-y', tdPad.toFixed(2) + 'px');
    wrap.style.setProperty('--board-th-pad-y', thPad.toFixed(2) + 'px');
    wrap.style.setProperty('--board-th-pad-b', (thPad + 2).toFixed(2) + 'px');
    if (isSectors) {
      wrap.style.setProperty('--sec-mini-h', mini.toFixed(2) + 'px');
      wrap.style.setProperty('--sec-mini-gap', (0.5 + 0.5 * t).toFixed(2) + 'px');
      wrap.style.setProperty('--sec-band-gap', (0.5 + 0.5 * t).toFixed(2) + 'px');
    }
  }

  function setTableHeightPx(table, px) {
    if (!table) return;
    var next = (px == null || px === '') ? '' : (px + 'px');
    if (table.style.height === next) return;
    table.style.height = next;
  }

  /**
   * Fit board rows to wrap height.
   * mode 'cheap': keep last density, only stretch/clear height (for live drag).
   * mode 'exact' (default): binary-search density, then stretch if spare room.
   */
  function fitBoardVertical(wrap, isSectors, mode) {
    if (!wrap) return;
    var table = wrap.querySelector('table');
    if (!table) return;
    mode = mode || 'exact';
    var avail = wrap.clientHeight || 0;
    if (avail <= 0 && wrap.parentElement) avail = wrap.parentElement.clientHeight || 0;
    if (avail <= 0) return;

    // Empty overlay (no car rows / hidden table): never stretch or density-fit.
    if (wrap.classList.contains('is-empty') || !boardHasCarRows(table)) {
      setTableHeightPx(table, '');
      wrap.__boardFit = {
        avail: avail,
        t: 1,
        isSectors: !!isSectors,
        exact: mode === 'exact',
        stretched: false
      };
      return;
    }

    var prev = wrap.__boardFit || {};
    if (Math.abs((prev.avail || 0) - avail) < 2 &&
        !!prev.isSectors === !!isSectors &&
        prev.exact && mode === 'exact') {
      // Size stable since last exact fit — only keep stretch in sync.
      if (prev.stretched) setTableHeightPx(table, avail);
      return;
    }

    if (mode === 'cheap') {
      // During drag: no scrollHeight reads. Keep density; only adjust stretch.
      if (prev.t == null) {
        // First paint mid-drag: one light exact later via settle; for now fill.
        setTableHeightPx(table, avail);
        wrap.__boardFit = { avail: avail, t: prev.t, isSectors: !!isSectors, exact: false, stretched: true };
        return;
      }
      if (prev.stretched) setTableHeightPx(table, avail);
      else setTableHeightPx(table, '');
      wrap.__boardFit = {
        avail: avail,
        t: prev.t,
        isSectors: !!isSectors,
        exact: false,
        stretched: !!prev.stretched
      };
      return;
    }

    // Exact: measure natural height under density scale.
    setTableHeightPx(table, '');
    var lo = 0;
    var hi = 1;
    var i;
    var t = 1;
    applyBoardDensityScale(wrap, 1, isSectors);
    var needed = table.scrollHeight;
    if (needed > avail + 2) {
      // Binary-search largest t that fits; 7 iters ≈ 0.8% — enough for px fonts.
      for (i = 0; i < 7; i++) {
        var mid = (lo + hi) / 2;
        applyBoardDensityScale(wrap, mid, isSectors);
        needed = table.scrollHeight;
        if (needed <= avail + 2) lo = mid;
        else hi = mid;
      }
      t = lo;
      applyBoardDensityScale(wrap, t, isSectors);
      setTableHeightPx(table, '');
      wrap.__boardFit = { avail: avail, t: t, isSectors: !!isSectors, exact: true, stretched: false };
      return;
    }
    // Spare vertical space: stretch table so leftover distributes across rows.
    setTableHeightPx(table, avail);
    wrap.__boardFit = { avail: avail, t: 1, isSectors: !!isSectors, exact: true, stretched: true };
  }

  function boardHasCarRows(table) {
    if (!table) return false;
    var rows = table.querySelectorAll('tr');
    var i;
    for (i = 0; i < rows.length; i++) {
      if (rows[i].querySelector('th')) continue;
      if (rows[i].classList.contains('board-empty')) continue;
      return true;
    }
    return false;
  }

  var BOARD_EMPTY_COPY = '等待成绩数据';

  function timingTyreHeaderInner(label) {
    return el('span', 'tyre-col-head', label);
  }

  /** Timing board only: wrap existing plain 「轮胎」 th after CSS/JS upgrades. */
  function upgradeTimingTyreHeader(table) {
    if (!table || !table.classList.contains('timing') || table.classList.contains('sectors')) return;
    var th = table.querySelector('th.col-tyre');
    if (!th || th.querySelector('.tyre-col-head')) return;
    var label = th.textContent;
    th.textContent = '';
    th.appendChild(timingTyreHeaderInner(label));
  }

  function ensureBoardHeader(table, cols) {
    if (!table || !cols || !cols.length) return;
    if (table.querySelector('th')) {
      upgradeTimingTyreHeader(table);
      return;
    }
    var head = el('tr');
    var i;
    for (i = 0; i < cols.length; i++) {
      var col = cols[i];
      var th = el('th', col.cls || null);
      if (col.id === 'tyre') th.appendChild(timingTyreHeaderInner(col.label));
      else th.textContent = col.label;
      head.appendChild(th);
    }
    if (table.firstChild) table.insertBefore(head, table.firstChild);
    else table.appendChild(head);
  }

  function clearBoardTable(table) {
    if (!table) return;
    while (table.firstChild) table.removeChild(table.firstChild);
  }

  /** Centered 等待成绩数据 overlay; hide table chrome (no header) until cars exist. */
  function ensureBoardEmpty(wrap) {
    if (!wrap) return;
    wrap.classList.add('is-empty');
    clearBoardTable(wrap.querySelector('table.timing'));
    var empty = wrap.querySelector('.board-empty');
    if (!empty) {
      empty = el('div', 'board-empty tm-empty', BOARD_EMPTY_COPY);
      wrap.appendChild(empty);
    } else {
      empty.textContent = BOARD_EMPTY_COPY;
    }
  }

  function removeBoardEmpty(wrap) {
    if (!wrap) return;
    wrap.classList.remove('is-empty');
    var empty = wrap.querySelector('.board-empty');
    if (empty && empty.parentNode) empty.parentNode.removeChild(empty);
  }

  function fitTimingTable(wrap, mode) {
    if (!wrap) return;
    var w = wrap.clientWidth || 0;
    var h = wrap.clientHeight || 0;
    var prev = wrap.__boardFitSize || {};
    if (mode === 'cheap' &&
        Math.abs((prev.w || 0) - w) < 2 &&
        Math.abs((prev.h || 0) - h) < 2) {
      return;
    }
    wrap.__boardFitSize = { w: w, h: h };
    var wantCompact = w > 0 && w < 520;
    if (wrap.classList.contains('compact') !== wantCompact) {
      wrap.classList.toggle('compact', wantCompact);
    }
    // Column visibility is independent of size; skip on cheap drag frames.
    if (mode !== 'cheap' || !wrap.__timingColsReady) {
      applyTimingColumnVisibility(wrap);
      wrap.__timingColsReady = true;
    }
    fitBoardVertical(wrap, false, mode);
  }

  // Sector board: same dense fill as timing (no column picker; all cols visible).
  var SECTOR_COL_WEIGHTS = {
    pos: 7, who: 14, tyre: 10, best: 13, last: 13, s1: 14, s2: 14, s3: 15
  };
  var SECTOR_HEAD_COLS = [
    { label: '#', cls: 'num' },
    { label: '车手', cls: 'who' },
    { label: '轮胎', cls: 'col-tyre' },
    { label: '最快圈', cls: 'col-best' },
    { label: '本圈', cls: 'col-last' },
    { label: 'S1', cls: 'col-s1' },
    { label: 'S2', cls: 'col-s2' },
    { label: 'S3', cls: 'col-s3' }
  ];

  function applySectorColumnWidths(wrap) {
    if (!wrap) return;
    // Percent widths are constant — apply once per wrap lifetime.
    if (wrap.__sectorColsApplied) return;
    var ids = ['pos', 'who', 'tyre', 'best', 'last', 's1', 's2', 's3'];
    var total = 0;
    var i;
    for (i = 0; i < ids.length; i++) total += SECTOR_COL_WEIGHTS[ids[i]] || 0;
    if (total <= 0) total = 1;
    for (i = 0; i < ids.length; i++) {
      var id = ids[i];
      var pct = (SECTOR_COL_WEIGHTS[id] || 0) / total * 100;
      wrap.style.setProperty('--w-' + id, pct.toFixed(2) + '%');
    }
    wrap.__sectorColsApplied = true;
  }

  function fitSectorsTable(wrap, mode) {
    if (!wrap) return;
    var w = wrap.clientWidth || 0;
    var h = wrap.clientHeight || 0;
    var prev = wrap.__boardFitSize || {};
    if (mode === 'cheap' &&
        Math.abs((prev.w || 0) - w) < 2 &&
        Math.abs((prev.h || 0) - h) < 2) {
      return;
    }
    wrap.__boardFitSize = { w: w, h: h };
    var wantCompact = w > 0 && w < 560;
    if (wrap.classList.contains('compact') !== wantCompact) {
      wrap.classList.toggle('compact', wantCompact);
    }
    applySectorColumnWidths(wrap);
    fitBoardVertical(wrap, true, mode);
  }

  /**
   * One ResizeObserver per board box lifetime (survives clear()+rebuild).
   * Live drag: rAF + cheap fit (no binary search). Settle ~80ms: one exact fit.
   */
  function ensureBoardFitObserver(box, kind) {
    if (!box || box.__boardFitRo) return;
    var rafId = null;
    var settleId = null;
    var lastW = -1;
    var lastH = -1;
    function wrapOf() {
      return box.querySelector(kind === 'sectors' ? '.sectors-wrap' : '.timing-wrap');
    }
    function runFit(mode) {
      var wrap = wrapOf();
      if (!wrap) return;
      if (kind === 'sectors') fitSectorsTable(wrap, mode);
      else fitTimingTable(wrap, mode);
    }
    try {
      var ro = new ResizeObserver(function () {
        var wrap = wrapOf();
        if (!wrap) return;
        var w = wrap.clientWidth || 0;
        var h = wrap.clientHeight || 0;
        // Also accept box size when wrap has not stretched yet.
        if (h <= 0) h = box.clientHeight || 0;
        if (Math.abs(w - lastW) < 2 && Math.abs(h - lastH) < 2) return;
        lastW = w;
        lastH = h;
        if (rafId != null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(function () {
          rafId = null;
          runFit('cheap');
          if (settleId != null) clearTimeout(settleId);
          settleId = setTimeout(function () {
            settleId = null;
            runFit('exact');
          }, 80);
        });
      });
      ro.observe(box);
      box.__boardFitRo = ro;
    } catch (e) { /* ignore */ }
  }
  function buildTimingColsMenu(wrap) {
    var bar = el('div', 'timing-cols-bar');
    var btn = el('button', 'timing-cols-btn', '列');
    btn.type = 'button';
    btn.title = '选择成绩榜显示的列';
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', timingColsMenuOpen ? 'true' : 'false');

    var menu = el('div', 'timing-cols-menu');
    if (!timingColsMenuOpen) menu.hidden = true;
    menu.setAttribute('role', 'menu');

    var vis = loadTimingColumns();
    for (var i = 0; i < TIMING_COLS.length; i++) {
      (function (col) {
        var lab = el('label', 'timing-cols-item');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !!vis[col.id];
        if (col.always) {
          cb.disabled = true;
          lab.title = '名次与车手始终显示';
        }
        cb.addEventListener('change', function () {
          var next = loadTimingColumns();
          next[col.id] = !!cb.checked;
          if (!next.pos && !next.who) {
            next.pos = true;
            next.who = true;
            cb.checked = true;
          }
          saveTimingColumns(next);
          applyTimingColumnVisibility(wrap);
        });
        lab.appendChild(cb);
        lab.appendChild(document.createTextNode(' ' + (col.menuLabel || col.label)));
        menu.appendChild(lab);
      })(TIMING_COLS[i]);
    }

    function setOpen(open) {
      timingColsMenuOpen = !!open;
      menu.hidden = !timingColsMenuOpen;
      btn.setAttribute('aria-expanded', timingColsMenuOpen ? 'true' : 'false');
    }

    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      setOpen(!timingColsMenuOpen);
    });
    menu.addEventListener('click', function (ev) { ev.stopPropagation(); });

    if (!buildTimingColsMenu._docBound) {
      buildTimingColsMenu._docBound = true;
      document.addEventListener('click', function () {
        if (!timingColsMenuOpen) return;
        timingColsMenuOpen = false;
        var openMenus = document.querySelectorAll('.timing-cols-menu');
        for (var j = 0; j < openMenus.length; j++) openMenus[j].hidden = true;
        var openBtns = document.querySelectorAll('.timing-cols-btn');
        for (var k = 0; k < openBtns.length; k++) {
          openBtns[k].setAttribute('aria-expanded', 'false');
        }
      });
    }

    bar.appendChild(btn);
    bar.appendChild(menu);
    return bar;
  }

  /** Put 「列」 in the board title row (b-head / ptitle).
   *  Director iframe (?once=1): parent .p-head owns the control — no tools strip row. */
  function placeTimingColsControl(box, wrap) {
    var root = box.parentElement;
    if (root) {
      var stale = root.querySelectorAll('.b-head > .timing-cols-bar, .timing-tools, .b-box > .timing-cols-bar');
      for (var i = 0; i < stale.length; i++) stale[i].remove();
    }
    // Drop any leftover tools strip from older builds inside this box.
    var oldTools = box.querySelectorAll('.timing-tools');
    for (var t = 0; t < oldTools.length; t++) oldTools[t].remove();

    if (ONCE) {
      // Embedded in director: column picker lives in the outer panel header.
      // Keep a zero-height float only when we are top-level (no parent chrome).
      if (window.parent && window.parent !== window) return;
      var barFloat = buildTimingColsMenu(wrap);
      barFloat.classList.add('timing-cols-float');
      box.appendChild(barFloat);
      return;
    }

    var bar = buildTimingColsMenu(wrap);
    var head = root && root.querySelector('.b-head');
    if (head) {
      // Standalone /board page: same row as title + 收回全部
      head.appendChild(bar);
      return;
    }
    // Main window panel: same row as 成绩榜 + 弹出 (reuse if already built)
    var title = box.querySelector('.ptitle');
    if (!title) {
      title = titleRow('成绩榜', box.getAttribute('data-board'));
      box.appendChild(title);
    } else {
      var oldBar = title.querySelector('.timing-cols-bar');
      if (oldBar) oldBar.remove();
    }
    // 列在「弹出」左侧，弹出保持最右
    var pop = title.querySelector('.p-pop');
    if (pop) title.insertBefore(bar, pop);
    else title.appendChild(bar);
  }

  function refreshTimingColumnsFromStorage() {
    var wraps = document.querySelectorAll('.timing-wrap');
    for (var i = 0; i < wraps.length; i++) applyTimingColumnVisibility(wraps[i]);
  }


  /**
   * Driver track status for the 状态 column.
   * Priority when several flags are true: retired > knockedOut > stopped > inPit > pitOut.
   */
  /** Row greys out for retired / knocked-out on timing + sectors boards. */
  function carRowRetired(car) {
    return !!(car && (car.retired || car.knockedOut));
  }

    function carTrackStatus(car) {
    if (!car) return null;
    // SVG icons in icons/status-*.svg — 进站↓红 / 出站↑绿 / 停车 STOP / 退赛✕红 / 淘汰─红
    if (car.retired) return { kind: 'retired', title: '退赛' };
    if (car.knockedOut) return { kind: 'knocked', title: '淘汰' };
    if (car.stopped) return { kind: 'stopped', title: '停车' };
    if (car.inPit) return { kind: 'pit', title: '进站' };
    if (car.pitOut) return { kind: 'pitout', title: '出站' };
    return null;
  }

  function trackStatusTd(car) {
    var td = el('td', 'col-status');
    var st = carTrackStatus(car);
    if (!st) {
      td.appendChild(el('span', 'trk-status trk-empty', ''));
      return td;
    }
    var badge = el('span', 'trk-status trk-' + st.kind);
    badge.title = st.title;
    var img = document.createElement('img');
    img.className = 'trk-status-icon';
    img.alt = st.title;
    img.src = '/icons/status-' + st.kind + '.svg';
    img.draggable = false;
    badge.appendChild(img);
    td.appendChild(badge);
    return td;
  }

  function rankSwapApi() {
    return (typeof window !== 'undefined' && window.F1RankSwap) || null;
  }

  function carRowKey(c) {
    var RS = rankSwapApi();
    if (RS) return RS.carKey(c);
    if (!c) return '';
    if (c.number != null && c.number !== '') return String(c.number);
    return String(c.tla || '');
  }

  function applyTimingPlace(tr, c) {
    var tds = tr.children;
    if (tds[0]) tds[0].textContent = c.position || '';
    if (tds[3]) tds[3].textContent = c.gap || '';
    if (tds[4]) tds[4].textContent = c.interval || '';
  }

  function buildTimingRow(c) {
    var tr = el('tr');
    if (carRowRetired(c)) { tr.classList.add('retired'); }
    tr.setAttribute('data-car', carRowKey(c));
    tr.appendChild(el('td', 'num', c.position || ''));
    var who = el('td', 'who');
    var bar = el('span', 'teambar');
    bar.style.background = c.teamColour ? ('#' + c.teamColour.replace('#', '')) : '#555';
    who.appendChild(bar);
    who.appendChild(el('span', 'tla', c.tla || ''));
    var carnoEl = el('span', 'carno', c.number != null && c.number !== '' ? String(c.number) : '');
    applyCarnoTeamColour(carnoEl, c.teamColour);
    who.appendChild(carnoEl);
    tr.appendChild(who);
    tr.appendChild(trackStatusTd(c));
    tr.appendChild(el('td', 'mono col-gap', c.gap || ''));
    tr.appendChild(el('td', 'mono col-int', c.interval || ''));
    var tyreTd = el('td', 'col-tyre');
    var tyreCell = el('span', 'tyre-stint');
    tyreCell.appendChild(compoundBadge(c.compound, c.compoundCn));
    var lapsTxt = formatTyreLaps(c.tyreLaps);
    tyreCell.appendChild(el('span', 'tlaps', lapsTxt));
    tyreTd.appendChild(tyreCell);
    tr.appendChild(tyreTd);
    tr.appendChild(el('td', 'mono col-pit', c.pitStops || ''));
    return tr;
  }

  function patchTrackStatusTd(td, car) {
    var st = carTrackStatus(car);
    var badge = td.querySelector('.trk-status');
    if (!st) {
      if (badge && badge.classList.contains('trk-empty')) return;
      clear(td);
      td.appendChild(el('span', 'trk-status trk-empty', ''));
      return;
    }
    var wantClass = 'trk-status trk-' + st.kind;
    var img = badge && badge.querySelector('img.trk-status-icon');
    if (badge && img && badge.className === wantClass && badge.title === st.title) {
      return; // same icon —avoid img reload flicker
    }
    clear(td);
    badge = el('span', wantClass);
    badge.title = st.title;
    img = document.createElement('img');
    img.className = 'trk-status-icon';
    img.alt = st.title;
    img.src = '/icons/status-' + st.kind + '.svg';
    img.draggable = false;
    img.width = (st.kind === 'stopped') ? 30 : 16;
    img.height = 16;
    badge.appendChild(img);
    td.appendChild(badge);
  }

  function patchTimingRow(tr, c, opts) {
    opts = opts || {};
    tr.classList.toggle('retired', carRowRetired(c));
    tr.setAttribute('data-car', carRowKey(c));
    var tds = tr.children;
    // 0 num, 1 who, 2 status, 3 gap, 4 int, 5 tyre, 6 pit
    // POS / gap / interval are place-dependent — hold them while the row slides.
    if (tds[0] && !opts.deferPlace) tds[0].textContent = c.position || '';
    if (tds[1]) {
      var bar = tds[1].querySelector('.teambar');
      if (bar) bar.style.background = c.teamColour ? ('#' + c.teamColour.replace('#', '')) : '#555';
      var tla = tds[1].querySelector('.tla');
      if (tla) tla.textContent = c.tla || '';
      var carno = tds[1].querySelector('.carno');
      if (carno) {
        carno.textContent = c.number != null && c.number !== '' ? String(c.number) : '';
        applyCarnoTeamColour(carno, c.teamColour);
      }
    }
    if (tds[2]) patchTrackStatusTd(tds[2], c);
    if (tds[3] && !opts.deferPlace) tds[3].textContent = c.gap || '';
    if (tds[4] && !opts.deferPlace) tds[4].textContent = c.interval || '';
        if (tds[5]) {
      var badge = tds[5].querySelector('.tyre-stint');
      var lapsTxt = formatTyreLaps(c.tyreLaps);
      if (badge) {
        var tlaps = badge.querySelector('.tlaps');
        if (tlaps) tlaps.textContent = lapsTxt;
        var wantLetter = compoundInfo(c.compound, c.compoundCn).letter;
        var curBadge = badge.querySelector('.ttyre, .compound, .tyre');
        var cur = curBadge ? String(curBadge.textContent || '').trim() : '';
        if (wantLetter !== cur) {
          clear(tds[5]);
          var tyreCell = el('span', 'tyre-stint');
          tyreCell.appendChild(compoundBadge(c.compound, c.compoundCn));
          tyreCell.appendChild(el('span', 'tlaps', lapsTxt));
          tds[5].appendChild(tyreCell);
        }
      } else {
        clear(tds[5]);
        var tyreCell2 = el('span', 'tyre-stint');
        tyreCell2.appendChild(compoundBadge(c.compound, c.compoundCn));
        tyreCell2.appendChild(el('span', 'tlaps', lapsTxt));
        tds[5].appendChild(tyreCell2);
      }
    }
    if (tds[6]) tds[6].textContent = c.pitStops || '';
  }

  function renderTiming(box) {
    var cars = (state && state.cars) || [];
    var wrap = box.querySelector('.timing-wrap');
    var table = wrap && wrap.querySelector('table.timing');
    // In-place update: keeps density fit + avoids wipe flicker on every SSE.
    if (wrap && table && table.getAttribute('data-live') === '1') {
      if (!cars.length) {
        ensureBoardEmpty(wrap);
      } else {
        removeBoardEmpty(wrap);
        ensureBoardHeader(table, TIMING_COLS);
        var RS = rankSwapApi();
        if (RS) {
          RS.reconcile(table, cars, {
            buildRow: buildTimingRow,
            patchRow: patchTimingRow,
            applyPlace: applyTimingPlace
          });
        } else {
          var rows = table.querySelectorAll('tr');
          var data = [];
          var di;
          for (di = 0; di < rows.length; di++) {
            if (rows[di].querySelector('th')) continue;
            if (rows[di].classList.contains('board-empty')) continue;
            data.push(rows[di]);
          }
          while (data.length > cars.length) {
            var extra = data.pop();
            if (extra && extra.parentNode) extra.parentNode.removeChild(extra);
          }
          for (var i = 0; i < cars.length; i++) {
            var tr = data[i];
            if (!tr) table.appendChild(buildTimingRow(cars[i]));
            else patchTimingRow(tr, cars[i]);
          }
        }
      }
      // Keep existing title + column picker; re-placing would stack .ptitle rows.
      // Prefer exact density fit (early-outs when size stable) so pop-out / first
      // layout after avail=0 still shrinks rows — cheap never recomputes scale.
      if (!wrap.__boardFit || !wrap.__boardFit.exact || wrap.__timingCars !== cars.length) {
        wrap.__boardFit = null;
      }
      wrap.__timingCars = cars.length;
      fitTimingTable(wrap, 'exact');
      ensureBoardFitObserver(box, 'timing');
      return;
    }

    clear(box);
    wrap = el('div', 'timing-wrap');
    placeTimingColsControl(box, wrap);
    table = el('table', 'timing');
    table.setAttribute('data-live', '1');
    wrap.appendChild(table);
    box.appendChild(wrap);
    if (!cars.length) {
      ensureBoardEmpty(wrap);
    } else {
      ensureBoardHeader(table, TIMING_COLS);
      for (var j = 0; j < cars.length; j++) {
        table.appendChild(buildTimingRow(cars[j]));
      }
    }
    fitTimingTable(wrap, 'exact');
    ensureBoardFitObserver(box, 'timing');
  }

  function parseWeatherExtras(text) {
    var s = String(text || '');
    var out = { humidity: '', wind: '', rain: '', raining: false, pressure: '' };
    var m;
    m = /湿度\s*([0-9]+(?:\.[0-9]+)?)\s*%/.exec(s);
    if (m) out.humidity = m[1] + '%';
    m = /风(?:速)?\s*([0-9]+(?:\.[0-9]+)?)\s*(m\/s|km\/h)?/i.exec(s);
    if (m) out.wind = m[1] + (m[2] ? (' ' + m[2]) : ' m/s');
    m = /气压\s*([0-9]+(?:\.[0-9]+)?)\s*(hPa|mbar|mb)?/i.exec(s);
    if (m) out.pressure = m[1] + (m[2] ? (' ' + m[2]) : ' hPa');
    // Only treat as raining on explicit positive signals (not the label alone).
    if (/(?:有雨|正在下雨|下雨中)/.test(s) || /Rainfall\s*[:=]?\s*1\b/i.test(s)) {
      out.raining = true;
      out.rain = '有雨';
    } else if (/(?:无雨|未降雨)/.test(s) || /Rainfall\s*[:=]?\s*0\b/i.test(s)) {
      out.raining = false;
    }
    return out;
  }

  function formatTemp(v) {
    if (v == null || v === '') return '';
    var s = String(v).trim();
    if (!s || s === '—') return '';
    if (/°\s*C|℃/i.test(s)) return s.replace(/℃/g, '°C');
    if (/^-?[0-9]+(?:\.[0-9]+)?$/.test(s)) return s + '°C';
    return s;
  }

  var WEATHER_STORAGE = 'f1-weather-module-order';
  var WEATHER_DEFAULT_ORDER = ['air', 'track', 'humidity', 'wind', 'pressure', 'rain'];
  var WEATHER_LABELS = {
    air: '气温',
    track: '赛道温度',
    humidity: '湿度',
    wind: '风速',
    pressure: '气压',
    rain: '降雨'
  };

  function loadWeatherOrder() {
    try {
      var raw = localStorage.getItem(WEATHER_STORAGE);
      if (!raw) return WEATHER_DEFAULT_ORDER.slice();
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return WEATHER_DEFAULT_ORDER.slice();
      var seen = {};
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        var id = arr[i];
        if (WEATHER_LABELS[id] && !seen[id]) {
          seen[id] = true;
          out.push(id);
        }
      }
      for (var j = 0; j < WEATHER_DEFAULT_ORDER.length; j++) {
        var d = WEATHER_DEFAULT_ORDER[j];
        if (!seen[d]) out.push(d);
      }
      return out;
    } catch (e) {
      return WEATHER_DEFAULT_ORDER.slice();
    }
  }

  function saveWeatherOrder(order) {
    try { localStorage.setItem(WEATHER_STORAGE, JSON.stringify(order)); } catch (e) {}
  }

/** F1 WeatherData.WindDirection is degrees from north, clockwise. */
  function windDirCn(deg) {
    var d = parseFloat(deg);
    if (isNaN(d)) return '';
    d = ((d % 360) + 360) % 360;
    var names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    return names[Math.round(d / 45) % 8];
  }

  function weatherValuesFromState() {
    var w = (state && state.weather) || {};
    var extras = parseWeatherExtras(w.text);
    var air = formatTemp(w.air);
    var track = formatTemp(w.track);
    if (!air) {
      var ma = /气温\s*([0-9]+(?:\.[0-9]+)?)\s*°?\s*C?/i.exec(String(w.text || ''));
      if (ma) air = ma[1] + '°C';
    }
    if (!track) {
      var mt = /赛道(?:温(?:度)?)?\s*([0-9]+(?:\.[0-9]+)?)\s*°?\s*C?/i.exec(String(w.text || ''));
      if (mt) track = mt[1] + '°C';
    }
    var humidity = '';
    if (w.humidity != null && w.humidity !== '') {
      var h = String(w.humidity).trim();
      humidity = /%$/.test(h) ? h : (h + '%');
    } else {
      humidity = extras.humidity || '';
    }
    var wind = '';
    if (w.wind != null && w.wind !== '') {
      var wv = String(w.wind).trim();
      wind = /m\/s|km\/h/i.test(wv) ? wv : (wv + ' m/s');
      if (w.windDirection != null && w.windDirection !== '') {
        var degRaw = String(w.windDirection).trim();
        var dir = windDirCn(degRaw);
        wind += dir ? (' · ' + dir) : (' · ' + degRaw + '°');
      }
    } else {
      wind = extras.wind || '';
    }
    var pressure = '';
    if (w.pressure != null && w.pressure !== '') {
      var pv = String(w.pressure).trim();
      pressure = /hPa|mbar|mb/i.test(pv) ? pv : (pv + ' hPa');
    } else {
      pressure = extras.pressure || '';
    }
        var rainRaw = (w.rainfall != null && w.rainfall !== '')
      ? String(w.rainfall).trim()
      : '';
    var raining;
    if (typeof w.rain === 'boolean') {
      raining = w.rain;
    } else if (rainRaw !== '' && isFinite(parseFloat(rainRaw))) {
      raining = parseFloat(rainRaw) > 0;
    } else {
      raining = !!extras.raining;
    }
    // F1 WeatherData.Rainfall is officially 0/1 (no mm). Show status + raw code.
    var rainText;
    if (rainRaw !== '' && isFinite(parseFloat(rainRaw))) {
      var rn = parseFloat(rainRaw);
      if (rn <= 0) rainText = '无雨';
      else if (rn === 1) rainText = '降雨中';
      else rainText = String(rainRaw); // non 0/1: show raw value
    } else if (extras.rain) {
      rainText = extras.rain;
    } else {
      rainText = raining ? '降雨中' : '无雨';
    }
    return {
      air: air || '—',
      track: track || '—',
      humidity: humidity || '—',
      wind: wind || '—',
      pressure: pressure || '—',
      rain: rainText,
      raining: !!raining,
      rainRaw: rainRaw,
      windDirDeg: (w.windDirection != null && w.windDirection !== '') ? String(w.windDirection).trim() : ''
    };
  }

  function weatherMetric(id, value, raining, vals) {
    var d = el('div', 'wcell' + ((id === 'air' || id === 'track') ? ' wcell-hero' : '') +
      ((id === 'rain' && raining) ? ' warn' : ''));
    d.setAttribute('data-weather-id', id);
    d.setAttribute('draggable', 'true');
    var tip = '拖动可调整顺序';
    if (id === 'wind' && vals && vals.windDirDeg) {
      tip = '风向 ' + vals.windDirDeg + '°（从正北顺时针）· 拖动可调整顺序';
    } else if (id === 'pressure' && value && value !== '—') {
      tip = '气压 ' + value + ' · 拖动可调整顺序';
    } else if (id === 'rain') {
      tip = (value && value !== '—') ? ('降雨 ' + value + ' · 拖动可调整顺序') : '拖动可调整顺序';
    }
    d.title = tip;
    d.appendChild(el('div', 'wlabel', WEATHER_LABELS[id] || id));
    var row = el('div', 'wvalue-row');
    row.appendChild(el('div', 'wvalue', value || '—'));
    d.appendChild(row);
    d.appendChild(el('div', 'wdrag', '⋮⋮'));
    return d;
  }

  function bindWeatherDrag(wrap) {
    var dragId = null;
    wrap.addEventListener('dragstart', function (e) {
      var cell = e.target.closest && e.target.closest('.wcell');
      if (!cell || !wrap.contains(cell)) return;
      dragId = cell.getAttribute('data-weather-id');
      cell.classList.add('dragging');
      try {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', dragId || '');
      } catch (err) {}
    });
    wrap.addEventListener('dragend', function (e) {
      var cell = e.target.closest && e.target.closest('.wcell');
      if (cell) cell.classList.remove('dragging');
      wrap.querySelectorAll('.wcell.drag-over').forEach(function (n) {
        n.classList.remove('drag-over');
      });
      dragId = null;
    });
    wrap.addEventListener('dragover', function (e) {
      var cell = e.target.closest && e.target.closest('.wcell');
      if (!cell || !wrap.contains(cell)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
      wrap.querySelectorAll('.wcell.drag-over').forEach(function (n) {
        if (n !== cell) n.classList.remove('drag-over');
      });
      cell.classList.add('drag-over');
    });
    wrap.addEventListener('dragleave', function (e) {
      var cell = e.target.closest && e.target.closest('.wcell');
      if (cell) cell.classList.remove('drag-over');
    });
    wrap.addEventListener('drop', function (e) {
      e.preventDefault();
      var target = e.target.closest && e.target.closest('.wcell');
      if (!target || !wrap.contains(target)) return;
      var from = dragId || (function () {
        try { return e.dataTransfer.getData('text/plain'); } catch (err) { return ''; }
      })();
      var to = target.getAttribute('data-weather-id');
      target.classList.remove('drag-over');
      if (!from || !to || from === to) return;
      var order = [];
      wrap.querySelectorAll('.wcell').forEach(function (n) {
        order.push(n.getAttribute('data-weather-id'));
      });
      var fi = order.indexOf(from);
      var ti = order.indexOf(to);
      if (fi < 0 || ti < 0) return;
      order.splice(fi, 1);
      order.splice(ti, 0, from);
      saveWeatherOrder(order);
      // Reorder DOM to match without full repaint flicker of values
      order.forEach(function (id) {
        var node = wrap.querySelector('.wcell[data-weather-id="' + id + '"]');
        if (node) wrap.appendChild(node);
      });
    });
  }


  /**
   * Read S1/S2/S3 from a car. Prefers cars[].sectors[{value,personalBest,overallBest,status,segments}]
   * from the patched Race Control jar; falls back to flat s1/s2/s3 keys.
   * Returns { value, personalBest, overallBest, status, segments, bestValue }.
   * bestValue is TimingStats personal-best sector (stable green when live status ages to 0).
   */
  function carBestSectorValue(c, idx) {
    if (!c) return '';
    var bs = c.bestSectors || c.BestSectors;
    if (Array.isArray(bs) && bs[idx] != null && bs[idx] !== '') {
      var b = bs[idx];
      if (b != null && typeof b === 'object') return String(b.Value || b.value || '');
      return String(b);
    }
    return '';
  }

  function normalizeSegments(raw) {
    var out = [];
    if (!raw) return out;
    if (Array.isArray(raw)) {
      for (var i = 0; i < raw.length; i++) {
        var s = raw[i];
        if (s != null && typeof s === 'object') out.push(Number(s.status || s.Status || 0) || 0);
        else out.push(Number(s) || 0);
      }
      return out;
    }
    if (typeof raw === 'object') {
      var keys = Object.keys(raw).filter(function (k) { return /^\d+$/.test(k); })
        .map(Number).sort(function (a, b) { return a - b; });
      for (var j = 0; j < keys.length; j++) {
        var seg = raw[String(keys[j])];
        if (seg != null && typeof seg === 'object') out.push(Number(seg.status || seg.Status || 0) || 0);
        else out.push(Number(seg) || 0);
      }
    }
    return out;
  }

  function carSectorInfo(c, idx) {
    var empty = { value: '', personalBest: false, overallBest: false, status: 0, segments: [], bestValue: '' };
    if (!c) return empty;
    var bestValue = carBestSectorValue(c, idx);
    var sectors = c.sectors || c.Sectors;
    if (Array.isArray(sectors) && sectors[idx] != null) {
      var v = sectors[idx];
      if (v != null && typeof v === 'object') {
        var val = String(v.Value || v.value || v.time || v.Time || '');
        var overall = !!(v.overallBest || v.OverallFastest || v.OverallBest);
        var personal = !!(v.personalBest || v.PersonalFastest || v.PersonalBest);
        var status = Number(v.status || v.Status || 0) || 0;
        if (!overall && !personal && status) {
          overall = status === 2051;
          personal = status === 2051 || status === 2049;
        }
        // When live Status ages to 0, match value against TimingStats bestSectors for green.
        if (!overall && !personal && val && bestValue) {
          var a = parseSectorSeconds(val);
          var b = parseSectorSeconds(bestValue);
          if (isFinite(a) && isFinite(b) && Math.abs(a - b) < 0.0005) personal = true;
        }
        return {
          value: val,
          personalBest: personal,
          overallBest: overall,
          status: status,
          segments: normalizeSegments(v.segments || v.Segments),
          bestValue: bestValue
        };
      }
      return { value: String(v), personalBest: false, overallBest: false, status: 0, segments: [], bestValue: bestValue };
    }
    var keys = [
      ['s1', 's2', 's3'],
      ['sector1', 'sector2', 'sector3'],
      ['Sector1', 'Sector2', 'Sector3'],
      ['sector1Time', 'sector2Time', 'sector3Time']
    ];
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k][idx];
      if (c[key] != null && c[key] !== '') {
        return { value: String(c[key]), personalBest: false, overallBest: false, status: 0, segments: [], bestValue: bestValue };
      }
    }
    empty.bestValue = bestValue;
    return empty;
  }

  function carSectorTime(c, idx) {
    return carSectorInfo(c, idx).value;
  }

  /** Parse "1:23.456" / "28.123" into seconds; NaN if unusable. */
  function parseSectorSeconds(str) {
    if (!str) return NaN;
    var s = String(str).trim();
    if (!s || s === '—' || s === '-') return NaN;
    var m = s.match(/^(\d+):(\d+(?:\.\d+)?)$/);
    if (m) return (+m[1]) * 60 + (+m[2]);
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }

  function formatSectorDelta(sec) {
    if (!isFinite(sec) || sec <= 0.0005) return '';
    var t = sec.toFixed(3);
    if (t.charAt(0) !== '+') t = '+' + t;
    return t;
  }
  function carLastLapTime(c) {
    if (!c) return '';
    var v = c.lastLap || c.lastLapTime || c.lapTime || c.currentLapTime || c.LastLapTime;
    if (v != null && typeof v === 'object') {
      return String(v.Value || v.value || v.time || '');
    }
    return v != null && v !== '' ? String(v) : '';
  }

  /**
   * Personal best lap for the sectors board.
   * cars[].bestLap is TimingData.BestLapTime.Value (also TimingStats.PersonalBestLapTime
   * when that stream is present). Accept the string or a {Value} object.
   */
  function carBestLap(c) {
    if (!c) return '';
    var keys = ['bestLap', 'BestLapTime', 'personalBestLap', 'PersonalBestLapTime', 'bestLapTime'];
    for (var i = 0; i < keys.length; i++) {
      var v = c[keys[i]];
      if (v == null || v === '') continue;
      if (typeof v === 'object') v = v.Value || v.value || v.time || v.Time || '';
      v = String(v).trim();
      if (v && v.toLowerCase() !== 'null' && v !== '—') return v;
    }
    return '';
  }

  /**
   * Field-wide mins for purple on the sectors board.
   */
  function computeSectorFieldBests(cars) {
    var fieldBestSec = [NaN, NaN, NaN];
    var fieldBestLapMs = Infinity;
    var fieldLastLapMs = Infinity;
    var anySector = false;
    var bi, bs, fi;
    for (bi = 0; bi < cars.length; bi++) {
      for (bs = 0; bs < 3; bs++) {
        var info0 = carSectorInfo(cars[bi], bs);
        if (info0.value || info0.bestValue) anySector = true;
        var bv = info0.bestValue || carBestSectorValue(cars[bi], bs);
        if (!bv) continue;
        var bsecs = parseSectorSeconds(bv);
        if (!isFinite(bsecs)) continue;
        if (!isFinite(fieldBestSec[bs]) || bsecs < fieldBestSec[bs]) fieldBestSec[bs] = bsecs;
      }
    }
    for (fi = 0; fi < cars.length; fi++) {
      var fBest = carBestLap(cars[fi]);
      if (fBest) {
        var fbm = lapMs(fBest);
        if (isFinite(fbm) && fbm < fieldBestLapMs) fieldBestLapMs = fbm;
      }
      var fLast = carLastLapTime(cars[fi]);
      if (fLast) {
        var flm = lapMs(fLast);
        if (isFinite(flm) && flm < fieldLastLapMs) fieldLastLapMs = flm;
      }
    }
    return {
      fieldBestSec: fieldBestSec,
      fieldBestLapMs: fieldBestLapMs,
      fieldLastLapMs: fieldLastLapMs,
      anySector: anySector
    };
  }

  function sectorsWhoTd(c) {
    var who = el('td', 'who');
    var bar = el('span', 'teambar');
    bar.style.background = c.teamColour ? ('#' + c.teamColour.replace('#', '')) : '#555';
    who.appendChild(bar);
    who.appendChild(el('span', 'tla', c.tla || ''));
    var carnoS = el('span', 'carno', c.number != null && c.number !== '' ? String(c.number) : '');
    applyCarnoTeamColour(carnoS, c.teamColour);
    who.appendChild(carnoS);
    return who;
  }

  function patchSectorsWho(td, c) {
    if (!td) return;
    var bar = td.querySelector('.teambar');
    if (bar) bar.style.background = c.teamColour ? ('#' + c.teamColour.replace('#', '')) : '#555';
    var tla = td.querySelector('.tla');
    if (tla) tla.textContent = c.tla || '';
    var carno = td.querySelector('.carno');
    if (carno) {
      carno.textContent = c.number != null && c.number !== '' ? String(c.number) : '';
      applyCarnoTeamColour(carno, c.teamColour);
    }
  }

  function sectorsTyreTd(c) {
    var tyreTd = el('td', 'col-tyre');
    var tyreCell = el('span', 'tyre-stint');
    tyreCell.appendChild(compoundBadge(c.compound, c.compoundCn));
    tyreCell.appendChild(el('span', 'tlaps', formatTyreLaps(c.tyreLaps)));
    tyreTd.appendChild(tyreCell);
    return tyreTd;
  }

  function patchSectorsTyre(td, c) {
    if (!td) return;
    var lapsTxt = formatTyreLaps(c.tyreLaps);
    var badge = td.querySelector('.tyre-stint');
    if (badge) {
      var tlaps = badge.querySelector('.tlaps');
      if (tlaps) tlaps.textContent = lapsTxt;
      var wantLetter = compoundInfo(c.compound, c.compoundCn).letter;
      var curBadge = badge.querySelector('.ttyre, .compound, .tyre');
      var cur = curBadge ? String(curBadge.textContent || '').trim() : '';
      if (wantLetter !== cur) {
        clear(td);
        var tyreCell = el('span', 'tyre-stint');
        tyreCell.appendChild(compoundBadge(c.compound, c.compoundCn));
        tyreCell.appendChild(el('span', 'tlaps', lapsTxt));
        td.appendChild(tyreCell);
      }
    } else {
      clear(td);
      var tyreCell2 = el('span', 'tyre-stint');
      tyreCell2.appendChild(compoundBadge(c.compound, c.compoundCn));
      tyreCell2.appendChild(el('span', 'tlaps', lapsTxt));
      td.appendChild(tyreCell2);
    }
  }

  function sectorsBestLapClass(c, bests) {
    var bestLap = carBestLap(c);
    var bestCls = 'mono col-best';
    if (bestLap) {
      var bestMs = lapMs(bestLap);
      if (isFinite(bestMs) && isFinite(bests.fieldBestLapMs) &&
          Math.abs(bestMs - bests.fieldBestLapMs) < 0.5) {
        bestCls += ' sec-purple';
      } else {
        bestCls += ' sec-green';
      }
    }
    return { cls: bestCls, text: bestLap || '—' };
  }

  function sectorsLastLapClass(c, bests) {
    var last = carLastLapTime(c);
    var lastCls = 'mono col-last';
    if (last) {
      var lastMs = lapMs(last);
      var lastOverall = false;
      var lastPersonal = false;
      var rawLast = c.lastLap || c.lastLapTime || c.LastLapTime;
      if (rawLast != null && typeof rawLast === 'object') {
        lastOverall = !!(rawLast.overallBest || rawLast.OverallBest ||
          rawLast.lastLapOverallBest || rawLast.LastLapOverallBest);
        lastPersonal = !!(rawLast.personalBest || rawLast.PersonalBest);
      }
      if (!lastOverall && isFinite(lastMs) && isFinite(bests.fieldLastLapMs) &&
          Math.abs(lastMs - bests.fieldLastLapMs) < 0.5) lastOverall = true;
      if (!lastPersonal) {
        var bestLap = carBestLap(c);
        if (bestLap && isFinite(lastMs)) {
          var pbMs = lapMs(bestLap);
          if (isFinite(pbMs) && Math.abs(lastMs - pbMs) < 0.5) lastPersonal = true;
        }
      }
      if (lastOverall) lastCls += ' sec-purple';
      else if (lastPersonal) lastCls += ' sec-green';
      else lastCls += ' sec-yellow';
    }
    return { cls: lastCls, text: last || '—' };
  }

  function fillSectorsMini(td, info) {
    var strip = td.querySelector('.sec-mini');
    if (!strip) {
      strip = el('div', 'sec-mini');
      td.insertBefore(strip, td.firstChild);
    }
    var segs = info.segments || [];
    var sig = segs.join(',');
    if (td.__segSig === sig) return;
    td.__segSig = sig;
    clear(strip);
    for (var mi = 0; mi < segs.length; mi++) {
      var mst = segs[mi] | 0;
      var mcls = 'sec-mini-bit';
      if (mst === 2051) mcls += ' sec-mini-purple';
      else if (mst === 2049) mcls += ' sec-mini-green';
      else if (mst === 2048) mcls += ' sec-mini-yellow';
      else if (mst) mcls += ' sec-mini-dim';
      strip.appendChild(el('span', mcls, ''));
    }
  }

  function fillSectorsSectorTd(td, c, idx, bests) {
    var info = carSectorInfo(c, idx);
    var st = info.value;
    var bestSt = info.bestValue || '';
    if (st || bestSt) bests.anySector = true;
    fillSectorsMini(td, info);
    var cur = td.querySelector('.sec-cur');
    if (!cur) {
      cur = el('div', 'sec-cur', st || '—');
      td.appendChild(cur);
    } else {
      cur.textContent = st || '—';
    }
    var bestEl = td.querySelector('.sec-best');
    var bestCls = 'sec-best';
    if (bestSt) {
      var bestSecs = parseSectorSeconds(bestSt);
      var isFieldBest = isFinite(bestSecs) && isFinite(bests.fieldBestSec[idx]) &&
        Math.abs(bestSecs - bests.fieldBestSec[idx]) < 0.0005;
      if (isFieldBest) bestCls += ' sec-purple';
      else bestCls += ' sec-green';
    }
    if (!bestEl) {
      bestEl = el('div', bestCls, bestSt || '—');
      td.appendChild(bestEl);
    } else {
      bestEl.className = bestCls;
      bestEl.textContent = bestSt || '—';
    }
  }

  function buildSectorsSectorTd(c, idx, bests) {
    var td = el('td', 'mono col-s' + (idx + 1) + ' sec-cell');
    td.appendChild(el('div', 'sec-mini'));
    td.appendChild(el('div', 'sec-cur', '—'));
    td.appendChild(el('div', 'sec-best', '—'));
    fillSectorsSectorTd(td, c, idx, bests);
    return td;
  }

  function buildSectorsRow(c, bests) {
    var tr = el('tr');
    if (carRowRetired(c)) tr.classList.add('retired');
    tr.setAttribute('data-car', carRowKey(c));
    tr.appendChild(el('td', 'num', c.position || ''));
    tr.appendChild(sectorsWhoTd(c));
    tr.appendChild(sectorsTyreTd(c));
    var best = sectorsBestLapClass(c, bests);
    tr.appendChild(el('td', best.cls, best.text));
    var last = sectorsLastLapClass(c, bests);
    tr.appendChild(el('td', last.cls, last.text));
    for (var s = 0; s < 3; s++) tr.appendChild(buildSectorsSectorTd(c, s, bests));
    return tr;
  }

  function patchSectorsRow(tr, c, bests, opts) {
    opts = opts || {};
    tr.classList.toggle('retired', carRowRetired(c));
    tr.setAttribute('data-car', carRowKey(c));
    var tds = tr.children;
    if (tds[0] && !opts.deferPlace) tds[0].textContent = c.position || '';
    if (tds[1]) patchSectorsWho(tds[1], c);
    if (tds[2]) patchSectorsTyre(tds[2], c);
    if (tds[3]) {
      var best = sectorsBestLapClass(c, bests);
      tds[3].className = best.cls;
      tds[3].textContent = best.text;
    }
    if (tds[4]) {
      var last = sectorsLastLapClass(c, bests);
      tds[4].className = last.cls;
      tds[4].textContent = last.text;
    }
    for (var s = 0; s < 3; s++) {
      if (tds[5 + s]) fillSectorsSectorTd(tds[5 + s], c, s, bests);
    }
  }

  function applySectorsPlace(tr, c) {
    if (tr && tr.children[0]) tr.children[0].textContent = c.position || '';
  }

  var SECTORS_NOTE_TEXT = '本场次暂无赛段数据';
  var lastSectorsNoteShow = false;

  function sectorsInDirectorParent() {
    return !!(ONCE && window.parent && window.parent !== window);
  }

  function dropLegacySectorsNote(box) {
    if (!box || !box.querySelectorAll) return;
    var notes = box.querySelectorAll('.sectors-note');
    for (var i = 0; i < notes.length; i++) notes[i].remove();
  }

  function notifySectorsParentNote(show) {
    lastSectorsNoteShow = !!show;
    if (!sectorsInDirectorParent()) return;
    try {
      window.parent.postMessage({ type: 'f1-sectors-note', show: !!show }, '*');
    } catch (e) { /* ignore */ }
  }

  function buildSectorsHeadTip() {
    var tip = el('span', 'sectors-head-tip');
    tip.setAttribute('data-sectors-tip', '');
    tip.textContent = SECTORS_NOTE_TEXT;
    tip.title = SECTORS_NOTE_TEXT;
    return tip;
  }

  /** Put the empty-state tip in the title row (b-head / ptitle).
   *  Director iframe (?once=1): parent .p-head owns the chrome. */
  function placeSectorsHeadTip(box) {
    if (!box) return null;
    var root = box.parentElement;
    if (root) {
      var stale = root.querySelectorAll('.b-box > .sectors-head-tip');
      for (var s = 0; s < stale.length; s++) stale[s].remove();
    }
    var boxKids = box.children;
    for (var k = boxKids.length - 1; k >= 0; k--) {
      if (boxKids[k].classList && boxKids[k].classList.contains('sectors-head-tip')) {
        box.removeChild(boxKids[k]);
      }
    }

    var head = root && root.querySelector('.b-head');
    if (head) {
      var existingHead = head.querySelector('[data-sectors-tip]');
      if (existingHead) return existingHead;
      var tipHead = buildSectorsHeadTip();
      var sub = head.querySelector('.b-sub');
      if (sub) head.insertBefore(tipHead, sub);
      else {
        var all = head.querySelector('.p-pop-all');
        if (all) head.insertBefore(tipHead, all);
        else head.appendChild(tipHead);
      }
      return tipHead;
    }

    var title = box.querySelector('.ptitle');
    if (!title) {
      title = titleRow('赛段成绩', box.getAttribute('data-board'));
      box.insertBefore(title, box.firstChild);
    }
    var existingTitle = title.querySelector('[data-sectors-tip]');
    if (existingTitle) return existingTitle;
    var tipTitle = buildSectorsHeadTip();
    var pop = title.querySelector('.p-pop');
    if (pop) title.insertBefore(tipTitle, pop);
    else title.appendChild(tipTitle);
    return tipTitle;
  }

  function syncSectorsNote(box, anySector) {
    dropLegacySectorsNote(box);
    var show = !anySector;
    lastSectorsNoteShow = show;
    if (sectorsInDirectorParent()) {
      notifySectorsParentNote(show);
      return;
    }
    if (ONCE) return;
    var tip = placeSectorsHeadTip(box);
    if (tip) tip.classList.toggle('show', show);
  }

  function syncSectorsTable(table, cars, bests) {
    var RS = rankSwapApi();
    if (RS) {
      RS.reconcile(table, cars, {
        buildRow: function (c) { return buildSectorsRow(c, bests); },
        patchRow: function (tr, c, opts) { patchSectorsRow(tr, c, bests, opts); },
        applyPlace: applySectorsPlace
      });
      return;
    }
    var rows = table.querySelectorAll('tr');
    var data = [];
    var i;
    for (i = 0; i < rows.length; i++) {
      if (rows[i].querySelector('th')) continue;
      if (rows[i].classList.contains('board-empty')) continue;
      data.push(rows[i]);
    }
    while (data.length > cars.length) {
      var extra = data.pop();
      if (extra && extra.parentNode) extra.parentNode.removeChild(extra);
    }
    for (i = 0; i < cars.length; i++) {
      if (!data[i]) table.appendChild(buildSectorsRow(cars[i], bests));
      else patchSectorsRow(data[i], cars[i], bests, {});
    }
  }

  /**
   * Sector / current-lap detail board.
   * Upstream F1Feed currently ships bestLap/gap/… on cars, but not per-driver
   * S1-S3 from patched F1Feed (lastLap + sectors[] with PB/overall flags).
   * until then cells show "—".
   */
  function renderSectors(box) {
    var cars = (state && state.cars) || [];
    var wrap = box.querySelector('.sectors-wrap');
    var table = wrap && wrap.querySelector('table.timing');
    if (wrap && table && table.getAttribute('data-live') === '1') {
      if (!cars.length) {
        ensureBoardEmpty(wrap);
        syncSectorsNote(box, true);
      } else {
        removeBoardEmpty(wrap);
        ensureBoardHeader(table, SECTOR_HEAD_COLS);
        var liveBests = computeSectorFieldBests(cars);
        syncSectorsTable(table, cars, liveBests);
        syncSectorsNote(box, liveBests.anySector);
      }
      if (!wrap.__boardFit || !wrap.__boardFit.exact || wrap.__sectorCars !== cars.length) {
        wrap.__boardFit = null;
      }
      wrap.__sectorCars = cars.length;
      fitSectorsTable(wrap, 'exact');
      ensureBoardFitObserver(box, 'sectors');
      return;
    }

    clear(box);
    if (!ONCE) panelTitle(box, '赛段成绩');

    wrap = el('div', 'sectors-wrap');
    var t = el('table', 'timing sectors');
    t.setAttribute('data-live', '1');
    wrap.appendChild(t);
    box.appendChild(wrap);
    if (!cars.length) {
      ensureBoardEmpty(wrap);
      syncSectorsNote(box, true);
    } else {
      ensureBoardHeader(t, SECTOR_HEAD_COLS);
      var bests = computeSectorFieldBests(cars);
      for (var i = 0; i < cars.length; i++) {
        t.appendChild(buildSectorsRow(cars[i], bests));
      }
      syncSectorsNote(box, bests.anySector);
    }
    wrap.__sectorCars = cars.length;
    fitSectorsTable(wrap, 'exact');
    ensureBoardFitObserver(box, 'sectors');
  }

  function renderWeather(box) {
    clear(box);
    // Title only in standalone board windows; director chrome already names the panel.
    if (!ONCE) panelTitle(box, '天气');
    var vals = weatherValuesFromState();
    var wrap = el('div', 'weather');
    var order = loadWeatherOrder();
    for (var i = 0; i < order.length; i++) {
      var id = order[i];
      wrap.appendChild(weatherMetric(id, vals[id], vals.raining, vals));
    }
    box.appendChild(wrap);
    bindWeatherDrag(wrap);
  }

  function renderFastest(box) {
    clear(box);
    if (!ONCE) panelTitle(box, '最快圈');
    var cars = ((state && state.cars) || []).slice();
    var withBest = cars.filter(function (c) { return carBestLap(c); });
    if (!withBest.length) {
      box.appendChild(el('div', 'sub', '还没有最快圈数据'));
      return;
    }
    withBest.sort(function (a, b) { return lapMs(carBestLap(a)) - lapMs(carBestLap(b)); });
    var wrap = el('div', 'fastest');
    for (var i = 0; i < withBest.length && i < 22; i++) {
      var c = withBest[i];
      var d = el('div', 'fcell' + (i === 0 ? ' best' : ''));
      d.appendChild(el('span', 'fpos', String(i + 1)));
      var who = el('span', 'fwho');
      var bar = el('span', 'teambar');
      bar.style.background = c.teamColour
        ? ('#' + c.teamColour.replace('#', '')) : '#555';
      who.appendChild(bar);
      who.appendChild(el('span', 'ftla', c.tla || ''));
      d.appendChild(who);
      d.appendChild(el('span', 'ftime', carBestLap(c) || '—'));
      wrap.appendChild(d);
    }
    box.appendChild(wrap);
  }

  /** "1:23.456" -> 毫秒。用来排序。 */
  function lapMs(s) {
    if (!s) { return Infinity; }
    var m = /^(\d+):(\d+\.\d+)$/.exec(String(s).trim());
    if (m) { return parseInt(m[1], 10) * 60000 + parseFloat(m[2]) * 1000; }
    var f = parseFloat(s);
    return isNaN(f) ? Infinity : f * 1000;
  }

  function renderSession(box) {
    clear(box);
    if (!ONCE) panelTitle(box, '环节');
    var r = (state && state.race) || {};
    // ★ 别把大奖赛叫"会议" —— meeting 是 F1 的说法（分站/大奖赛）。
    var wrap = el('div', 'session');
    function scell(label, value, hero, wide) {
      var d = el('div', 'scell' + (hero ? ' hero' : '') + (wide ? ' wide' : ''));
      d.appendChild(el('div', 'slabel', label));
      d.appendChild(el('div', 'svalue' + (hero ? ' hero' : ''), value || '—'));
      wrap.appendChild(d);
    }
    scell('大奖赛', r.meeting, false, true);
    scell('赛道', r.circuit, false, true);
    scell('环节', r.session, true, false);
    scell('状态', r.status, false, false);
    scell('剩余', r.remaining, false, false);
    scell('圈数', (r.lap || 0) + ' / ' + (r.totalLaps || 0), false, false);
    box.appendChild(wrap);

    var top = (r.topThree || []);
    if (top.length) {
      var topWrap = el('div', 'session-top');
      topWrap.appendChild(el('div', 'session-top-label', '前三名'));
      var l = el('div', 'top3');
      for (var k = 0; k < top.length; k++) {
        l.appendChild(el('div', 'top3row', (k + 1) + '. ' + top[k]));
      }
      topWrap.appendChild(l);
      box.appendChild(topWrap);
    }
  }

  /**
   * 一条消息该显示成什么。
   * ★ 和安卓同一个约定：Translator 翻出来了用中文，翻不出来就显示英文原文
   *   （Translator.gloss 的契约是"翻不出来返回 null"）。
   *   这里**不能**在中文化失败时显示空白 —— 那就把信息吞了。
   */
  function msgLine(m) {
    var g = m.gloss;
    if (g && /[\u4e00-\u9fff]/.test(g)) {
      return { zh: g, en: m.text, translated: true };
    }
    return { zh: m.text, en: m.text, translated: false };
  }

  /** 消息时间。RaceMessage.time 是 epoch 毫秒，直接显示就是一串 13 位数。 */
  function msgTime(m) {
    if (typeof m.time === 'number' && m.time > 1e11) { return fmtClock(m.time); }
    return m.time || '';
  }

  function childByClass(parent, cls) {
    var kids = parent.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i].classList && kids[i].classList.contains(cls)) return kids[i];
    }
    return null;
  }

  function fillMessageMeta(meta, m, line) {
    clear(meta);
    meta.appendChild(el('span', 'mtime', msgTime(m)));
    if (m.category || m.flag) {
      meta.appendChild(el('span', 'mcat', m.category || m.flag || ''));
    }
    if (line.translated && line.en && line.en !== line.zh) {
      meta.appendChild(el('span', 'morig', line.en));
    }
  }

  function buildMessageRow(m, isNewest) {
    var line = msgLine(m);
    var row = el('div', 'msg' + (isNewest ? ' newest' : ''));
    // Chinese primary line; English sits on the time/meta row to save height.
    row.appendChild(el('span', 'mtext', line.zh));
    var meta = el('div', 'mmeta');
    fillMessageMeta(meta, m, line);
    row.appendChild(meta);
    if (m.utc) row.title = m.utc;
    return row;
  }

  function patchMessageMeta(meta, m, line) {
    var wantCat = m.category || m.flag || '';
    var wantEn = (line.translated && line.en && line.en !== line.zh) ? String(line.en) : '';
    var timeEl = childByClass(meta, 'mtime');
    var catEl = childByClass(meta, 'mcat');
    var origEl = childByClass(meta, 'morig');
    var shapeOk = !!(timeEl
      && ((!!catEl) === (!!wantCat))
      && ((!!origEl) === (!!wantEn)));
    if (!shapeOk) {
      fillMessageMeta(meta, m, line);
      return;
    }
    var timeTxt = String(msgTime(m));
    if (timeEl.textContent !== timeTxt) timeEl.textContent = timeTxt;
    if (catEl && catEl.textContent !== String(wantCat)) catEl.textContent = String(wantCat);
    if (origEl && origEl.textContent !== wantEn) origEl.textContent = wantEn;
  }

  function patchMessageRow(row, m, isNewest) {
    var line = msgLine(m);
    row.classList.toggle('newest', !!isNewest);
    row.title = m.utc ? m.utc : '';
    var text = row.children[0];
    var meta = row.children[1];
    if (!text || !meta || !text.classList.contains('mtext') || !meta.classList.contains('mmeta')) {
      clear(row);
      row.appendChild(el('span', 'mtext', line.zh));
      meta = el('div', 'mmeta');
      fillMessageMeta(meta, m, line);
      row.appendChild(meta);
      return;
    }
    var zh = line.zh == null ? '' : String(line.zh);
    if (text.textContent !== zh) text.textContent = zh;
    patchMessageMeta(meta, m, line);
  }

  /** 标题留在原处；只换掉已有的弹出按钮，让「弹出 / 收回」仍然跟着状态走。 */
  function syncMessagesPopButton(box) {
    var title = childByClass(box, 'ptitle');
    if (!title) return;
    var btn = childByClass(title, 'p-pop');
    if (!btn || !btn.parentNode) return;
    btn.parentNode.replaceChild(popButton('messages'), btn);
  }

  /**
   * 和成绩榜一样就地改行。列表节点留着，滚动容器（.panel / .b-box）
   * 不会在每次推送时被清空，滚动位置也就不会被打回顶部。
   * 标题只在第一次补上，避免叠一行「赛事通报」。
   */
  function renderMessages(box) {
    if (!ONCE && !childByClass(box, 'ptitle')) panelTitle(box, '赛事通报');
    else if (!ONCE) syncMessagesPopButton(box);
    var msgs = (state && state.messages) || [];
    var list = childByClass(box, 'msgs');
    if (!msgs.length) {
      if (list) box.removeChild(list);
      if (!childByClass(box, 'sub')) box.appendChild(el('div', 'sub', '还没有通报'));
      return;
    }
    var kids = box.children;
    for (var r = kids.length - 1; r >= 0; r--) {
      if (kids[r].classList && kids[r].classList.contains('sub')) box.removeChild(kids[r]);
    }
    if (!list) {
      list = el('div', 'msgs');
      box.appendChild(list);
    }
    var rows = [];
    for (var i = 0; i < list.children.length; i++) rows.push(list.children[i]);
    while (rows.length > msgs.length) {
      var extra = rows.pop();
      if (extra && extra.parentNode) extra.parentNode.removeChild(extra);
    }
    for (var j = 0; j < msgs.length; j++) {
      var row = rows[j];
      if (!row) list.appendChild(buildMessageRow(msgs[j], j === 0));
      else patchMessageRow(row, msgs[j], j === 0);
    }
  }


  // ---------------------------------------------------------------
  // 赛道图（赛道轮廓 + 计时估计车位）
  // ---------------------------------------------------------------
  // 轮廓只来自当前赛道的本地 SVG（f1db）。对不上的赛道在本地报「未识别」，不请求外部接口。
  // 车位沿轮廓弧长，用赛段 / 迷你赛段，正赛再加相对领先者的时间差。
  // 旗语用 TrackState 的裁判区段号上色；有 flagBounds 且 count 对齐时按真实弧切，否则等分。
  // 车标节点只建一次，之后只改 transform。圆环板 ring 不动。

  var TRACKMAP = {
    outline: [],
    outlineSource: '',   // svg | ''
    svgRel: '',
    arc: null,
    status: '等待场次信息',
    timer: null,
    lastRaceKey: '',
    svgRequested: '',
    outlineToken: 0,
    outlineError: false,
    unknownCircuit: false,
    viewZoom: 1.05,
    viewPanX: 0,
    viewPanY: 0,
    viewRotDeg: 0,   // 总转角 = 默认朝向 + 用户偏移
    baseRotDeg: 0,   // 默认朝向：官方 Track 图标覆盖，否则较长一边横铺（竖向 +90°）
    motion: {},
    nodes: {},
    carsG: null,
    viewDirty: true,
    viewKey: '',
    viewW: 0,
    viewH: 0,
    mapper: null,
    screenCentroid: null,
    raf: 0,
    estLapMs: 90000,
    estFrozen: false,
    livePlan: null,
    planMeta: null,
    flagGeomKey: '',
    flagPaintKey: '',
    pitBayLayoutKey: '',
    pitBayLayout: null,
    screenOutline: null,
    trackStrokeW: 8,
    carDotR: 6.5,
    sfScreen: null
  };

  var TM_EST_TITLE = '估计位置：沿赛道轮廓按赛段/迷你赛段（练习、排位）或正赛与领先者的时间差推算，不是官方 GPS。进站车不画在轮廓上，人数记在左上角 P 徽章；安全车、起跑线对齐都不精确。';
  var TM_PIT_TIP = (window.TrackmapEstimate && window.TrackmapEstimate.pitBayTip) ||
    '进站中的车数（退赛/淘汰不计）';

  var TM_CACHE_KEY = 'f1-trackmap-cache-v3';

  // 原始 SVG 折线的起点常常不是计时线。offset 是「从文件起点沿路径走到计时线」的弧长比例
  // （reverse 为 true 时先掉头再量）。sectors 是 [S1 终点, S2 终点]，相对计时线，沿比赛方向。
  // 没写 sectors 的赛道，赛段仍三等分。进度 0 就是方格旗（paintTrackmapFinish），不要另画一面旗。
  //
  // flagCount / flagBounds 是旗语区段几何（离线把 MultiViewer 裁判区段投到轮廓），
  // 不要和计时 sectors 混用。n-1 个内部分界 = 区段 1 从进度 0 起；n 个起点 = 允许跨过 0。
  // ring.count 对不上或没写时，layoutTrackmapFlags 仍按 1/n 等分。
  // 巴林无相位。斯皮尔伯格投影离线、巴库中点乱序，旗语仍等分。
  //
  // 这些数是离线对出来的：用和运行时一样的 outlineFromSvg（y 取负），
  // 对 MultiViewer 中心线做相似变换，把计时线投到折线上。运行时不请求 MultiViewer。
  // 重算脚本：director/calibrate-circuit-phase.js。对照表：circuit-phase-notes.md。
  //
  // 奥斯汀保持手调的 0.522 / [0.311, 0.715]。同一套投影得到约 0.537，
  // 和旧的 0.536 一样，都在 T20–T1 主直道上，不改。
  // 旧 bahrain-3.svg 不是大奖赛布局；萨基尔用 bahrain-1.svg。
  // 斯皮尔伯格只写了起终点：示意图拉得比较开，赛段终点没有稳稳落在折线上。
  // 吉达、伊莫拉、因特拉戈斯没有对上可靠的赛段里程，计时赛段仍三等分。
  var CIRCUIT_PHASE = {
    'circuits/jeddah-1.svg': { offset: 0.071, reverse: false, flagCount: 21, flagBounds: [0.0415, 0.1007, 0.1387, 0.1791, 0.2254, 0.2817, 0.3414, 0.4009, 0.455, 0.5047, 0.5526, 0.6004, 0.6648, 0.7203, 0.7443, 0.7737, 0.8262, 0.8787, 0.9141, 0.9517] },
    'circuits/melbourne-2.svg': { offset: 0.083, reverse: false, sectors: [0.335, 0.602], flagCount: 20, flagBounds: [0.9482, 0.0218, 0.072, 0.1189, 0.1645, 0.2087, 0.2468, 0.2845, 0.3169, 0.3645, 0.4261, 0.4843, 0.5335, 0.582, 0.6276, 0.6786, 0.7326, 0.7836, 0.8424, 0.8836] },
    'circuits/suzuka-2.svg': { offset: 0.591, reverse: false, sectors: [0.375, 0.810], flagCount: 22, flagBounds: [0.0566, 0.1296, 0.1648, 0.2065, 0.2453, 0.2776, 0.314, 0.3633, 0.4065, 0.4445, 0.4848, 0.5215, 0.5727, 0.6282, 0.67, 0.7033, 0.7418, 0.7879, 0.8366, 0.8911, 0.9422] },
    'circuits/shanghai-1.svg': { offset: 0.436, reverse: true, sectors: [0.278, 0.558], flagCount: 20, flagBounds: [0.9696, 0.0292, 0.0675, 0.0896, 0.1216, 0.1783, 0.2386, 0.2817, 0.3245, 0.3629, 0.4038, 0.4514, 0.4957, 0.53, 0.5562, 0.6164, 0.7252, 0.8141, 0.8644, 0.9133] },
    'circuits/miami-1.svg': { offset: 0.040, reverse: false, sectors: [0.342, 0.664], flagCount: 20, flagBounds: [0.924, 0.9714, 0.0062, 0.0385, 0.0724, 0.1087, 0.1593, 0.2135, 0.2519, 0.2956, 0.3603, 0.4408, 0.5006, 0.5308, 0.5575, 0.58, 0.6686, 0.7869, 0.8422, 0.8767] },
    'circuits/imola-3.svg': { offset: 0.887, reverse: false, flagCount: 19, flagBounds: [0.9694, 0.0236, 0.074, 0.1257, 0.1873, 0.2559, 0.3104, 0.3505, 0.4151, 0.4839, 0.5279, 0.5699, 0.6193, 0.6749, 0.7323, 0.7879, 0.8395, 0.8862, 0.9221] },
    'circuits/monaco-6.svg': { offset: 0.335, reverse: false, sectors: [0.317, 0.739], flagCount: 19, flagBounds: [0.9343, 0.9791, 0.0441, 0.1108, 0.1623, 0.2103, 0.2587, 0.3088, 0.3468, 0.3705, 0.3957, 0.4466, 0.5189, 0.5894, 0.6621, 0.7338, 0.7902, 0.8348, 0.8831] },
    'circuits/montreal-6.svg': { offset: 0.415, reverse: false, sectors: [0.251, 0.572], flagCount: 15, flagBounds: [0.9593, 0.0441, 0.1109, 0.1592, 0.2094, 0.2496, 0.291, 0.3503, 0.4093, 0.462, 0.5345, 0.6172, 0.6944, 0.7949, 0.8872] },
    'circuits/catalunya-6.svg': { offset: 0.185, reverse: false, sectors: [0.230, 0.599], flagCount: 16, flagBounds: [0.8189, 0.9337, 0.042, 0.0958, 0.1522, 0.2208, 0.2681, 0.3377, 0.4079, 0.449, 0.4912, 0.5495, 0.6204, 0.6692, 0.7023, 0.7474] },
    'circuits/spielberg-3.svg': { offset: 0.182, reverse: true },
    'circuits/silverstone-8.svg': { offset: 0.939, reverse: false, sectors: [0.309, 0.730], flagCount: 16, flagBounds: [0.0202, 0.0877, 0.1532, 0.1877, 0.2324, 0.2848, 0.3391, 0.3956, 0.4595, 0.5455, 0.6277, 0.7007, 0.7733, 0.8568, 0.9338] },
    'circuits/hungaroring-3.svg': { offset: 0.868, reverse: false, sectors: [0.396, 0.748], flagCount: 19, flagBounds: [0.973, 0.0186, 0.0754, 0.1373, 0.2026, 0.257, 0.3108, 0.3696, 0.4198, 0.48, 0.543, 0.5906, 0.6333, 0.6764, 0.724, 0.7965, 0.8595, 0.8925, 0.9284] },
    'circuits/spa-francorchamps-4.svg': { offset: 0.980, reverse: false, sectors: [0.322, 0.724], flagCount: 21, flagBounds: [0.9702, 0.0097, 0.0547, 0.1033, 0.151, 0.2082, 0.282, 0.3384, 0.3814, 0.4376, 0.4921, 0.5412, 0.592, 0.6343, 0.6666, 0.7086, 0.7577, 0.8079, 0.8586, 0.9001, 0.9355] },
    'circuits/zandvoort-5.svg': { offset: 0.135, reverse: false, sectors: [0.352, 0.693], flagCount: 19, flagBounds: [0.9009, 0.9707, 0.0352, 0.0847, 0.112, 0.1488, 0.2003, 0.2588, 0.2999, 0.3349, 0.3793, 0.4253, 0.4782, 0.5421, 0.6145, 0.6804, 0.7312, 0.7826, 0.8349] },
    'circuits/monza-7.svg': { offset: 0.692, reverse: false, sectors: [0.330, 0.644], flagCount: 17, flagBounds: [0.9677, 0.036, 0.1035, 0.1583, 0.2075, 0.2494, 0.3053, 0.3741, 0.4455, 0.5079, 0.5592, 0.6011, 0.6364, 0.7101, 0.8124, 0.8861, 0.9261] },
    'circuits/baku-1.svg': { offset: 0.938, reverse: false, sectors: [0.354, 0.675] },
    'circuits/marina-bay-4.svg': { offset: 0.056, reverse: false, sectors: [0.327, 0.694], flagCount: 16, flagBounds: [0.9619, 0.028, 0.0902, 0.1449, 0.2059, 0.2851, 0.3609, 0.4091, 0.4686, 0.5294, 0.5685, 0.6176, 0.6675, 0.7283, 0.8124, 0.8936] },
    'circuits/austin-1.svg': { offset: 0.522, reverse: false, sectors: [0.311, 0.715], flagCount: 20, flagBounds: [0.9759, 0.0249, 0.0685, 0.1107, 0.1594, 0.2271, 0.2789, 0.3112, 0.3489, 0.4004, 0.4653, 0.5111, 0.5515, 0.609, 0.6732, 0.7233, 0.7795, 0.8284, 0.8726, 0.9275] },
    'circuits/mexico-city-3.svg': { offset: 0.014, reverse: false, sectors: [0.432, 0.792], flagCount: 16, flagBounds: [0.0612, 0.1748, 0.2684, 0.342, 0.4017, 0.4653, 0.5251, 0.5654, 0.6082, 0.6526, 0.7101, 0.7857, 0.8463, 0.894, 0.9398] },
    'circuits/interlagos-2.svg': { offset: 0.205, reverse: false, flagCount: 16, flagBounds: [0.0416, 0.1041, 0.1886, 0.267, 0.3511, 0.4332, 0.4874, 0.5248, 0.5673, 0.6213, 0.6818, 0.7402, 0.7974, 0.852, 0.9171] },
    'circuits/las-vegas-1.svg': { offset: 0.475, reverse: false, sectors: [0.262, 0.539], flagCount: 21, flagBounds: [0.9779, 0.0169, 0.0562, 0.0999, 0.1539, 0.2044, 0.2512, 0.2899, 0.311, 0.3356, 0.374, 0.4147, 0.4494, 0.4862, 0.5339, 0.5942, 0.6663, 0.7623, 0.8386, 0.8845, 0.9335] },
    'circuits/lusail-1.svg': { offset: 0.958, reverse: false, sectors: [0.388, 0.68], flagCount: 20, flagBounds: [0.0413, 0.1029, 0.1669, 0.2219, 0.28, 0.3308, 0.3753, 0.4387, 0.4977, 0.5362, 0.5711, 0.6154, 0.6704, 0.7217, 0.7679, 0.8154, 0.8601, 0.901, 0.9452] },
    'circuits/yas-marina-2.svg': { offset: 0.623, reverse: true, sectors: [0.233, 0.684], flagCount: 20, flagBounds: [0.0266, 0.0858, 0.1343, 0.1833, 0.2251, 0.2757, 0.3698, 0.4612, 0.5178, 0.5738, 0.6443, 0.6971, 0.7377, 0.7793, 0.8071, 0.8317, 0.8541, 0.8925, 0.9444] },
    'circuits/bahrain-1.svg': { offset: 0.202, reverse: true, sectors: [0.233, 0.640], flagCount: 18, flagBounds: [0.8612, 0.9437, 0.0354, 0.1108, 0.181, 0.2303, 0.2622, 0.2924, 0.3295, 0.3699, 0.395, 0.4597, 0.5334, 0.5596, 0.5997, 0.6599, 0.7352, 0.8063] },
    'circuits/portimao-1.svg': { offset: 0.863, reverse: true, sectors: [0.311, 0.665], flagCount: 19, flagBounds: [0.9591, 0.0415, 0.1273, 0.1817, 0.2176, 0.2684, 0.3247, 0.380, 0.4273, 0.4695, 0.5152, 0.5734, 0.632, 0.6718, 0.706, 0.7563, 0.8077, 0.8486, 0.8966] },
    'circuits/istanbul-1.svg': { offset: 0.620, reverse: false, sectors: [0.346, 0.706] },
    'circuits/madring-1.svg': { offset: 0.612, reverse: false }
  };

  function circuitPhase(rel) {
    if (!rel || !CIRCUIT_PHASE[rel]) return null;
    return CIRCUIT_PHASE[rel];
  }

  // 官方 F1.com Track 图标默认朝向（viewRotDeg，CCW、y-up，与 rotatePoint / wrapTrackmapRot 同空间）。
  // 只覆盖和长边横铺自动朝向差大约 15° 以上的赛道；其余仍走 autoOrientDeg。
  var CIRCUIT_VIEW_ROT = {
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

  function officialViewRotDeg(rel) {
    if (!rel || CIRCUIT_VIEW_ROT[rel] == null) return null;
    var deg = Number(CIRCUIT_VIEW_ROT[rel]);
    if (!isFinite(deg)) return null;
    return wrapTrackmapRot(deg);
  }

  function phaseKey() {
    var rel = TRACKMAP.svgRel || '';
    var p = circuitPhase(rel);
    if (!p) return rel + '|raw';
    return rel + '|' + (p.reverse ? '1' : '0') + '|' + (p.offset || 0) + '|' +
      ((p.sectors && p.sectors.join(',')) || '');
  }

  function orientOutlinePts(pts) {
    var phase = circuitPhase(TRACKMAP.svgRel);
    if (!phase || !window.TrackmapEstimate || !window.TrackmapEstimate.orientClosedOutline) return pts;
    return window.TrackmapEstimate.orientClosedOutline(pts, phase.offset || 0, !!phase.reverse);
  }

  function saveTrackmapCache() {
    try {
      if (!TRACKMAP.lastRaceKey) return;
      if (TRACKMAP.outlineSource !== 'svg') return;
      if (!TRACKMAP.outline || TRACKMAP.outline.length < 30) return;
      sessionStorage.setItem(TM_CACHE_KEY, JSON.stringify({
        raceKey: TRACKMAP.lastRaceKey,
        outline: TRACKMAP.outline,
        outlineSource: 'svg',
        svgRel: TRACKMAP.svgRel || '',
        phaseKey: phaseKey(),
        status: TRACKMAP.status,
        savedAt: Date.now()
      }));
    } catch (e) { /* ignore quota / private mode */ }
  }

  function restoreTrackmapCache(rk) {
    try {
      var raw = sessionStorage.getItem(TM_CACHE_KEY);
      if (!raw) return false;
      var c = JSON.parse(raw);
      if (!c || c.raceKey !== rk) return false;
      if (c.outlineSource !== 'svg') return false;
      if (!c.outline || c.outline.length < 30) return false;
      if (c.savedAt && (Date.now() - c.savedAt) > 6 * 3600 * 1000) return false;
      var r = (state && state.race) || {};
      TRACKMAP.svgRel = circuitSvgFor(r.circuit, r.meeting) || c.svgRel || '';
      if (c.phaseKey !== phaseKey()) return false;
      TRACKMAP.outline = c.outline;
      TRACKMAP.outlineSource = 'svg';
      TRACKMAP.unknownCircuit = false;
      TRACKMAP.outlineError = false;
      TRACKMAP.arc = window.TrackmapEstimate ? window.TrackmapEstimate.buildArc(c.outline) : null;
      applyTrackmapAutoOrient(c.outline, true);
      TRACKMAP.viewDirty = true;
      TRACKMAP.viewKey = '';
      TRACKMAP.pitBayLayoutKey = '';
      TRACKMAP.pitBayLayout = null;
      if (c.status && String(c.status).indexOf('估计') === 0) TRACKMAP.status = c.status;
      return true;
    } catch (e) { return false; }
  }
  var TM_ZOOM_MIN = 0.5;
  var TM_ZOOM_MAX = 4;
  var TM_CAR_DOT_R = 6.5;

  function syncMarkerDotRadii() {
    var s = String(TM_CAR_DOT_R);
    Object.keys(TRACKMAP.nodes).forEach(function (num) {
      var g = TRACKMAP.nodes[num];
      if (!g || !g.__dot) return;
      if (g.__dotR !== s) {
        g.__dot.setAttribute('r', s);
        g.__dotR = s;
      }
    });
  }

  function clampTrackmapZoom(z) {
    z = Number(z) || 1;
    if (z < TM_ZOOM_MIN) return TM_ZOOM_MIN;
    if (z > TM_ZOOM_MAX) return TM_ZOOM_MAX;
    return z;
  }

  function wrapTrackmapRot(deg) {
    deg = Number(deg) || 0;
    deg = deg % 360;
    if (deg < 0) deg += 360;
    return deg;
  }

  function rotateTrackmapPoint(x, y, deg) {
    var E = window.TrackmapEstimate;
    if (E && typeof E.rotatePoint === 'function') return E.rotatePoint(x, y, deg);
    var r = wrapTrackmapRot(deg) * Math.PI / 180;
    if (!r) return { x: x, y: y };
    var c = Math.cos(r), s = Math.sin(r);
    return { x: x * c - y * s, y: x * s + y * c };
  }

  function autoOrientDegFor(pts) {
    var official = officialViewRotDeg(TRACKMAP.svgRel);
    if (official != null) return official;
    var E = window.TrackmapEstimate;
    if (!E || typeof E.autoOrientDeg !== 'function' || !pts || pts.length < 3) return 0;
    return wrapTrackmapRot(E.autoOrientDeg(pts));
  }

  /** 轮廓换了时重算默认朝向。有官方 Track 图标覆盖则用它，否则长边横铺。用户仍停在上一条默认上则跟上新默认，否则保留偏移。 */
  function applyTrackmapAutoOrient(pts, force) {
    var next = autoOrientDegFor(pts);
    var prev = wrapTrackmapRot(TRACKMAP.baseRotDeg);
    TRACKMAP.baseRotDeg = next;
    if (force || wrapTrackmapRot(TRACKMAP.viewRotDeg) === prev) {
      TRACKMAP.viewRotDeg = next;
    }
  }

  function computeFitBounds(pts, rotDeg) {
    rotDeg = wrapTrackmapRot(rotDeg);
    if (!pts || !pts.length) return computeBounds(pts);
    if (!rotDeg) return computeBounds(pts);
    var rot = [];
    for (var i = 0; i < pts.length; i++) {
      rot.push(rotateTrackmapPoint(pts[i].x, pts[i].y, rotDeg));
    }
    return computeBounds(rot);
  }

  function resetTrackmapView() {
    TRACKMAP.viewZoom = 1.05;
    TRACKMAP.viewPanX = 0;
    TRACKMAP.viewPanY = 0;
    TRACKMAP.viewRotDeg = wrapTrackmapRot(TRACKMAP.baseRotDeg);
  }

  var TM_VIEW_HINT = '滚轮缩放\nShift+滚轮或右键拖：旋转\n双击或 Ctrl+0：复位';

  function trackmapStatusText() {
    return TRACKMAP.status || '等待位置数据';
  }

  function trackmapInDirectorParent() {
    return !!(ONCE && window.parent && window.parent !== window);
  }

  function notifyTrackmapParentUi() {
    if (!trackmapInDirectorParent()) return;
    try {
      window.parent.postMessage({
        type: 'f1-trackmap-ui',
        status: trackmapStatusText(),
        rot: Math.round(wrapTrackmapRot(TRACKMAP.viewRotDeg)),
        hint: TM_VIEW_HINT
      }, '*');
    } catch (e) { /* ignore */ }
  }

  function trackmapRotMarkup() {
    return '<button type="button" class="tm-tool" data-tm-rot="-90" title="逆时针 90°">↺</button>' +
      '<button type="button" class="tm-tool" data-tm-rot="90" title="顺时针 90°">↻</button>' +
      '<span class="tm-rot-label" title="当前旋转角">0°</span>';
  }

  function applyTrackmapStatusBadge(badge) {
    if (badge) {
      var textEl = badge.querySelector('.tm-status-text');
      var hintEl = badge.querySelector('.tm-hint');
      if (!textEl || !hintEl) {
        badge.textContent = '';
        textEl = el('span', 'tm-status-text');
        hintEl = el('span', 'tm-hint');
        hintEl.setAttribute('role', 'img');
        hintEl.setAttribute('aria-label', '赛道图操作说明');
        hintEl.textContent = 'ℹ';
        badge.appendChild(textEl);
        badge.appendChild(hintEl);
      }
      textEl.textContent = '';
      textEl.title = TM_EST_TITLE;
      hintEl.title = TM_VIEW_HINT;
    }
    var hints = document.querySelectorAll('.tm-hint');
    for (var h = 0; h < hints.length; h++) hints[h].title = TM_VIEW_HINT;
    notifyTrackmapParentUi();
  }

  function syncTrackmapRotUi(root) {
    var deg = Math.round(wrapTrackmapRot(TRACKMAP.viewRotDeg)) + '°';
    var labels = document.querySelectorAll('.tm-rot-label');
    for (var i = 0; i < labels.length; i++) labels[i].textContent = deg;
    if (root && root.querySelectorAll) {
      var local = root.querySelectorAll('.tm-rot-label');
      for (var j = 0; j < local.length; j++) local[j].textContent = deg;
    }
    notifyTrackmapParentUi();
  }

  function wireTrackmapHeadTools(tools, box) {
    if (!tools || tools.dataset.rotWired === '1') return;
    tools.dataset.rotWired = '1';
    tools.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-tm-rot]') : null;
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var delta = Number(btn.getAttribute('data-tm-rot')) || 0;
      TRACKMAP.viewRotDeg = wrapTrackmapRot(TRACKMAP.viewRotDeg + delta);
      syncTrackmapRotUi(box);
      if (box) drawTrackmap(box);
    });
    tools.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    tools.addEventListener('dblclick', function (e) { e.stopPropagation(); });
    tools.addEventListener('wheel', function (e) { e.stopPropagation(); }, { passive: false });
  }

  function buildTrackmapHeadChrome(box) {
    var bar = el('div', 'tm-head-bar');
    var est = el('span', 'tm-est');
    est.textContent = '估计';
    est.title = TM_EST_TITLE;
    var hint = el('span', 'tm-hint');
    hint.setAttribute('role', 'img');
    hint.setAttribute('aria-label', '赛道图操作说明');
    hint.textContent = 'ℹ';
    hint.title = TM_VIEW_HINT;
    var tools = el('span', 'tm-head-tools');
    tools.innerHTML = trackmapRotMarkup();
    bar.appendChild(est);
    bar.appendChild(hint);
    bar.appendChild(tools);
    wireTrackmapHeadTools(tools, box);
    syncTrackmapRotUi(bar);
    return bar;
  }

  /** Put status / hint / rotation in the title row (b-head / ptitle / parent .p-head).
   *  Director iframe (?once=1): parent .p-head owns the chrome — no map overlay strip. */
  function placeTrackmapChrome(box) {
    if (!box) return null;
    var wrap = box.querySelector('.tm-wrap');

    // Drop legacy full-width bar and any map-corner overlays.
    var legacy = box.querySelector('.tm-bar');
    if (legacy) legacy.remove();
    if (wrap) {
      var overlays = wrap.querySelectorAll('.tm-status, .tm-tools');
      for (var o = 0; o < overlays.length; o++) overlays[o].remove();
    }
    var stale = box.querySelectorAll('.tm-head-bar');
    for (var s = 0; s < stale.length; s++) stale[s].remove();
    var root = box.parentElement;
    if (root) {
      var headStale = root.querySelectorAll('.b-head > .tm-head-bar');
      for (var hs = 0; hs < headStale.length; hs++) headStale[hs].remove();
    }

    if (trackmapInDirectorParent()) {
      applyTrackmapStatusBadge(null);
      syncTrackmapRotUi(box);
      return wrap;
    }

    if (ONCE) {
      // once=1 top-level (no parent chrome): float in corner, no layout row.
      var floatBar = buildTrackmapHeadChrome(box);
      floatBar.classList.add('tm-head-float');
      box.appendChild(floatBar);
      return wrap;
    }

    var bar = buildTrackmapHeadChrome(box);
    var head = root && root.querySelector('.b-head');
    if (head) {
      head.appendChild(bar);
      return wrap;
    }
    var title = box.querySelector('.ptitle');
    if (!title) {
      title = titleRow('赛道图', box.getAttribute('data-board'));
      box.insertBefore(title, box.firstChild);
    }
    title.appendChild(bar);
    return wrap;
  }

  function ensureTrackmapChrome(box) {
    return placeTrackmapChrome(box);
  }

  function rotateTrackmapBy(delta) {
    TRACKMAP.viewRotDeg = wrapTrackmapRot(TRACKMAP.viewRotDeg + (Number(delta) || 0));
    var box = document.querySelector('.b-trackmap');
    syncTrackmapRotUi(box || document);
    if (box) drawTrackmap(box);
  }

  function setTrackmapRotDeg(deg) {
    TRACKMAP.viewRotDeg = wrapTrackmapRot(deg);
    var box = document.querySelector('.b-trackmap');
    syncTrackmapRotUi(box || document);
    if (box) drawTrackmap(box);
  }

  function trackmapViewSize(box, wrap) {
    return {
      w: wrap.clientWidth || box.clientWidth || 320,
      h: wrap.clientHeight || Math.max(180, (box.clientHeight || 240) - 28)
    };
  }

  function wireTrackmapZoom(wrap, box) {
    if (!wrap || wrap.dataset.zoomWired === '1') return;
    wrap.dataset.zoomWired = '1';

    ensureTrackmapChrome(box);
    // Rotation buttons live in title chrome (.tm-head-tools); wire any still in-doc.
    var toolSets = document.querySelectorAll('.tm-head-tools, .tm-tools');
    for (var ti = 0; ti < toolSets.length; ti++) wireTrackmapHeadTools(toolSets[ti], box);

    wrap.addEventListener('wheel', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var rect = wrap.getBoundingClientRect();
      var mx = e.clientX - rect.left;
      var my = e.clientY - rect.top;
      if (e.shiftKey) {
        var step = e.deltaY < 0 ? 8 : -8;
        if (e.deltaMode === 1) step = e.deltaY < 0 ? 12 : -12;
        TRACKMAP.viewRotDeg = wrapTrackmapRot(TRACKMAP.viewRotDeg + step);
        syncTrackmapRotUi(box);
        drawTrackmap(box);
        return;
      }
      var factor = e.deltaY < 0 ? 1.12 : (1 / 1.12);
      if (e.deltaMode === 1) factor = e.deltaY < 0 ? 1.18 : (1 / 1.18);
      zoomTrackmapAt(box, wrap, mx, my, factor);
    }, { passive: false });

    wrap.addEventListener('dblclick', function (e) {
      if (e.target && e.target.closest && e.target.closest('.tm-tools, .tm-head-tools, .tm-head-bar')) return;
      e.preventDefault();
      resetTrackmapView();
      syncTrackmapRotUi(box);
      drawTrackmap(box);
    });

    // Right-drag free rotate around view center
    var rotDrag = null;
    wrap.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });
    wrap.addEventListener('pointerdown', function (e) {
      if (e.button !== 2) return;
      if (e.target && e.target.closest && e.target.closest('.tm-tools, .tm-head-tools, .tm-head-bar')) return;
      var size = trackmapViewSize(box, wrap);
      var rect = wrap.getBoundingClientRect();
      var mx = e.clientX - rect.left;
      var my = e.clientY - rect.top;
      var ang0 = Math.atan2(my - size.h / 2, mx - size.w / 2) * 180 / Math.PI;
      rotDrag = {
        pointerId: e.pointerId,
        startAng: ang0,
        startRot: wrapTrackmapRot(TRACKMAP.viewRotDeg)
      };
      try { wrap.setPointerCapture(e.pointerId); } catch (err) {}
      wrap.classList.add('tm-rotating');
      e.preventDefault();
    });
    wrap.addEventListener('pointermove', function (e) {
      if (!rotDrag || e.pointerId !== rotDrag.pointerId) return;
      var size = trackmapViewSize(box, wrap);
      var rect = wrap.getBoundingClientRect();
      var mx = e.clientX - rect.left;
      var my = e.clientY - rect.top;
      var ang = Math.atan2(my - size.h / 2, mx - size.w / 2) * 180 / Math.PI;
      TRACKMAP.viewRotDeg = wrapTrackmapRot(rotDrag.startRot + (ang - rotDrag.startAng));
      syncTrackmapRotUi(box);
      drawTrackmap(box);
    });
    function endRotDrag(e) {
      if (!rotDrag || (e && e.pointerId !== rotDrag.pointerId)) return;
      rotDrag = null;
      wrap.classList.remove('tm-rotating');
    }
    wrap.addEventListener('pointerup', endRotDrag);
    wrap.addEventListener('pointercancel', endRotDrag);

    if (!window.__tmZoomKeysWired) {
      window.__tmZoomKeysWired = true;
      document.addEventListener('keydown', function (e) {
        if (!(e.ctrlKey || e.metaKey)) return;
        if (e.key !== '0' && e.code !== 'Digit0' && e.code !== 'Numpad0') return;
        var elBox = document.querySelector('.b-trackmap');
        if (!elBox) return;
        e.preventDefault();
        resetTrackmapView();
        syncTrackmapRotUi(elBox);
        drawTrackmap(elBox);
      });
    }
    syncTrackmapRotUi(box);
  }

  function zoomTrackmapAt(box, wrap, mx, my, factor) {
    var size = trackmapViewSize(box, wrap);
    var w = size.w, h = size.h;
    var bounds = computeFitBounds(TRACKMAP.outline, TRACKMAP.viewRotDeg);
    if (!bounds) {
      TRACKMAP.viewZoom = clampTrackmapZoom(TRACKMAP.viewZoom * factor);
      drawTrackmap(box);
      return;
    }
    var bw = bounds.maxX - bounds.minX;
    var bh = bounds.maxY - bounds.minY;
    if (bw < 1) bw = 1;
    if (bh < 1) bh = 1;
    var pad = 0.04;
    var baseScale = Math.min(w / bw, h / bh) * (1 - pad * 2);
    var oldZ = clampTrackmapZoom(TRACKMAP.viewZoom);
    var oldS = baseScale * oldZ;
    var oldOx = (w - bw * oldS) / 2 + (TRACKMAP.viewPanX || 0);
    var oldOy = (h - bh * oldS) / 2 + (TRACKMAP.viewPanY || 0);
    var wx = (mx - oldOx) / oldS + bounds.minX;
    var wy = bounds.maxY - (my - oldOy) / oldS;
    var newZ = clampTrackmapZoom(oldZ * factor);
    var newS = baseScale * newZ;
    TRACKMAP.viewZoom = newZ;
    TRACKMAP.viewPanX = mx - (w - bw * newS) / 2 - (wx - bounds.minX) * newS;
    TRACKMAP.viewPanY = my - (h - bh * newS) / 2 - (bounds.maxY - wy) * newS;
    drawTrackmap(box);
  }

  var CIRCUIT_SVG = {
    'singapore': 'circuits/marina-bay-4.svg',
    'marina bay': 'circuits/marina-bay-4.svg',
    'sakhir': 'circuits/bahrain-1.svg',
    'bahrain': 'circuits/bahrain-1.svg',
    'melbourne': 'circuits/melbourne-2.svg',
    'suzuka': 'circuits/suzuka-2.svg',
    'shanghai': 'circuits/shanghai-1.svg',
    'miami': 'circuits/miami-1.svg',
    'imola': 'circuits/imola-3.svg',
    'monaco': 'circuits/monaco-6.svg',
    'monte carlo': 'circuits/monaco-6.svg',
    'montreal': 'circuits/montreal-6.svg',
    'catalunya': 'circuits/catalunya-6.svg',
    'barcelona': 'circuits/catalunya-6.svg',
    'spielberg': 'circuits/spielberg-3.svg',
    'red bull ring': 'circuits/spielberg-3.svg',
    'silverstone': 'circuits/silverstone-8.svg',
    'hungaroring': 'circuits/hungaroring-3.svg',
    'spa': 'circuits/spa-francorchamps-4.svg',
    'spa-francorchamps': 'circuits/spa-francorchamps-4.svg',
    'zandvoort': 'circuits/zandvoort-5.svg',
    'monza': 'circuits/monza-7.svg',
    'baku': 'circuits/baku-1.svg',
    'austin': 'circuits/austin-1.svg',
    'cota': 'circuits/austin-1.svg',
    'mexico city': 'circuits/mexico-city-3.svg',
    'mexico': 'circuits/mexico-city-3.svg',
    'interlagos': 'circuits/interlagos-2.svg',
    'sao paulo': 'circuits/interlagos-2.svg',
    'las vegas': 'circuits/las-vegas-1.svg',
    'lusail': 'circuits/lusail-1.svg',
    'losail': 'circuits/lusail-1.svg',
    'yas marina': 'circuits/yas-marina-2.svg',
    'abu dhabi': 'circuits/yas-marina-2.svg',
    'jeddah': 'circuits/jeddah-1.svg',
    'portimao': 'circuits/portimao-1.svg',
    'portimão': 'circuits/portimao-1.svg',
    'algarve': 'circuits/portimao-1.svg',
    'istanbul': 'circuits/istanbul-1.svg',
    'istanbul park': 'circuits/istanbul-1.svg',
    'madring': 'circuits/madring-1.svg',
    'madrid': 'circuits/madring-1.svg'
  };

  function normCircuit(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function lookupMap(map, circuit) {
    var n = normCircuit(circuit);
    if (!n) return '';
    if (map[n]) return map[n];
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      if (n.indexOf(keys[i]) >= 0 || keys[i].indexOf(n) >= 0) return map[keys[i]];
    }
    return '';
  }

  function teamColourCss(c) {
    if (!c) return '#90caf9';
    var s = String(c).replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(s)) return '#' + s;
    if (/^[0-9a-fA-F]{3}$/.test(s)) return '#' + s;
    return '#90caf9';
  }

  var CARNO_CONTRAST_MIN = 3.2;
  var carnoColourCache = {};

  function hexToRgb(hex) {
    var s = String(hex || '').replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
      s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    }
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
    return {
      r: parseInt(s.slice(0, 2), 16),
      g: parseInt(s.slice(2, 4), 16),
      b: parseInt(s.slice(4, 6), 16)
    };
  }

  function rgbToHex(rgb) {
    function h(n) {
      var s = Math.round(Math.max(0, Math.min(255, n))).toString(16);
      return s.length < 2 ? '0' + s : s;
    }
    return '#' + h(rgb.r) + h(rgb.g) + h(rgb.b);
  }

  function srgbToLinear(c) {
    var v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  function relLuminance(rgb) {
    var r = srgbToLinear(rgb.r);
    var g = srgbToLinear(rgb.g);
    var b = srgbToLinear(rgb.b);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrastRatio(fg, bg) {
    var l1 = relLuminance(fg);
    var l2 = relLuminance(bg);
    var hi = Math.max(l1, l2);
    var lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  function parseCssRgbColor(raw) {
    if (!raw) return null;
    raw = String(raw).trim();
    var hex = hexToRgb(raw);
    if (hex) return hex;
    var m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(raw);
    if (m) {
      return {
        r: parseFloat(m[1]),
        g: parseFloat(m[2]),
        b: parseFloat(m[3]),
        a: m[4] != null ? parseFloat(m[4]) : 1
      };
    }
    return null;
  }

  function compositeOver(fg, bg) {
    var a = fg.a != null ? fg.a : 1;
    if (a >= 1) return { r: fg.r, g: fg.g, b: fg.b };
    var ia = 1 - a;
    return {
      r: fg.r * a + bg.r * ia,
      g: fg.g * a + bg.g * ia,
      b: fg.b * a + bg.b * ia
    };
  }

  function mixRgb(a, b, t) {
    return {
      r: a.r + (b.r - a.r) * t,
      g: a.g + (b.g - a.g) * t,
      b: a.b + (b.b - a.b) * t
    };
  }

  function timingBoardRowBgs() {
    var cs = getComputedStyle(document.documentElement);
    var panel = parseCssRgbColor(cs.getPropertyValue('--panel').trim());
    var stripe = parseCssRgbColor(cs.getPropertyValue('--stripe-row').trim());
    if (!panel) {
      var day = document.documentElement.getAttribute('data-theme') === 'day';
      panel = day ? { r: 255, g: 255, b: 255 } : { r: 13, g: 18, b: 24 };
    }
    var even = stripe ? compositeOver(stripe, panel) : panel;
    return { odd: panel, even: even };
  }

  function carnoMinRowContrast(fgRgb, bgs) {
    return Math.min(contrastRatio(fgRgb, bgs.odd), contrastRatio(fgRgb, bgs.even));
  }

  function resetCarnoColourCache() {
    carnoColourCache = {};
  }

  function whoTeamColourHex(teamColour) {
    return teamColour ? teamColourCss(teamColour) : '#555';
  }

  function carnoColourCss(teamColour) {
    var theme = document.documentElement.getAttribute('data-theme') === 'day' ? 'day' : 'night';
    var cacheKey = theme + '|' + String(teamColour || '');
    if (carnoColourCache[cacheKey]) return carnoColourCache[cacheKey];

    var baseHex = whoTeamColourHex(teamColour);
    var base = hexToRgb(baseHex);
    if (!base) {
      carnoColourCache[cacheKey] = baseHex;
      return baseHex;
    }

    var bgs = timingBoardRowBgs();
    if (carnoMinRowContrast(base, bgs) >= CARNO_CONTRAST_MIN) {
      carnoColourCache[cacheKey] = baseHex;
      return baseHex;
    }

    var target = theme === 'day'
      ? { r: 0, g: 0, b: 0 }
      : { r: 255, g: 255, b: 255 };
    var lo = 0;
    var hi = 1;
    var best = base;
    for (var ci = 0; ci < 24; ci++) {
      var t = (lo + hi) / 2;
      var mixed = mixRgb(base, target, t);
      if (carnoMinRowContrast(mixed, bgs) >= CARNO_CONTRAST_MIN - 1e-4) {
        best = mixed;
        hi = t;
      } else {
        lo = t;
      }
    }
    while (carnoMinRowContrast(best, bgs) < CARNO_CONTRAST_MIN && hi < 1) {
      hi = Math.min(1, hi + 0.02);
      best = mixRgb(base, target, hi);
    }
    var out = rgbToHex(best);
    carnoColourCache[cacheKey] = out;
    return out;
  }

  function applyCarnoTeamColour(span, teamColour) {
    if (!span) return;
    span.style.color = carnoColourCss(teamColour);
  }

  function raceKey() {
    var r = (state && state.race) || {};
    return [r.meeting || '', r.circuit || '', r.session || ''].join('|');
  }

  function raceHasSession() {
    var r = (state && state.race) || {};
    return !!(r.circuit || r.meeting);
  }

  function stopTrackmapPoll() {
    if (TRACKMAP.timer) {
      clearInterval(TRACKMAP.timer);
      TRACKMAP.timer = null;
    }
  }

  function ensureTrackmapPoll() {
    // 尚无场次时轮询只改本地文案、不拉 SVG，停掉以免和 refreshEstimateStatus 抢 status。
    if (!raceHasSession()) {
      stopTrackmapPoll();
      loadTrackOutline();
      return;
    }
    if (TRACKMAP.timer) return;
    if (TRACKMAP.outlineSource === 'svg' && TRACKMAP.outline.length >= 30) return;
    TRACKMAP.timer = setInterval(function () {
      tickTrackmapData();
    }, 1500);
    tickTrackmapData();
  }

  function tickTrackmapData() {
    if (!raceHasSession()) {
      loadTrackOutline();
      stopTrackmapPoll();
      return;
    }
    loadTrackOutline();
    if (TRACKMAP.unknownCircuit) stopTrackmapPoll();
    else if (TRACKMAP.outlineSource === 'svg' && TRACKMAP.outline.length >= 30) stopTrackmapPoll();
  }

  function adoptOutline(pts, source) {
    if (!pts || pts.length < 30) return false;
    if (source !== 'svg') return false;
    pts = orientOutlinePts(pts);
    if (!pts || pts.length < 30) return false;
    TRACKMAP.outline = pts;
    TRACKMAP.outlineSource = source;
    TRACKMAP.outlineError = false;
    TRACKMAP.unknownCircuit = false;
    TRACKMAP.arc = window.TrackmapEstimate ? window.TrackmapEstimate.buildArc(pts) : null;
    applyTrackmapAutoOrient(pts, false);
    TRACKMAP.viewDirty = true;
    TRACKMAP.viewKey = '';
    TRACKMAP.pitBayLayoutKey = '';
    TRACKMAP.pitBayLayout = null;
    saveTrackmapCache();
    var box = document.querySelector('.b-trackmap');
    if (box) {
      syncTrackmapRotUi(box);
      drawTrackmap(box);
    }
    return true;
  }

  function loadTrackOutline() {
    if (TRACKMAP.outlineSource === 'svg' && TRACKMAP.outline.length >= 30) return;
    var r = (state && state.race) || {};
    var svgRel = circuitSvgFor(r.circuit, r.meeting);
    if (svgRel) {
      TRACKMAP.unknownCircuit = false;
      loadSvgOutline(svgRel);
      return;
    }
    if (!r.circuit && !r.meeting) {
      TRACKMAP.status = '等待场次信息';
      TRACKMAP.unknownCircuit = false;
      return;
    }
    TRACKMAP.unknownCircuit = true;
    TRACKMAP.outlineError = true;
    TRACKMAP.status = '未识别赛道：' + (r.circuit || r.meeting || '?');
  }

  function loadSvgOutline(rel) {
    var url = '/' + String(rel || '').replace(/^\//, '');
    if (!url || url === '/') return;
    TRACKMAP.svgRel = rel;
    if (TRACKMAP.svgRequested === url) return;
    TRACKMAP.svgRequested = url;
    if (!window.TrackmapEstimate) {
      TRACKMAP.status = '估计模块未加载';
      TRACKMAP.outlineError = true;
      return;
    }
    var token = ++TRACKMAP.outlineToken;
    fetch(url, { cache: 'force-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('svg ' + res.status);
        return res.text();
      })
      .then(function (text) {
        if (token !== TRACKMAP.outlineToken) return;
        var pts = window.TrackmapEstimate.outlineFromSvg(text, 4);
        if (!pts || pts.length < 40) throw new Error('short outline');
        // SVG y 向下；mapPoint 按 y 向上翻回屏幕，所以这里先取负。
        for (var i = 0; i < pts.length; i++) pts[i] = { x: pts[i].x, y: -pts[i].y };
        adoptOutline(pts, 'svg');
        refreshEstimateStatus();
      })
      .catch(function () {
        if (token !== TRACKMAP.outlineToken) return;
        TRACKMAP.svgRequested = '';
        TRACKMAP.outlineError = true;
        refreshEstimateStatus();
      });
  }


  function circuitSvgFor(circuit, meeting) {
    return lookupMap(CIRCUIT_SVG, circuit) || lookupMap(CIRCUIT_SVG, meeting) || '';
  }

  function computeBounds(pts) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (!isFinite(minX)) return null;
    var padX = (maxX - minX) * 0.06 || 150;
    var padY = (maxY - minY) * 0.06 || 150;
    return { minX: minX - padX, minY: minY - padY, maxX: maxX + padX, maxY: maxY + padY };
  }

  var SVGNS = 'http://www.w3.org/2000/svg';

  function svgEl(name, cls) {
    var node = document.createElementNS(SVGNS, name);
    if (cls) node.setAttribute('class', cls);
    return node;
  }

  function refreshEstimateStatus() {
    var next;
    // 无 circuit / meeting 时只保留「等待场次信息」，不要写成「正在载入赛道轮廓」。
    if (!raceHasSession()) {
      next = '等待场次信息';
    } else if (!window.TrackmapEstimate) {
      next = '估计模块未加载';
    } else if (TRACKMAP.unknownCircuit && TRACKMAP.outline.length < 30) {
      next = (TRACKMAP.status && String(TRACKMAP.status).indexOf('未识别') === 0)
        ? TRACKMAP.status
        : '未识别赛道';
    } else if (!TRACKMAP.outlineSource || TRACKMAP.outline.length < 30) {
      next = TRACKMAP.outlineError ? '估计 · 轮廓加载失败' : '估计 · 正在载入赛道轮廓';
    } else if (!TRACKMAP.planMeta || !TRACKMAP.planMeta.cars) {
      next = '估计 · 等待计时';
    } else {
      var plan = TRACKMAP.planMeta;
      var n = 0;
      var pits = 0;
      for (var i = 0; i < plan.cars.length; i++) {
        if (!plan.cars[i].hide) n++;
        if (plan.cars[i].pit) pits++;
      }
      if (!n) {
        next = '估计 · 等待计时';
      } else {
        next = '估计 · ' + (plan.raceGaps ? '差距' : '赛段') + ' · ' + n + '车';
        if (pits) next += ' · 进站' + pits;
        if (plan.pace === 0) next += ' · 红旗';
        else if (plan.pace < 0.5) next += ' · 安全车';
        else if (plan.pace < 0.9) next += ' · VSC';
      }
    }
    if (next === TRACKMAP.status) return;
    TRACKMAP.status = next;
    var box = document.querySelector('.b-trackmap');
    applyTrackmapStatusBadge(box ? box.querySelector('.tm-status') : null);
    if (box && TRACKMAP.outline.length < 3) {
      var empty = box.querySelector('svg.tm-map .tm-empty');
      if (empty) empty.textContent = next;
    }
  }

  function syncEstimatedField() {
    if (!window.TrackmapEstimate) {
      refreshEstimateStatus();
      return;
    }
    var E = window.TrackmapEstimate;
    var cars = (state && state.cars) || [];
    var race = (state && state.race) || {};
    var track = (state && state.track) || {};
    var statusText = [race.status, race.session, track.label, track.detail, track.message]
      .filter(function (x) { return x != null && x !== ''; }).join(' ');
    var phase = circuitPhase(TRACKMAP.svgRel);
    var plan = E.planField(cars, race.session, statusText, phase && phase.sectors, TRACKMAP.planMeta);
    TRACKMAP.planMeta = plan;
    var frozen = plan.pace === 0 || !!plan.standby || !!plan.holdField;
    var lapMs = plan.pace > 0 ? (plan.lapSeconds / plan.pace) * 1000 : (TRACKMAP.estLapMs || 90000);
    var now = Date.now();
    var prevMs = TRACKMAP.estLapMs || lapMs;
    var clockChanged = !!TRACKMAP.estLapMs &&
      (frozen !== !!TRACKMAP.estFrozen || Math.abs(lapMs - TRACKMAP.estLapMs) / TRACKMAP.estLapMs > 0.08);
    if (!TRACKMAP.motion) TRACKMAP.motion = {};
    if (clockChanged) {
      Object.keys(TRACKMAP.motion).forEach(function (num) {
        var prev = TRACKMAP.motion[num];
        if (!prev) return;
        var shown = E.sampleMotion(prev, now, prevMs, !!TRACKMAP.estFrozen, TRACKMAP.arc);
        E.rebaseMotion(prev, shown, now);
      });
    }
    TRACKMAP.estFrozen = frozen;
    if (!frozen) TRACKMAP.estLapMs = lapMs;
    var live = {};
    for (var i = 0; i < plan.cars.length; i++) {
      var p = plan.cars[i];
      if (!p.number) continue;
      live[p.number] = p;
      var st = E.stepMotion(
        TRACKMAP.motion[p.number],
        p.frac,
        p.cap,
        now,
        TRACKMAP.estLapMs || lapMs,
        frozen,
        {
          exact: p.exact,
          pit: p.pit,
          hold: p.hold,
          holdStopped: p.holdStopped,
          hide: p.hide,
          outlap: p.outlap,
          lapScale: p.lapScale,
          freshLap: p.freshLap,
          arc: TRACKMAP.arc,
          sector: p.sector,
          doneSegs: p.doneSegs
        }
      );
      st.tla = p.tla || p.number;
      st.teamColour = p.teamColour || '';
      st.outlap = !!p.outlap;
      st.number = p.number;
      TRACKMAP.motion[p.number] = st;
    }
    Object.keys(TRACKMAP.motion).forEach(function (num) {
      if (!live[num]) TRACKMAP.motion[num].hide = true;
    });
    TRACKMAP.livePlan = live;
    refreshEstimateStatus();
  }

  function ensureTrackmapSvg(box) {
    var existing = box.querySelector('svg.tm-map');
    if (existing) {
      TRACKMAP.carsG = existing.querySelector('.tm-cars');
      var wrapExist = box.querySelector('.tm-wrap');
      ensurePitBayLayer(wrapExist);
      return wrapExist;
    }
    clear(box);
    box.setAttribute('data-tm', '1');
    if (!ONCE) panelTitle(box, '赛道图');
    var wrap = el('div', 'tm-wrap');
    var svg = svgEl('svg', 'tm-map');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '估计赛道图');
    var bg = svgEl('path', 'tm-line tm-line-bg');
    var fg = svgEl('path', 'tm-line tm-line-fg');
    var flags = svgEl('g', 'tm-flags');
    var fullFlag = svgEl('path', 'tm-line tm-flag-full');
    fullFlag.setAttribute('fill', 'none');
    fullFlag.style.display = 'none';
    flags.appendChild(fullFlag);
    var finish = svgEl('g', 'tm-finish');
    finish.appendChild(svgEl('title')).textContent = '估计起终点';
    var dir = svgEl('g', 'tm-dir');
    dir.appendChild(svgEl('title')).textContent = '比赛方向';
    var cars = svgEl('g', 'tm-cars');
    var empty = svgEl('text', 'tm-empty');
    empty.setAttribute('text-anchor', 'middle');
    empty.setAttribute('dominant-baseline', 'middle');
    svg.appendChild(bg);
    svg.appendChild(fg);
    svg.appendChild(flags);
    svg.appendChild(finish);
    svg.appendChild(dir);
    svg.appendChild(cars);
    svg.appendChild(empty);
    wrap.appendChild(svg);
    wrap.appendChild(makePitBayLayer());
    box.appendChild(wrap);
    TRACKMAP.carsG = cars;
    TRACKMAP.nodes = {};
    TRACKMAP.viewDirty = true;
    placeTrackmapChrome(box);
    wireTrackmapZoom(wrap, box);
    return wrap;
  }

  function rebuildTrackmapView(box) {
    var wrap = box.querySelector('.tm-wrap');
    var svg = wrap && wrap.querySelector('svg.tm-map');
    if (!wrap || !svg) return;
    var w = wrap.clientWidth || box.clientWidth || 320;
    var h = wrap.clientHeight || Math.max(180, (box.clientHeight || 240) - 8);
    if (w < 40 || h < 40) {
      TRACKMAP.viewDirty = true;
      if (refitLeft > 0) {
        refitLeft--;
        if (window.requestAnimationFrame) {
          window.requestAnimationFrame(function () { drawTrackmap(box); });
        }
      }
      return;
    }
    refitLeft = 3;
    var zoom = clampTrackmapZoom(TRACKMAP.viewZoom);
    TRACKMAP.viewZoom = zoom;
    TRACKMAP.viewRotDeg = wrapTrackmapRot(TRACKMAP.viewRotDeg);
    var key = [
      w, h, zoom, TRACKMAP.viewPanX || 0, TRACKMAP.viewPanY || 0, TRACKMAP.viewRotDeg,
      TRACKMAP.outline.length, TRACKMAP.outlineSource
    ].join('|');
    if (!TRACKMAP.mapper && TRACKMAP.outline.length < 3) {
      key += '|empty|' + (TRACKMAP.status || '');
    }
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    TRACKMAP.viewW = w;
    TRACKMAP.viewH = h;
    if (key === TRACKMAP.viewKey && (TRACKMAP.mapper || TRACKMAP.outline.length < 3)) {
      TRACKMAP.viewDirty = false;
      return;
    }
    TRACKMAP.viewKey = key;
    TRACKMAP.viewDirty = false;
    TRACKMAP.pitBayLayoutKey = '';
    TRACKMAP.pitBayLayout = null;
    var empty = svg.querySelector('.tm-empty');
    var bg = svg.querySelector('.tm-line-bg');
    var fg = svg.querySelector('.tm-line-fg');
    var rotDeg = wrapTrackmapRot(TRACKMAP.viewRotDeg);
    var bounds = computeFitBounds(TRACKMAP.outline || [], rotDeg);
    if (!bounds || TRACKMAP.outline.length < 3) {
      TRACKMAP.mapper = null;
      TRACKMAP.screenCentroid = null;
      TRACKMAP.screenOutline = null;
      TRACKMAP.sfScreen = null;
      if (bg) bg.setAttribute('d', '');
      if (fg) fg.setAttribute('d', '');
      clearTrackmapFlagGeometry(svg);
      clearTrackmapFinish(svg);
      clearTrackmapDir(svg);
      paintPitBay(wrap, null, false);
      if (empty) {
        empty.textContent = TRACKMAP.status || '估计 · 正在载入赛道轮廓';
        empty.setAttribute('x', String(Math.round(w / 2)));
        empty.setAttribute('y', String(Math.round(h / 2)));
        empty.style.display = '';
      }
      return;
    }
    if (empty) empty.style.display = 'none';
    var bw = bounds.maxX - bounds.minX;
    var bh = bounds.maxY - bounds.minY;
    if (bw < 1) bw = 1;
    if (bh < 1) bh = 1;
    var pad = 0.04;
    var baseScale = Math.min(w / bw, h / bh) * (1 - pad * 2);
    var scale = baseScale * zoom;
    var usedW = bw * scale;
    var usedH = bh * scale;
    var ox = (w - usedW) / 2 + (TRACKMAP.viewPanX || 0);
    var oy = (h - usedH) / 2 + (TRACKMAP.viewPanY || 0);
    // rotate-then-fit：先按 viewRotDeg 转轮廓，再用旋转后的包围盒适配。
    // 竖向赛道默认 +90° 后长轴才能横铺；装进框后再转不会回填宽度。
    function mapPoint(x, y) {
      var rp = rotDeg ? rotateTrackmapPoint(x, y, rotDeg) : { x: x, y: y };
      return {
        x: ox + (rp.x - bounds.minX) * scale,
        y: oy + (bounds.maxY - rp.y) * scale
      };
    }
    TRACKMAP.mapper = mapPoint;
    var sx = 0;
    var sy = 0;
    var outline = TRACKMAP.outline;
    for (var c = 0; c < outline.length; c++) {
      sx += outline[c].x;
      sy += outline[c].y;
    }
    TRACKMAP.screenCentroid = mapPoint(sx / outline.length, sy / outline.length);
    var d = '';
    var screenPts = [];
    for (var i = 0; i < outline.length; i++) {
      var mp = mapPoint(outline[i].x, outline[i].y);
      screenPts.push(mp);
      d += (i ? 'L' : 'M') + mp.x.toFixed(1) + ' ' + mp.y.toFixed(1);
    }
    TRACKMAP.screenOutline = screenPts;
    if (bg) bg.setAttribute('d', d);
    if (fg) fg.setAttribute('d', d);
    var lw = Math.max(4, Math.min(12, 5 + Math.sqrt(zoom) * 3));
    TRACKMAP.trackStrokeW = lw;
    TRACKMAP.carDotR = TM_CAR_DOT_R;
    if (bg) bg.setAttribute('stroke-width', lw.toFixed(1));
    if (fg) fg.setAttribute('stroke-width', Math.max(1.4, lw * 0.28).toFixed(1));
    syncMarkerDotRadii();
    var E = window.TrackmapEstimate;
    if (E && E.pointOnArc && TRACKMAP.arc && TRACKMAP.arc.total > 0) {
      var sf = E.pointOnArc(TRACKMAP.arc, 0);
      var sc = mapPoint(sf.x, sf.y);
      var ahead = mapPoint(sf.x + sf.tx, sf.y + sf.ty);
      TRACKMAP.sfScreen = {
        origin: sc,
        tx: ahead.x - sc.x,
        ty: ahead.y - sc.y
      };
    } else {
      TRACKMAP.sfScreen = null;
    }
    paintTrackmapFlags(svg);
    paintTrackmapFinish(svg, lw);
    paintTrackmapDir(svg, lw);
  }

  var TM_FLAG_NIGHT = {
    yellow: '#fdd835',
    doubleYellow: '#ff9800',
    vsc: '#ffe082',
    sc: '#ffb300',
    red: '#e10600'
  };
  var TM_FLAG_DAY = {
    yellow: '#f9a825',
    doubleYellow: '#ef6c00',
    vsc: '#f9a825',
    sc: '#e65100',
    red: '#d32f2f'
  };

  function ensureFlagLayer(svg) {
    var g = svg.querySelector('.tm-flags');
    if (!g) {
      g = svgEl('g', 'tm-flags');
      var full = svgEl('path', 'tm-line tm-flag-full');
      full.setAttribute('fill', 'none');
      full.style.display = 'none';
      g.appendChild(full);
      var cars = svg.querySelector('.tm-cars');
      if (cars) svg.insertBefore(g, cars);
      else svg.appendChild(g);
    } else if (!g.querySelector('.tm-flag-full')) {
      var fullPath = svgEl('path', 'tm-line tm-flag-full');
      fullPath.setAttribute('fill', 'none');
      fullPath.style.display = 'none';
      g.insertBefore(fullPath, g.firstChild);
    }
    return g;
  }

  function clearTrackmapFinish(svg) {
    if (!svg) return;
    var g = svg.querySelector('.tm-finish');
    if (!g) return;
    var nodes = g.querySelectorAll('polygon');
    for (var i = nodes.length - 1; i >= 0; i--) {
      nodes[i].parentNode.removeChild(nodes[i]);
    }
  }

  function paintTrackmapFinish(svg, strokeW) {
    if (!svg) return;
    var g = svg.querySelector('.tm-finish');
    if (!g) {
      g = svgEl('g', 'tm-finish');
      var title = svgEl('title');
      title.textContent = '估计起终点';
      g.appendChild(title);
      var cars = svg.querySelector('.tm-cars');
      if (cars) svg.insertBefore(g, cars);
      else svg.appendChild(g);
    } else {
      var carsG = svg.querySelector('.tm-cars');
      if (carsG && g.nextSibling !== carsG) svg.insertBefore(g, carsG);
    }
    clearTrackmapFinish(svg);
    var E = window.TrackmapEstimate;
    if (!E || !E.finishGrid || !E.pointOnArc || !TRACKMAP.mapper || !TRACKMAP.arc || !(TRACKMAP.arc.total > 0)) {
      return;
    }
    var p = E.pointOnArc(TRACKMAP.arc, 0);
    var sc = TRACKMAP.mapper(p.x, p.y);
    var ahead = TRACKMAP.mapper(p.x + p.tx, p.y + p.ty);
    if (!sc || !ahead || !isFinite(sc.x) || !isFinite(sc.y) || !isFinite(ahead.x) || !isFinite(ahead.y)) return;
    var lw = strokeW > 0 ? strokeW : 6;
    // 大约一条描边那么宽、沿行进方向两排。格子跟着线宽走，但比线本身细，白天黑格、夜间白格仍分得开。
    var cell = Math.max(2.2, Math.min(3.4, lw * 0.42));
    var squares = E.finishGrid(sc, ahead.x - sc.x, ahead.y - sc.y, cell, 4, 2);
    for (var i = 0; i < squares.length; i++) {
      var sq = squares[i];
      var poly = svgEl('polygon', 'tm-finish-sq ' + (sq.light ? 'light' : 'dark'));
      var pts = '';
      var ok = true;
      for (var k = 0; k < sq.pts.length; k++) {
        if (!isFinite(sq.pts[k].x) || !isFinite(sq.pts[k].y)) { ok = false; break; }
        pts += (k ? ' ' : '') + sq.pts[k].x.toFixed(2) + ',' + sq.pts[k].y.toFixed(2);
      }
      if (!ok) continue;
      poly.setAttribute('points', pts);
      poly.setAttribute('fill', sq.light ? '#f4f6f8' : '#141414');
      poly.setAttribute('stroke', sq.light ? '#141414' : '#f7f7f7');
      poly.setAttribute('stroke-width', '0.4');
      g.appendChild(poly);
    }
  }

  function ensureDirLayer(svg) {
    var g = svg.querySelector('.tm-dir');
    if (!g) {
      g = svgEl('g', 'tm-dir');
      var title = svgEl('title');
      title.textContent = '比赛方向';
      g.appendChild(title);
      var cars = svg.querySelector('.tm-cars');
      var finish = svg.querySelector('.tm-finish');
      if (cars) svg.insertBefore(g, cars);
      else if (finish && finish.nextSibling) svg.insertBefore(g, finish.nextSibling);
      else svg.appendChild(g);
    } else {
      var carsG = svg.querySelector('.tm-cars');
      if (carsG && g.nextSibling !== carsG) svg.insertBefore(g, carsG);
    }
    return g;
  }

  function clearTrackmapDir(svg) {
    if (!svg) return;
    var g = svg.querySelector('.tm-dir');
    if (!g) return;
    var nodes = g.querySelectorAll('polygon');
    for (var i = nodes.length - 1; i >= 0; i--) {
      nodes[i].parentNode.removeChild(nodes[i]);
    }
  }

  function paintTrackmapDir(svg, strokeW) {
    if (!svg) return;
    var g = ensureDirLayer(svg);
    clearTrackmapDir(svg);
    var E = window.TrackmapEstimate;
    if (!E || !E.directionCue || !TRACKMAP.mapper || !TRACKMAP.arc || !(TRACKMAP.arc.total > 0)) {
      return;
    }
    var lw = strokeW > 0 ? strokeW : 6;
    var cell = Math.max(2.2, Math.min(3.4, lw * 0.42));
    var length = Math.max(6.6, Math.min(10.2, lw * 1.12));
    var width = Math.max(5.1, Math.min(8.0, lw * 0.84));
    // 方格旗沿切线约两格，再留一条描边的空隙，箭头落在起终点之后。
    var minDist = cell * 2 + lw * 0.72 + length * 0.42;
    var outset = E.directionOutset ? E.directionOutset(lw, width) : (lw * 0.5 + 2 + width * 0.48);
    var cue = E.directionCue(TRACKMAP.arc, TRACKMAP.mapper, {
      minDist: minDist,
      length: length,
      width: width,
      strokeW: lw,
      outset: outset,
      centroid: TRACKMAP.screenCentroid,
      maxFrac: 0.05
    });
    if (!cue || !cue.pts || cue.pts.length < 3) return;
    var poly = svgEl('polygon', 'tm-dir-arrow');
    var pts = '';
    var ok = true;
    for (var k = 0; k < cue.pts.length; k++) {
      if (!isFinite(cue.pts[k].x) || !isFinite(cue.pts[k].y)) { ok = false; break; }
      pts += (k ? ' ' : '') + cue.pts[k].x.toFixed(2) + ',' + cue.pts[k].y.toFixed(2);
    }
    if (!ok) return;
    poly.setAttribute('points', pts);
    g.appendChild(poly);
  }

  function clearTrackmapFlagGeometry(svg) {
    TRACKMAP.flagGeomKey = '';
    TRACKMAP.flagPaintKey = '';
    if (!svg) return;
    var g = svg.querySelector('.tm-flags');
    if (!g) return;
    var nodes = g.querySelectorAll('path');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].setAttribute('d', '');
      nodes[i].style.display = 'none';
    }
  }

  function layoutTrackmapFlags(svg) {
    if (!svg) return;
    var ring = (state && state.ring) || {};
    var n = parseInt(ring.count, 10) || 0;
    if (n < 0) n = 0;
    if (n > 64) n = 64;
    var E = window.TrackmapEstimate;
    var phase = circuitPhase(TRACKMAP.svgRel);
    var ranges = (E && E.flagSectorRanges) ? E.flagSectorRanges(n, phase) : null;
    var geom = [
      TRACKMAP.viewKey || '',
      n,
      TRACKMAP.outline.length,
      TRACKMAP.mapper ? 1 : 0,
      ranges ? JSON.stringify(ranges) : 'eq'
    ].join('|');
    if (geom === TRACKMAP.flagGeomKey) return;
    TRACKMAP.flagGeomKey = geom;
    TRACKMAP.flagPaintKey = '';
    var g = ensureFlagLayer(svg);
    var full = g.querySelector('.tm-flag-full');
    var fg = svg.querySelector('.tm-line-fg');
    var baseD = (fg && fg.getAttribute('d')) || '';
    if (full && full.getAttribute('d') !== baseD) full.setAttribute('d', baseD);
    var canSlice = !!(E && E.sliceArc && TRACKMAP.mapper && TRACKMAP.arc &&
      TRACKMAP.arc.total > 0 && n > 0 && baseD);
    var keep = {};
    if (canSlice) {
      for (var i = 1; i <= n; i++) {
        var node = g.querySelector('.tm-flag-sec[data-sec="' + i + '"]');
        if (!node) {
          node = svgEl('path', 'tm-line tm-flag-sec');
          node.setAttribute('data-sec', String(i));
          node.setAttribute('fill', 'none');
          node.style.display = 'none';
          g.appendChild(node);
        }
        var parts = ranges && ranges[i - 1] ? ranges[i - 1] : [[(i - 1) / n, i / n]];
        var d = '';
        for (var r = 0; r < parts.length; r++) {
          var pts = E.sliceArc(TRACKMAP.arc, parts[r][0], parts[r][1]);
          for (var p = 0; p < pts.length; p++) {
            var mp = TRACKMAP.mapper(pts[p].x, pts[p].y);
            d += ((p || r) ? (p ? 'L' : 'M') : 'M') + mp.x.toFixed(1) + ' ' + mp.y.toFixed(1);
          }
        }
        if (node.getAttribute('d') !== d) node.setAttribute('d', d);
        keep[i] = 1;
      }
    }
    var olds = g.querySelectorAll('.tm-flag-sec');
    for (var k = olds.length - 1; k >= 0; k--) {
      var sec = parseInt(olds[k].getAttribute('data-sec'), 10);
      if (!keep[sec]) olds[k].parentNode.removeChild(olds[k]);
    }
  }

  function paintTrackmapFlags(svg) {
    if (!svg) return;
    layoutTrackmapFlags(svg);
    var E = window.TrackmapEstimate;
    var ring = (state && state.ring) || {};
    var track = (state && state.track) || {};
    var n = parseInt(ring.count, 10) || 0;
    var plan = (E && E.marshalFlagPlan) ? E.marshalFlagPlan(track, n) : { full: '', sectors: [] };
    var day = document.documentElement.getAttribute('data-theme') === 'day';
    var pal = day ? TM_FLAG_DAY : TM_FLAG_NIGHT;
    var zoom = TRACKMAP.viewZoom || 1;
    var lw = Math.max(4, Math.min(12, 5 + Math.sqrt(zoom) * 3));
    var fullW = Math.max(2.4, lw * 0.7).toFixed(1);
    var secW = Math.max(3.2, lw * 0.86).toFixed(1);
    var sig = (day ? 'd' : 'n') + '|' + (plan.full || '') + '|' + fullW + '|' + secW + '|';
    var sectors = plan.sectors || [];
    for (var s = 0; s < sectors.length; s++) sig += sectors[s].sec + sectors[s].kind + ',';
    if (sig === TRACKMAP.flagPaintKey) return;
    TRACKMAP.flagPaintKey = sig;
    var g = svg.querySelector('.tm-flags');
    if (!g) return;
    var full = g.querySelector('.tm-flag-full');
    if (full) {
      var fullCol = plan.full && pal[plan.full];
      if (fullCol && full.getAttribute('d')) {
        full.style.display = '';
        if (full.getAttribute('stroke') !== fullCol) full.setAttribute('stroke', fullCol);
        if (full.getAttribute('stroke-width') !== fullW) full.setAttribute('stroke-width', fullW);
      } else if (full.style.display !== 'none') {
        full.style.display = 'none';
      }
    }
    var want = {};
    for (var i = 0; i < sectors.length; i++) want[sectors[i].sec] = sectors[i].kind;
    var nodes = g.querySelectorAll('.tm-flag-sec');
    for (var j = 0; j < nodes.length; j++) {
      var secNo = parseInt(nodes[j].getAttribute('data-sec'), 10);
      var kind = want[secNo];
      var col = kind && pal[kind];
      if (col && nodes[j].getAttribute('d')) {
        nodes[j].style.display = '';
        if (nodes[j].getAttribute('stroke') !== col) nodes[j].setAttribute('stroke', col);
        if (nodes[j].getAttribute('stroke-width') !== secW) nodes[j].setAttribute('stroke-width', secW);
      } else if (nodes[j].style.display !== 'none') {
        nodes[j].style.display = 'none';
      }
    }
  }

  function makePitBayLayer() {
    var pitBay = el('div', 'tm-pit-bay');
    pitBay.style.display = 'none';
    pitBay.setAttribute('tabindex', '0');
    pitBay.setAttribute('role', 'img');
    pitBay.setAttribute('data-tip', TM_PIT_TIP);
    pitBay.setAttribute('aria-label', TM_PIT_TIP);
    var pitBadge = el('span', 'tm-pit-badge', 'P');
    var pitCount = el('span', 'tm-pit-count', '0');
    pitBay.appendChild(pitBadge);
    pitBay.appendChild(pitCount);
    return pitBay;
  }

  function ensurePitBayLayer(wrap) {
    if (!wrap) return null;
    var svg = wrap.querySelector ? wrap.querySelector('svg.tm-map') : null;
    if (svg) {
      var stale = svg.querySelector('.tm-pit-bay');
      if (stale) stale.parentNode.removeChild(stale);
    }
    var g = wrap.querySelector('.tm-pit-bay');
    if (!g) {
      g = makePitBayLayer();
      wrap.appendChild(g);
    }
    if (!g.querySelector('.tm-pit-count')) {
      g.appendChild(el('span', 'tm-pit-count', '0'));
    }
    if (!g.getAttribute('data-tip')) g.setAttribute('data-tip', TM_PIT_TIP);
    if (!g.getAttribute('tabindex')) g.setAttribute('tabindex', '0');
    return g;
  }

  function resolvePitBayLayout(pitCount) {
    var E = window.TrackmapEstimate;
    if (!E || !E.placePitBay || !E.pitBayLayoutCacheKey) return null;
    var key = E.pitBayLayoutCacheKey({
      viewKey: TRACKMAP.viewKey || '',
      viewW: TRACKMAP.viewW,
      viewH: TRACKMAP.viewH,
      strokeW: TRACKMAP.trackStrokeW || 8,
      zoom: TRACKMAP.viewZoom || 1.05,
      outline: TRACKMAP.screenOutline || [],
      carCount: pitCount
    });
    if (key === TRACKMAP.pitBayLayoutKey && TRACKMAP.pitBayLayout) return TRACKMAP.pitBayLayout;
    var bay = E.placePitBay({
      outline: TRACKMAP.screenOutline || [],
      strokeW: TRACKMAP.trackStrokeW || 8,
      viewW: TRACKMAP.viewW,
      viewH: TRACKMAP.viewH,
      zoom: TRACKMAP.viewZoom || 1.05,
      carCount: pitCount
    });
    TRACKMAP.pitBayLayoutKey = key;
    TRACKMAP.pitBayLayout = bay;
    return bay;
  }

  function paintPitBay(wrap, layout, visible) {
    var g = ensurePitBayLayer(wrap);
    if (!g) return;
    if (!visible || !layout) {
      if (g.style.display !== 'none') g.style.display = 'none';
      return;
    }
    if (g.style.display === 'none') g.style.display = '';
    var n = layout.count | 0;
    var tip = layout.tip || TM_PIT_TIP;
    g.setAttribute('data-tip', tip);
    g.setAttribute('aria-label', tip + '：' + n);
    g.style.left = (isFinite(layout.x) ? layout.x : 8).toFixed(1) + 'px';
    g.style.top = (isFinite(layout.y) ? layout.y : 8).toFixed(1) + 'px';
    if (layout.width > 0) g.style.width = layout.width.toFixed(1) + 'px';
    if (layout.height > 0) g.style.height = layout.height.toFixed(1) + 'px';
    var br = layout.badge && layout.badge.r > 0 ? layout.badge.r : 7;
    g.style.setProperty('--tm-pit-badge', (br * 2).toFixed(1) + 'px');
    g.style.setProperty('--tm-pit-pad', Math.max(2, br * 0.42).toFixed(1) + 'px');
    var countTxt = g.querySelector('.tm-pit-count');
    if (countTxt) {
      countTxt.textContent = String(n);
      countTxt.style.fontSize = Math.max(9, br * 1.25).toFixed(1) + 'px';
    }
    var badgeTxt = g.querySelector('.tm-pit-badge');
    if (badgeTxt) badgeTxt.style.fontSize = Math.max(8, br * 1.2).toFixed(1) + 'px';
  }

  function ensureMarker(num) {
    var g = TRACKMAP.nodes[num];
    if (g && g.parentNode) return g;
    g = svgEl('g', 'tm-car');
    g.setAttribute('data-num', num);
    var dot = svgEl('circle', 'tm-dot');
    var dotRs = String(TM_CAR_DOT_R);
    dot.setAttribute('r', dotRs);
    dot.setAttribute('cx', '0');
    dot.setAttribute('cy', '0');
    var label = svgEl('text', 'tm-tla');
    label.setAttribute('y', '-11');
    label.setAttribute('text-anchor', 'middle');
    g.appendChild(dot);
    g.appendChild(label);
    g.__dot = dot;
    g.__dotR = dotRs;
    g.__label = label;
    if (TRACKMAP.carsG) TRACKMAP.carsG.appendChild(g);
    TRACKMAP.nodes[num] = g;
    return g;
  }

  function paintMarker(item, xy) {
    var g = ensureMarker(item.num);
    if (!xy || !isFinite(xy.x) || !isFinite(xy.y)) return g;
    var key = xy.x.toFixed(2) + ' ' + xy.y.toFixed(2);
    if (g.__xy !== key) {
      g.setAttribute('transform', 'translate(' + key + ')');
      g.__xy = key;
    }
    var col = teamColourCss(item.st.teamColour);
    if (g.__fill !== col) {
      g.__dot.setAttribute('fill', col);
      g.__fill = col;
    }
    var tla = item.st.tla || item.num;
    if (g.__tla !== tla) {
      g.__label.textContent = tla;
      g.__tla = tla;
    }
    var cls = 'tm-car' + (item.st.outlap ? ' tm-out' : '');
    if (g.__cls !== cls) {
      g.setAttribute('class', cls);
      g.__cls = cls;
    }
    if (g.style.display === 'none') g.style.display = '';
    return g;
  }

  function screenAlong(frac, slot) {
    var E = window.TrackmapEstimate;
    var p = E.pointOnArc(TRACKMAP.arc, frac);
    var sc = TRACKMAP.mapper(p.x, p.y);
    var ahead = TRACKMAP.mapper(p.x + p.tx, p.y + p.ty);
    var dx = ahead.x - sc.x;
    var dy = ahead.y - sc.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var tx = dx / len;
    var ty = dy / len;
    var nx = -ty;
    var ny = tx;
    var c = TRACKMAP.screenCentroid;
    if (c && (c.x - sc.x) * nx + (c.y - sc.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    var pack = (E.packOffset ? E.packOffset(slot, false) : { n: 0, t: 0 });
    var x = sc.x + nx * pack.n + tx * pack.t;
    var y = sc.y + ny * pack.n + ty * pack.t;
    if (!isFinite(x) || !isFinite(y)) return { x: sc.x, y: sc.y };
    return { x: x, y: y };
  }

  function updateMarkerTransforms(now) {
    if (!TRACKMAP.mapper || !TRACKMAP.arc || !window.TrackmapEstimate || !TRACKMAP.carsG) return;
    var E = window.TrackmapEstimate;
    var svg = TRACKMAP.carsG.ownerSVGElement || TRACKMAP.carsG.parentNode;
    var lapMs = TRACKMAP.estLapMs || 90000;
    var frozen = !!TRACKMAP.estFrozen;
    var items = [];
    Object.keys(TRACKMAP.motion).forEach(function (num) {
      var st = TRACKMAP.motion[num];
      if (!st || st.hide) return;
      items.push({
        num: num,
        st: st,
        frac: E.sampleMotion(st, now, lapMs, frozen, TRACKMAP.arc),
        pit: !!st.pit,
        hide: !!st.hide
      });
    });
    var lane = E.pitLanePaint ? E.pitLanePaint(items) : {
      onTrack: items.filter(function (c) { return !c.pit; }),
      pitCount: items.filter(function (c) { return c.pit; }).length,
      showBay: items.some(function (c) { return c.pit; })
    };
    var onTrack = lane.onTrack;
    var pitCount = lane.pitCount;
    var seen = {};
    onTrack.sort(function (a, b) { return a.frac - b.frac; });
    var run = 0;
    var i;
    for (i = 0; i < onTrack.length; i++) {
      var item = onTrack[i];
      if (i > 0 && Math.abs(E.wrapDelta(item.frac - onTrack[i - 1].frac)) < 0.006) {
        run++;
        item.slot = run;
      } else {
        run = 0;
        item.slot = 0;
      }
      paintMarker(item, screenAlong(item.frac, item.slot));
      seen[item.num] = 1;
    }

    var bay = null;
    if (lane.showBay) bay = resolvePitBayLayout(pitCount);
    var wrap = (svg && svg.parentNode && svg.parentNode.classList &&
      svg.parentNode.classList.contains('tm-wrap')) ? svg.parentNode : null;
    paintPitBay(wrap || svg, bay, !!(bay && lane.showBay));
    Object.keys(TRACKMAP.nodes).forEach(function (num) {
      if (!seen[num]) TRACKMAP.nodes[num].style.display = 'none';
    });
  }

  function drawTrackmap(box) {
    if (!box) return;
    ensureTrackmapSvg(box);
    TRACKMAP.viewDirty = true;
    TRACKMAP.viewKey = '';
    TRACKMAP.pitBayLayoutKey = '';
    TRACKMAP.pitBayLayout = null;
    rebuildTrackmapView(box);
    updateMarkerTransforms(Date.now());
    syncTrackmapRotUi(box);
  }

  function startTrackmapMotion() {
    if (TRACKMAP.raf) return;
    // rAF 回调的时间戳是 performance 原点，运动状态的 anchor 用的是 Date.now()。
    // 混用时 now - anchor 为负，外推被掐成 0，车标会钉在上一次计时上，下一拍再跳。
    var loop = function () {
      TRACKMAP.raf = window.requestAnimationFrame(loop);
      if (document.hidden) return;
      var now = Date.now();
      var box = document.querySelector('.b-trackmap');
      if (!box) return;
      var wrap = box.querySelector('.tm-wrap');
      var w = wrap ? wrap.clientWidth : 0;
      var h = wrap ? wrap.clientHeight : 0;
      // 无 mapper/轮廓时不要每帧重建空文案；只在脏标记或尺寸变化时重画。
      if (TRACKMAP.viewDirty || w !== TRACKMAP.viewW || h !== TRACKMAP.viewH) {
        rebuildTrackmapView(box);
      }
      updateMarkerTransforms(now);
    };
    TRACKMAP.raf = window.requestAnimationFrame(loop);
  }

  function stopTrackmapMotion() {
    if (TRACKMAP.raf) {
      window.cancelAnimationFrame(TRACKMAP.raf);
      TRACKMAP.raf = 0;
    }
  }

  function renderTrackmap(box) {
    var rk = raceKey();
    var raceNow = (state && state.race) || {};
    var relNow = circuitSvgFor(raceNow.circuit, raceNow.meeting) || '';
    if (rk !== TRACKMAP.lastRaceKey) {
      TRACKMAP.lastRaceKey = rk;
      TRACKMAP.outline = [];
      TRACKMAP.outlineSource = '';
      TRACKMAP.arc = null;
      TRACKMAP.svgRel = relNow;
      TRACKMAP.svgRequested = '';
      TRACKMAP.outlineToken++;
      TRACKMAP.outlineError = false;
      TRACKMAP.unknownCircuit = false;
      TRACKMAP.motion = {};
      TRACKMAP.status = (raceNow.circuit || raceNow.meeting) ? '估计 · 等待计时' : '等待场次信息';
      TRACKMAP.viewDirty = true;
      TRACKMAP.viewKey = '';
      TRACKMAP.flagGeomKey = '';
      TRACKMAP.flagPaintKey = '';
      TRACKMAP.pitBayLayoutKey = '';
      TRACKMAP.pitBayLayout = null;
      TRACKMAP.baseRotDeg = 0;
      resetTrackmapView();
      stopTrackmapPoll();
      restoreTrackmapCache(rk);
    }
    if (relNow) TRACKMAP.svgRel = relNow;

    ensureTrackmapSvg(box);
    ensureTrackmapChrome(box);
    wireTrackmapZoom(box.querySelector('.tm-wrap'), box);
    syncEstimatedField();
    ensureTrackmapPoll();
    startTrackmapMotion();
    if (TRACKMAP.viewDirty) drawTrackmap(box);
    else if (TRACKMAP.mapper) updateMarkerTransforms(Date.now());
    paintTrackmapFlags(box.querySelector('svg.tm-map'));
  }

  var RENDER = {
    flags: renderFlags, ring: renderRing, trackmap: renderTrackmap, track: renderTrack,
    tyres: renderTyres, timing: renderTiming, sectors: renderSectors, weather: renderWeather,
    fastest: renderFastest, session: renderSession, messages: renderMessages
  };

  var TITLES = {
    // ★ 圆环就叫「赛段状态」—— 它画的就是赛道（一圈区段），和安卓一致
    //   （安卓 MODE_NAMES 第一项就是"赛段状态"）。以前这里写"车手圆环"，
    //   用户直接指出来了。下面那个 track 板其实是**文字**状态汇总，不是地图，
    //   所以改名"状态"，免得两块板同名。
    flags: '顶部旗语栏', ring: '赛段状态', trackmap: '赛道图', track: '赛道状态', tyres: '轮胎进站',
    timing: '成绩榜', sectors: '赛段成绩', weather: '天气', fastest: '最快圈', session: '环节',
    messages: '赛事通报'
  };

  // ---------------------------------------------------------------
  // 手机版主界面（和安卓同款：只显示该显的）
  // ---------------------------------------------------------------

  /**
   * 这是不是手机屏；是的话该按哪种排布。
   *
   * 判据用**短边**：手机不管横竖，短边都在 400 上下；平板和桌面窗口的短边
   * 明显更大。只看宽度会在横屏时把手机错判成桌面（844 宽的横屏手机）。
   *
   * 返回 'portrait' / 'landscape' / null（null = 按桌面版渲染）。
   */
  function phoneMode() {
    var w = window.innerWidth, h = window.innerHeight;
    if (Math.min(w, h) > 560) { return null; }
    return h >= w ? 'portrait' : 'landscape';
  }

  /** 手机横屏右栏那条窄框图标；点谁切谁（对应安卓的 buildIconStrip）。 */
  function phoneIconStrip() {
    var strip = el('div', 'm-strip');
    for (var i = 0; i < PHONE_MODES.length; i++) {
      var b = el('button', 'strip-btn'
        + (PHONE_MODES[i][0] === mobilePanel ? ' on' : ''));
      b.type = 'button';
      b.textContent = PHONE_MODES[i][1];
      b.title = PHONE_MODES[i][2];
      b.setAttribute('data-mode', PHONE_MODES[i][0]);
      // ★ 用闭包把 id 定住。循环变量直接进回调的话，点哪个都是最后一屏。
      b.addEventListener('click', (function (id) {
        return function () {
          mobilePanel = id;
          repaint();
        };
      })(PHONE_MODES[i][0]));
      strip.appendChild(b);
    }
    return strip;
  }

  /**
   * 全屏按钮（手机用）。
   *
   * 手机浏览器地址栏吃掉的高度很值这一下（安卓那边没这个按钮，但网页版是在
   * 浏览器里跑，比不了）。
   *
   * 按钮**总是**摆出来 —— 但要是这台浏览器压根不支持对任意元素全屏
   * （iOS 的 Safari 只给 video 元素全屏），点下去会如实说一句"该怎么办"
   * （iPhone 那条路是「分享 → 添加到主屏幕」），而不是装作没这回事。
   */
  function fullscreenButton() {
    var doc = document.documentElement;
    var req = doc.requestFullscreen || doc.webkitRequestFullscreen;
    var exit = document.exitFullscreen || document.webkitExitFullscreen;
    var on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    var b = el('button', 'phone-btn phone-btn-fs' + (on ? ' on' : ''),
      on ? '退出全屏' : '全屏');
    b.type = 'button';
    b.title = on ? '退出全屏' : '全屏（藏起浏览器的地址栏）';
    b.addEventListener('click', function () {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (exit) { exit.call(document); }
        return;
      }
      if (!req) {
        notice('这台浏览器不支持网页全屏；iPhone 可用「分享 → 添加到主屏幕」');
        return;
      }
      try {
        var r = req.call(doc);
        // 有的浏览器返回 Promise：被拒（比如没算作"用户手势"）时如实说一句
        if (r && r.catch) {
          r.catch(function (e) { notice('全屏没成功：' + ((e && e.message) || e)); });
        }
      } catch (e) {
        notice('全屏没成功：' + e.message);
      }
    });
    return b;
  }

  /** 在手机状态行上说一句，8 秒后自己消失。 */
  function notice(msg) {
    phoneNotice = msg;
    repaint();
    setTimeout(function () {
      if (phoneNotice === msg) {
        phoneNotice = '';
        repaint();
      }
    }, 8000);
  }

  /**
   * 手机上那一行薄状态行。
   *
   * 安卓的状态行是塞在左栏顶部的（buildStatusRow 加在 left 里），不在旗语栏里 ——
   * 所以手机版也放这儿，而不是像桌面版那样占一整条头部。手机屏就那么点高。
   * 右端两个按钮：单独打开（当前这一屏开成新标签页）、全屏。
   */
  function phoneStatusRow() {
    var row = el('div', 'm-phone-status');
    row.appendChild(el('span', 'dot' + (connected ? ' ok' : ' bad')));
    row.appendChild(el('span', 'phone-status-text',
      phoneNotice || (connected ? ('已连接 · ' + ago(lastPush))
                                : (errNote || '未连接'))));
    row.appendChild(el('span', 'spacer'));

    var bid = phoneMode() === 'landscape' ? mobilePanel : 'messages';
    var pop = el('button', 'phone-btn', '单独打开');
    pop.type = 'button';
    pop.title = '在新标签页里单独打开「' + (TITLES[bid] || bid) + '」';
    pop.addEventListener('click', function () { popout(bid); });
    row.appendChild(pop);

    var fs = fullscreenButton();
    if (fs) {
      row.appendChild(fs);
    }
    return row;
  }

  /**
   * 手机版主界面 —— 只显示和安卓一致的内容，**比例也照安卓来**。
   *
   * 安卓的排布（F1MainActivity.buildLayout / buildBody）：
   *   旗语栏   固定 42dp 高
   *   竖屏     旗语栏 + [ 状态行 + 消息列表 ]
   *   横屏     旗语栏 + [ 状态行 + 消息列表 | 右侧面板 | 窄框图标条(38dp) ]
   *   左右两栏各 weight=1f（各一半），窄条固定 38dp；面板一次只显示一屏
   *
   * ★ 安卓**没有**顶部大标题行 —— 状态行是塞在左栏里的。手机屏就这么点高，
   *   照抄桌面版的头部 + 每块面板的标题行纯属浪费：我第一版就是这么做的，
   *   横屏 390px 里光旗语栏 86px、头部 80px，比例明显不对（用户一眼看出来）。
   */
  function renderPhoneMain(root, mode) {
    var wrap = el('div', 'phone phone-' + mode);

    // 旗语栏：只要那一条（42px，见 CSS），标题行和摘要行都不给
    var flags = el('div', 'm-flags');
    renderFlags(flags);
    wrap.appendChild(flags);

    var body = el('div', 'm-phone-body');

    var left = el('div', 'm-phone-left');
    left.appendChild(phoneStatusRow());
    var msgs = el('div', 'panel m-msgs m-phone-msgs');
    msgs.setAttribute('data-board', 'messages');
    left.appendChild(msgs);
    body.appendChild(left);

    var area = null;
    if (mode === 'landscape') {
      // 面板和左栏是**兄弟**（各 weight 1），窄条也是兄弟（固定 38px）——
      // 和安卓一样。要是把面板和窄条包在一起，左栏就比面板宽了。
      if (mobilePanel === 'ring') {
        // 圆环：标题在外、被测量的画布区在内（这个坑踩过一次）
        area = el('div', 'ring-area');
      } else {
        area = el('div', 'panel m-phone-box');
        area.setAttribute('data-board', mobilePanel);
      }
      body.appendChild(area);
      body.appendChild(phoneIconStrip());
    }
    wrap.appendChild(body);
    root.appendChild(wrap);

    // ★ 先入树再渲染（圆环要量盒子尺寸），和别处一致
    renderMessages(msgs);
    if (area) {
      RENDER[mobilePanel](area);
    }
  }

  // ---------------------------------------------------------------
  // 主界面：顶部旗语栏 + 左侧圆环 + 右侧 6 屏
  // ---------------------------------------------------------------

  function formatMainSub(r) {
    r = r || {};
    var sessionPart = (r.session && r.status)
      ? (r.session + ' ' + r.status)
      : (r.session || r.status || '');
    var line = sessionPart
      + ' · 第 ' + (r.lap || 0) + '/' + (r.totalLaps || 0) + ' 圈';
    if (r.remaining) line += ' · 剩 ' + r.remaining;
    return line;
  }

  function refreshMainDesktop(root) {
    var r = (state && state.race) || {};
    var title = root.querySelector('.m-title');
    if (title) title.textContent = (r.meeting || 'F1 Director');
    var sub = root.querySelector('.m-sub');
    if (sub) sub.textContent = formatMainSub(r);
    var status = root.querySelector('.m-status');
    if (status) {
      var dot = status.querySelector('.dot');
      if (dot) dot.className = 'dot' + (connected ? ' ok' : ' bad');
      // text node / span after dot — update first plain status span if present
      var spans = status.querySelectorAll('span');
      for (var si = 0; si < spans.length; si++) {
        if (spans[si].classList.contains('dot')) continue;
        if (spans[si].classList.contains('badge')) continue;
        spans[si].textContent = connected
          ? ('已连接 · ' + ago(lastPush)) : (errNote || '未连接');
        break;
      }
      var ver = null;
      for (var bi = 0; bi < spans.length; bi++) {
        if (spans[bi].classList.contains('badge') && /^v/.test(spans[bi].textContent || '')) {
          ver = spans[bi];
          break;
        }
      }
      if (ver) ver.textContent = 'v' + ((state && state.version) || '?');
    }

    var flags = root.querySelector('.m-flags');
    if (flags) renderFlags(flags);

    var msgs = (state && state.messages) || [];
    var banner = root.querySelector('.m-banner');
    var flagsCol = root.querySelector('.m-flags-col');
    if (msgs.length) {
      var line = msgLine(msgs[0]);
      if (!banner && flagsCol && flagsCol.parentNode) {
        banner = el('div', 'm-banner');
        flagsCol.parentNode.insertBefore(banner, flagsCol.nextSibling);
      }
      if (banner) {
        clear(banner);
        banner.appendChild(el('span', 'banner-time', msgTime(msgs[0])));
        banner.appendChild(el('span', 'banner-text', line.zh));
        if (line.translated) banner.appendChild(el('span', 'banner-en', line.en));
      }
    } else if (banner && banner.parentNode) {
      banner.parentNode.removeChild(banner);
    }

    var msgBox = root.querySelector('.panel.m-msgs, .panel[data-board="messages"]');
    if (msgBox) renderMessages(msgBox);

    var panels = root.querySelectorAll('.m-body .panel[data-board]');
    for (var pi = 0; pi < panels.length; pi++) {
      var id = panels[pi].getAttribute('data-board');
      if (id && RENDER[id]) RENDER[id](panels[pi]);
    }

    var ringArea = root.querySelector('.ring-area');
    if (ringArea) renderRing(ringArea);
  }

  function renderMain(root) {
    // 手机：只显示和安卓同款的内容，**而且比例也照安卓**。
    // ★ 必须一开始就分叉：第一版我把手机版"追加"在桌面排布**后面**，
    //   于是手机上出现了两个旗语栏、上面还压着 80px 的头部（头部 + 旗语栏
    //   吃掉 390px 里的 43%）。用 CDP 量高度才看出来 —— 眼睛看截图只觉得"有点挤"。
    var phone = phoneMode();
    if (phone) {
      clear(root);
      root.removeAttribute('data-main-built');
      renderPhoneMain(root, phone);
      return;
    }

    // Desktop: refresh in place after first paint (avoids timing board twitch).
    if (root.getAttribute('data-main-built') === '1' && root.querySelector('.m-body')) {
      refreshMainDesktop(root);
      return;
    }

    clear(root);

    var head = el('div', 'm-head');
    var brand = el('div', 'm-brand');
    var r = (state && state.race) || {};
    brand.appendChild(el('div', 'm-title', (r.meeting || 'F1 Director')));
    brand.appendChild(el('div', 'm-sub', formatMainSub(r)));
    head.appendChild(brand);

    var right = el('div', 'm-status');
    var dot = el('span', 'dot' + (connected ? ' ok' : ' bad'));
    right.appendChild(dot);
    right.appendChild(el('span', null, connected
      ? ('已连接 · ' + ago(lastPush)) : (errNote || '未连接')));
    if (state && state.replay) {
      right.appendChild(el('span', 'badge', '回放 ' + (state.replayName || '')));
    }
    right.appendChild(el('span', 'badge', 'v' + ((state && state.version) || '?')));
    // 只要有小窗弹出去，头部就给一个"一次全关"的出口。
    // 没有这个按钮时用户只能一个个点「收回」，或者去关窗口 —— 他反馈过。
    var all = popAllButton();
    if (all) {
      right.appendChild(all);
    }
    head.appendChild(right);

    root.appendChild(head);

    // 旗语栏也要能弹出去，所以套一层：标题栏在外、横条在内。
    // （renderFlags 会 clear 自己的容器，标题不能和它共用同一个容器）
    var flagsCol = el('div', 'm-flags-col');
    flagsCol.appendChild(titleRow(TITLES.flags, 'flags'));
    var flags = el('div', 'm-flags');
    renderFlags(flags);
    flagsCol.appendChild(flags);
    root.appendChild(flagsCol);

    // 最新一条通报做成横幅 —— 这是"刚刚发生了什么"最该被一眼看到的地方。
    // 和安卓一样：有中文用中文，没有就用英文原文。
    var msgs = (state && state.messages) || [];
    if (msgs.length) {
      var line = msgLine(msgs[0]);
      var banner = el('div', 'm-banner');
      banner.appendChild(el('span', 'banner-time', msgTime(msgs[0])));
      banner.appendChild(el('span', 'banner-text', line.zh));
      if (line.translated) {
        banner.appendChild(el('span', 'banner-en', line.en));
      }
      root.appendChild(banner);
    }

    // 手机上只显示安卓同款的内容（竖屏只看通报、横屏两栏），不走下面那套
    // "圆环 + 右侧 6 块全铺"的桌面排布。分叉在函数开头（见上）。

    var body = el('div', 'm-body');
    var left = el('div', 'm-left');

    // 圆环也一样：标题在外、正方形画布区在内。
    // renderRing 量的是"画布区"的短边，所以标题不能放在被测量的那个盒子里，
    // 否则量到的短边会少了标题那一行，圆会画得偏大。
    var ringCol = el('div', 'm-ring');
    ringCol.appendChild(titleRow(TITLES.ring, 'ring'));
    var ringArea = el('div', 'ring-area');
    ringCol.appendChild(ringArea);   // 画布区先入树，最后才画（见本函数末尾）
    left.appendChild(ringCol);

    var msgBox = el('div', 'panel m-msgs');
    msgBox.setAttribute('data-board', 'messages');
    renderMessages(msgBox);
    left.appendChild(msgBox);
    body.appendChild(left);

    var grid = el('div', 'm-grid');
    var ids = ['track', 'tyres', 'timing', 'weather', 'fastest', 'session'];
    for (var i = 0; i < ids.length; i++) {
      var p = el('div', 'panel');
      p.setAttribute('data-board', ids[i]);
      RENDER[ids[i]](p);
      grid.appendChild(p);
    }
    body.appendChild(grid);
    root.appendChild(body);

    // ★ 圆环必须等挂进文档之后再画，而且必须在最后。
    //   它是按"画布区的短边"定边长的 —— 盒子还不在文档里时 clientWidth/Height
    //   都是 0，只能走 320 的回退值。那不只是圆不圆的问题：因为每次重绘都会
    //   重建整棵树，这个 0 会被反复量到，圆环就"永远只有 320px"、周围一大片空。
    renderRing(ringArea);
    root.setAttribute('data-main-built', '1');
  }

  function renderBoard(root) {
    clear(root);
    var m = /^\/board\/([a-z]+)/.exec(location.pathname);
    var id = m ? m[1] : (new URLSearchParams(location.search)).get('id');
    if (!id || !RENDER[id]) {
      root.appendChild(el('div', 'big', '未知看板: ' + id));
      return;
    }
    // Director panels show board name + status dot in the chrome dropdown.
    // Skip the whole inner status row when embedded via ?once=1 to save a line.
    if (!ONCE) {
      var head = el('div', 'b-head');
      head.appendChild(el('div', 'b-title', TITLES[id] || id));
      var dot = el('span', 'dot' + (connected ? ' ok' : ' bad'));
      head.appendChild(dot);
      head.appendChild(el('span', 'b-sub', connected ? ago(lastPush) : (errNote || '未连接')));
      // 在小窗里也能一键收回所有小窗（包括自己这个）—— 省得回到主界面去点。
      var all = popAllButton();
      if (all) {
        head.appendChild(all);
      }
      root.appendChild(head);
    }
    var box = el('div', 'b-box b-' + id);
    // ★ 先入树再渲染。
    //   反过来的话盒子还没有布局，clientWidth/Height 都是 0 ——
    //   圆环这类"按盒子算尺寸"的看板会永远按回退值画（320px），
    //   而且 ?once=1 快照模式下没有后续重绘来纠正。
    root.appendChild(box);
    RENDER[id](box);
  }

  // ---------------------------------------------------------------
  // 连接
  // ---------------------------------------------------------------

  function feedUpdatesKey(s) {
    if (!s || s.updates == null) return null;
    return s.updates;
  }

  /** updates 未变时：只改剩余时间、连接 ago()，不跑 RENDER（trackmap rAF 照跑）。 */
  function patchSessionRemaining(box) {
    if (!box) return;
    var r = (state && state.race) || {};
    var cells = box.querySelectorAll('.session .scell');
    for (var i = 0; i < cells.length; i++) {
      var lab = cells[i].querySelector('.slabel');
      if (lab && lab.textContent === '剩余') {
        var val = cells[i].querySelector('.svalue');
        if (val) val.textContent = r.remaining || '—';
        break;
      }
    }
  }

  function refreshPhoneStatusTick() {
    var phoneText = document.querySelector('.phone-status-text');
    if (phoneText && !phoneNotice) {
      phoneText.textContent = connected
        ? ('已连接 · ' + ago(lastPush))
        : (errNote || '未连接');
    }
  }

  function repaintTickOnly() {
    var board = document.getElementById('board');
    if (board) {
      var box0 = board.querySelector('.b-box');
      if (!box0) return;
      var m = /^\/board\/([a-z]+)/.exec(location.pathname);
      var id = m ? m[1] : null;
      var head = board.querySelector('.b-head .b-sub');
      if (head) {
        head.textContent = connected ? ago(lastPush) : (errNote || '未连接');
      }
      var dot = board.querySelector('.b-head .dot');
      if (dot) { dot.className = 'dot' + (connected ? ' ok' : ' bad'); }
      if (id === 'session') {
        patchSessionRemaining(board.querySelector('.b-box'));
      }
    }
    var main = document.getElementById('main');
    if (main) {
      if (main.getAttribute('data-main-built') === '1' && main.querySelector('.m-body')) {
        refreshMainDesktop(main);
      } else {
        refreshPhoneStatusTick();
      }
    }
  }

  function repaint(opts) {
    opts = opts || {};
    var layoutOnly = !!opts.layoutOnly;
    var main = document.getElementById('main');
    // Resize/layout passes skip the main grid rebuild (trackmap etc. still re-render below).
    if (main && !layoutOnly) { renderMain(main); }
    var board = document.getElementById('board');
    if (board) {
      // 看板不做全量重建：重建会闪、也会丢掉 canvas 的滚动手感。
      // — 但骨架必须先存在 — 第一次 repaint 时 #board 还是空的，
      //   这时候得走一次完整渲染，否则页面永远是白的。
      var box0 = board.querySelector('.b-box');
      if (!box0) { renderBoard(board); return; }
      var m = /^\/board\/([a-z]+)/.exec(location.pathname);
      var id = m ? m[1] : null;
      if (id && RENDER[id]) {
        var head = board.querySelector('.b-head .b-sub');
        if (head) {
          head.textContent = connected ? ago(lastPush) : (errNote || '未连接');
        }
        var dot = board.querySelector('.b-head .dot');
        if (dot) { dot.className = 'dot' + (connected ? ' ok' : ' bad'); }
        var box = board.querySelector('.b-box');
        if (box) {
          // Timing / sectors: resize only needs density re-fit, not DOM rebuild.
          if (layoutOnly && (id === 'timing' || id === 'sectors')) {
            var wrap = box.querySelector(id === 'sectors' ? '.sectors-wrap' : '.timing-wrap');
            if (wrap) {
              if (id === 'sectors') fitSectorsTable(wrap, 'exact');
              else fitTimingTable(wrap, 'exact');
              return;
            }
          }
          RENDER[id](box);
        }
      } else {
        renderBoard(board);
      }
    }
  }

  function applyStateTick(s) {
    if (!s) return;
    connected = true;
    errNote = '';
    state = s;
    lastPush = s.lastUpdateAt || Date.now();
    repaintTickOnly();
  }

  function onState(s) {
    var nextU = feedUpdatesKey(s);
    var sameFeed = (nextU != null && lastFeedUpdates != null && nextU === lastFeedUpdates);
    state = s;
    lastPush = s.lastUpdateAt || Date.now();
    if (sameFeed) {
      repaintTickOnly();
      return;
    }
    if (nextU != null) lastFeedUpdates = nextU;
    repaint();
  }

  function connect() {
    if (es) { es.close(); }
    es = new EventSource('/api/events');
    es.addEventListener('state', function (ev) {
      connected = true;
      errNote = '';
      try { onState(JSON.parse(ev.data)); } catch (e) { errNote = '解析失败'; }
    });
    es.addEventListener('open', function () { connected = true; errNote = ''; });
    es.addEventListener('error', function () {
      connected = false;
      errNote = '连接断了，正在重连……';
      repaint();
    });
  }

  // 每秒刷新"多久以前"（及服务器推来的剩余时间），即使没有 F1Feed 增量
  var tickIv = setInterval(function () {
    if (!connected || ONCE) { return; }
    repaintTickOnly();
  }, 1000);

  // 每 3 秒问一次"哪些看板弹出来了"：用户可能直接用窗口的 X 关掉，
  // 那样按钮上的"收回"要能自己变回"弹出"。
  var poppedIv = setInterval(function () {
    if (!ONCE) { refreshPopped(); }
  }, 3000);

  // 窗口被拉大/拉小时立刻重画。不靠等下一次推送 —— 拖拽过程中
  // 圆环会明显看到"被拉扁"，哪怕只有一秒也很难看。
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (resizeTimer) { clearTimeout(resizeTimer); }
    resizeTimer = setTimeout(function () { resizeTimer = null; repaint({ layoutOnly: true }); }, 120);
  });

  // 进出全屏也要重画：不仅是按钮上的字要换，圆环也得按新高度重新量一次。
  // （转屏会触发 resize，但全屏不一定 —— 两者都挂上。）
  var fsEvents = ['fullscreenchange', 'webkitfullscreenchange'];
  for (var fi = 0; fi < fsEvents.length; fi++) {
    document.addEventListener(fsEvents[fi], function () {
      if (resizeTimer) { clearTimeout(resizeTimer); }
      resizeTimer = setTimeout(function () { resizeTimer = null; repaint({ layoutOnly: true }); }, 120);
    });
  }

  // Director console (and other embeds) can push live state into ?once=1
  // boards without each iframe opening its own EventSource. Browsers only
  // allow ~6 HTTP/1.1 connections per host; 7 board iframes each with SSE
  // leave later panels stuck on a forever-pending /api/state → blank body.
  function pushState(s) {
    if (!s) { return; }
    connected = true;
    errNote = '';
    onState(s);
  }

  function relayout() {
    // Parent director resized our iframe; window.resize may not fire for CSS size changes.
    if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = null; }
    repaint();
  }

  window.addEventListener('message', function (ev) {
    try {
      var d = ev.data;
      if (!d || typeof d !== 'object') { return; }
      if (d.type === 'f1-set-board' && d.board) {
        setBoard(d.board);
        return;
      }
      if (d.type === 'f1-push-state' && d.state) {
        pushState(d.state);
        return;
      }
      if (d.type === 'f1-tick-state' && d.state) {
        applyStateTick(d.state);
        return;
      }
      if (d.type === 'f1-resize') {
        relayout();
        return;
      }
      if (d.type === 'f1-timing-cols-refresh') {
        refreshTimingColumnsFromStorage();
        return;
      }
      if (d.type === 'f1-timing-cols-set' && d.vis) {
        saveTimingColumns(d.vis);
        refreshTimingColumnsFromStorage();
        return;
      }
      if (d.type === 'f1-trackmap-rot') {
        if (d.deg != null && d.deg !== '') setTrackmapRotDeg(d.deg);
        else rotateTrackmapBy(d.delta);
        return;
      }
      if (d.type === 'f1-trackmap-ui-req') {
        notifyTrackmapParentUi();
        return;
      }
      if (d.type === 'f1-sectors-note-req') {
        notifySectorsParentNote(lastSectorsNoteShow);
        return;
      }
      if (d.type === 'f1-theme' && d.theme) {
        applyTheme(d.theme);
        try { localStorage.setItem(STORAGE_THEME, d.theme === 'day' ? 'day' : 'night'); } catch (e) {}
        try { repaint(); } catch (e) {}
      }
    } catch (e) { /* ignore */ }
  });

  // Theme toggles from the parent director may only flip data-theme (or arrive
  // via storage); keep canvas boards in sync without requiring a full reload.
  var themeMo = null;
  try {
    if (typeof MutationObserver !== 'undefined') {
      themeMo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          if (muts[i].attributeName === 'data-theme') {
            try { resetCarnoColourCache(); } catch (eMo) { /* ignore */ }
            scheduleThemeCanvasRedraw();
            break;
          }
        }
      });
      themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }
  } catch (e) { /* ignore */ }
  try {
    window.addEventListener('storage', function (ev) {
      if (!ev || ev.key !== STORAGE_THEME) return;
      if (ev.newValue === 'day' || ev.newValue === 'night') applyTheme(ev.newValue);
    });
  } catch (e) { /* ignore */ }

  // iframe CSS size changes often skip window.resize — observe the document box.
  var docRo = null;
  if (typeof ResizeObserver !== 'undefined') {
    try {
      docRo = new ResizeObserver(function () {
        if (resizeTimer) { clearTimeout(resizeTimer); }
        resizeTimer = setTimeout(function () { resizeTimer = null; repaint({ layoutOnly: true }); }, 80);
      });
      docRo.observe(document.documentElement);
    } catch (e) { /* ignore */ }
  }

  var disposed = false;

  function disconnectBoardFitObservers() {
    try {
      var boxes = document.querySelectorAll('.b-box');
      for (var bi = 0; bi < boxes.length; bi++) {
        var b = boxes[bi];
        if (b && b.__boardFitRo) {
          b.__boardFitRo.disconnect();
          b.__boardFitRo = null;
        }
      }
    } catch (e) { /* ignore */ }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    try {
      if (tickIv != null) { clearInterval(tickIv); tickIv = null; }
      if (poppedIv != null) { clearInterval(poppedIv); poppedIv = null; }
    } catch (e0) { /* ignore */ }
    try {
      if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = null; }
      if (themeRedrawTimer) { clearTimeout(themeRedrawTimer); themeRedrawTimer = null; }
    } catch (e1) { /* ignore */ }
    try { stopTrackmapPoll(); } catch (e2) { /* ignore */ }
    try { stopTrackmapMotion(); } catch (e3) { /* ignore */ }
    try {
      if (es) { es.close(); es = null; }
    } catch (e4) { /* ignore */ }
    try {
      if (themeMo) { themeMo.disconnect(); themeMo = null; }
    } catch (e5) { /* ignore */ }
    try {
      if (docRo) { docRo.disconnect(); docRo = null; }
    } catch (e6) { /* ignore */ }
    disconnectBoardFitObservers();
  }

  try {
    window.addEventListener('pagehide', function () { dispose(); });
  } catch (e) { /* ignore */ }

  function setBoard(id) {
    if (!id || !RENDER[id]) return false;
    try {
      var q = location.search || '';
      history.replaceState(null, '', '/board/' + id + q);
    } catch (e) { /* ignore */ }
    if (id !== 'trackmap') {
      try { stopTrackmapPoll(); } catch (e2) { /* ignore */ }
      try { stopTrackmapMotion(); } catch (e3) { /* ignore */ }
    }
    var board = document.getElementById('board');
    if (!board) return false;
    renderBoard(board);
    return true;
  }
  window.F1 = {
    connect: connect, RENDER: RENDER, TITLES: TITLES, argb: argb,
    renderMain: renderMain, renderBoard: renderBoard, setBoard: setBoard,
    state: function () { return state; },
    pushState: pushState,
    applyStateTick: applyStateTick,
    relayout: relayout,
    applyTheme: applyTheme,
    timingCols: TIMING_COLS,
    getTimingColumns: loadTimingColumns,
    setTimingColumns: function (vis) {
      saveTimingColumns(vis || loadTimingColumns());
      refreshTimingColumnsFromStorage();
    },
    refreshTimingColumns: refreshTimingColumnsFromStorage,
    rotateTrackmap: rotateTrackmapBy,
    setTrackmapRot: setTrackmapRotDeg,
    getTrackmapRot: function () { return wrapTrackmapRot(TRACKMAP.viewRotDeg); },
    getTrackmapStatus: trackmapStatusText,
    getSectorsNoteVisible: function () { return !!lastSectorsNoteShow; },
    dispose: dispose
  };

  document.addEventListener('DOMContentLoaded', function () {
    // ★ 先拉一次快照立刻画，再挂 SSE。
    //   只靠 SSE 的话首屏要等第一条事件才出内容 —— 局域网上是几十毫秒，
    //   但手机刚解锁、页面刚打开时那一下空白很显眼。
    //   （顺带让无头浏览器截图变得确定：load 事件之后页面就已有内容。）
    fetch('/api/state', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (s) { connected = true; onState(s); })
      .catch(function () {
        errNote = '首屏快照没拉到，等推送……';
        repaint();
      })
      .then(function () {
        refreshPopped();   // 首屏就问清楚"哪些看板已经弹出来了"
        if (!ONCE) { connect(); }
      });
  });
}());
