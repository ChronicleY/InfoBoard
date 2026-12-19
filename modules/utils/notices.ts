import type { Article, CategoryDef } from "../types";

export function filterNotices(articles: Article[], active: string, query: string, categories: CategoryDef[]) {
  const q = query.trim().toLowerCase();
  return articles.filter((article) => {
    if (active === "favorites") {
      if (!article.favorite) return false;
    } else if (active !== "all") {
      const id = article.categoryId ?? categories.find((cat) => cat.name === article.category)?.id;
      if (id !== active) return false;
    }
    return !q || [article.title, article.summary, article.publisher, article.bodyText]
      .some((value) => value?.toLowerCase().includes(q));
  });
}

export function mergeNotices(articles: Article[], changes: Map<string, Article | undefined>) {
  const byId = new Map(articles.map((article) => [article.id, article]));
  for (const [id, article] of changes) {
    if (article) byId.set(id, article);
    else byId.delete(id);
  }
  return [...byId.values()];
}
