import type { Locator, Page } from "playwright";

/**
 * 单选下拉里选一项，确认真选上了才走。
 * 下拉带进场动画，机器慢时点下去可能落空：没选上就再点，下拉收了就再打开（最多 20 秒）。
 */
export async function 选到(page: Page, 格: Locator, 字: string) {
  const 选上 = 格.locator("xpath=ancestor::*[contains(concat(' ', @class, ' '), ' ant-select ')][1]").filter({ hasText: 字 });
  const 项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: 字 });
  for (let 次 = 0; 次 < 10; 次++) {
    if (!(await 项.count())) await 格.click();
    await 项.click({ timeout: 2000 }).catch(() => {});
    if (await 选上.waitFor({ timeout: 1000 }).then(() => true, () => false)) return;
  }
  throw new Error(`下拉里没选上「${字}」`);
}
