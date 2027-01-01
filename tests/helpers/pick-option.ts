import type { Locator, Page } from "playwright";

/**
 * 单选下拉里选一项，确认真选上了才走。
 * 下拉带进场动画，机器慢时点下去可能落空：没选上就再点，下拉收了就再打开（最多 20 秒）。
 */
export async function 选到(page: Page, 格: Locator, 字: string | RegExp) {
  // 传进来的可能是下拉本身、里面的输入框，或外面包的一层。先记住是哪个节点：按占位字找的，选上以后占位字没了就再也找不到
  const 节点 = await 格.evaluateHandle((e) => e.closest(".ant-select") ?? e.querySelector(".ant-select") ?? e);
  const 选上 = async () => {
    const 文 = await 节点.evaluate((e) => e.textContent ?? "");
    return typeof 字 === "string" ? 文.includes(字) : 字.test(文);
  };
  const 项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: 字 });
  for (let 次 = 0; 次 < 10; 次++) {
    if (!(await 项.count())) await 节点.asElement()!.click();
    await 项.click({ timeout: 2000 }).catch(() => {});
    for (let 等 = 0; 等 < 10; 等++) {
      if (await 选上()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`下拉里没选上「${字}」`);
}
