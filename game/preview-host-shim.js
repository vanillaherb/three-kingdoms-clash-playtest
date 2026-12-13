/* Standalone web-playtest host & ad simulator for static HTTPS preview (never included in game builds). */
(function (root) {
  'use strict';
  if (root.__adSimulator) return;

  var browserDocument = document;
  var createElement = browserDocument.createElement.bind(browserDocument);
  var querySelector = browserDocument.querySelector.bind(browserDocument);
  var browserBody = root.Document && Object.getOwnPropertyDescriptor(root.Document.prototype, 'body');

  var PLACEMENT_LABELS = {
    'ad7714649462065170452': 'In-Battle Potion / Revive Ad (局内道具/复活激励)',
    'ad7714645761077594133': 'Rewarded Ad 2 (抽卡/装备激励)',
    'ad7714644655698921492': 'Gold / Gift Reward (金币/礼包激励)'
  };

  var active = null, serial = 0, records = [], host, box, badge, observer = null;
  var MODES = { video60: 60000, video130: 130000, start16: 16000, background: 3000 };
  var modes = {};
  var hideListeners = [], showListeners = [];
  var MANUAL_PREVIEW_MS = 1000;

  function setModes(value) {
    var next = {};
    String(value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (name) {
      if (name === 'normal') return;
      if (!Object.prototype.hasOwnProperty.call(MODES, name)) throw Error('unknown simulation mode: ' + name);
      next[name] = true;
    });
    if (next.video60 && next.video130) throw Error('choose video60 or video130, not both');
    modes = next;
    return Object.keys(modes);
  }
  try {
    var query = /[?&]adsim=([^&#]*)/.exec(root.location.search || '');
    if (query) setModes(decodeURIComponent(query[1]));
  } catch (_) { modes = {}; }

  function videoMs() {
    return modes.video130 ? MODES.video130 : modes.video60 ? MODES.video60 : 0;
  }

  function resolveCc() {
    return root.cc || (root.__H && typeof root.__H.cc === 'function' && root.__H.cc()) || (root.__H && root.__H.G && root.__H.G.cc) || null;
  }

  function getBody() {
    try {
      return (browserBody && browserBody.get ? browserBody.get.call(browserDocument) : browserDocument.body) || browserDocument.documentElement;
    } catch (_) {
      return browserDocument.body || browserDocument.documentElement;
    }
  }

  function stopCanvasEvents(el) {
    ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click'].forEach(function (ev) {
      if (el && el.addEventListener) {
        el.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: false });
      }
    });
  }

  function lifecycle(kind, record) {
    if (record) record[kind === 'hide' ? 'hiddenAt' : 'shownAt'] = Date.now();
    (kind === 'hide' ? hideListeners : showListeners).slice().forEach(function (fn) {
      try { fn({}); } catch (e) { if (record) record.lifecycleError = String(e); }
    });
    try {
      var ccRef = resolveCc();
      if (ccRef && ccRef.game && ccRef.game.emit) {
        ccRef.game.emit(kind === 'hide' ? ccRef.game.EVENT_HIDE : ccRef.game.EVENT_SHOW);
      }
    } catch (e) {
      if (record) record.lifecycleError = String(e);
    }
  }

  function snapshot() {
    try {
      if (observer) return JSON.parse(JSON.stringify(observer()));
      var state = {};
      for (var i = 0; i < root.localStorage.length; i++) {
        var key = root.localStorage.key(i);
        state[key] = root.localStorage.getItem(key);
      }
      return state;
    } catch (e) {
      return { readError: String(e) };
    }
  }

  function changes(before, after) {
    var out = {};
    Object.keys(Object.assign({}, before, after)).forEach(function (key) {
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
        out[key] = { before: before[key], after: after[key] };
      }
    });
    return out;
  }

  function ui() {
    var body = getBody();
    if (host || !body) return;
    host = createElement('div');
    host.id = '__ad-simulator';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
    var shadow = null;
    try { if (typeof host.attachShadow === 'function') shadow = host.attachShadow({ mode: 'open' }); } catch (_) { shadow = null; }
    var scope = shadow ? '' : '#__ad-simulator ';
    var css =
      '*{box-sizing:border-box}' +
      'button{font:14px -apple-system,BlinkMacSystemFont,sans-serif;padding:10px 12px;border:1px solid #70839a;border-radius:8px;background:#fff;color:#132132;cursor:pointer}' +
      'button:disabled{opacity:.55;cursor:not-allowed}' +
      '#badge{position:absolute;top:4px;left:4px;padding:4px 9px;font:600 11px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff4c7;color:#292513;border:1px solid #b59745;border-radius:6px;pointer-events:auto;box-shadow:0 2px 6px rgba(0,0,0,.18)}' +
      '#box{display:none;position:absolute;inset:0;background:#142235f0;color:#fff;pointer-events:auto;overflow:auto;padding:34px 18px 24px;font:14px/1.5 -apple-system,BlinkMacSystemFont,sans-serif}' +
      'h2{font-size:20px;margin:0 0 10px}' +
      '#actions{display:grid;gap:10px;margin-top:14px}' +
      '#mode-row{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px}' +
      '#mode-row button{padding:6px 10px;font-size:12px}' +
      '#footer-row{display:flex;gap:8px;margin-top:12px}' +
      '#footer-row button{flex:1}' +
      'pre{font:11px/1.45 monospace;background:rgba(0,0,0,.28);padding:10px;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:42vh;overflow:auto}';
    if (scope) {
      css = css.replace(/(^|\})([^{}]+)\{/g, function (m, end, sel) {
        return end + sel.split(',').map(function (s) { return scope + s.trim(); }).join(',') + '{';
      });
    }
    var view = shadow || host;
    view.innerHTML = '<style>' + css + '</style><button id="badge">广告模拟 · 查看记录</button><section id="box"></section>';
    var pick = function (id) { return view.getElementById ? view.getElementById(id) : view.querySelector('#' + id); };
    badge = pick('badge');
    box = pick('box');
    stopCanvasEvents(badge);
    stopCanvasEvents(box);
    badge.onclick = function () { if (!active) history(); };
    body.appendChild(host);
  }

  function button(text, action) {
    var b = createElement('button');
    b.textContent = text;
    b.onclick = action;
    return b;
  }

  function history() {
    ui();
    box.replaceChildren();
    box.style.display = 'block';
    var title = createElement('h2');
    title.textContent = '广告模拟控制台 · 记录（共 ' + records.length + ' 次）';
    box.appendChild(title);

    var label = createElement('input');
    label.placeholder = '可选：标注当前测试入口（如：关卡提示 / 跳过本关）';
    label.value = root.__adSimulator.entry;
    label.style.cssText = 'width:100%;padding:9px 10px;margin-bottom:10px;border-radius:8px;border:1px solid #70839a;font-size:13px';
    label.oninput = function () { root.__adSimulator.label(label.value); };
    box.appendChild(label);

    var picker = createElement('div');
    picker.textContent = '下一次激励广告的模拟模式（当前：' + (Object.keys(modes).join(', ') || '普通 1 秒') + '）：';
    box.appendChild(picker);

    var modeRow = createElement('div');
    modeRow.id = 'mode-row';
    [
      ['普通', ''],
      ['视频 60 秒', 'video60'],
      ['视频 130 秒', 'video130'],
      ['16 秒后才开始播放', 'start16'],
      ['播放中切后台再回来', 'background']
    ].forEach(function (m) {
      var btn = button(m[0], function () {
        if (!m[1]) {
          setModes('');
        } else if (modes[m[1]]) {
          setModes(Object.keys(modes).filter(function (k) { return k !== m[1]; }).join(','));
        } else {
          var nextList = Object.keys(modes).filter(function (k) {
            return !(m[1].indexOf('video') === 0 && k.indexOf('video') === 0);
          }).concat(m[1]);
          setModes(nextList.join(','));
        }
        history();
      });
      if ((m[1] && modes[m[1]]) || (!m[1] && !Object.keys(modes).length)) {
        btn.style.background = '#ffbe2e';
        btn.style.fontWeight = '700';
      }
      modeRow.appendChild(btn);
    });
    box.appendChild(modeRow);

    var pre = createElement('pre');
    pre.textContent = records.length ? JSON.stringify(records, null, 2) : '暂无激励广告触发记录。\n进入游戏点击 Hint / Skip 等广告入口即可弹出模拟界面。';
    box.appendChild(pre);

    var footer = createElement('div');
    footer.id = 'footer-row';
    footer.appendChild(button('返回游戏', function () { box.style.display = 'none'; }));
    footer.appendChild(button('下载本次记录', function () {
      var url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' }));
      var a = createElement('a');
      a.href = url;
      a.download = 'ad-simulation.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }));
    box.appendChild(footer);
  }

  function present(attempt) {
    ui();
    box.replaceChildren();
    box.style.display = 'block';
    var h = createElement('h2');
    h.textContent = '模拟激励广告';
    box.appendChild(h);
    var p = createElement('p');
    p.textContent = '入口：' + attempt.entry + '\n广告位：' + (attempt.adUnitId || '未指定') + '\n选择结果后，由游戏原有流程处理奖励。';
    p.style.whiteSpace = 'pre-wrap';
    box.appendChild(p);
    var actions = createElement('div');
    actions.id = 'actions';
    box.appendChild(actions);

    var length = videoMs();
    attempt.record.playbackStartedAt = Date.now();
    var complete = button('', function () {
      if (!complete.disabled) finish(attempt, 'completed');
    });
    complete.disabled = true;
    complete.style.background = '#ffbe2e';
    complete.style.fontWeight = '700';
    actions.appendChild(complete);

    if (length) {
      complete.textContent = '视频 ' + (length / 1000) + ' 秒 · 播完后自动关闭（isEnded=true）';
      attempt.timer = setTimeout(function () { finish(attempt, 'completed'); }, length);
    } else {
      var unlockAt = Date.now() + MANUAL_PREVIEW_MS;
      function updateButton() {
        var left = Math.max(0, unlockAt - Date.now());
        complete.disabled = left > 0;
        complete.textContent = left ? '模拟看完 · ' + Math.ceil(left / 1000) + ' 秒后可点' : '模拟看完（应发一次奖励）';
        if (left) attempt.timer = setTimeout(updateButton, Math.min(250, left));
      }
      updateButton();
    }

    if (modes.background) {
      attempt.hideTimer = setTimeout(function () {
        if (active !== attempt) return;
        lifecycle('hide', attempt.record);
        attempt.showTimer = setTimeout(function () {
          if (active === attempt) lifecycle('show', attempt.record);
        }, MODES.background);
      }, 2000);
    }

    actions.appendChild(button('中途关闭（不应发奖）', function () { finish(attempt, 'cancelled'); }));
    actions.appendChild(button('模拟加载／播放失败（不应发奖）', function () { finish(attempt, 'failed'); }));
    actions.appendChild(button('模拟暂无广告（不应发奖）', function () { finish(attempt, 'no-fill'); }));
    actions.appendChild(button('一直等待（观察游戏自己的超时）', function () {
      clearTimeout(attempt.timer);
      complete.disabled = true;
      attempt.record.waiting = true;
      box.style.display = 'none';
      badge.textContent = '广告模拟 · 等待中，点此终止';
      badge.onclick = function () { if (active === attempt) finish(attempt, 'cancelled'); };
    }));
  }

  function finish(attempt, outcome) {
    if (active !== attempt || attempt.record.outcome) return false;
    if (outcome === 'completed' && (attempt.record.waiting || attempt.record.playbackStartedAt === undefined)) return false;
    clearTimeout(attempt.timer);
    clearTimeout(attempt.hideTimer);
    clearTimeout(attempt.showTimer);
    active = null;
    attempt.record.outcome = outcome;
    attempt.record.finishedAt = Date.now();
    if (attempt.record.hiddenAt !== undefined && attempt.record.shownAt === undefined) {
      lifecycle('show', attempt.record);
    }
    box.style.display = 'none';
    badge.textContent = '广告模拟 · ' + outcome + ' · 查看记录';
    badge.onclick = function () { if (!active) history(); };

    var handlers = (outcome === 'completed' || outcome === 'cancelled') ? attempt.close.slice() : attempt.error.slice();
    var payload = (outcome === 'completed' || outcome === 'cancelled')
      ? { isEnded: outcome === 'completed' }
      : { errorCode: 'SIM_' + outcome.toUpperCase(), errMsg: 'Preview ad simulation: ' + outcome };
    handlers.forEach(function (fn) { try { fn(payload); } catch (e) { attempt.record.callbackError = String(e); } });
    if (outcome === 'failed' || outcome === 'no-fill') {
      attempt.close.slice().forEach(function (fn) { try { fn({ isEnded: false }); } catch (e) { attempt.record.callbackError = String(e); } });
    }
    setTimeout(function () {
      attempt.record.after = snapshot();
      attempt.record.changes = changes(attempt.record.before, attempt.record.after);
      attempt.record.rewardVerdict = 'manual-check-required';
    }, 350);
    return true;
  }

  function create(opts) {
    var close = [], error = [], load = [], used = false, destroyed = false;
    function on(list, fn) { if (typeof fn === 'function' && list.indexOf(fn) < 0) list.push(fn); }
    function off(list, fn) {
      if (!fn) list.splice(0);
      else { var i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); }
    }
    function unsubscribe(list, fn) {
      var before = list.length;
      off(list, fn);
      if (before && !close.length && !error.length && active && active.close === close) finish(active, 'detached');
    }
    return {
      onClose: function (fn) { on(close, fn); },
      offClose: function (fn) { unsubscribe(close, fn); },
      onError: function (fn) { on(error, fn); },
      offError: function (fn) { unsubscribe(error, fn); },
      onLoad: function (fn) { on(load, fn); },
      offLoad: function (fn) { off(load, fn); },
      load: function () {
        return Promise.resolve().then(function () {
          load.slice().forEach(function (fn) { try { fn(); } catch (_) {} });
        });
      },
      show: function () {
        if (destroyed || used || active) {
          return Promise.reject({ errorCode: 'SIM_BUSY_OR_USED', errMsg: 'Simulation instance unavailable' });
        }
        used = true;
        var unitId = (opts && opts.adUnitId) || '';
        var autoEntry = PLACEMENT_LABELS[unitId] || '未标注入口，请按实际按钮核对';
        var record = {
          simulation: true,
          id: ++serial,
          entry: root.__adSimulator.entry || autoEntry,
          adUnitId: unitId,
          modes: Object.keys(modes),
          startedAt: Date.now(),
          before: snapshot()
        };
        records.push(record);
        var attempt = { record: record, entry: record.entry, adUnitId: unitId, close: close, error: error };
        active = attempt;
        if (!modes.start16) {
          present(attempt);
          return Promise.resolve();
        }
        ui();
        badge.textContent = '广告模拟 · 16 秒后才开始播放…';
        return new Promise(function (resolve) {
          attempt.startTimer = setTimeout(function () {
            if (active === attempt) present(attempt);
            else record.lateStartAfterFinish = true;
            resolve();
          }, MODES.start16);
        });
      },
      destroy: function () {
        if (active && active.close === close) finish(active, 'cancelled');
        destroyed = true;
        close.splice(0);
        error.splice(0);
        load.splice(0);
      }
    };
  }

  root.__adSimulator = {
    version: 1,
    entry: '',
    records: records,
    createRewardedVideoAd: create,
    observe: function (fn) { if (typeof fn !== 'function') throw Error('state reader required'); observer = fn; },
    label: function (name) { root.__adSimulator.entry = String(name); },
    mode: function (value) { return setModes(value); },
    modes: function () { return Object.keys(modes); },
    finish: function (outcome) {
      if (['completed', 'cancelled', 'failed', 'no-fill'].indexOf(outcome) < 0) throw Error('unknown simulation outcome');
      return active ? finish(active, outcome) : false;
    }
  };

  /* Interactive TikTok Growth Mission (Profile Revisit & Desktop Shortcut) Simulator */
  var sidebarEligible = false, shortcutAdded = false, shortcutEligible = false;
  var coldLaunchOpts = { scene: '011004', query: {} };
  var currentEnterOpts = { scene: '011004', query: {} };
  var activeMissionSheet = null, activeNavGuardTimer = null, toastTimer = null, toastEl = null;

  function clearNavGuardTimer() {
    if (activeNavGuardTimer) { clearTimeout(activeNavGuardTimer); activeNavGuardTimer = null; }
  }
  function missionCb(o, ok, payload) {
    if (!o) return;
    setTimeout(function () {
      try {
        if (ok) { if (typeof o.success === 'function') o.success(payload || {}); }
        else { if (typeof o.fail === 'function') o.fail(payload || {}); }
      } finally {
        if (typeof o.complete === 'function') o.complete(payload || {});
      }
    }, 0);
  }
  function emitMissionLifecycle(kind, payload) {
    (kind === 'hide' ? hideListeners : showListeners).slice().forEach(function (fn) { try { fn(payload || {}); } catch (_) {} });
    try {
      var ccRef = resolveCc();
      if (ccRef && ccRef.game && ccRef.game.emit) {
        ccRef.game.emit(kind === 'hide' ? ccRef.game.EVENT_HIDE : ccRef.game.EVENT_SHOW);
      }
    } catch (_) {}
  }
  function removeMissionSheet() {
    clearNavGuardTimer();
    if (activeMissionSheet) {
      try {
        if (activeMissionSheet.parentNode) activeMissionSheet.parentNode.removeChild(activeMissionSheet);
      } catch (_) {}
      activeMissionSheet = null;
    }
  }
  function presentMissionSheet(kind, o) {
    var mount = getBody();
    if (!mount) { missionCb(o, true, {}); return; }
    removeMissionSheet();
    var wrap = createElement('div');
    wrap.id = '__ttMissionSim';
    activeMissionSheet = wrap;
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483645;background:rgba(12,15,24,.88);color:#fff;display:flex;flex-direction:column;justify-content:center;gap:12px;padding:22px;font:14px/1.45 -apple-system,BlinkMacSystemFont,sans-serif;pointer-events:auto';
    stopCanvasEvents(wrap);
    var isSidebar = (kind === 'sidebar');
    var settled = false;
    function settleNav(ok, payload) {
      if (settled) return;
      settled = true;
      clearNavGuardTimer();
      missionCb(o, ok, payload);
    }
    var title = createElement('div');
    title.style.cssText = 'font-size:17px;font-weight:700';
    title.textContent = isSidebar ? 'TikTok 真机侧边栏 / 个人主页回访模拟' : 'TikTok 真机添加桌面快捷方式模拟';
    var desc = createElement('div');
    desc.style.cssText = 'font-size:12px;opacity:.85';
    desc.textContent = isSidebar
      ? '游戏刚调用了 TikTok 个人主页回访接口（startEntranceMission）。请选择模拟真机动作：'
      : '游戏刚调用了 TikTok 添加桌面快捷方式接口（addShortcut）。请选择模拟真机动作：';
    wrap.appendChild(title);
    wrap.appendChild(desc);

    function makeBtn(label, bg, color, fn) {
      var b = createElement('button');
      b.textContent = label;
      b.style.cssText = 'padding:11px 14px;border-radius:10px;border:0;font:600 14px -apple-system,sans-serif;cursor:pointer;background:' + bg + ';color:' + color;
      b.onclick = function () { removeMissionSheet(); fn(); };
      return b;
    }

    if (isSidebar) {
      settleNav(true, {});
      emitMissionLifecycle('hide', {});
      wrap.appendChild(makeBtn('模拟从 TikTok 侧栏/主页重进游戏（应激活领奖）', '#fe2c55', '#fff', function () {
        setTimeout(function () {
          sidebarEligible = true;
          currentEnterOpts = { scene: 'center', query: {} };
          emitMissionLifecycle('show', currentEnterOpts);
        }, 120);
      }));
      wrap.appendChild(makeBtn('模拟未进侧栏普通切回前台（不应发奖）', '#2f3545', '#e6e9f0', function () {
        setTimeout(function () {
          currentEnterOpts = { scene: '011004', query: {} };
          emitMissionLifecycle('show', currentEnterOpts);
        }, 120);
      }));
    } else {
      activeNavGuardTimer = setTimeout(function () { settleNav(true, {}); }, 8500);
      wrap.appendChild(makeBtn('模拟成功添加桌面图标（应激活领奖）', '#25f4ee', '#0b1622', function () {
        shortcutAdded = true;
        shortcutEligible = true;
        settleNav(true, {});
        emitMissionLifecycle('hide', {});
        setTimeout(function () {
          currentEnterOpts = { scene: 'desktop_shortcut', query: {} };
          emitMissionLifecycle('show', currentEnterOpts);
        }, 150);
      }));
      wrap.appendChild(makeBtn('模拟用户取消添加（不应发奖）', '#2f3545', '#e6e9f0', function () {
        settleNav(false, { errMsg: 'addShortcut:fail cancel' });
      }));
    }
    mount.appendChild(wrap);
  }

  /* Shared TikTok SDK object aliased on BOTH TTMinis.game and window.tt */
  var sharedSdk = (root.TTMinis && root.TTMinis.game) || root.tt || {};
  root.TTMinis = root.TTMinis || {};
  root.TTMinis.game = sharedSdk;
  root.tt = sharedSdk;

  sharedSdk.getSystemInfoSync = function () {
    var w = root.innerWidth || 390;
    var h = root.innerHeight || 844;
    var ua = (navigator && navigator.userAgent) || '';
    var isIOS = /iPhone|iPad|iPod/i.test(ua);
    return {
      platform: isIOS ? 'ios' : 'android',
      system: isIOS ? 'iOS 17.0' : 'Android 14',
      windowWidth: w,
      windowHeight: h,
      screenWidth: w,
      screenHeight: h,
      pixelRatio: Math.max(2, root.devicePixelRatio || 2),
      deviceOrientation: w > h ? 'landscape' : 'portrait',
      statusBarHeight: w > h ? 0 : 47,
      safeArea: w > h
        ? { left: 47, right: w - 47, top: 0, bottom: h - 21, width: w - 94, height: h - 21 }
        : { left: 0, right: w, top: 47, bottom: h - 34, width: w, height: h - 81 }
    };
  };
  sharedSdk.getSystemInfo = function (o) { missionCb(o, true, sharedSdk.getSystemInfoSync()); };
  sharedSdk.getWindowInfo = function () { return sharedSdk.getSystemInfoSync(); };
  sharedSdk.getMenuButtonBoundingClientRect = function () {
    var w = root.innerWidth || 390;
    var h = root.innerHeight || 844;
    return w > h
      ? { left: w - 99, right: w - 12, top: 12, bottom: 44, width: 87, height: 32 }
      : { left: w - 97, right: w - 10, top: 51, bottom: 83, width: 87, height: 32 };
  };
  sharedSdk.getStorageSync = function (k) {
    try {
      var v = root.localStorage.getItem(k);
      return v === null ? '' : v;
    } catch (_) { return ''; }
  };
  sharedSdk.setStorageSync = function (k, v) {
    try {
      root.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    } catch (_) {}
  };
  sharedSdk.removeStorageSync = function (k) {
    try { root.localStorage.removeItem(k); } catch (_) {}
  };
  sharedSdk.showToast = function (o) {
    o = o || {};
    var body = getBody();
    if (body) {
      if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
      clearTimeout(toastTimer);
      toastEl = createElement('div');
      toastEl.style.cssText = 'position:fixed;left:50%;top:46%;transform:translate(-50%,-50%);z-index:2147483640;background:rgba(22,24,35,.88);color:#fff;padding:10px 18px;border-radius:8px;font:14px/1.4 -apple-system,sans-serif;max-width:78%;text-align:center;pointer-events:none;box-shadow:0 4px 16px rgba(0,0,0,.35);word-break:break-word';
      toastEl.textContent = String(o.title || '');
      body.appendChild(toastEl);
      toastTimer = setTimeout(function () {
        if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
        toastEl = null;
      }, Math.max(500, +(o.duration || 1500)));
    }
    missionCb(o, true, {});
  };
  sharedSdk.hideToast = function (o) {
    clearTimeout(toastTimer);
    if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
    toastEl = null;
    missionCb(o, true, {});
  };
  sharedSdk.onHide = function (fn) { if (typeof fn === 'function' && hideListeners.indexOf(fn) < 0) hideListeners.push(fn); };
  sharedSdk.offHide = function (fn) {
    if (!fn) hideListeners.length = 0;
    else { var i = hideListeners.indexOf(fn); if (i >= 0) hideListeners.splice(i, 1); }
  };
  sharedSdk.onShow = function (fn) { if (typeof fn === 'function' && showListeners.indexOf(fn) < 0) showListeners.push(fn); };
  sharedSdk.offShow = function (fn) {
    if (!fn) showListeners.length = 0;
    else { var i = showListeners.indexOf(fn); if (i >= 0) showListeners.splice(i, 1); }
  };
  sharedSdk.getEnterOptionsSync = function () {
    return Object.assign({}, currentEnterOpts, { query: Object.assign({}, currentEnterOpts.query || {}) });
  };
  sharedSdk.getLaunchOptionsSync = function () {
    return Object.assign({}, coldLaunchOpts, { query: Object.assign({}, coldLaunchOpts.query || {}) });
  };
  sharedSdk.checkScene = function (o) { missionCb(o, true, { isExist: true }); };
  sharedSdk.navigateToScene = function (o) {
    missionCb(o, false, { errMsg: 'navigateToScene:fail unsupported in overseas TikTok' });
  };
  sharedSdk.startEntranceMission = function (o) { presentMissionSheet('sidebar', o); };
  sharedSdk.getEntranceMissionReward = function (o) { missionCb(o, true, { canReceiveReward: sidebarEligible }); };
  sharedSdk.addShortcut = function (o) { presentMissionSheet('shortcut', o); };
  sharedSdk.checkShortcut = function (o) { missionCb(o, true, { status: { exist: shortcutAdded, needUpdate: false } }); };
  sharedSdk.getShortcutMissionReward = function (o) { missionCb(o, true, { canReceiveReward: shortcutEligible }); };
  sharedSdk.createRewardedVideoAd = create;
  sharedSdk.canIUse = function (name) {
    var head = String(name || '').split('.')[0];
    return name === 'createRewardedVideoAd' || typeof sharedSdk[head] === 'function';
  };

  function initialUI() { if (!querySelector('iframe')) ui(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialUI);
  else initialUI();
})(window);
