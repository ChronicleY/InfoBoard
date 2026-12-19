import { useState, useEffect } from "react";
import type { Article } from "../../../modules/types";
import { mergeNotices } from "../../../modules/utils/notices";

export function useNotices() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let ready = false;
    const pending = new Map<string, Article | undefined>();
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local") return;
      const delta = ready ? new Map<string, Article | undefined>() : pending;
      for (const [key, change] of Object.entries(changes)) {
        if (key.startsWith("articles:")) delta.set(key.slice("articles:".length), change.newValue as Article | undefined);
      }
      if (ready && delta.size) setArticles((prev) => mergeNotices(prev, delta));
    };
    chrome.storage.onChanged.addListener(onChanged);
    // Replay writes that arrived while the initial snapshot was in flight.
    void (async () => {
      try {
        const res = await chrome.runtime.sendMessage({ type: "notices:list" });
        if (!res?.success) throw new Error(res?.error ?? "读取公文失败");
        if (!cancelled) setArticles(mergeNotices(res.data, pending));
      } catch (error) {
        console.error(error);
        if (!cancelled) setArticles(mergeNotices([], pending));
      } finally {
        ready = true;
        pending.clear();
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, []);

  return { articles, loading };
}
