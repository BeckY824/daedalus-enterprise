/**
 * 功能使用计数 · 整页「打开」地址表（1215A-15b）：地址模式 → 功能键 + 名。浏览器的 PageOpenCount（layout 里一处）只 import 这个小文件，
 * 不带登记表全文进首屏。:x = 任意一段。登记表（use-count-registry.ts）把这里的每一行并进去（带开关的在登记表里补开关）；
 * 守卫（tests/ent-use-count.test.ts）：(app) 下每个 page.tsx 路由、左栏每个入口都要在这里有一行。
 */
export const 页面表: readonly (readonly [键: string, 页: string, 名: string])[] = [
  ["page-dashboard", "/dashboard", "打开首页"],
  ["page-customers", "/customers", "打开客户列表"],
  ["page-cust-detail", "/customers/:id", "打开客户详情"],
  ["page-cust-dupes", "/customers/dupes", "打开重复客户页"],
  ["page-cust-merge", "/customers/merge-requests", "打开合并申请页"],
  ["page-projects", "/projects", "打开项目列表"],
  ["page-proj-detail", "/projects/:id", "打开项目详情"],
  ["page-proj-attach", "/projects/attach", "打开重复客户处理页"],
  ["page-proj-cold", "/projects/cold", "打开冷项目页"],
  ["page-proj-handover", "/projects/handover", "打开交接页"],
  ["page-pool", "/pool", "打开公海"],
  ["page-pool-approvals", "/pool/approvals", "打开公海审批"],
  ["page-leads", "/leads", "打开新线索"],
  ["page-plans", "/follow-ups/plans", "打开跟进计划"],
  ["page-overview", "/overview", "打开看板 / 复盘"],
  ["page-channels", "/channels", "打开渠道"],
  ["page-invoicing", "/invoicing", "打开开票"],
  ["page-settings", "/settings", "打开设置"],
  ["page-line-fixes", "/line-fixes", "打开分错业务线确认页"],
  ["page-delete-requests", "/delete-requests", "打开删除申请页"],
  ["page-shipping", "/shipping", "打开发货待办"],
  ["page-contacts", "/contacts", "打开联系人"],
  ["page-messages", "/messages", "打开消息"],
  ["page-coach-desk", "/coach-desk", "打开教练台"],
  ["page-coach-preview", "/coach-preview", "打开教练预览"],
  ["page-skill-score", "/skill-score", "打开能力矩阵"],
  ["page-script-library", "/script-library", "打开话术库"],
  ["page-objections", "/objections", "打开异议库"],
  ["page-feishu-inbox", "/feishu-inbox", "打开飞书收件"],
] as const;

/** 地址 → 页面功能键（没登记的页 = null）。精确按段匹配，:x 当任意一段；纯函数 */
export function 页面功能(pathname: string): string | null {
  const 段 = pathname.split("?")[0].split("/").filter(Boolean);
  // 写死的段（/customers/dupes）先于 :x（/customers/:id）：两遍，第一遍只认没有 :x 的
  for (const 允许参数 of [false, true]) {
    for (const [键, 页] of 页面表) {
      const 模 = 页.split("/").filter(Boolean);
      if (!允许参数 && 页.includes(":")) continue;
      if (模.length === 段.length && 模.every((m, i) => (允许参数 && m[0] === ":") || m === 段[i])) return 键;
    }
  }
  return null;
}
