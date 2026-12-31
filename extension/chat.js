(() => {
  const sel =
    "yt-live-chat-text-message-renderer #message,yt-live-chat-paid-message-renderer #message,yt-live-chat-membership-item-renderer #message";
  let enabled = false,
    both = false,
    port,
    seq = 0,
    timer,
    observer,
    dirty = new Set(),
    seen = new WeakMap();
  const waiting = new Map(),
    outputs = new WeakMap();
  function syncEmoji(el, out) {
    out.querySelectorAll("img").forEach((img) => img.remove());
    for (const image of el.querySelectorAll("img")) {
      const copy = document.createElement("img");
      const src = image.currentSrc || image.src;
      if (!src || !/^https?:|^data:image\//i.test(src)) continue;
      copy.src = src;
      copy.alt = image.alt;
      copy.title = image.title || image.alt;
      out.append(copy);
    }
  }
  let reconnect;
  function recover() {
    clearTimeout(reconnect);
    reconnect = setTimeout(() => {
      if (!enabled || port || !chrome.runtime?.id) return;
      link();
      for (const { el } of waiting.values()) {
        seen.delete(el);
        dirty.add(el);
      }
      waiting.clear();
      flush();
    }, 1200);
  }
  function link() {
    if (port) return port;
    const p = (port = chrome.runtime.connect({ name: "chat" }));
    p.onMessage.addListener(({ id, result, hit }) => {
      const item = waiting.get(id);
      waiting.delete(id);
      if (!item || !result || !enabled) return;
      const { el, text } = item;
      if (el.nextElementSibling?.classList.contains("lc-zh")) return;
      if (
        !el.isConnected ||
        el.textContent.trim() !== text ||
        seen.get(el) !== text ||
        text === result
      )
        return;
      const out = document.createElement("span");
      out.className = "lc-zh";
      out.textContent = result;
      out.title = text;
      out.addEventListener("click", (e) => {
        e.stopPropagation();
        el.classList.toggle("lc-original");
      });
      out.tabIndex = 0;
      out.setAttribute("role", "button");
      out.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          out.click();
        }
      });
      syncEmoji(el, out);
      outputs.set(el, out);
      el.after(out);
      el.classList.add("lc-translated");
      el.classList.toggle("lc-original", both);
      if (out.isConnected && port === p) {
        try {
          p.postMessage({ rendered: true, hit: !!hit });
        } catch {}
      }
    });
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (port === p) {
        port = null;
        if (enabled && chrome.runtime?.id) recover();
      }
    });
    return p;
  }
  function reset(el) {
    outputs.get(el)?.remove();
    outputs.delete(el);
    el.classList.remove("lc-translated", "lc-original");
  }
  function check(el) {
    if (!el.isConnected || !enabled) return;
    if (outputs.has(el) && outputs.get(el) !== el.nextElementSibling) {
      reset(el);
      seen.delete(el);
    }
    const text = el.textContent.trim();
    if (
      seen.get(el) === text &&
      (!el.classList.contains("lc-translated") ||
        el.nextElementSibling?.classList.contains("lc-zh"))
    )
      return;
    reset(el);
    seen.set(el, text);
    if (
      !text ||
      text.length > 240 ||
      !(
        /[\u3040-\u30ff\uff66-\uff9f\u3400-\u9fff々]/u.test(text) ||
        /^[wｗ]+$/i.test(text)
      )
    )
      return;
    const id = ++seq;
    waiting.set(id, { el, text });
    if (waiting.size > 250) waiting.delete(waiting.keys().next().value);
    try {
      link().postMessage({ id, text });
    } catch {
      port = null;
      recover();
    }
  }
  function flush() {
    timer = null;
    const list = [...dirty];
    dirty.clear();
    if (list.length > 60)
      try {
        link().postMessage({ dropped: list.length - 60 });
      } catch {}
    list.slice(-60).forEach(check);
  }
  function collect(n) {
    if (n.nodeType !== 1 || n.tagName === "IMG") return;
    if (n.matches(sel)) dirty.add(n);
    else if (!n.classList.contains("lc-zh"))
      n.querySelectorAll(sel).forEach((el) => dirty.add(el));
  }
  function start() {
    link();
    observer = new MutationObserver((records) => {
      for (const r of records) {
        const el = (
          r.target.nodeType === 1 ? r.target : r.target.parentElement
        )?.closest("#message");
        if (el?.matches(sel)) {
          dirty.add(el);
          if (outputs.has(el)) syncEmoji(el, outputs.get(el));
        }
        for (const n of r.removedNodes) {
          if (n.nodeType !== 1) continue;
          if (outputs.has(n)) {
            reset(n);
            seen.delete(n);
          } else if (!n.classList.contains("lc-zh") && n.firstElementChild) {
            for (const orig of n.querySelectorAll(".lc-translated")) {
              reset(orig);
              seen.delete(orig);
            }
          }
        }
        if (
          r.previousSibling?.classList?.contains("lc-translated") &&
          !r.previousSibling.nextElementSibling?.classList.contains("lc-zh")
        )
          dirty.add(r.previousSibling);
        for (const n of r.addedNodes) collect(n);
      }
      if (dirty.size && !timer) timer = setTimeout(flush, 30);
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    [...document.querySelectorAll(sel)].slice(-18).forEach(check);
  }
  function stop() {
    clearTimeout(reconnect);
    observer?.disconnect();
    clearTimeout(timer);
    timer = null;
    dirty.clear();
    waiting.clear();
    seen = new WeakMap();
    port?.disconnect();
    port = null;
    document.querySelectorAll(".lc-translated").forEach(reset);
    document.querySelectorAll(".lc-zh").forEach((e) => e.remove());
  }
  function apply(opts) {
    if (typeof opts.both === "boolean") {
      both = opts.both;
      document
        .querySelectorAll(".lc-translated")
        .forEach((e) => e.classList.toggle("lc-original", both));
    }
    if (typeof opts.enabled === "boolean" && enabled !== opts.enabled) {
      enabled = opts.enabled;
      enabled ? start() : stop();
    }
  }
  chrome.storage.onChanged.addListener((c) =>
    apply({ enabled: c.enabled?.newValue, both: c.both?.newValue }),
  );
  chrome.storage.local.get({ enabled: true, both: false }, apply);
})();
