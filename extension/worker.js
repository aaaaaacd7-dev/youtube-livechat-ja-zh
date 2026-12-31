const clients = new Set(),
  cache = new Map(),
  pending = new Map(),
  queue = new Map();
let device = "",
  hits = 0,
  watchdog,
  custom = new Map();
function loadTerms(value) {
  custom = new Map(
    (value || "")
      .split(/\r?\n/)
      .filter((line) => line.includes("="))
      .map((line) => [
        line.slice(0, line.indexOf("=")).trim(),
        line.slice(line.indexOf("=") + 1).trim(),
      ])
      .filter(([k, v]) => k && v)
      .slice(0, 200),
  );
}
chrome.storage.local.get({ dictionary: "" }, (o) => loadTerms(o.dictionary));
let errors = 0,
  lastRestart = -Infinity;
function restart() {
  const now = Date.now();
  if (now - lastRestart < 30000) {
    fail();
    return;
  }
  lastRestart = now;
  const backlog = [...queue.values()];
  queue.clear();
  release();
  if (!clients.size) return;
  for (const j of backlog) {
    expire(j);
    if (j.wait.length) queue.set(j.key, j);
  }
  touch();
  launch();
}
// Every follower has its own deadline, even when requests share a key.
function expire(j) {
  const live = [],
    late = [];
  for (const entry of j.wait) {
    if (!clients.has(entry[0])) continue;
    (entry[2] != null && Date.now() - entry[2] > 2000 ? late : live).push(
      entry,
    );
  }
  if (late.length) {
    skipped += late.length;
    finish({ wait: late }, "");
  }
  j.wait = live;
}
let host = null,
  ready = false,
  seq = 0,
  idle,
  again,
  retryAt = 0,
  status = "等待日语弹幕",
  count = 0,
  skipped = 0,
  ms = 0;
const terms = new Map(
  Object.entries({
    草: "笑死",
    大草原: "笑疯了",
    草生える: "笑死我了",
    てぇてぇ: "太甜了",
    えらい: "真棒",
    偉い: "真棒",
    かわいい: "好可爱",
    可愛い: "好可爱",
    かわいすぎる: "太可爱了",
    初見です: "第一次来看直播",
    配信ありがとう: "谢谢开播",
    配信助かる: "有直播看太好了",
    これは神回だな: "这期真是神回啊",
    神回: "神回",
    おつぺこ: "辛苦啦，佩可拉",
    こんぺこ: "你好呀，佩可拉",
    こんぬい: "你好呀，芙蕾雅",
    あけおめ: "新年快乐",
    あけましておめでとうございます: "新年快乐",
    今年もよろしくお願いします: "今年也请多关照",
    お疲れ様でした: "辛苦啦",
    おしい: "差一点！",
    惜しい: "好可惜！",
    ぶれすゆー: "保重呀",
    おつかれ: "辛苦了",
    ナイス: "漂亮",
    助かる: "太好了",
    仕事納めやねぇ: "今年的工作收尾了啊",
    働いててえらい: "还在工作，真厉害",
  }),
);
function report(s) {
  status = s;
}
function release() {
  clearTimeout(idle);
  clearTimeout(again);
  clearTimeout(watchdog);
  device = "";
  const p = host;
  host = null;
  ready = false;
  if (p) p.disconnect();
  errors = 0;
  for (const j of [...pending.values(), ...queue.values()]) finish(j, "");
  pending.clear();
  queue.clear();
  report("已休眠 · 有新消息时自动启动");
}
function touch() {
  clearTimeout(idle);
  idle = setTimeout(release, 60000);
}
function fail() {
  release();
  retryAt = Date.now() + 10000;
  report("引擎未连接 · 请检查本地组件，10 秒后重试");
}
function launch() {
  if (host || Date.now() < retryAt) return;
  report("正在加载本地模型…");
  try {
    const p = (host = chrome.runtime.connectNative("cn.livechat.jpzh"));
    watchdog = setTimeout(() => {
      if (host === p && !ready) fail();
    }, 65000);
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (host === p) fail();
    });
    p.onMessage.addListener((a) => {
      if (host !== p) return;
      if (a.fatal) {
        fail();
        return;
      }
      if (a.ready) {
        clearTimeout(watchdog);
        device = a.device || "";
        ready = true;
        for (const j of queue.values())
          for (const e of j.wait) e[2] ??= Date.now();
        report("本地模型已就绪");
        pump();
        return;
      }
      const j = pending.get(a.id);
      if (!j) return;
      pending.delete(a.id);
      clearTimeout(j.timeout);
      ms = Date.now() - j.start;
      if (a.result) {
        errors = 0;
        report("本地翻译中");
        finish(j, a.result.slice(0, 360));
      } else {
        finish(j, "");
        report("本条翻译失败 · 保留原文");
        if (++errors >= 4) {
          restart();
          return;
        }
      }
      pump();
    });
  } catch {
    fail();
  }
}
function finish(j, result) {
  clearTimeout(j.timeout);
  if (result) {
    cache.set(j.key, result);
    if (cache.size > 2000) cache.delete(cache.keys().next().value);
  }
  for (const [p, id] of j.wait) {
    if (clients.has(p)) {
      try {
        p.postMessage({ id, result });
      } catch {}
    }
  }
}
function pump() {
  while (ready && pending.size < 4 && queue.size) {
    const j = queue.values().next().value;
    queue.delete(j.key);
    expire(j);
    if (!j.wait.length) continue;
    j.start = Date.now();
    j.timeout = setTimeout(() => {
      if (pending.get(j.id) === j) restart();
    }, 16000);
    pending.set(j.id, j);
    try {
      host.postMessage({
        id: j.id,
        text: j.key
          .replace(/ぺこちゃん|ぺこーら/g, "佩可拉")
          .replace(/マリン船長/g, "玛琳船长")
          .replace(/ノエル団長/g, "诺艾尔团长"),
      });
    } catch {
      fail();
      return;
    }
  }
}
function request(p, { text, id }) {
  if (typeof text !== "string" || text.length > 240 || !text.trim()) return;
  const key = text.trim().replace(/\s+/g, " "),
    simple = key.replace(/[！!。～〜~]+$/u, "");
  const fast =
    custom.get(key) ||
    custom.get(simple) ||
    cache.get(key) ||
    terms.get(simple) ||
    (/^[wｗ草]+$/i.test(key) ? "哈哈哈" : "");
  if (fast) {
    if (!host && Date.now() >= retryAt) report("词库或缓存命中");
    p.postMessage({ id, result: fast, hit: true });
    return;
  }
  // Unmarked Han-only messages are ambiguous. Prefer keeping Chinese intact.
  if (
    !/[ぁ-ゟ゠-ヿｦ-ﾟ]/u.test(key) &&
    !/[沢駅図気帰読発楽観戦続伝広売対応実録変桜雑歓訳弾団]/u.test(key)
  ) {
    p.postMessage({ id, result: "" });
    return;
  }
  if (Date.now() < retryAt) {
    p.postMessage({ id, result: "" });
    return;
  }
  touch();
  launch();
  if (!host) {
    p.postMessage({ id, result: "" });
    return;
  }
  const prev =
    queue.get(key) || [...pending.values()].find((j) => j.key === key);
  if (prev) {
    if (prev.wait.length >= 240) {
      prev.wait.shift();
      skipped++;
    }
    prev.wait.push([p, id, ready ? Date.now() : null]);
    return;
  }
  if (queue.size >= 60) {
    const old = queue.values().next().value;
    queue.delete(old.key);
    skipped += old.wait.length;
    finish(old, "");
  }
  queue.set(key, {
    id: ++seq,
    key,
    wait: [[p, id, ready ? Date.now() : null]],
  });
  pump();
}
chrome.runtime.onConnect.addListener((p) => {
  if (
    p.name !== "chat" ||
    !/^https:\/\/www\.youtube\.com\/live_chat(?:_replay)?(?:[/?#]|$)/.test(
      p.sender.url,
    )
  )
    return;
  clearTimeout(again);
  clients.add(p);
  p.onMessage.addListener((a) => {
    if (a.rendered) {
      count++;
      if (a.hit) hits++;
      return;
    }
    if (a.dropped) {
      skipped += a.dropped;
      return;
    }
    request(p, a);
  });
  p.onDisconnect.addListener(() => {
    clients.delete(p);
    for (const j of [...pending.values(), ...queue.values()])
      j.wait = j.wait.filter(([client]) => client !== p);
    if (!clients.size) {
      clearTimeout(again);
      again = setTimeout(release, 2500);
    }
  });
});
chrome.storage.onChanged.addListener((c) => {
  if (c.dictionary) loadTerms(c.dictionary.newValue);
  if (c.enabled) {
    retryAt = 0;
    lastRestart = -Infinity;
  }
  if (c.enabled && !c.enabled.newValue) {
    release();
    cache.clear();
    count = skipped = hits = ms = 0;
  }
});
chrome.runtime.onMessage.addListener((a, s, reply) => {
  if (a === "status")
    reply({
      status,
      device,
      hits,
      frames: clients.size,
      count,
      skipped,
      ms,
      waiting: queue.size + pending.size,
    });
});
