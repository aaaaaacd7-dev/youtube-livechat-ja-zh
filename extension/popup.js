const $ = (id) => document.getElementById(id);
async function update() {
  try {
    const a = await chrome.runtime.sendMessage("status"),
      on = $("enabled").checked;
    $("state").textContent = !on
      ? "已暂停"
      : !a.frames
        ? "等待 YouTube 聊天室"
        : a.status;
    $("device").textContent = a.device || "本地";
    $("hint").textContent = !on
      ? "恢复后会处理最近的弹幕。"
      : !a.frames
        ? "请打开直播聊天室，更新后刷新直播页。"
        : a.ms
          ? "最近一次推理 " + a.ms + " ms（不含排队）"
          : "首次加载模型可能需要几秒钟。";
    for (const k of ["count", "hits", "waiting", "skipped"])
      $(k).textContent = a[k];
  } catch {
    $("state").textContent = "连接中断，请重新打开面板";
  }
}
chrome.storage.local.get(
  { enabled: true, both: false, dictionary: "" },
  (opts) => {
    for (const k of ["enabled", "both"]) {
      $(k).checked = opts[k];
      $(k).onchange = async () => {
        await chrome.storage.local.set({ [k]: $(k).checked });
        update();
      };
    }
    $("dict").value = opts.dictionary;
    $("save").onclick = async () => {
      const rows = $("dict")
        .value.split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const invalid = rows.findIndex(
        (s) => s.indexOf("=") <= 0 || !s.slice(s.indexOf("=") + 1).trim(),
      );
      if (rows.length > 200 || invalid !== -1) {
        $("notice").textContent =
          rows.length > 200
            ? "最多 200 条"
            : "第 " + (invalid + 1) + " 条格式有误";
        return;
      }
      await chrome.storage.local.set({ dictionary: rows.join("\n") });
      $("notice").textContent = "已保存 " + rows.length + " 条";
    };
    update();
    setInterval(update, 900);
  },
);
