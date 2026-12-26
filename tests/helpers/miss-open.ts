import type { Page } from "playwright";
/** 缺必填默认收成一行（12-25 改版第 17 条）：要看小块、要点「去填」的用例先点「就地补齐」；已经展开就不动 */
export async function 展开缺项(page: Page) {
  const 钮 = page.locator(".proj-miss-toggle").first();
  await 钮.waitFor();
  if ((await 钮.getAttribute("aria-expanded")) === "false") await 钮.click();
}
