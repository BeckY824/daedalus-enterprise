/**
 * 财务包的「这条通知还要不要办」（T-1704 甲二，从 enterprise/notice-live.ts 原样搬来）。经 src/packs/assembly.ts 登记给底座
 */
import { 查通知 } from "@/lib/pack-write/notice";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 只留最新, type 现况条 as 条, type 通知判, type 段, type 项目行 } from "@/lib/pack-slots";
import { 只看, 要办, 已办, 问号, 单状态 } from "@/lib/enterprise/notice-live-base";
import { 读组织 } from "@/lib/enterprise/org";
import { 在职负责人或上级 } from "@/lib/project-core/org-core";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 关着办不了, 财务关着话 } from "@/lib/enterprise/finance-off";
import { 发货旧的, 财务事现况, 财务事键式 } from "@/packs/finance/lib/notice-live-money";
import { 能判待判定 } from "@/packs/finance/lib/commission-db";
import { 财务合并行式, 财务要办的提醒 } from "@/packs/finance/lib/board/remind-live";
import { 待核取消们 } from "@/packs/finance/lib/board/cancel-pending";
import { 平台待核取消们, 待确认退货们 } from "@/packs/finance/lib/board/platform-todo";
import { 还等重提的 } from "@/packs/finance/lib/board/invoice-ask-again";
import { 退回凭证现况 } from "@/packs/finance/lib/board/proof-return-live";
import { 已取消项目 } from "@/lib/project/finance-board/states";
import { 丢了 } from "@/packs/finance/lib/board/change-guard";
import { 读比价汇率 } from "@/lib/project/finance-board/price-words";
import { 叫车接着办现况 } from "@/packs/finance/lib/board/notice-ship";

const prisma = 包库("财务");

const 在走 = (p?: 项目行) => !!p && !p.result && !p.pooledAt;
const 真 = (v: string | null) => v === "1" || v === "true";

const 键式: 通知判["键式"] = [
  ["叫车", /^ship-verdict:([^:]+):(\d+):岗$/], // 不带「:岗」的是告诉负责人的结果
  ["接着办", /^ship-resume:([^:]+):\d+$/],
  ["财务合并", 财务合并行式], // 按天合并的财务催办行，编号那段是哪一天
  ["开票", /^invoice-ask:([^:]+)$/],
  ["开票退回", /^invoice-ask-return:([^:]+)$/],
  ["接手开票", /^invoice-ask-taken:([^:]+):/], // 一串项目 id
  ["凭证退回", /^proof-return:([^:]+)$/],
  ["退款", /^refund-new:([^:]+)$/],
  ["到账", /^pay-confirm:([^:]+)$/],
  ["平台到账", /^plat-pay:([^:]+)$/],
  ["结算", /^settle-todo:([^:]+):\d+$/],
  ["取消", /^cancel-todo:([^:]+):\d+$/],
  ["平台取消", /^plat-cancel:([^:]+):\d+$/],
  ["退货", /^plat-return:([^:]+):\d+$/],
  ["合同", /^contract-change:([^:]+):(待审|待重审|已同意):\d+(?::接手)?$/],
  ["放行", /^ship-ask:([^:]+):\d+$/],
  ["备货", /^ship-(?:ready-ask|goods|reready):([^:]+)(?::.*)?$/],
  ["停下", /^ship-stop:([^:]+):\d+$/],
  ["代办", /^ship-admin:([^:]+):([^:]+):\d+$/],
  ["底价", /^price-(?:need|ask):([^:]+)(?::.*)?$/],
  ["汇率", /^price-rate:([^:]+):([A-Z,]+):[^:]+$/],
  ["待判定", /^commission-pending:([^:]+):(\d+)$/],
  ["提成底价", /^commission-base-price:([^:]+)$/],
  ...财务事键式,
];

export const 财务通知判: 通知判 = {
  包: "财务",
  键式,
  种类: ["财务提醒"],
  没装时: { 态: "只看", 话: 财务关着话 },
  段: (件们): 段[] => [
    { t: "invoice", ids: 件们("开票"), id: `r."id" || ''`, s: "r.status", by: "r.handledById", from: `EntInvoiceRequest r JOIN Project p ON p."id" = r."projectId"`, 尾: { sql: `r."id" IN (${问号(件们("开票").length)}) AND p."deletedAt" IS NULL`, 参: [] } },
    { t: "askback", ids: 件们("开票退回"), id: "id", s: "projectId", from: "EntInvoiceRequest" },
    { t: "refund", ids: 件们("退款"), id: `r."id" || ''`, s: "r.status", by: "r.confirmedById", from: `EntRefund r JOIN Project p ON p."id" = r."projectId"`, 尾: { sql: `r."id" IN (${问号(件们("退款").length)}) AND p."deletedAt" IS NULL`, 参: [] } },
    { t: "pay", ids: 件们("到账"), id: `r."id" || ''`, s: "r.confirmedAt", from: `EntProjectPayment r JOIN Project p ON p."id" = r."projectId"`, 尾: { sql: `r."id" IN (${问号(件们("到账").length)}) AND p."deletedAt" IS NULL`, 参: [] } },
    { t: "plat", ids: 件们("平台到账"), id: `r."id" || ''`, s: "r.confirmedAt", x: "r.voidedAt", by: "s.status", from: `EntPlatformReceipt r JOIN EntPlatformSettle s ON s.id = r.settleId`, 尾: { sql: `r."id" IN (${问号(件们("平台到账").length)})`, 参: [] } },
    { t: "settle", ids: 件们("结算"), id: "id", s: "settleStatus", x: "result", from: "Project", 尾: { sql: `"id" IN (${问号(件们("结算").length)}) AND "deletedAt" IS NULL`, 参: [] } },
    { t: "change", ids: 件们("合同"), id: `r."id" || ''`, s: "r.status", by: "r.byUserId", x: `r."projectId"`, from: `EntContractChange r JOIN Project p ON p."id" = r."projectId"`, 尾: { sql: `r."id" IN (${问号(件们("合同").length)}) AND p."deletedAt" IS NULL`, 参: [] } },
    { t: "ship", ids: 件们("放行", "备货", "代办"), id: "id", s: "status", by: "adminDoneById", x: "adminAsked", from: "EntShipment" },
    { t: "shipproj", ids: 件们("放行", "备货", "代办", "停下"), id: `h."id" || ''`, s: "p.result", x: `p."exceptionCategoryId"`, by: `p."deletedAt"`, from: `EntShipment h JOIN Project p ON p."id" = h."projectId"`, 尾: { sql: `h."id" IN (${问号(件们("放行", "备货", "代办", "停下").length)})`, 参: [] } },
    { t: "fin", ids: 件们("底价", "汇率"), id: "projectId", s: "suggestedPrice", x: "compareRates", from: "EntProjectFinance" },
    { t: "com", ids: 件们("提成底价"), id: "projectId", s: "basePrice", x: "fixedAt", from: "EntCommission" },
  ],
  项目: ({ 件们, 批们, 一 }) => [...件们("底价", "汇率", "待判定", "提成底价"), ...件们("开票退回").flatMap((id) => 一("askback", id)?.s ?? []), ...批们("接手开票"), ...件们("合同").flatMap((id) => 一("change", id)?.x ?? [])],
  判: async ({ me, 条们, 件们, 组, 状, 一, 项目们, 出, 判 }) => {
    for (const [id, 况] of await 叫车接着办现况(me, 条们)) 出[id] = 况;
    for (const id of await 财务要办的提醒(me, 条们("财务合并").map((x) => ({ 消息: x.id, 日: x.件 })))) 出[id] = 要办;
    const 单 = 单状态(判, 状, me.id);
  单("开票", "invoice", "待开", { 已开: "已开票", 已退回: "已退回", 已撤回: "已撤回" });
  // 开票申请被退回（T-1557）：项目最近一张还是退回的、还要票、没丢单，项目归我（停用了归上级，同「验证」）才要办
  if (组.has("开票退回") || 组.has("接手开票")) {
    const 项ids = (x: 条) => (x.键.startsWith("invoice-ask-taken:") ? x.件.split(",") : [一("askback", x.件)?.s ?? ""]);
    const 项 = [...new Set(条们("开票退回", "接手开票").flatMap(项ids))].flatMap((id) => { const p = 项目们.get(id); return p && !p.pooledAt && !p.deletedAt ? [p] : []; });
    const 等 = await 还等重提的(项);
    const org = 项.some((p) => p.ownerId !== me.id) ? await 读组织() : null;
    const 归我 = (id: string) => { const 主 = 项目们.get(id)?.ownerId; return !!主 && (主 === me.id || (!!org && 在职负责人或上级(org, 主).includes(me.id))); };
    // 转走又转回会有几条说同一个项目：只认本人最新的一条接手提醒，比它早的退回那条也让给它
    const 最新接 = new Map<string, { id: string; 建: Date }>();
    for (const n of await 查通知("财务", prisma, { where: { userId: me.id, dedupeKey: { startsWith: "invoice-ask-taken:" } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, dedupeKey: true, createdAt: true } }))
      for (const id of n.dedupeKey.split(":")[1].split(",")) 最新接.set(id, { id: n.id, 建: n.createdAt });
    判("开票退回", (x) => { const [id] = 项ids(x); const 接 = 最新接.get(id); return !归我(id) ? 已办(项目们.has(id) ? "已转走" : "已处理") : 等.get(id)?.id === x.件 && !(接 && 接.建 > x.建) ? 要办 : 已办("已处理"); });
    // 接手后重提又被退回的，另有「退回」那条，这条不重复算
    判("接手开票", (x) => (项ids(x).some((id) => { const r = 等.get(id); return !!r && 归我(id) && (最新接.get(id)?.id ?? x.id) === x.id && !(r.handledAt && r.handledAt > x.建); }) ? 要办 : 已办("已处理")));
  }
  if (组.has("凭证退回")) {
    const 况 = await 退回凭证现况(me, 件们("凭证退回"));
    判("凭证退回", (x) => { const 话 = 况.get(x.件); return !话 ? 只看 : 话 === "要办" ? 要办 : 已办(话); });
  }
  单("退款", "refund", "待确认");
  判("到账", (x) => { const r = 一("pay", x.件); return r && r.s == null ? 要办 : 已办(r ? "已确认" : "已处理"); });
  判("平台到账", (x) => { const r = 一("plat", x.件); return r && r.s == null && r.x == null && r.by !== "已作废" ? 要办 : 已办(r?.s != null ? "已确认" : "已作废"); });
  // 退回再结清、拒了再申请（T-1646）：同一件事只有最新那条要办，旧的不跟着冒回来。只在手上这批行里比，同「邀请」
  const 结算最新 = 只留最新(条们("结算"), (x) => x.件);
  判("结算", (x) => { if (!结算最新(x)) return 已办("已处理"); const r = 一("settle", x.件); return r?.s === "已确认" ? 已办("已确认") : r?.x === "交付结清" || r?.x === "成功交付" ? 要办 : 已办("已处理"); });
  if (组.has("取消")) {
    const 等 = new Set(await 看全部(() => 待核取消们()));
    判("取消", (x) => (等.has(x.件) ? 要办 : 已办("已处理")));
  }
  if (组.has("平台取消")) {
    const 等 = new Set(await 看全部(() => 平台待核取消们()));
    判("平台取消", (x) => (等.has(x.件) ? 要办 : 已办("已处理")));
  }
  if (组.has("退货")) {
    const 等 = new Set((await 看全部(() => 待确认退货们())).map((r) => r.id));
    判("退货", (x) => (等.has(x.件) ? 要办 : 已办("已处理")));
  }
  if (组.has("合同")) {
    // 待重审那条发起人、负责人也收得到：只有能办财务、又不是发起人的算要办
    const 财 = 能办("财务", me, await 读组织());
    // 同意了还没传签好件：现任负责人要办（T-1716），丢单、取消的收掉；换手来回收过几条只认最新那条
    const 合同最新 = 只留最新(条们("合同"), (x) => x.件);
    判("合同", (x) => {
      const r = 一("change", x.件);
      if (r?.s !== x.二) return 已办("已处理");
      if (x.二 !== "已同意") return 财 && r.by !== me.id ? 要办 : 只看;
      const p = 项目们.get(r.x ?? "");
      return !p || 丢了(p) || 已取消项目(p) ? 已办("已处理") : p.ownerId === me.id && 合同最新(x) ? 要办 : 只看;
    });
  }

  const 单取消了 = (id: string) => { const r = 一("shipproj", id); return !!r && 已取消项目({ result: r.s, exceptionCategoryId: r.x }); };
  /** 项目取消了、或删进了回收站：这批货不用再办（T-1506） */
  const 单停了 = (id: string) => 单取消了(id) || !!一("shipproj", id)?.by;
  判("放行", (x) => (一("ship", x.件)?.s === "待放行" && !单停了(x.件) ? 要办 : 已办("已处理")));
  判("备货", (x) => (一("ship", x.件)?.s === "待备货" && !单停了(x.件) ? 要办 : 已办("已处理")));
  for (const [事, 头们] of [["放行", ["ship-ask"]], ["备货", ["ship-ready-ask", "ship-goods", "ship-reready"]]] as const)
    for (const id of await 发货旧的(me.id, 条们(事).filter((x) => 出[x.id].态 === "要办"), 头们)) 出[id] = 已办("已处理");
  // 先停下（T-1506）：没办结的动作，读了就算；项目改回进程的不用停了
  判("停下", (x) => (!x.读 && 单取消了(x.件) && !一("shipproj", x.件)?.by ? 要办 : 已办("已处理")));
  判("代办", (x) => { const r = 一("ship", x.件); return r && r.s === x.二 && !r.by && 真(r.x) && !单停了(x.件) ? 要办 : 已办("已处理"); });

  判("底价", (x) => (一("fin", x.件)?.s != null ? 已办("已填") : 在走(项目们.get(x.件)) ? 要办 : 已办("已处理")));
  // 汇率：消息里点名的币种还有没填的
  判("汇率", (x) => {
    const 率 = 读比价汇率(一("fin", x.件)?.x);
    if (x.二.split(",").every((c) => 率[c])) return 已办("已填");
    const p = 项目们.get(x.件);
    return p && !p.pooledAt ? 要办 : 已办("已处理");
  });
  // 待判定：还没判也要这个人现在还能判才算要办（T-1486：以前发给销售管理的那些不再挂着）
  const 判定org = 件们("待判定").length ? await 读组织() : null;
  判("待判定", (x) => {
    const p = 项目们.get(x.件);
    if (!p?.commissionOfflinePendingAt || p.commissionOfflineSettledAt) return 已办(p ? "已判定" : "已处理");
    // 在回收站里、结清又退回了、重新打过标的旧那条：现在都不用判（T-1318）；再结清时原来那条自己回来
    if (p.deletedAt || (p.result !== "交付结清" && p.result !== "成功交付") || +x.二 !== p.commissionOfflinePendingAt.getTime()) return 已办("已处理");
    return 能判待判定(me, 判定org) ? 要办 : 已办("不由你判");
  });
  判("提成底价", (x) => {
    const c = 一("com", x.件);
    if (c && (c.s != null || c.x != null)) return 已办("已填");
    const p = 项目们.get(x.件);
    return p && !p.pooledAt ? 要办 : 已办("已处理");
  });

  for (const [id, 况] of await 财务事现况(me, 条们)) 出[id] = 况;
  },
  // 财务板块关着：这类事现在办不了，没办完的降为只看；办完了的照旧说已办
  收尾: (底, 出) => { for (const r of 底) if (出[r.id].态 !== "已办" && 关着办不了(r)) 出[r.id] = { 态: "只看", 话: 财务关着话 }; },
};
