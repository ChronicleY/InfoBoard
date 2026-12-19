import assert from "node:assert/strict";
import background from "../entrypoints/background";
import type { Article, CrawlState, Message, MessageResponse } from "../modules/types";
import type { ClassifierWorkerRequest, ClassifierWorkerResponse } from "../modules/classifier/workerProtocol";
import { BOARD_HOME, fetchBoardPage } from "../modules/crawler/fetcher";
import { isWithinDays, parseBoardDetail, parsePreviewDate } from "../modules/crawler/boardParser";
import { cleanupExpired } from "../modules/storage/cleanup";
import { getArticles, updateArticle } from "../modules/storage/notices";
import { filterNotices, mergeNotices } from "../modules/utils/notices";

const db: Record<string, unknown> = {
  "meta:crawlState": { lastCrawlStatus: "crawling", lastCrawlTime: Date.now() },
};
type Reply = MessageResponse<CrawlState>;
let router: (message: Message, sender: unknown, respond: (response: Reply) => void) => void;
let worker: (event: { data: ClassifierWorkerRequest }) => void;
let reply: ClassifierWorkerResponse;
const models: boolean[] = [];
const noop = () => {};
Object.assign(globalThis, {
  self: {
    addEventListener: (_: string, listener: typeof worker) => { worker = listener; },
    postMessage: (response: ClassifierWorkerResponse) => { reply = response; },
  },
  chrome: {
    sidePanel: { setPanelBehavior: async () => {} },
    alarms: { create: noop, onAlarm: { addListener: noop } },
    runtime: {
      onInstalled: { addListener: noop },
      onMessage: { addListener: (listener: typeof router) => { router = listener; } },
      getURL: (url: string) => url,
      getContexts: async () => [{}],
      sendMessage: async (data: ClassifierWorkerRequest) => {
        if (data.task.type === "classify-batch") models.push(Boolean(data.task.model));
        worker({ data: structuredClone(data) });
        return structuredClone(reply);
      },
    },
    storage: { local: {
      async get(keys: string | string[]) {
        return structuredClone(Object.fromEntries([keys].flat().map(key => [key, db[key]])));
      },
      async set(values: Record<string, unknown>) { Object.assign(db, structuredClone(values)); },
      async remove(keys: string[]) { for (const key of keys) delete db[key]; },
    } },
  },
});

function send(type: "crawl:start" | "crawl:status") {
  return new Promise<Reply>(resolve => router({ type }, {}, resolve));
}

function success(reply: Reply) {
  assert.ok(reply.success);
  return reply.data;
}

function failure(reply: Reply) {
  assert.ok(!reply.success);
  return reply.error;
}

async function main() {
  await import("../entrypoints/offscreen/classifier.worker");
  background.main();
  const { getSettings, saveSettings } = await import("../modules/storage/settings");
  db.settings = { storageDays: 7, userCollege: "", userCourses: ["math"] };
  assert.equal((await getSettings()).newsRouting, true);
  await saveSettings({ newsRouting: false });
  assert.equal((await getSettings()).newsRouting, false);
  assert.deepEqual((await getSettings()).userCourses, ["math"]);
  assert.equal(success(await send("crawl:status")).lastCrawlStatus, "error");
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response("Unavailable", { status: 503 });
  };
  assert.match(failure(await send("crawl:start")), /503/);
  assert.equal(calls, 2);
  globalThis.fetch = async () => { throw new TypeError("offline"); };
  assert.equal((await send("crawl:start")).success, false);
  assert.equal(success(await send("crawl:status")).lastCrawlStatus, "error");
  const redirect = () => new Response(null, { status: 302 });
  globalThis.fetch = async () => redirect();
  assert.equal(success(await send("crawl:start")).lastCrawlStatus, "sso_expired");
  assert.throws(() => parseBoardDetail("<p>maintenance</p>"));
  assert.doesNotThrow(() => parseBoardDetail('<td height="300" valign="top"><img src="poster.jpg"></td>'));
  calls = 0;
  globalThis.fetch = async () => new Response("OK", { status: ++calls === 1 ? 502 : 200 });
  assert.equal(await fetchBoardPage(BOARD_HOME), "OK");

  const heading = [..."教务教学"].map(c => "&#" + c.charCodeAt(0) + ";").join("");
  const rows = Array.from({ length: 15 }, (_, i) =>
    '<tr><td><a href="view.asp?id=' + i + '">Article ' + i + '</a></td></tr>');
  let expired = false;
  let expireDuringDetails = false;
  globalThis.fetch = async (url, init) => {
    assert.equal(init?.credentials, "include");
    assert.equal(init?.redirect, "manual");
    if (url === BOARD_HOME) return expired ? redirect() : new Response("<strong>" + heading + "</strong>" + rows.join(""));
    if (String(url).includes("infolist")) return new Response("");
    if (expireDuringDetails) expired = true;
    if (expired || String(url).endsWith("id=14")) return redirect();
    if (String(url).endsWith("id=13")) return new Response("Unavailable", { status: 503 });
    return new Response('<td height="300" valign="top">Sample content</td>');
  };
  const first = send("crawl:start");
  assert.equal(failure(await send("crawl:start")), "CRAWL_IN_PROGRESS");
  const state = success(await first);
  assert.equal(state.lastCrawlStatus, "partial");
  assert.equal(state.newArticleCount, 13);
  assert.deepEqual(models, [true, false]);
  assert.equal(db["articles:13"], undefined);
  expireDuringDetails = true;
  assert.equal(success(await send("crawl:start")).lastCrawlStatus, "sso_expired");
  const articles = await getArticles();
  assert.equal(articles.length, 13);
  const favorite = { ...articles[0], favorite: true, bodyText: "Needle" };
  const changes = new Map<string, Article | undefined>([[favorite.id, favorite], [articles[1].id, undefined]]);
  const merged = mergeNotices(articles, changes);
  assert.equal(merged.length, 12);
  assert.deepEqual(filterNotices(merged, "favorites", "needle", []), [favorite]);
  assert.deepEqual(filterNotices(merged, "favorites", "absent", []), []);
  assert.deepEqual(filterNotices(merged, "favorites", "sample", []), [favorite]);

  const now = new Date(2026, 11, 19, 15);
  assert.ok(isWithinDays(parsePreviewDate("12/12", now), 7, now));
  await updateArticle("0", { publishDate: "2026-12-12" });
  await updateArticle("1", { publishDate: "2026-12-11" });
  await updateArticle("2", { publishDate: "2026-12-11", favorite: true });
  for (const item of articles.filter(article => Number(article.id) > 2)) await updateArticle(item.id, { crawledAt: now.getTime() });
  assert.equal(await cleanupExpired(now), 1);
  assert.equal(db["articles:1"], undefined);
  assert.ok(db["articles:0"] && db["articles:2"]);
  console.log("Crawl and sidebar verification passed");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
