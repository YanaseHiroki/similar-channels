// 候補集めのロジック。DOM に依存しないので Node からも試せる。
(function (root) {
  "use strict";

  const API = "https://www.youtube.com/youtubei/v1/";
  const CLIENT = { clientName: "WEB", clientVersion: "2.20261201.00.00", hl: "ja", gl: "JP" };
  const VIDEOS_TAB = "EgZ2aWRlb3PyBgQKAjoA"; // チャンネルの「動画」タブ
  const SAMPLE_VIDEOS = 10;
  const ENOUGH_VIDEOS = 8; // 遅い応答を待たず、これだけ揃えば集計する
  const MAX_RESULTS = 30; // 登録済みを除く前の件数

  // 料理・猫・ギター・将棋など、互いに無関係な20ジャンルの動画。
  // ここにも何度も出るチャンネルは「似ている」のではなく単に広く薦められている。
  const BASELINE_VIDEOS = [
    "4GxAAGks_S0", "9q21dT0OYVQ", "3vQkWyUWWj4", "8DASAVK4tns", "_YDIMpAtY38",
    "TK3BPP0x7gk", "3fk1LsjHZnk", "_XFry-6ejU0", "i6JRHIw63Fo", "sWfjr-B8O8w",
    "jJqm6yvmhDw", "3J7dvt5p4Mc", "Bdp5Ljo_aTA", "YYeaHfJlpCc", "5j_OBiRuZw8",
    "MDVX6WF3sJs", "CANZhb7XV3o", "uYFtWVv5F3E", "IXSn5UKfdL0", "9-56L18TYR0",
  ];

  // ログイン情報を付けない: 視聴履歴で候補が偏らず、アカウントにも影響しない
  // mask: 応答のうち必要な部分だけを返してもらう
  async function post(endpoint, body, mask) {
    const res = await fetch(API + endpoint + "?prettyPrint=false", {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json", ...(mask && { "X-Goog-FieldMask": mask }) },
      body: JSON.stringify({ context: { client: CLIENT }, ...body }),
    });
    if (!res.ok) throw new Error(`YouTube ${endpoint}: HTTP ${res.status}`);
    return res.json();
  }

  function findAll(node, key, out = []) {
    if (node && typeof node === "object") {
      for (const k of Object.keys(node)) {
        if (k === key) out.push(node[k]);
        findAll(node[k], key, out);
      }
    }
    return out;
  }

  // 関連動画1件 → 投稿元チャンネル
  function parseLockup(lockup) {
    const meta = lockup?.metadata?.lockupMetadataViewModel;
    const avatar = meta?.image?.decoratedAvatarViewModel;
    const browse = avatar?.rendererContext?.commandContext?.onTap?.innertubeCommand?.browseEndpoint;
    if (!browse?.browseId?.startsWith("UC")) return null;
    const rows = meta.metadata?.contentMetadataViewModel?.metadataRows;
    const name = rows?.[0]?.metadataParts?.[0]?.text?.content;
    if (!name) return null;
    return {
      id: browse.browseId,
      name,
      path: browse.canonicalBaseUrl || "/channel/" + browse.browseId,
      avatar: avatar.avatar?.avatarViewModel?.image?.sources?.at(-1)?.url || "",
    };
  }

  async function channelVideoIds(channelId) {
    const data = await post("browse", { browseId: channelId, params: VIDEOS_TAB },
      "contents.twoColumnBrowseResultsRenderer.tabs");
    const ids = findAll(data, "lockupViewModel").map((l) => l.contentId)
      .concat(findAll(data, "videoRenderer").map((v) => v.videoId));
    return [...new Set(ids)].filter((id) => /^[\w-]{11}$/.test(id));
  }

  async function relatedChannels(videoId) {
    const data = await post("next", { videoId },
      "contents.twoColumnWatchNextResults.secondaryResults");
    const side = data.contents?.twoColumnWatchNextResults?.secondaryResults;
    return findAll(side, "lockupViewModel").map(parseLockup).filter(Boolean);
  }

  // 新着だけに寄らないよう、一覧から等間隔に選ぶ
  function spread(list, n) {
    if (list.length <= n) return list;
    return Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]);
  }

  // 各チャンネルが何本の動画の関連欄に出たかを数える
  function tally(perVideo) {
    const table = new Map();
    for (const channels of perVideo) {
      const seen = new Set();
      channels.forEach((c, pos) => {
        if (seen.has(c.id)) return;
        seen.add(c.id);
        const e = table.get(c.id) || { ...c, hits: 0, position: 0 };
        e.hits += 1;
        e.position += 1 / (pos + 1);
        table.set(c.id, e);
      });
    }
    return table;
  }

  // 「このチャンネルでの出現率 ÷ 無関係な動画での出現率」が高い順
  function rank(perVideo, excludeId, baseline = { sampled: 0, hits: {} }) {
    const all = [...tally(perVideo).values()].filter((c) => c.id !== excludeId);
    for (const c of all) {
      const base = baseline.sampled ? (baseline.hits[c.id] || 0) / baseline.sampled : 0;
      c.lift = c.hits / perVideo.length / (base + 0.05);
      c.generic = (baseline.hits[c.id] || 0) >= 2 && c.lift < 4;
    }
    const kept = all.filter((c) => !c.generic)
      .sort((a, b) => b.lift - a.lift || b.position - a.position);
    // 1本にしか出ないものは偶然が多い。候補が十分あるときは捨てる
    const strong = kept.filter((c) => c.hits >= 2);
    return strong.length >= 8 ? strong : kept.slice(0, 12);
  }

  // enough 本成功した時点で、残りを待たずに返す
  function settle(videoIds, enough = videoIds.length) {
    return new Promise((resolve, reject) => {
      const ok = [];
      let left = videoIds.length;
      let error;
      const check = () => {
        if (ok.length >= enough || (left === 0 && ok.length)) resolve([...ok]);
        else if (left === 0) reject(error);
      };
      for (const id of videoIds) {
        relatedChannels(id).then((r) => ok.push(r), (e) => { error = e; })
          .then(() => { left -= 1; check(); });
      }
    });
  }

  async function fetchBaseline() {
    const ok = await settle(BASELINE_VIDEOS);
    const hits = {};
    for (const [id, c] of tally(ok)) hits[id] = c.hits;
    return { sampled: ok.length, hits };
  }

  async function findSimilar(channelId, baseline) {
    const videos = spread(await channelVideoIds(channelId), SAMPLE_VIDEOS);
    if (!videos.length) return [];
    const ok = await settle(videos, ENOUGH_VIDEOS);
    return rank(ok, channelId, await baseline).slice(0, MAX_RESULTS);
  }

  async function fetchDescription(channelId) {
    const data = await post("browse", { browseId: channelId }, "metadata.channelMetadataRenderer.description");
    return (data.metadata?.channelMetadataRenderer?.description || "").replace(/\s+/g, " ").trim();
  }

  // "/@handle" などのパス → チャンネル ID
  async function resolveChannel(path) {
    const direct = path.match(/^\/channel\/(UC[\w-]{22})/)?.[1];
    if (direct) return direct;
    const data = await post("navigation/resolve_url", { url: "https://www.youtube.com" + path });
    const id = data.endpoint?.browseEndpoint?.browseId;
    return id?.startsWith("UC") ? id : null;
  }

  const api = { findSimilar, fetchBaseline, fetchDescription, resolveChannel, rank, spread, findAll, parseLockup };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SimilarChannels = api;
})(globalThis);
