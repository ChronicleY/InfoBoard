/**
 * The server redirected somewhere we did not expect (deleted post, anti-bot
 * interstitial, http→https bounce, …). This is NOT necessarily a login failure,
 * so callers that fetch individual articles must treat it as a skip rather than
 * tearing down the whole crawl.
 */
export class BoardRedirectError extends Error {
  constructor(url: string) {
    super(`Unexpected redirect while fetching ${url}`);
    this.name = "BoardRedirectError";
  }
}

// Chromium returns an opaque-redirect response (status 0, unreadable headers)
// for redirect:"manual" fetches, so a redirect can only be detected by type/status.
function isRedirectResponse(response: Response): boolean {
  return (
    response.type === "opaqueredirect" ||
    response.status === 0 ||
    (response.status >= 300 && response.status < 400)
  );
}

function decodeBoardHtml(buffer: ArrayBuffer): string {
  // The board serves GB2312/GBK. Decode with GBK first, fall back to UTF-8 when
  // the page turns out to be unicode (lots of replacement characters).
  let html = new TextDecoder("gbk", { fatal: false }).decode(buffer);
  const replacementCount = (html.match(/\uFFFD/g) || []).length;
  if (replacementCount > 5) {
    html = new TextDecoder("utf-8").decode(buffer);
  }
  return html;
}

export const BOARD_HOME = "https://www1.szu.edu.cn/board/";

export async function fetchBoardPage(url: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        credentials: "include", redirect: "manual", signal: controller.signal,
      });
      if (isRedirectResponse(response)) throw new BoardRedirectError(url);
      if (!response.ok) {
        if (!attempt && response.status >= 500) continue;
        throw new Error("公文通请求失败，HTTP " + response.status);
      }
      return decodeBoardHtml(await response.arrayBuffer());
    } catch (error) {
      if (controller.signal.aborted || error instanceof TypeError) {
        if (!attempt) continue;
        throw new Error("无法连接公文通，请检查网络后重试");
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

// Only a redirect on the board home page is a login signal.
export async function sessionExpired(): Promise<boolean> {
  try {
    await fetchBoardPage(BOARD_HOME);
    return false;
  } catch (error) {
    return error instanceof BoardRedirectError;
  }
}
