import type { Article, CategoryDef } from "../types";

export function titleSignals(raw: string) {
  const title = raw.normalize("NFKC");
  return {
    administrative: /通知|公告|公示|名单|温馨提[示醒]|预警|征求意见|办事指南|遴选|结果公布|公布.{0,12}结果/.test(title),
    invitation: /报名|招募|申报|征集|欢迎|邀您|邀请函|预约|预告|即将|将于|拟于|(?:将|拟|计划)(?:举办|举行|召开|开展)|定于|招标|问卷|试用|请于|敬请/.test(title),
    completed: /圆满|顺利(?:举行|开展|举办|召开|闭幕|结束|完成)|成功(?:举办|召开|举行|开展|落幕)|落幕|收官|闭幕|拉开帷幕|结营啦/.test(title),
    result: /喜报|捷报|荣获|斩获|获评|获批|夺冠|摘得|获.{0,16}(?:等奖|佳绩|殊荣)|取得.{0,6}突破/.test(title),
    recap: /(?:活动|比赛|讲座|赛事|会议|论坛|精彩|集锦)回顾|简讯|纪实|侧记/.test(title),
    report: /(?:我校|我院|大学|学院|学部|医院|中心|公司|协会|党委|保障部|一行).{0,22}(?:召开|举行|到访|到校|赴.{1,14}开展|开展|举办|签署|走进)/.test(title),
  };
}

export function inferIntent(title: string, body = "") {
  const s = titleSignals(title);
  // Action in the current issue takes precedence over a historical introduction.
  if (s.administrative || s.invitation ||
      /请[^。！？\n]{0,35}(提交|报送|填写|报名|申报|反馈|办理|登录)|现(?:面向.{0,20})?(招募|征集|开放报名)|报名方式[：:]|如有异议|欢迎.{0,12}(报名|参加|预约|咨询)|(?:将于|拟于|定于).{0,30}(举行|举办|召开|开展)/.test(body)) {
    return "notice";
  }
  if (s.completed || s.result || s.recap) return "news";
  if (s.report && !/^(关于|转发)|安排|方案|计划|指南|日程|如何/.test(title)) return "news";
  return "unknown";
}

// Only show an audience when explicitly named. Do not infer eligibility from the publisher.
export function audienceHint(title: string, body = ""): string | undefined {
  const audience = body.match(/(?:报名对象|参加对象|面向|仅限|限于|适用对象)[：:为是\s]*([^。；;\n]{1,40})/)?.[1]
    ?? title.match(/(?:面向|仅限)([^。，,]{1,24})/)?.[1];
  if (!audience) return /教职工.{0,8}(?:联赛|运动会|比赛|培训)/.test(title) ? "教职工" : undefined;
  if (/全校师生|全体师生/.test(audience)) return "全体师生";
  const groups = [];
  if (/本科生/.test(audience)) groups.push("本科生");
  if (/研究生|硕士生|博士生/.test(audience)) groups.push("研究生");
  if (/教职工|在职教师/.test(audience)) groups.push("教职工");
  return groups.join("、") || undefined;
}

export function routeArticle(article: Article, categories: CategoryDef[]): Article {
  if (article.manuallyClassified) return article;
  const news = categories.find(c => c.id === "news");
  if (!news) return article;
  const body = article.bodyText || article.summary;
  const intent = inferIntent(article.title, body);
  const audience = audienceHint(article.title, body);
  const original = article.categoryId ?? categories.find(c => c.name === article.category)?.id;
  let target = original;
  if (intent === "news") target = "news";
  else if (intent === "notice" && original === "news") target = "other";
  if (intent !== "news" && (original === "international" || original === "news" || original === "other")) {
    if (/技术交流|科研项目|项目申报/.test(article.title) && !/国际|境外|海外|出国|留学|交换生/.test(article.title)) target = "research";
    else if (intent === "notice" && /竞赛|比赛|大赛|联赛/.test(article.title)) target = "competition";
  }
  const next = categories.find(c => c.id === target);
  if (!next || target === original) return audience ? { ...article, audienceHint: audience } : article;
  return {
    ...article,
    audienceHint: audience,
    routingLabel: article.category + " → " + next.name,
    category: next.name,
    categoryId: next.id,
    needsReview: target === "other" || article.needsReview,
    competitionMatch: target === "competition" ? article.competitionMatch : null };
}
