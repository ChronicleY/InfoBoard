import { useState, useEffect, useCallback, useRef } from "react";
import type { CrawlState } from "../../../modules/types";

const EMPTY_STATE: CrawlState = {
  lastCrawlTime: null,
  lastCrawlStatus: "idle",
  lastCrawlError: null,
  newArticleCount: 0,
  totalArticleCount: 0,
  processedCount: 0,
  totalCount: 0,
};

export function useCrawlStatus() {
  const [crawlState, setCrawlState] = useState<CrawlState>(EMPTY_STATE);
  const request = useRef(0);

  const send = useCallback(async (type: "crawl:status" | "crawl:start") => {
    const id = ++request.current;
    if (type === "crawl:start") {
      setCrawlState({ ...EMPTY_STATE, lastCrawlStatus: "crawling" });
    }
    try {
      const res = await chrome.runtime.sendMessage({ type });
      if (id !== request.current) return;
      if (res?.success) setCrawlState(res.data as CrawlState);
      else if (res?.error !== "CRAWL_IN_PROGRESS") throw new Error(res?.error ?? "获取失败");
    } catch (error) {
      if (id !== request.current) return;
      setCrawlState((prev) => ({
        ...prev, lastCrawlStatus: "error", lastCrawlError: String(error),
      }));
    }
  }, []);

  const startCrawl = useCallback(() => send("crawl:start"), [send]);
  useEffect(() => {
    void startCrawl();
  }, [startCrawl]);

  useEffect(() => {
    if (crawlState.lastCrawlStatus !== "crawling") return;
    let cancelled = false;
    const poll = async () => {
      await send("crawl:status");
      if (!cancelled) timer = setTimeout(poll, 2000);
    };
    let timer = setTimeout(poll, 2000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [crawlState.lastCrawlStatus, send]);

  return { crawlState, startCrawl };
}
