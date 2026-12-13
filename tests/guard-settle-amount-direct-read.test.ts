/**
 * 静态守卫：直接读合同金额 / 项目金额的文件要登记（新增的必须经唯一函数 order-amount.ts）。
 * 原在 ent-settle-base.test.ts 末尾；1214A-10 拆出来不连库，进 hooks/static-guards.txt 整档，漏登记发车前就红。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const ROOT = path.resolve(__dirname, "..");

describe("静态守卫：直接读 contractAmount 的文件，新增的必须经唯一函数（order-amount.ts）", () => {
  /**
   * 现存没接的（2026-12-12 开工时 ent/main 实查）：钉在这里，注明归哪张单。接上之后从这里删（守卫会要求你删：名单里的文件如果已经 import order-amount 就红）。
   * B = 读接线单（看板 / 列表 / 复盘 / 首页 AI / 客户页小列表）；C = 写 + 权限 + 导入单；D = 界面单；不改 = 有理由不走（写在后面）。
   */
  const 白名单: Record<string, string> = {
    "src/app/(app)/customers/[id]/history-data.ts": "C：历史变更要认新动作名；B 单核过：select 带金额但项目块只列名字 / 阶段 / 条数，不展示金额，不接",
    "src/app/(app)/projects/actions.ts": "C：写入口（预计成交金额订单阶段只读的服务端拦），不是展示",
    "src/app/(app)/projects/[id]/load.ts": "D：详情页「合同与财务」那组（结算 / 状态 / 已开票金额行），D 单加行",
    "src/app/(app)/projects/[id]/ProjectDetail.tsx": "D：同上，界面单",
    "src/app/(app)/projects/[id]/ProjectTeam.tsx": "D：编辑项目弹窗，订单阶段预计成交金额置灰，界面单",
    "src/app/(app)/invoicing/InvoicingView.tsx": "D：财务页加列，界面单",
    "src/lib/project/invoice-list.ts": "D：财务页取数，加结算 / 已开票金额 / 开票%",
    "src/lib/project/invoice-amount.ts": "不改：可开票金额按合同金额算（开票口径，和展示金额无关）",
    "src/lib/project/invoice-adjust.ts": "不改：财务手改可开票金额，开票口径",
    "src/lib/project/invoiced.ts": "不改：勾已开票的写入口，开票口径（C 单只在合并拦截处加条件）",
    "src/lib/agent/query.ts": "不改（B 单审后更正）：这里只是通用查询的列字典（登记原始列「商机金额」「合同金额」，不取数、不求和）；开着「财务管理」时每行的订单金额 / 订单币种 / 金额来源和合计，都在 tools.ts 的 query_records 里按统一取法算（只读创建人的行不给），合计另走 query_metric；所以字典本身不接",
    "src/lib/enterprise/field-perm-table.ts": "不改：字段权限的字段名叫法表，不取数",
    "src/lib/enterprise-import/project-target.ts": "C：导入写入，订单阶段预计成交金额跳过",
    "src/lib/enterprise-import/types.ts": "C：导入类型",
    "src/lib/enterprise-import/clean.ts": "C：导入清洗",
    "src/lib/enterprise-import/mapping.ts": "C：导入列映射",
    "src/lib/project/profile-rules.ts": "C：项目资料字段规则（写）",
    "src/lib/project/inline-edit.ts": "C：就地改（写）",
    "src/lib/project/db.ts": "C：改项目字段的服务端（写），订单阶段预计成交金额只读在这里拦",
    "src/lib/project/required.ts": "不改：必填「金额」发生在赢单前（拆单第 3 节）",
    "src/lib/project/required-fill.ts": "不改：同上",
    "src/lib/project/review-extras.ts": "不改（B 单核过）：复盘待办的回款判断，按合同金额算应收（回款口径），不是展示金额；第二刀回款凭证再议",
    "src/lib/project/review-extras-db.ts": "不改（B 单核过）：同上（取合同金额 / 币种给回款判断）",
    "src/lib/project/history-deal-fill.ts": "不改：历史成交无合同补合同金额的脚本入口，只认合同金额",
    "src/lib/project/amount-pending.ts": "不改：金额待核标记，管预计成交金额，和结算无关（拆单第 3 节）",
    "src/lib/project/system-created.ts": "不改：判定「历史成交・无合同」（来源 + 订单阶段 + 合同金额空），只认合同金额",
    "src/lib/tenant/credits.ts": "误中：AI 点数充值表的 _sum amount，不是项目金额",
    "src/lib/tenant/admin-credits.ts": "误中：同上",
    "scripts/ent-history-deal-fill-report.cjs": "不改：历史成交无合同补合同金额的只读报告，只认合同金额",
    "scripts/ent-settle-diff.cjs": "不改：差额脚本，故意同时算「改前（预计成交金额）」和「改后（结算 → 合同 → 预计）」两套，对比用（B 单，只读）",
    // 守卫补扫单独的 amount: true 后新命中的（12-12 审查 A 单）：都不是项目金额
    "src/app/(app)/customers/actions.ts": "误中：签约记录 / 商机（客户层）的 amount，不是项目金额",
    "src/app/(app)/customers/query.ts": "误中：客户列表的签约记录 amount",
    "src/app/(app)/customers/[id]/ai.ts": "误中：客户详情 AI 取签约记录 amount",
    "src/app/(app)/dashboard/page.tsx": "不改：首页「本月签约」读旧签约表 contract.amount，不是项目金额（拆单第 3 节，上线前在 3703 核一眼）",
    "src/app/(app)/overview/data.ts": "误中：团队版复盘读签约表 contract.amount",
    "src/app/(app)/channels/ai.ts": "误中：渠道 AI 取签约记录 amount",
    "src/lib/enterprise/merge-request.ts": "误中：项目回款（entProjectPayment）的 amount，不是项目金额",
    "src/lib/agent/project-tools.ts": "误中：项目回款的 amount",
    "src/lib/enterprise-import/apply.ts": "C：导入写入侧；这里命中的 amount: true 是商机预览读数，不是展示金额",
    "src/lib/project/amount-mask.ts": "遮金额（E-1266）：只把金额 / 合同金额 / 结算各列在读出来的行上清零，不取数、不做展示（并车 1213-t2）",
  };
  const 命中 = /contractAmount|_sum: ?\{ ?(amount|contractAmount)|\bamount: true/;
  function 扫(dir: string, out: string[] = []): string[] {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "generated" && e.name !== "node_modules" && e.name !== "handson") 扫(f, out); }
      else if (/\.(ts|tsx|cjs|mjs)$/.test(e.name)) out.push(f);
    }
    return out;
  }
  // 补扫 scripts/（12-12 审查 A 单：脚本里自己取项目金额也要登记）
  const 全 = [...扫(path.join(ROOT, "src")), ...扫(path.join(ROOT, "scripts"))].map((f) => ({ 相对: path.relative(ROOT, f), 文: fs.readFileSync(f, "utf8") }));
  const 已接仍直读: Record<string, { 处: number; 因: string }> = {
    "src/app/(app)/customers/[id]/project-zone.ts": { 处: 2, 因: "客户页项目列表 select（结算三列随开关一起带上，展示走唯一函数）；清看不到项目的金额里置空合同金额（遮钱，不取数）" },
    "src/app/(app)/overview/project-stats.ts": { 处: 9, 因: "类型 / 内存分组的 _sum.amount 结构（已是展示金额）、后售行 select（随开关带结算三列）、遮金额分组的组类型（E-1266，遮的那批记 0），取数都经唯一函数与 SQL 孪生" },
    "src/lib/enterprise/channel-stats-db.ts": { 处: 2, 因: "取渠道底 select（随开关带结算三列，合计走 合计金额）；渠道投入表 amount 不是项目金额" },
    "src/lib/agent/tools.ts": { 处: 9, 因: "签约记录 / 回款表 amount 不是项目金额（6 处）；创建人遮钱列名单；list_projects select 随开关带结算三列；创建人只读遮钱（含结算三列）" },
    "src/lib/project/commission-db.ts": { 处: 3, 因: "固定实际提成的 select 与参数类型、固定实际提成函数的项目参数类型（67C 第三轮带币种）：固定时的成交金额口径归 C 单（加「已确认」门），读卡已走 订单展示金额含来源" },
    "src/lib/project/settle-history.ts": { 处: 8, 因: "67E 历史迁移脚本：按 amount / 合同金额分档写结算列（只读旧列、不做展示），只在迁移时跑一次，不是各处金额的取数入口" },
    "src/lib/project/list.ts": { 处: 5, 因: "后筛候选 / 取全 select（随开关带结算三列）、流失拆列（线索阶段，不是订单展示）、创建人遮钱、行映射（开着才带结算三列、创建人只读置空）" },
    "src/lib/report-run.ts": { 处: 2, 因: "签约表 contract.amount（团队版，不是项目金额）一处；企业版按项目的 select 里 amount 与 合计金额列of(开) 并列，开着时金额走统一取法（期间口径不变）" },
    "src/lib/project/board.ts": { 处: 1, 因: "卡片类型声明" },
    "src/lib/review/metrics.ts": { 处: 4, 因: "回款：应收 = 合同金额 − 已回款，是回款口径不是展示金额；第二刀回款凭证上线后再议是否改按结算（B 单定：第一刀不接，需总控 / Even 确认）" },
  };
  const 直读行数 = (文: string) => 文.split("\n").filter((l) => 命中.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l)).length;
  const 引唯一函数 = (文: string) => /from ["'](?:@\/lib\/project|\.)\/order-amount["']/.test(文);

  it("读 contractAmount / 合计项目金额的文件：要么 import order-amount，要么在白名单（新增的不许悄悄自己取）", () => {
    const 野 = 全.filter((x) => 命中.test(x.文) && !引唯一函数(x.文) && x.相对 !== "src/lib/project/order-amount.ts" && !(x.相对 in 白名单)).map((x) => x.相对);
    expect(野, "新增文件直接读合同金额 / 项目金额做展示或合计：改走 lib/project/order-amount.ts，写入 / 非展示的才进白名单并写明理由").toEqual([]);
  });
  it("白名单不许发霉：名单里的文件都还在、还命中、还没接唯一函数（接上了就从名单删）", () => {
    const 有 = new Map(全.map((x) => [x.相对, x]));
    const 坏: string[] = [];
    for (const k of Object.keys(白名单)) {
      const x = 有.get(k);
      if (!x) 坏.push(`${k}：文件不在了`);
      else if (!命中.test(x.文)) 坏.push(`${k}：已不再读合同金额，从白名单删掉`);
      else if (引唯一函数(x.文)) 坏.push(`${k}：已经走唯一函数，从白名单删掉`);
    }
    expect(坏).toEqual([]);
    for (const [k, 因] of Object.entries(白名单)) expect(因.length, k).toBeGreaterThan(3);
  });
  it("已接文件也逐处登记：import 了唯一函数不等于整个放行——每个文件里仍直读 contractAmount / amount 的处数钉住，多一处就红（要写理由）", () => {
    const 实: Record<string, number> = {};
    for (const x of 全) if (引唯一函数(x.文) && x.相对 !== "src/lib/project/order-amount.ts" && 直读行数(x.文) > 0) 实[x.相对] = 直读行数(x.文);
    expect(实).toEqual(Object.fromEntries(Object.entries(已接仍直读).map(([k, v]) => [k, v.处])));
    for (const [k, v] of Object.entries(已接仍直读)) expect(v.因.length, k).toBeGreaterThan(5);
  });
  it("已经走唯一函数的文件不许绕回：它们不再手写「合同金额优先」那套（contractAmount ?? / != null 取数）", () => {
    const 已接 = 全.filter((x) => 引唯一函数(x.文) && x.相对 !== "src/lib/project/order-amount.ts");
    expect(已接.length).toBeGreaterThan(5);
    // 只看最典型的手写取法：`contractAmount != null ? … : …amount`；这些文件现在都没有
    const 手写 = 已接.filter((x) => /contractAmount\s*(!=|!==)\s*null\s*\?/.test(x.文)).map((x) => x.相对);
    expect(手写).toEqual([]);
  });
});
