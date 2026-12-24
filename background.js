// YouTube の「登録」通信が成功したことを検知して、そのタブに知らせる。
// 送信された時点で先読みを始めさせ、成功したらパネルを出させる。解除は登録一覧の更新にだけ使う。
"use strict";

const pending = new Map(); // requestId → Promise<channelId | null>

async function channelIdFrom(requestBody) {
  try {
    const parts = (requestBody?.raw || []).map((p) => p.bytes).filter(Boolean);
    let blob = new Blob(parts);
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] === 0x1f && head[1] === 0x8b) { // YouTube は本文を gzip することがある
      blob = await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).blob();
    }
    const id = JSON.parse(await blob.text()).channelIds?.[0];
    return /^UC[\w-]{22}$/.test(id) ? id : null;
  } catch (e) {
    console.warn("[似たチャンネル] 登録先を読み取れませんでした", e);
    return null;
  }
}

const filter = { urls: ["https://www.youtube.com/youtubei/v1/subscription/*"] };

function notify(tabId, type, channelId) {
  browser.tabs.sendMessage(tabId, { type, channelId }, { frameId: 0 }).catch(() => {});
}

function kind(url) {
  const name = new URL(url).pathname.split("/").pop();
  return { subscribe: "subscribed", unsubscribe: "unsubscribed" }[name];
}

browser.webRequest.onBeforeRequest.addListener((d) => {
  const type = kind(d.url);
  if (d.tabId < 0 || !type) return;
  const promise = channelIdFrom(d.requestBody);
  pending.set(d.requestId, promise);
  if (type === "subscribed") promise.then((id) => id && notify(d.tabId, "prefetch", id));
}, filter, ["requestBody"]);

browser.webRequest.onCompleted.addListener(async (d) => {
  const promise = pending.get(d.requestId);
  pending.delete(d.requestId);
  if (!promise || d.statusCode !== 200) return;
  const channelId = await promise;
  if (channelId) notify(d.tabId, kind(d.url), channelId);
}, filter);

browser.webRequest.onErrorOccurred.addListener((d) => pending.delete(d.requestId), filter);
