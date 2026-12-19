import { routeArticle } from "../../modules/classifier/intent";
import { filterNotices } from "../../modules/utils/notices";
import { useState, useEffect, useCallback, useMemo } from "react";
import type { Article, Settings } from "../../modules/types";
import { SZU_COLLEGES, COLLEGE_ALIASES } from "../../modules/types";
import Header from "./components/Header";
import SearchBar from "./components/SearchBar";
import CategoryTabs from "./components/CategoryTabs";
import NoticeList from "./components/NoticeList";
import LoginPrompt from "./components/LoginPrompt";
import ReclassifyModal from "./components/ReclassifyModal";
import { useNotices } from "./hooks/useNotices";
import { useCategories } from "./hooks/useCategories";
import { useCrawlStatus } from "./hooks/useCrawlStatus";

type PersonalMatch = "relevant" | "irrelevant" | "neutral";

export default function App() {
  const { articles: stored, loading } = useNotices();
  const { categories } = useCategories();
  const { crawlState, startCrawl } = useCrawlStatus();

  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const hasNews = categories.some(category => category.id === "news");
  const enabled = hasNews && (settings?.newsRouting ?? true);

  async function toggleRouting(newsRouting: boolean) {
    setSaving(true);
    setSaveError(false);
    try {
      const response = await chrome.runtime.sendMessage({ type: "settings:save", settings: { newsRouting } });
      if (!response?.success) throw new Error(response?.error);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  const articles = useMemo(() => enabled
    ? stored.map(article => routeArticle(article, categories))
    : stored, [stored, enabled, categories]);
  const changes = enabled ? articles.filter(article => article.routingLabel).length : 0;
  const [activeCategory, setActiveCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [reclassifyArticle, setReclassifyArticle] = useState<Article | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let initial = true;
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && changes.settings?.newValue) {
        initial = false;
        setSettings(changes.settings.newValue as Settings);
      }
    };
    chrome.storage.onChanged.addListener(onChanged);
    chrome.runtime.sendMessage({ type: "settings:get" }).then((res) => {
      if (initial && res?.success) setSettings(res.data as Settings);
    });
    return () => {
      initial = false;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, []);

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Compute personal match for each article based on user college/courses
  const personalMatches = useMemo(() => {
    const map: Record<string, PersonalMatch> = {};
    if (!settings) return map;

    const userCollege = settings.userCollege;
    const userCourses = settings.userCourses.filter(Boolean);

    if (!userCollege && userCourses.length === 0) return map;

    // Build keyword lists
    const collegeKeywords = new Map<string, string[]>();
    for (const c of SZU_COLLEGES) {
      const aliases = COLLEGE_ALIASES[c] || [];
      collegeKeywords.set(c, [c, ...aliases]);
    }

    for (const article of articles) {
      const text = `${article.title} ${article.summary} ${article.publisher}`;

      // Check course match first
      let courseMatch = false;
      if (userCourses.length > 0) {
        courseMatch = userCourses.some((course) => text.includes(course));
      }

      // Check college match
      let collegeMatch: "user" | "other" | "none" = "none";

      for (const [college, keywords] of collegeKeywords) {
        const mentioned = keywords.some((kw) => text.includes(kw));
        if (!mentioned) continue;

        if (college === userCollege) {
          collegeMatch = "user";
        } else if (collegeMatch !== "user") {
          collegeMatch = "other";
        }
      }

      if (collegeMatch === "user" || courseMatch) {
        map[article.id] = "relevant";
      } else if (collegeMatch === "other") {
        map[article.id] = "irrelevant";
      } else {
        map[article.id] = "neutral";
      }
    }

    return map;
  }, [articles, settings]);

  const filteredArticles = useMemo(() => filterNotices(articles, activeCategory, searchQuery, categories),
    [articles, activeCategory, searchQuery, categories]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const article of articles) {
      const id = article.categoryId ?? categories.find(cat => cat.name === article.category)?.id;
      if (id) counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  }, [articles, categories]);

  const totalCount = articles.length;
  const favoriteCount = articles.filter((a) => a.favorite).length;

  if (crawlState.lastCrawlStatus === "sso_expired") {
    return <LoginPrompt onRetry={startCrawl} />;
  }

  return (
    <div className="flex flex-col h-full">
      <Header
        crawlState={crawlState}
        onRefresh={startCrawl}
        onSettings={() => chrome.runtime.openOptionsPage()}
      />
      <SearchBar value={searchQuery} onChange={setSearchQuery} />
      {hasNews && (
        <label className="mx-4 mb-2 flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" checked={enabled} disabled={saving} onChange={event => void toggleRouting(event.target.checked)}
            className="accent-szu-red" />
          新闻分流
          <span className="ml-auto text-[11px] text-gray-500">
            {saveError ? "保存失败，请重试" : enabled ? changes + " 篇调整" : "显示原分类"}
          </span>
        </label>
      )}
      <CategoryTabs
        categories={categories}
        counts={categoryCounts}
        totalCount={totalCount}
        favoriteCount={favoriteCount}
        active={activeCategory}
        onSelect={setActiveCategory}
      />
      {loading ? (
        <div className="flex items-center justify-center py-16 text-gray-400">
          加载中...
        </div>
      ) : (
        <NoticeList
          articles={filteredArticles}
          expandedIds={expandedIds}
          personalMatches={personalMatches}
          onToggleExpand={toggleExpand}
          onReclassify={article => setReclassifyArticle(stored.find(item => item.id === article.id) ?? article)}
        />
      )}
      {reclassifyArticle && (
        <ReclassifyModal
          article={reclassifyArticle}
          categories={categories}
          onClose={() => setReclassifyArticle(null)}
        />
      )}
    </div>
  );
}
