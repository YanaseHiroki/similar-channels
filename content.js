"use strict";
(() => {
  const { findSimilar, fetchBaseline, fetchDescription, resolveChannel, findAll } = globalThis.SimilarChannels;
  const DAY = 24 * 60 * 60 * 1000;
  const MINUTE = 60 * 1000;
  const MAX_CARDS = 12;
  let host = null;
  let run = 0;

  const CSS = `
    :host { all: initial; }
    .panel { --bg:#fff; --fg:#0f0f0f; --sub:#606060; --line:#0000001a; --chip:#0000000d; --hover:#0000001a;
      --cta:#0f0f0f; --cta-fg:#fff; --cta-hover:#272727;
      position:fixed; left:0; right:0; bottom:0; z-index:2147483000; box-sizing:border-box;
      padding:12px 24px 16px; background:var(--bg); color:var(--fg); border-top:1px solid var(--line);
      box-shadow:0 -4px 24px #0003; font:14px/1.4 Roboto,"Hiragino Sans","Noto Sans JP",sans-serif; }
    .panel.dark { --bg:#212121; --fg:#f1f1f1; --sub:#aaa; --line:#fff3; --chip:#ffffff1a; --hover:#fff3;
      --cta:#f1f1f1; --cta-fg:#0f0f0f; --cta-hover:#d9d9d9; }
    header { display:flex; align-items:center; gap:8px; margin-bottom:10px; }
    h2 { flex:1; margin:0; font-size:16px; font-weight:600; }
    button { width:36px; height:36px; border:0; border-radius:50%; background:var(--chip); color:inherit; font-size:18px; cursor:pointer; }
    button:hover { background:var(--hover); }
    .sub:hover { background:var(--cta-hover); }
    .row { display:flex; gap:12px; margin:0; padding:2px 2px 8px; list-style:none; overflow-x:auto; scrollbar-width:thin; }
    .card { flex:0 0 200px; box-sizing:border-box; display:flex; flex-direction:column; align-items:center;
      padding:12px; border:1px solid var(--line); border-radius:12px; text-align:center; }
    a { color:inherit; text-decoration:none; }
    .main { display:block; width:100%; flex:1; }
    img, .ph { display:block; width:64px; height:64px; margin:0 auto 8px; border-radius:50%; background:var(--chip); }
    .name, .desc { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; overflow-wrap:anywhere; }
    .name { font-weight:600; min-height:2.8em; }
    .desc { -webkit-line-clamp:3; color:var(--sub); font-size:12px; margin:4px 0 10px; min-height:4.2em; }
    .sub { box-sizing:content-box; padding:7px 16px; border-radius:18px; background:var(--cta); color:var(--cta-fg); font-weight:600; font-size:14px; }
    .bar { display:block; height:.8em; margin:.3em auto; border-radius:4px; background:var(--chip); }
    .skeleton .sub { width:98px; background:var(--chip); color:transparent; }
    .skeleton, .desc .bar { animation:pulse 1.2s ease-in-out infinite alternate; }
    @keyframes pulse { to { opacity:.45; } }
    @media (prefers-reduced-motion:reduce) { .skeleton, .desc .bar { animation:none; } }
    .msg { margin:0; padding:24px 0 32px; color:var(--sub); }
    :focus-visible { outline:2px solid #3ea6ff; outline-offset:2px; }`;

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function close() {
    run += 1; // 取得中の結果が後から出てこないようにする
    host?.remove();
    host = null;
  }

  const bar = (width) => {
    const b = el("span", { className: "bar" });
    b.style.width = width;
    return b;
  };
  const descBars = () => [bar("95%"), bar("88%"), bar("60%")];

  // 読み込み中の空白の枠。本番のカードと同じ部品を使い、高さを揃える
  function skeletonRow() {
    const cards = Array.from({ length: MAX_CARDS }, () => el("li", { className: "card skeleton" },
      el("div", { className: "main" },
        el("div", { className: "ph" }),
        el("div", { className: "name" }, bar("70%")),
        el("div", { className: "desc" }, ...descBars())),
      el("span", { className: "sub", textContent: "\u00a0" })));
    const row = el("ul", { className: "row" }, ...cards);
    row.setAttribute("aria-busy", "true");
    row.setAttribute("aria-label", "似たチャンネルを探しています");
    return row;
  }

  function openPanel() {
    host?.remove();
    host = el("div", { id: "similar-channels-host" });
    const body = el("div", {}, skeletonRow());
    const nav = (label, text, dir) => {
      const b = el("button", { type: "button", textContent: text, hidden: true, className: "nav" });
      b.setAttribute("aria-label", label);
      b.addEventListener("click", () => {
        const row = body.querySelector(".row");
        row?.scrollBy({ left: dir * row.clientWidth * 0.8, behavior: "smooth" });
      });
      return b;
    };
    const x = el("button", { type: "button", textContent: "×" });
    x.setAttribute("aria-label", "閉じる");
    x.addEventListener("click", close);
    const panel = el("section", { className: "panel" },
      el("header", {}, el("h2", { textContent: "似たチャンネル" }), nav("前へ", "‹", -1), nav("次へ", "›", 1), x), body);
    panel.setAttribute("aria-label", "似たチャンネル");
    panel.classList.toggle("dark", document.documentElement.hasAttribute("dark"));
    host.attachShadow({ mode: "open" }).append(el("style", { textContent: CSS }), panel);
    document.body.append(host);
    return { panel, body };
  }

  function card(c) {
    const desc = el("div", { className: "desc" }, ...descBars());
    description(c.id).then((text) => { desc.textContent = desc.title = text; });
    const main = el("a", { className: "main", target: "_blank", rel: "noopener", href: "https://www.youtube.com/channel/" + c.id });
    main.append(
      c.avatar.startsWith("https://") ? el("img", { src: c.avatar, alt: "" }) : el("div", { className: "ph" }),
      el("div", { className: "name", textContent: c.name, title: c.name }),
      desc);
    // sub_confirmation は YouTube 公式の登録確認ダイアログを開く
    const sub = el("a", {
      className: "sub", textContent: "チャンネル登録", target: "_blank", rel: "noopener",
      href: `https://www.youtube.com/channel/${c.id}?sub_confirmation=1`,
    });
    sub.setAttribute("aria-label", c.name + " をチャンネル登録");
    return el("li", { className: "card" }, main, sub);
  }

  // ---- 事前に用意しておくデータ（ページを開いた時に古ければ更新） ----

  async function cached(key, maxAge, load) {
    const saved = (await browser.storage.local.get(key))[key];
    if (saved && Date.now() - saved.at < maxAge) return saved;
    try {
      const fresh = { ...(await load()), at: Date.now() };
      await browser.storage.local.set({ [key]: fresh });
      return fresh;
    } catch (e) {
      console.warn(`[似たチャンネル] ${key} を更新できませんでした`, e);
      return saved;
    }
  }

  // 自分の登録一覧の1ページ目。このブラウザ内にだけ保存する
  async function loadSubscriptions() {
    const html = await (await fetch("https://www.youtube.com/feed/channels", { credentials: "include" })).text();
    const json = html.match(/var ytInitialData = (\{.*?\});<\/script>/s)?.[1];
    return { ids: findAll(JSON.parse(json).contents, "channelRenderer").map((c) => c.channelId) };
  }

  const baselineReady = cached("baseline", DAY, fetchBaseline);
  const mineReady = cached("subscriptions", 10 * MINUTE, loadSubscriptions)
    .then((s) => new Set(s?.ids));

  async function updateMine(channelId, subscribed) {
    const mine = await mineReady;
    if (subscribed) mine.add(channelId);
    else mine.delete(channelId);
    const { subscriptions } = await browser.storage.local.get("subscriptions");
    if (!subscriptions) return;
    const ids = new Set(subscriptions.ids);
    if (subscribed) ids.add(channelId);
    else ids.delete(channelId);
    await browser.storage.local.set({ subscriptions: { ...subscriptions, ids: [...ids] } });
  }

  // ---- 先読み ----

  function memo(load) {
    const store = new Map();
    return (key) => {
      if (!store.has(key)) {
        const p = load(key);
        store.set(key, p);
        p.catch(() => store.delete(key)); // 失敗は覚えず、次回やり直す
      }
      return store.get(key);
    };
  }

  const loadDescription = memo(fetchDescription);
  const description = (id) => loadDescription(id).catch(() => "");
  const channelIdOf = memo(resolveChannel);

  const similar = memo((channelId) => findSimilar(channelId, baselineReady));

  async function candidates(channelId) {
    const [list, mine] = await Promise.all([similar(channelId), mineReady]);
    const picked = list.filter((c) => !mine.has(c.id)).slice(0, MAX_CARDS);
    picked.forEach((c) => description(c.id)); // 説明文も並行して取り始める
    return picked;
  }

  const CHANNEL_PATH = /^\/(@[^/?#]+|channel\/UC[\w-]{22}|c\/[^/?#]+|user\/[^/?#]+)/;

  // 登録ボタンの近くにあるチャンネルへのリンク、なければ今開いているチャンネル
  function channelPathFor(button) {
    for (let n = button, i = 0; n && i < 10; n = n.parentElement, i += 1) {
      if (/^(ytd-browse|ytd-watch-flexy|ytd-shorts|yt-page-header-view-model|yt-page-header-renderer)$/i.test(n.tagName)) break;
      for (const a of n.querySelectorAll("a[href]")) {
        const path = a.pathname.match(CHANNEL_PATH)?.[0];
        if (path && a.hostname === location.hostname) return path;
      }
    }
    return location.pathname.match(CHANNEL_PATH)?.[0];
  }

  const SUBSCRIBE = "yt-subscribe-button-view-model, ytd-subscribe-button-renderer";
  // ページによっては汎用のボタン部品なので、文字でも判定する
  function subscribeButton(target) {
    const tagged = target.closest?.(SUBSCRIBE);
    if (tagged) return tagged;
    const b = target.closest?.("button");
    return b && /チャンネル登録|^subscribe/i.test(b.textContent.trim()) ? b : null;
  }

  let hovered = null;
  function onIntent(event) {
    const button = subscribeButton(event.target);
    if (button === hovered) return;
    hovered = button;
    const path = button && channelPathFor(button);
    if (path) channelIdOf(path).then((id) => id && candidates(id)).catch(() => {});
  }
  document.addEventListener("pointerover", onIntent, { capture: true, passive: true });
  document.addEventListener("focusin", onIntent, true);

  async function show(channelId) {
    const id = ++run;
    const { panel, body } = openPanel();
    let content;
    try {
      const channels = await candidates(channelId);
      content = channels.length
        ? el("ul", { className: "row" }, ...channels.map(card))
        : el("p", { className: "msg", textContent: "似たチャンネルが見つかりませんでした。" });
    } catch (e) {
      console.error("[似たチャンネル]", e);
      content = el("p", { className: "msg", textContent: "似たチャンネルを取得できませんでした。" });
    }
    if (id !== run) return;
    body.replaceChildren(content);
    if (content.className === "row") {
      const overflow = content.scrollWidth > content.clientWidth;
      for (const b of panel.querySelectorAll(".nav")) b.hidden = !overflow;
    }
  }

  browser.runtime.onMessage.addListener((m) => {
    if (m?.type === "prefetch") candidates(m.channelId).catch(() => {});
    if (m?.type === "subscribed") {
      show(m.channelId);
      updateMine(m.channelId, true);
    }
    if (m?.type === "unsubscribed") updateMine(m.channelId, false);
  });
})();
