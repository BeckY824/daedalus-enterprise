/**
 * 财务核对表导出（T-0575；Even E-1424 / E-1425 二.1 / E-1435 / E-1436 三）。服务端专用，表结构在 recon-sheet.ts，xlsx 由浏览器拼（lib/xlsx-write.ts）。
 *   - 谁能导：和开票页同一道门（能用开票列表：系统管理员 + 开票名单里的财务），且「财务管理」开着；切换视图里不给导；导一次记一行导出日志。
 *   - 范围：开票页那一批 = 已成交条件（订单阶段、没删、不在公海，进行中或交付结清）；不受页面筛选影响，一次导全。
 *   - 数：客户、订单、合同金额、可开票金额、已开票金额走开票页同一个 开票行们of；结算底价走结算卡同一条可见规则；回款走 列回款们。这里不另算口径。
 *   - 币种不相加：主币种占数字格，别的币种写在「其他币种…」那一列。空 = 没填，0 = 填了 0。
 *   - 大表：先只取 id，再每 500 单一批取数，批与批之间让出进程。
 */
import { 读项目, 事务里读 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { recordAudit } from "@/lib/audit";
import { beijingDay, beijingWallIso } from "@/lib/business-clock";
import { 金额 } from "@/lib/currency";
import { 按主键取没删的 } from "@/lib/soft-delete-core";
import { 视图外部拒 } from "@/lib/biz-core/view-as";
import { 权限组织 } from "@/lib/biz-core/org";
import type { 组织 } from "@/lib/project-core/org-core";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import type { 工作表 } from "@/lib/xlsx-write";
import { 合同金额们of } from "@/lib/project/contracts-db";
import { 别币种们 } from "@/lib/project-core/contracts";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 读算法包 } from "@/packs/finance/lib/fee-algo";
import { 已成交条件, 开票行们of, 开票行选, 没权限话, 能用开票列表 } from "@/packs/finance/lib/invoice-list";
import { 列回款们, 当前回款 } from "@/packs/finance/lib/payment-db";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 已开票合计们of } from "@/packs/finance/lib/proof-db";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 看得到底价 } from "@/packs/finance/lib/settle-card";
import { 显示底价 } from "@/packs/finance/lib/commission";
import { 结算底价名 } from "@/lib/project-core/settle-names";
import { 隐底价开着 } from "@/lib/project-core/settle-pick-switch";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 页名, 底价头们, 底价币种头, 成表, 核对表版本, 编号头, 订单编号头, 见平台批次, 批次成表, 手续费头, type 格值 } from "@/packs/finance/lib/recon-sheet";
import { 平台单们, 批次分表 } from "@/packs/finance/lib/board/platform-show";

const prisma = 包库("财务");

export const 财务管理关着话 = "「财务管理」没打开，不能导出核对表";
/** 超过就不导、报出来：核对表少一截比导不出来更糟 */
export const 核对表上限 = 20_000;

export type 核对表结果 = { ok: true; 表们: 工作表[]; 文件名: string; 订单数: number } | { ok: false; error: string };

export async function 能导核对表(me: 谁): Promise<boolean> {
  return 结算开着() && (await 能用开票列表(me));
}

/** 金额取到分，和页面显示的位数一致，去掉浮点尾巴 */
const 分 = (n: number | null | undefined): number | null => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);
const 别币字 = (们: readonly { 币种: string; 数: number }[]): string | null => 们.map((x) => `${x.币种} ${金额(x.数, x.币种)}`).join("；") || null;
const 让一下 = () => new Promise<void>((r) => setImmediate(r));

type 行 = Record<string, 格值>;
export type 核对行们 = { 主表: 行[]; 回款: 行[]; 发票: 行[]; 合同: 行[] };

/**
 * 这些订单在核对表四页里的行（按 ids 的顺序）：导出和导回比对共用这一份取数，不另写第二套。不判身份、不看切换视图，调用方先判。
 * ids 里不在「已成交条件」里的，由调用方先滤掉。
 */
export async function 取核对行们(me: 谁, org: 组织 | null, ids: readonly string[], 现在: Date): Promise<核对行们> {
  const 看底价 = 看得到底价(me, org);
  const 多合同 = 多合同开着(), 凭证 = 凭证开着();
  const 主: 行[] = [], 回: 行[] = [], 票: 行[] = [], 合: 行[] = [];
  for (const 段 of 分片(ids)) {
    await 看全部(async () => {
      const 选 = { ...开票行选, deletedAt: true, settleAmount: true, settleCurrency: true, settleStatus: true } as const;
      const 源们 = await 分段查(段, (s) => 按主键取没删的(() => 读项目("财务").project.findMany({ where: { id: { in: s } }, select: 选 })), { 保序: (p) => p.id });
      const 源 = new Map(源们.map((p) => [p.id, p]));
      const { 行: 开票行 } = await 开票行们of(me, org, 源们, await 读算法包(源们.map((p) => p.id)), 现在);
      const 有 = 开票行.map((r) => r.id);
      const 合同计 = await 合同金额们of(源们);
      const 平台 = await 平台单们(有);
      const 发票计 = await 已开票合计们of(源们);
      const 回款们 = await 列回款们(有);
      const 底价 = new Map(!看底价 ? [] : (await 分段查(有, (s) => prisma.entCommission.findMany({ where: { projectId: { in: s } }, select: { projectId: true, basePrice: true, basePriceCurrency: true, fixedAt: true } }))).map((c) => [c.projectId, c]));
      const 序 = [{ createdAt: "asc" as const }, { id: "asc" as const }];
      const 合同行 = 多合同 ? await 分段查(有, (s) => 事务里读("财务", "金额", prisma).entProjectContract.findMany({ where: { projectId: { in: s } }, orderBy: 序 })) : [];
      const 发票行 = 凭证 ? await 分段查(有, (s) => prisma.entProjectInvoice.findMany({ where: { projectId: { in: s } }, orderBy: 序 })) : [];
      const 名 = new Map(开票行.map((r) => [r.id, { 客户: r.客户, "项目 / 订单": r.订单号 }]));
      const 位 = new Map(有.map((id, i) => [id, i]));
      const 按单 = <T extends { projectId: string }>(们: T[]) => 们.sort((a, b) => 位.get(a.projectId)! - 位.get(b.projectId)!);

      for (const r of 开票行) {
        const p = 源.get(r.id)!;
        const 款 = 当前回款(回款们.get(r.id) ?? []).map((x) => ({ 币种: x.币种, 数: x.合计 }));
        // 主币种 = 合同币种那一份，没有这一份才取金额最大的（当前回款 排在最前的）
        const 主款 = 款.find((x) => x.币种 === r.币种) ?? 款[0];
        const 底 = 底价.get(r.id);
        const 计 = 合同计.get(r.id), 开 = 发票计.get(r.id), 开币 = r.开票?.已开票币种 ?? null;
        主.push({
          ...名.get(r.id)!,
          合同金额: 分(r.合同金额), 合同币种: r.币种, // 金额全空也写：导回时靠它比有没有改过
          其他币种合同金额: 计?.来源 === "合同表" ? 别币字(别币种们(计)) : null,
          居间费: 分(p.brokerFee), 可开票金额: 分(r.可开票金额),
          结算金额: 分(p.settleAmount), 结算币种: p.settleAmount == null ? null : p.settleCurrency || p.currency,
          ...(看底价 ? { [结算底价名]: 分(显示底价(底)), [底价币种头]: !底 || 显示底价(底) == null ? null : 底.basePriceCurrency || p.currency } : {}),
          结算确认状态: p.settleStatus,
          回款合计: 分(主款?.数) ?? (平台.has(r.id) ? 见平台批次 : null), 回款币种: 主款?.币种 ?? null, 其他币种回款合计: 别币字(款.filter((x) => x !== 主款)),
          已开票金额: 平台.has(r.id) && !r.开票?.已开票金额 ? 见平台批次 : 分(r.开票?.已开票金额), 已开票币种: !r.开票?.已开票金额 && (平台.has(r.id) || r.开票?.已开票金额 == null) ? null : 开币, 其他币种已开票金额: 开?.来源 === "发票" ? 别币字(开.分币种.filter((x) => x.币种 !== 开币)) : null,
          [编号头]: r.id,
        });
        for (const x of 回款们.get(r.id) ?? []) 回.push({
          ...名.get(r.id)!, 回款日期: beijingDay(new Date(x.paidAt)), 回款金额: 分(x.amount), 回款币种: x.currency,
          [手续费头]: 分(x.bankFee ?? null), 汇率: x.fxRate ?? null, 财务确认: 凭证 ? (x.confirmedAt ? "已确认" : "未确认") : null, [编号头]: x.id, [订单编号头]: r.id,
        });
      }
      for (const x of 按单(发票行)) 票.push({ ...名.get(x.projectId)!, 发票号码: x.invoiceNo, 开票日期: x.invoiceDate && beijingDay(x.invoiceDate), 发票金额: 分(x.amount), 发票币种: x.currency, 状态: x.voidedAt ? "作废" : "有效", [编号头]: x.id, [订单编号头]: x.projectId });
      for (const x of 按单(合同行)) 合.push({ ...名.get(x.projectId)!, 合同号: x.contractNo, 合同类型: x.kind, 合同金额: 分(x.amount), 合同币种: x.currency, 状态: x.status, [编号头]: x.id, [订单编号头]: x.projectId });
    });
    await 让一下();
  }
  return { 主表: 主, 回款: 回, 发票: 票, 合同: 合 };
}

export async function 导出核对表(me: 谁 & { name: string }, 现在: Date = new Date()): Promise<核对表结果> {
  if (!(await 能用开票列表(me))) return { ok: false, error: 没权限话 };
  if (!结算开着()) return { ok: false, error: 财务管理关着话 };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  const org = await 权限组织();
  const 看底价 = 看得到底价(me, org);
  const 多合同 = 多合同开着(), 凭证 = 凭证开着(), 汇率 = 回款汇率开着();

  const ids = (await 看全部(() => 读项目("财务").project.findMany({ where: 已成交条件, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 核对表上限 + 1, select: { id: true } }))).map((p) => p.id);
  if (ids.length > 核对表上限) return { ok: false, error: `订单超过 ${核对表上限.toLocaleString("en-US")} 笔，一次导不完，请联系系统管理员` };

  const { 主表: 主, 回款: 回, 发票: 票, 合同: 合 } = await 取核对行们(me, org, ids, 现在);

  const 刻 = beijingWallIso(现在);
  const 说明: string[][] = [
    ["导出时间", `北京时间 ${刻.slice(0, 10)} ${刻.slice(11, 16)}`],
    ["导出人", me.name],
    ["范围", "已成交的订单，和「开票」页同一批：进行中和交付结清的都在，公海里的、已删除的、丢单和异常状态的不在"],
    ["条数", `订单 ${主.length}、回款 ${回.length}、发票 ${票.length}、合同 ${合.length}`],
    ["怎么填", "只填黄底的格。白底是系统现在的数，对的就空着，不对的在旁边「改成」里写正确的数。白底的格和最后几列编号请不要改"],
    ["不改和清空", "「改成」空着 = 不改，不会清空。想把一格清空，写在备注里，由财务在页面上清"],
    ["财务确认", "三种写法：有凭证的选「已确认」；现金收的、没有凭证，选「已确认（现金，没有凭证）」；凭证以后补，选「已确认（凭证后补）」"],
    ["作废", "发票、合同要作废，在「状态（改成）」选「作废」，原因写在同一行的备注里，不写原因不作废；作废的那一行别的格不要再改"],
    ["币种怎么写", "写代码，比如 CNY、USD；下拉里没有的币种也可以写代码"],
    ["空和 0", "白底空着 = 系统里没填；0 = 系统里填的就是 0"],
    ["币种", `不同币种不相加。居间费、可开票金额按合同币种（合同金额空着时，合同币种写的是项目币种）${看底价 ? `；${结算底价名}的「改成」按结算币种填` : ""}`],
    ["日期", "写成 年-月-日，按北京时间"],
    ["回款合计", "由「回款明细」加出来，没减退款；要改请改明细"],
    [手续费头, "财务在项目页记的，只给看：在这张表里改它不会写进系统"],
    ["合同和发票", "有多份合同、或已经录了发票的订单，请在对应的明细页里改"],
    ["漏记的", "系统里没有的回款、发票、合同，先写在主表这一单的备注里"],
    ...(多合同 || 凭证 ? [["全部作废", [多合同 && "录过合同、但全部作废的订单，合同金额写 0", 凭证 && "录过发票、但全部作废的订单，已开票金额写 0"].filter(Boolean).join("；") + "。这个 0 不是填的，作废的那几份在明细页里"]] : []),
    // 隐藏结算底价开着：整份表（含说明页）一个字不提。看不到底价的人 = 能填结算的人以外，开着时一律在藏的范围里（commission-db.ts 底价对我隐藏）
    ...(看底价 || 隐底价开着() ? [] : [[结算底价名, "这次没有列出：你没有填结算的权限"]]),
    ...(多合同 ? [] : [["合同明细", "「多合同」还没打开，这一页是空的，合同金额在主表里核"]]),
    ...(凭证 ? [] : [["发票明细", "「发票与回款凭证的财务确认」还没打开，发票明细是空的，回款明细里的「财务确认」也空着，已开票金额在主表里核"]]),
    ...(汇率 ? [] : [["汇率", "「回款汇率」还没打开，回款明细里的汇率空着"]]),
    ["表格版本", String(核对表版本)],
  ];
  await recordAudit({
    user: me, action: "export", entity: "ReconSheet",
    summary: `导出财务核对表：订单 ${主.length} 笔、回款 ${回.length} 笔、发票 ${票.length} 张、合同 ${合.length} 份`,
    detail: { 订单: 主.length, 回款: 回.length, 发票: 票.length, 合同: 合.length, 多合同, 凭证, 汇率, 含底价: 看底价, 版本: 核对表版本 },
  });
  const 批行 = await 批次分表(主.map((r) => String(r[编号头])));
  return {
    ok: true, 订单数: 主.length, 文件名: `财务核对表-${刻.slice(0, 10).replace(/-/g, "")}-${刻.slice(11, 16).replace(":", "")}.xlsx`,
    表们: [
      成表("主表", 主, 看底价 ? [] : 底价头们), 成表("回款", 回), 成表("发票", 票), 成表("合同", 合),
      ...(批行.length ? [批次成表(批行)] : []),
      { 名: 页名.说明, 表头: ["项", "说明"], 行: 说明, 列宽: [14, 110], 列式: [{ 型: "文字" }, { 型: "文字" }] },
    ],
  };
}
