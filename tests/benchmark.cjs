const cp = require("child_process"),
  p = cp.spawn(require("path").resolve("Host.exe"), [], { windowsHide: true }),
  t = Date.now();
const lines = [
  "今日は楽しかったです",
  "仕事納めやねぇ",
  "みんなで新年を迎えるぞ！",
  "ぺこちゃん可愛すぎる",
  "こんな時間までお仕事お疲れ様",
  "この時間まで仕事か",
  "明けましておめでとうございます",
  "ノエルは写生が苦手らしい",
  "配信ありがとう！",
  "ちょっと待ってこれ無理じゃない？",
  "働いててえらい",
  "船長の声が聞こえない",
  "次は何のゲームやるの？",
  "お腹が痛いほど笑った",
  "これは神回だな",
  "来年もよろしくね",
];
let buf = Buffer.alloc(0),
  i = 0,
  n = 0,
  ts = [],
  times = [];
function send() {
  if (i >= lines.length) return;
  let b = Buffer.from(JSON.stringify({ id: i, text: lines[i] })),
    h = Buffer.alloc(4);
  h.writeInt32LE(b.length);
  ts[i++] = Date.now();
  p.stdin.write(Buffer.concat([h, b]));
}
p.stdout.on("data", (b) => {
  buf = Buffer.concat([buf, b]);
  while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE()) {
    let l = buf.readUInt32LE(),
      a = JSON.parse(buf.subarray(4, l + 4));
    buf = buf.subarray(l + 4);
    if (a.ready) {
      console.log("ready", a.device, Date.now() - t);
      for (let j = 0; j < 4; j++) send();
    } else {
      let d = Date.now() - ts[a.id];
      if (!a.result) throw Error("Missing translation");
      console.log(a.id, d, a.result);
      times.push(d);
      if (++n === lines.length) {
        console.log(
          "median",
          (times.sort((a, b) => a - b)[7] + times[8]) / 2,
          Date.now() - ts[0],
        );
        p.stdin.end();
      } else send();
    }
  }
});
p.on("exit", (c) => {
  console.log("exit", c);
  if (c || n !== lines.length) process.exitCode = 1;
});
p.stderr.pipe(process.stderr);
