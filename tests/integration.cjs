const { JSDOM } = require("jsdom"),
  fs = require("fs"),
  cp = require("child_process"),
  vm = require("vm"),
  assert = require("assert");
const read = (f) => fs.readFileSync("extension/" + f, "utf8");
const event = () => {
  let a = [];
  return {
    addListener: (f) => a.push(f),
    fire: (...args) => a.forEach((f) => f(...args)),
  };
};
const changes = event(),
  rt = { onConnect: event(), onMessage: event(), id: "test" },
  chrome = {
    runtime: rt,
    storage: { onChanged: changes, local: { get: (o, f) => f(o) } },
  };
let calls = 0,
  exits = 0;
rt.connect = ({ name }) => {
  const a = { onMessage: event(), onDisconnect: event() },
    b = {
      name,
      sender: { url: "https://www.youtube.com/live_chat?v=test" },
      onMessage: event(),
      onDisconnect: event(),
    };
  a.postMessage = (x) => b.onMessage.fire(x);
  b.postMessage = (x) => a.onMessage.fire(x);
  a.disconnect = () => {
    b.onDisconnect.fire();
    a.onDisconnect.fire();
  };
  rt.onConnect.fire(b);
  return a;
};
const native = process.argv.includes("--native");
rt.connectNative = () => {
  if (!native) {
    const port = {
      onMessage: event(),
      onDisconnect: event(),
      disconnect() {
        exits++;
        port.onDisconnect.fire();
      },
    };
    port.postMessage = ({ id, text }) => {
      calls++;
      setTimeout(
        () => port.onMessage.fire({ id, result: "中文 " + text }),
        100,
      );
    };
    setTimeout(() => port.onMessage.fire({ ready: true, device: "mock" }), 1);
    return port;
  }
  const p = cp.spawn(require("path").resolve("Host.exe"), [], {
      windowsHide: true,
    }),
    port = {
      onMessage: event(),
      onDisconnect: event(),
      disconnect: () => p.stdin.end(),
    };
  let buf = Buffer.alloc(0);
  port.postMessage = (x) => {
    calls++;
    let b = Buffer.from(JSON.stringify(x)),
      h = Buffer.alloc(4);
    h.writeInt32LE(b.length);
    p.stdin.write(Buffer.concat([h, b]));
  };
  p.stdout.on("data", (b) => {
    buf = Buffer.concat([buf, b]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE()) {
      let l = buf.readUInt32LE(),
        a = JSON.parse(buf.subarray(4, l + 4));
      buf = buf.subarray(l + 4);
      port.onMessage.fire(a);
    }
  });
  p.on("exit", () => {
    exits++;
    port.onDisconnect.fire();
  });
  return port;
};
vm.runInNewContext(read("worker.js"), {
  chrome,
  setTimeout,
  clearTimeout,
  console,
});
const win = new JSDOM('<body><div id="items"></div></body>', {
  runScripts: "outside-only",
}).window;
win.chrome = chrome;
win.eval(read("chat.js"));
let doc = win.document;
const add = (t) =>
  doc
    .querySelector("#items")
    .insertAdjacentHTML(
      "beforeend",
      '<yt-live-chat-text-message-renderer><span id="message">' +
        t +
        "</span></yt-live-chat-text-message-renderer>",
    );
const sleep = (n) => new Promise((r) => setTimeout(r, n));
const until = async (f) => {
  for (let i = 0; i < 400; i++) {
    if (f()) return;
    await sleep(50);
  }
  throw Error("timeout " + doc.querySelectorAll(".lc-zh").length);
};
(async () => {
  const t = Date.now();
  for (let i = 0; i < 30; i++) add("みんなで新年を迎えるぞ！");
  add("配信ありがとう！");
  add("ぺこちゃん可愛すぎる");
  add("hello");
  await until(() => doc.querySelectorAll(".lc-zh").length === 32);
  console.log(
    "cold",
    Date.now() - t,
    "calls",
    calls,
    [...doc.querySelectorAll(".lc-zh")].slice(-3).map((x) => x.textContent),
  );
  assert.equal(calls, 2);
  doc.querySelector(".lc-zh").click();
  assert(doc.querySelector(".lc-original"));
  doc.body.innerHTML = '<div id="items"></div>';
  add("みんなで新年を迎えるぞ！");
  await sleep(110);
  assert.equal(calls, 2);
  assert(doc.querySelector(".lc-zh"));
  doc.querySelector("#message").textContent = "てぇてぇ";
  await sleep(90);
  assert.equal(doc.querySelector(".lc-zh").textContent, "太甜了");
  changes.fire({ dictionary: { newValue: "配信ありがとう=开播辛苦啦" } });
  add("配信ありがとう！");
  await sleep(90);
  assert.equal(doc.querySelectorAll(".lc-zh")[1].textContent, "开播辛苦啦");
  doc.body.innerHTML = '<div id="items"></div>';
  add("草");
  let start = Date.now();
  for (let i = 0; i < 50; i++) add("今日の配信は何時までですか？" + i);
  await until(() => {
    let x;
    rt.onMessage.fire("status", {}, (a) => (x = a));
    return x.count + x.skipped >= 86 && !x.waiting;
  });
  if (!native) assert.equal(doc.querySelectorAll(".lc-zh").length, 51);
  console.log("burst", Date.now() - start);
  rt.onMessage.fire("status", {}, console.log);
  changes.fire({ both: { newValue: true } });
  assert(doc.querySelector(".lc-original"));
  const old = doc.querySelector(".lc-zh");
  old.remove();
  await until(
    () =>
      doc.querySelector(".lc-zh") &&
      doc
        .querySelector("#message")
        .nextElementSibling?.classList.contains("lc-zh"),
  );
  changes.fire({ enabled: { newValue: false } });
  await until(() => exits === 1);
  assert(!doc.querySelector(".lc-zh"));
  assert(!doc.querySelector(".lc-translated"));
  doc.body.innerHTML = '<div id="items"></div>';
  add("えらい");
  changes.fire({ enabled: { newValue: true } });
  await sleep(100);
  assert.equal(doc.querySelector(".lc-zh").textContent, "真棒");
  let stats = () => {
    let a;
    rt.onMessage.fire("status", {}, (v) => (a = v));
    return a;
  };
  let sent = calls,
    shown = stats().count;
  add("今天真的很开心");
  add("大家好！");
  add("今晚直播");
  await sleep(120);
  assert.equal(calls, sent);
  assert.equal(stats().count, shown);
  changes.fire({ both: { newValue: false } });
  add('配信ありがとう<img alt="👏" src="https://example.org/icon">');
  await until(() => doc.querySelector(".lc-zh img"));
  const msg = doc.querySelector(
    "yt-live-chat-text-message-renderer:last-child #message",
  );
  const out = msg.nextElementSibling;
  assert.equal(out.querySelector("img").alt, "👏");
  out.click();
  assert(msg.classList.contains("lc-original"));
  msg.remove();
  await sleep(90);
  assert(!out.isConnected);
  if (!native) {
    const n = stats().count;
    add("消えるよ");
    await until(() => calls > sent);
    doc.querySelector("#items").lastElementChild.remove();
    await sleep(160);
    assert.equal(stats().count, n);
  }
  console.log("PASS");
  process.exit();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
