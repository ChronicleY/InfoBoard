import { isWithinDays, parsePreviewDate } from "../crawler/boardParser";
import { deleteMatchingArticles } from "./notices";
import { getSettings } from "./settings";

export async function cleanupExpired(now = new Date()): Promise<number> {
  const settings = await getSettings();
  return deleteMatchingArticles((article) => {
    if (article.favorite) return false;
    const date = parsePreviewDate(article.publishDate, now) ?? new Date(article.crawledAt);
    return Number.isFinite(date.getTime()) && !isWithinDays(date, settings.storageDays || 7, now);
  });
}
