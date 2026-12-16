import type { Page } from "playwright";

/** 点完候选客户后选范围：有「N 张一起换 / 只换这一张」就点其一；只有一张在范围里时没有这一步，直接进核对 */
export async function 选范围(page: Page, 全 = true): Promise<void> {
  const 钮 = page.getByTestId(全 ? "swap-all" : "swap-one");
  try { await 钮.waitFor({ timeout: 700 }); } catch { return; }
  await 钮.click();
}
