import type { Locator, Page } from "playwright";

/**
 * 单选下拉里选一项，确认真选上了才走。
 * 只点这一格自己的下拉（按输入框 id 对 aria-controls 指的那块），收起动画中的那块不算；这一格没开着就马上打开。
 * 下拉带进场动画，机器慢时点下去可能落空：没选上就再点（最多 20 秒）。
 */
export async function 选到(page: Page, 格: Locator, 字: string | RegExp) {
  // 传进来的可能是下拉本身、里面的输入框，或外面包的一层。先记住是哪个节点：按占位字找的，选上以后占位字没了就再也找不到
  const 节点 = await 格.evaluateHandle((e) => e.closest(".ant-select") ?? e.querySelector(".ant-select") ?? e);
  const 选上 = async () => {
    // 占位字不算：业务线那格的占位字就写着「内贸 / 外贸 / 暂不分配」，算进去等于没选也报选上
    const 文 = await 节点.evaluate((e) => {
      const 份 = e.cloneNode(true) as Element;
      份.querySelectorAll?.(".ant-select-placeholder, .ant-select-selection-placeholder").forEach((x) => x.remove());
      return 份.textContent ?? "";
    });
    return typeof 字 === "string" ? 文.includes(字) : 字.test(文);
  };
  const 号 = await 节点.evaluate((e) => (e as Element).querySelector("input[role=combobox]")?.id ?? "");
  const 自己的 = 号 ? `:has([id="${号}_list"])` : "";
  const 项 = page.locator(`.ant-select-dropdown:visible:not([class*="-leave"])${自己的} .ant-select-item-option`).filter({ hasText: 字 });
  // 认不出是哪一格的（不是 antd 下拉）：照旧按看不看得到这一项判
  const 开着 = async () => 号 ? 节点.evaluate((e) => (e as Element).classList.contains("ant-select-open")) : (await 项.count()) > 0;
  for (let 次 = 0; 次 < 10; 次++) {
    if (!(await 开着())) await 节点.asElement()!.click();
    await 项.click({ timeout: 2000 }).catch(() => {});
    for (let 等 = 0; 等 < 10; 等++) {
      if (await 选上()) {
        // 值先显示、下拉晚一拍才收：等它收了再走，不然紧接着再选这一格会当它还开着，白等 2 秒
        for (let 收 = 0; 收 < 20 && (await 开着()); 收++) await new Promise((r) => setTimeout(r, 50));
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`下拉里没选上「${字}」`);
}

/**
 * 选完不留选中值的下拉（批量条这类：选完就弹确认框，值退回占位字）：点到那一项、看到下拉收起就算数。
 * 点空了（下拉还开着）才再点，不会把选过的再选一遍。
 */
export async function 点到(page: Page, 格: Locator, 字: string | RegExp) {
  const 项 = page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").filter({ hasText: 字 }).first();
  if (!(await 项.isVisible())) await 格.click();
  for (let 次 = 0; 次 < 10; 次++) {
    const 点了 = await 项.click({ timeout: 2000 }).then(() => true, () => false);
    if (点了 && (await 项.waitFor({ state: "hidden", timeout: 2000 }).then(() => true, () => false))) return;
    if (!(await 项.isVisible())) await 格.click({ timeout: 2000 }).catch(() => {});
  }
  throw new Error(`下拉里没点到「${字}」`);
}

/**
 * 多选下拉里勾上一项：再点一次会取消，所以看到这一项已勾上才算数、勾上了就不再点。
 */
export async function 勾上(page: Page, 格: Locator, 字: string | RegExp) {
  const 项 = page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").filter({ hasText: 字 }).first();
  for (let 次 = 0; 次 < 10; 次++) {
    if (!(await 项.isVisible())) { await 格.click(); await 项.waitFor({ timeout: 2000 }).catch(() => {}); }
    const 勾了 = async () => (await 项.count()) > 0 && ((await 项.getAttribute("class").catch(() => "")) ?? "").includes("ant-select-item-option-selected");
    if (!(await 勾了())) await 项.click({ timeout: 2000 }).catch(() => {});
    for (let 等 = 0; 等 < 10; 等++) {
      if (await 勾了()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`多选下拉里没勾上「${字}」`);
}
