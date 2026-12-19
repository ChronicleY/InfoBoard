import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { audienceHint, inferIntent, routeArticle } from "../modules/classifier/intent";
import { classifyWithModel, trainClassifier } from "../modules/classifier/naiveBayes";
import { BUILTIN_CATEGORIES, type Article } from "../modules/types";

function article(title: string, categoryId: string): Article {
  return {
    title, categoryId, category: BUILTIN_CATEGORIES.find(c => c.id === categoryId)!.name,
    id: "fixture", summary: "", section: "", publisher: "", location: null, publishDate: "",
    url: "", favorite: false, competitionMatch: null, matchedKeywords: [], crawledAt: 0,
  };
}

const report = article("学院学子在创新大赛中荣获佳绩", "competition");
assert.equal(routeArticle(report, BUILTIN_CATEGORIES).categoryId, "news");
assert.equal(report.categoryId, "competition");
const locked = { ...report, manuallyClassified: true };
assert.equal(routeArticle(locked, BUILTIN_CATEGORIES), locked);
assert.equal(routeArticle(report, BUILTIN_CATEGORIES.filter(c => c.id !== "news")), report);
assert.equal(routeArticle(article("关于赴本地企业开展技术交流的通知", "international"), BUILTIN_CATEGORIES).categoryId, "research");
assert.equal(routeArticle(article("关于赴海外企业开展技术交流的通知", "international"), BUILTIN_CATEGORIES).categoryId, "international");
assert.equal(routeArticle(article("关于上报工作总结的通知", "news"), BUILTIN_CATEGORIES).categoryId, "other");
assert.equal(inferIntent("学院举办座谈会", "本次座谈会将于周三举行"), "notice");
assert.equal(inferIntent("上期活动回顾", "本期活动欢迎同学报名参加"), "notice");
assert.equal(inferIntent("大赛圆满落幕，欢迎报名省赛"), "notice");
assert.equal(inferIntent("关于公布大赛获奖名单的通知"), "notice");
assert.equal(inferIntent("学院将举办宣讲会"), "notice");
assert.equal(inferIntent("国际文化节"), "unknown");
assert.equal(audienceHint("教职工乒乓球联赛报名通知"), "教职工");
assert.equal(audienceHint("讲座", "参加对象：本科生、研究生。"), "本科生、研究生");
assert.equal(audienceHint("研究生院关于举办讲座的通知"), undefined);
console.log("Intent routing tests passed");

if (process.argv[2]) {
  const rows: { title: string; news: boolean | null }[] = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const model = trainClassifier([], 1);
  const counts = [[0, 0, 0, 0], [0, 0, 0, 0]];
  for (const row of rows) {
    if (row.news === null) continue;
    const base = article(row.title, "other");
    const result = classifyWithModel(base, model);
    const original = { ...base, categoryId: result.categoryId, category: result.category };
    [original, routeArticle(original, BUILTIN_CATEGORIES)].forEach((item, i) => {
      counts[i][Number(row.news) * 2 + Number(item.categoryId === "news")]++;
    });
  }
  console.log("Title-only bootstrap and routing [TN, FP, FN, TP]", counts);
}
