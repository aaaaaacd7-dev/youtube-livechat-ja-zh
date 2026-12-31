const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
function event() {
  const listeners = [];
  return {
    addListener(fn) {
      listeners.push(fn);
    },
    fire(...args) {
      for (const fn of listeners) fn(...args);
    },
  };
}
let next = 0,
  clock = 0,
  host,
  requests = [],
  closed = 0;
const timers = new Map();
function tick(ms) {
  clock += ms;
  for (const [id, t] of timers)
    if (t.at <= clock) {
      timers.delete(id);
      t.fn();
    }
}
const chrome = {
  storage: { local: { get: (o, f) => f(o) }, onChanged: event() },
  runtime: {
    onConnect: event(),
    onMessage: event(),
    connectNative() {
      return (host = {
        onDisconnect: event(),
        onMessage: event(),
        disconnect() {
          closed++;
        },
        postMessage(a) {
          requests.push(a);
        },
      });
    },
  },
};
vm.runInNewContext(fs.readFileSync("extension/worker.js", "utf8"), {
  chrome,
  Date: { now: () => clock + 1 },
  setTimeout(fn, ms) {
    timers.set(++next, { at: clock + ms, fn });
    return next;
  },
  clearTimeout(id) {
    timers.delete(id);
  },
});
function connect(url = "https://www.youtube.com/live_chat?v=test") {
  const replies = [];
  const client = {
    name: "chat",
    sender: { url },
    onMessage: event(),
    onDisconnect: event(),
    postMessage(x) {
      replies.push(x);
    },
  };
  chrome.runtime.onConnect.fire(client);
  return {
    send(text, id) {
      client.onMessage.fire({ id, text });
    },
    close() {
      client.onDisconnect.fire();
    },
    replies,
  };
}
function stats() {
  let v;
  chrome.runtime.onMessage.fire("status", {}, (o) => (v = o));
  return v;
}
connect("https://www.youtube.com/watch").send("日本語", 1);
assert.equal(stats().frames, 0);
const first = connect(),
  second = connect();
first.send("同じ文", 1);
second.send("同じ文", 2);
host.onMessage.fire({ ready: true, device: "CPU" });
assert.equal(requests.length, 1);
first.close();
host.onMessage.fire({ id: requests[0].id, result: "相同的句子" });
assert.equal(first.replies.length, 0);
assert.equal(second.replies[0].id, 2);
tick(60001);
assert.equal(closed, 1);
second.send("長い文", 4);
host.onDisconnect.fire();
assert.equal(stats().waiting, 0);
const dead = host;
second.send("別の文", 5);
assert.equal(host, dead);
tick(10001);
second.send("別の文", 6);
assert.notEqual(host, dead);
host.onMessage.fire({ ready: true });
for (let j = 0; j < 100; j++) second.send("文です" + j, 10 + j);
assert.equal(stats().waiting, 64);
assert.equal(stats().skipped, 37);
tick(2100);
host.onMessage.fire({ id: requests[1].id, result: "另一句" });
assert.equal(stats().waiting, 3);
assert.equal(stats().skipped, 97);
second.close();
tick(2501);
assert.equal(stats().waiting, 0);
console.log(
  "PASS: origin, coalescing, idle shutdown, recovery, overload and cleanup",
);

const room = connect();
for (let i = 0; i < 4; i++) room.send("使う" + i, 200 + i);
host.onMessage.fire({ ready: true });
const startIndex = requests.length - 4;
room.send("今来た", 210);
tick(2050);
room.send("今来た", 211);
host.onMessage.fire({ id: requests[startIndex].id, result: "完成" });
assert.equal(requests.at(-1).text, "今来た");
host.onMessage.fire({ id: requests.at(-1).id, result: "刚到" });
assert.equal(room.replies.find((x) => x.id === 211).result, "刚到");
assert.equal(room.replies.find((x) => x.id === 210).result, "");
const stuck = host;
for (let i = 0; i < 17; i++) {
  room.send("続く" + i, 300 + i);
  tick(1000);
}
assert.notEqual(host, stuck);
host.onMessage.fire({ ready: true });
room.send("再開する", 400);
const current = host;
stuck.onDisconnect.fire();
assert.equal(host, current);
assert(requests.some((x) => x.text === "再開する"));
room.close();
tick(2600);
assert.equal(stats().waiting, 0);
console.log("PASS: fresh duplicates and stalled inference");
