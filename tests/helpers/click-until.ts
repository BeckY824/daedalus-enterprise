import { expect } from "vitest";
import type { Locator, Page } from "playwright";

/*
  T-1303：机器慢时，刚开的下拉面板还在定位、展开，这时点下去会落空。做法是「看结果、没成就再来」。
  先读再点：已经成了就一下都不点（勾选框、下拉钮再点一次会切回去）。总限内一直不成照样红。
*/
export async function 点到成(点: () => Promise<unknown>, 成了: () => Promise<boolean>, 总限 = 15_000) {
  await expect.poll(async () => {
    if (await 成了()) return true;
    let 错 = "";
    await 点().catch((e: Error) => { 错 = e.message.split("\n")[0]; });
    // 点完给页面一点时间画出来，别马上又点一次
    await expect.poll(成了, { timeout: 1_000 }).toBe(true).catch(() => {});
    return (await 成了()) || 错 || false;
  }, { timeout: 总限 }).toBe(true);
}

const 限 = { timeout: 3_000 };

/** 点钮开面板、勾上一项（DataList 的「列」菜单这类）；已经勾着的不动 */
export async function 开面板勾选(page: Page, 钮: Locator, 层: Locator, 名: string) {
  const 框 = 层.getByRole("checkbox", { name: 名, exact: true });
  await 点到成(async () => { if (!(await 层.isVisible())) await 钮.click(限); }, () => 层.isVisible());
  await 点到成(async () => {
    if (!(await 层.isVisible())) await 钮.click(限);
    if (!(await 框.isChecked(限))) await 层.getByText(名, { exact: true }).click(限);
  }, async () => (await 框.count()) === 1 && (await 框.isChecked(限)));
}

/** antd Select 选一项（按选项 title）；格里已经是它就不动 */
export async function 下拉选(page: Page, 格: Locator, 名: string) {
  const 项 = page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").getByTitle(名);
  await 点到成(async () => {
    if (!(await 项.isVisible())) await 格.locator(".ant-select").click(限);
    await 项.click(限);
  }, async () => (await 格.locator(".ant-select").innerText(限)).includes(名));
}
