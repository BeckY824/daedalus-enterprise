/**
 * 付款阶段的多收处理和读取（从 stage-db.ts 分出来）：多收转抵还是退、退款单盖不盖得住、给界面和发货放行读的 付款情况。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 包库, type 包库型 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import { 查完再写 } from "@/lib/check-then-write";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 币种名 } from "@/lib/currency";
import { 分段写 } from "@/lib/sql-chunk";
import { 凭证写 } from "@/lib/team-scope";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 按身份写, 看不到项目话, 公海话 } from "@/packs/finance/lib/board/write";
import { 手续费抵 } from "@/packs/finance/lib/board/bank-fee";
import { 组键, 分, 元, 冲抵, 款齐of, 整单款齐of, 算一份, 原到账编号, 一份多收, 摊到上限, type 到账, type 退款 } from "@/packs/finance/lib/board/money";
import { 阶段话, 项目列, 读钱, 老单吗, 重算冲抵, 段查, 换段, 段归, 底of, 调过的组, 分组, 欠着, 结算段, 能改, 换退款, type 钱, type 阶段操作人 } from "@/packs/finance/lib/board/stage-db";

const prisma = 包库("财务");

type 错 = { ok: false; error: string };
const 拒 = (error: string): 错 => ({ ok: false, error });
type Tx = 包库型<"财务">;

// ---------------------------------------------------------------- 多收：转抵还是退

/**
 * 整单现在的多收：老单分两份各算各的、不互相抵；新单就一份。加退 = 除确认过的以外还要先占掉的退款单。
 * null = 平台单、没填应收、老单缺赢单汇率拆不开。缺汇率 = 别的币种的钱折不过来的那几种
 */
function 算多收(钱: 钱, 加退: readonly 退款[] = []) {
  const { 应收, 后 } = 钱;
  if (!应收 || 钱.缺汇率.length) return null;
  const 结币 = 应收.来源 === "结算" || 应收.来源 === "取消" ? 应收.行们[0].币种 : null;
  const 份们 = 钱.分份 && 后
    ? [...(后.原没填 ? [] : [{ 归: "原来的" as const, 应收: 后.历史, 到账们: 钱.到账们.filter((p) => p.归 !== "新加的") }]),
      { 归: "新加的" as const, 应收: 后.行们, 到账们: 钱.到账们.filter((p) => p.归 === "新加的") }]
    : [{ 归: null, 应收: 应收.行们, 到账们: 钱.到账们 }];
  const 果 = 份们.map((份) => ({ 归: 份.归, ...一份多收({ 应收: 份.应收, 到账们: 份.到账们, 退款们: [...钱.退款们, ...加退], 结币, 赢单汇率: 钱.赢单汇率 }) }));
  return {
    结币,
    分到: 果.flatMap((r) => r.分到.map((x) => ({ ...x, 归: r.归 }))),
    上限: new Map(果.flatMap((r) => [...r.上限])),
    缺汇率: [...new Set(果.flatMap((r) => r.缺汇率))],
    缺到账: [...new Set(果.flatMap((r) => r.缺到账))],
  };
}
/** 算不出多收的原因：缺赢单日的、缺到账日的分开说 */
export const 缺话 = (x: { 缺汇率: readonly string[]; 缺到账: readonly string[] }): string | null =>
  [x.缺汇率.length ? 阶段话.缺汇率(x.缺汇率.join("、")) : "", x.缺到账.length ? 阶段话.缺到账汇率(x.缺到账.join("、")) : ""].filter(Boolean).join("；") || null;

/** 一个币种的多收（在等确认的退款单先扣掉） */
function 多收of(钱: 钱, 币: string) {
  const 全 = 算多收(钱, 钱.退行.filter((r) => r.status === "待确认").map((r) => ({ ...换退款(r), 已确认: true })));
  const 分到 = 全?.分到.filter((x) => x.币种 === 币) ?? [];
  return { 多: 分到.reduce((n, x) => n + x.分, 0), 分到, 结币: 全?.结币 ?? null, 折算: 分到.some((x) => x.折算 != null) ? 分到.reduce((n, x) => n + (x.折算 ?? 0), 0) : null };
}

/**
 * 「这张退款单还盖不盖得住」，确认退款、撤销回款确认、结算确认都用它（refund-db.ts）。
 * 先占 = 排在它前面、一起要占的退款单。回 "够" / "不够" / { 缺汇率 }；整个函数 null = 这一单算不出多收
 */
export async function 读能退(tx: Tx, projectId: string, 老: boolean): Promise<((单: 退款行, 先占?: readonly 退款行[]) => "够" | "不够" | { 缺汇率: string[]; 缺到账: string[] }) | null> {
  const 钱 = await 读钱(tx, projectId, 老);
  if (!算多收(钱)) return null;
  return (单, 先占 = []) => {
    const r = 算多收(钱, 先占.map((x) => ({ paymentId: x.paymentId, 金额分: 分(x.amount), 币种: x.currency, 已确认: true })))!;
    if (分(单.amount) <= (r.上限.get(单.paymentId) ?? 0)) return "够";
    return r.缺汇率.length || r.缺到账.length ? { 缺汇率: r.缺汇率, 缺到账: r.缺到账 } : "不够";
  };
}
type 退款行 = { paymentId: string; amount: number; currency: string };

/** 每笔到账现在还能退多少（分，已扣掉在等确认的退款单）。null = 这一单算不出多收；缺 = 缺汇率的话 */
export async function 读可退(tx: Tx, projectId: string, 老: boolean): Promise<{ 上限: Map<string, number>; 缺: string | null } | null> {
  const 钱 = await 读钱(tx, projectId, 老);
  const r = 算多收(钱, 钱.退行.filter((x) => x.status === "待确认").map((x) => ({ ...换退款(x), 已确认: true })));
  return r && { 上限: r.上限, 缺: 缺话(r) };
}

/** 原来那份一个币种还欠多少（只认确认过的到账和退款） */
function 原来的欠(钱: 钱, 币: string): number {
  if (!钱.后) return 0;
  const 应收 = 钱.后.历史.filter((r) => r.币种 === 币);
  const 款 = 钱.到账们.filter((x) => x.归 !== "新加的" && x.币种 === 币);
  return 算一份({ 应收, 到账们: 款, 退款们: 钱.退款们.filter((r) => 款.some((x) => x.id === r.paymentId)), 赢单汇率: {} }).按币.find((b) => b.币种 === 币)?.余额 ?? 0;
}

/** 财务选怎么处理多收。一次事务：按当下的数重算有没有多收，两人同时点后到的那个看到没有了 */
async function 处理多收(me: 阶段操作人, projectId: string, 币种: string, 现在: Date, 做: (tx: Tx, 项目: { id: string; name: string }, 钱: 钱, 多: ReturnType<typeof 多收of>) => Promise<错 | { 话: string; 记: object }>): Promise<{ ok: true } | 错> {
  if (!财务板块开着()) return 拒(阶段话.关着);
  const org = await 权限组织();
  if (!能办("财务", me, org)) return 拒(阶段话.只财务选);
  const id = String(projectId ?? ""), 老 = await 老单吗(id);
  return 按身份写("财务", me, org, () => 凭证写(() => 查完再写(async (tx): Promise<{ ok: true } | 错> => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id }, select: { id: true, name: true, deletedAt: true, pooledAt: true } });
    if (!p || p.deletedAt) return 拒(看不到项目话);
    if (p.pooledAt) return 拒(公海话);
    const 钱 = await 读钱(tx, id, 老), 多 = 多收of(钱, String(币种));
    if (!多.多) return 拒(阶段话.没多收);
    const 果 = await 做(tx, p, 钱, 多);
    if ("ok" in 果) return 果;
    await 重算冲抵(tx, id, 老);
    // 日志全员可能看到，不写金额
    await 记操作("财务", tx, { userId: me.id, userName: me.name, action: "payment-surplus", entity: "Project", entityId: id, at: 现在, summary: `${果.话}（${p.name}）`, detail: JSON.stringify(果.记) });
    return { ok: true };
  })), [id]);
}

/** 多收的钱转去抵原来的：回款原行不改，只记转了多少；最多转到原来的还欠的数 */
export async function 转抵多收(me: 阶段操作人, projectId: string, 币种: string, 现在: Date = new Date()): Promise<{ ok: true } | 错> {
  return 处理多收(me, projectId, 币种, 现在, async (tx, p, 钱, 多) => {
    // 只有新加的那份能转抵原来的
    const 欠 = 原来的欠(钱, 币种), 新 = 多.分到.filter((x) => x.归 === "新加的");
    const 转 = 摊到上限(新, 欠);
    if (!转.length) return 拒(!新.length || (多.结币 && 币种 !== 多.结币) ? 阶段话.只能退 : 阶段话.原来收清了);
    for (const x of 转) {
      const 款 = await tx.entProjectPayment.findUnique({ where: { id: x.paymentId }, select: { offsetAmount: true } });
      if (!款 || (await tx.entProjectPayment.updateMany({ where: { id: x.paymentId, projectId: p.id, offsetAmount: 款.offsetAmount, confirmedAt: { not: null } }, data: { offsetAmount: 元(分(款.offsetAmount ?? 0) + x.分) } })).count !== 1) throw new Error("刚有人改过这笔回款，刷新看看");
    }
    // 手改过的冲法按转之前的钱数定的，这几笔交回自动冲
    await 分段写(转.map((x) => x.paymentId), (段) => tx.entPaymentAlloc.deleteMany({ where: { projectId: p.id, paymentId: { in: 段 }, manual: true } }));
    return { 话: "把多收的钱转去抵原来的", 记: { 办法: "转抵", 回款: 转.map((x) => x.paymentId) } };
  });
}

/** 多收的钱退：只建待确认的退款单（一笔回款一张），确认是另一步 */
export async function 退多收(me: 阶段操作人, projectId: string, 币种: string, 现在: Date = new Date()): Promise<{ ok: true } | 错> {
  return 处理多收(me, projectId, 币种, 现在, async (tx, p, _钱, 多) => {
    // 转抵过去又多出来的那部分，编号带着记号存，退的时候还从原来那份扣
    for (const x of 多.分到) await tx.entRefund.create({ data: { projectId: p.id, kind: "退多付", paymentId: x.paymentId, amount: 元(x.分), currency: String(币种), reason: x.归 ? `${x.归}那部分多收` : "多收", byUserId: me.id } });
    return { 话: "登记了多收的退款，等确认", 记: { 办法: "退", 回款: 多.分到.map((x) => 原到账编号(x.paymentId)) } };
  });
}

// ---------------------------------------------------------------- 读

/**
 * 给界面和发货放行：逐币种的发货前应收、已收、还差（没有付款阶段的只给合同总额和已收）。只给项目负责人和财务，别人回 null。
 *   - 款齐：整单能不能按款齐放行。true / false；null = 不自动判（换了币种结算，或过不了 money.ts 整单款齐of 那两道），放行处不许当齐、勾多单放行不收
 *   - 追加款欠：改合同系统在新币种上开的追加款还欠多少。不算发货前要收、不影响款齐，页面要写出来
 *   - 不自动判：换了币种结算才有，页面和放行处照 话 写，摆出结算币种应收、各币种已收、历史已收
 *   - 按币[].多收.折算：多出来的是别的币种时，折成结算币种是多少
 */
export async function 付款情况(me: 谁, projectId: string, 预?: { db: Tx; org: Awaited<ReturnType<typeof 权限组织>>; 老单: (id: string) => boolean }) {
  if (!财务板块开着()) return null;
  const org = 预 ? 预.org : await 权限组织();
  const tx = 预?.db ?? prisma;
  const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目列 });
  if (!p || p.deletedAt || !能改(me, org, p)) return null;
  const 老 = 预 ? 预.老单(p.id) : await 老单吗(p.id);
  const [段们, 钱, 手] = await Promise.all([段查(tx, p.id), 读钱(tx, p.id, 老), tx.entPaymentAlloc.findMany({ where: { projectId: p.id, manual: true } })]);
  const 总 = 钱.应收?.行们 ?? [], 调过 = 调过的组(段们);
  // 结算换了币种：原来那几段归 0 不等于收齐，整单不自动判
  const 结币 = 钱.应收?.来源 === "结算" ? 总[0].币种 : null;
  const 换币 = !!结币 && (钱.应收!.原币们.some((c) => c !== 结币) || 段们.some((s) => s.currency !== 结币 && 底of(s) > 0));
  /** 确认过的到账减确认过的退款，一个币种 */
  const 净收 = (币: string, 款: readonly 到账[] = 钱.到账们) => {
    const 确 = 款.filter((x) => x.已确认 && x.币种 === 币);
    return 确.reduce((n, x) => n + x.金额分, 0) - 钱.退款们.filter((r) => r.已确认 && 确.some((x) => x.id === r.paymentId)).reduce((n, r) => n + r.金额分, 0);
  };
  // 应收和阶段里都没有的币种收了钱也要列出来，不然这笔钱和它的多收没人看得见
  const 币们 = [...new Set([...总.map((r) => r.币种), ...段们.map((s) => s.currency), ...钱.到账们.filter((x) => x.已确认).map((x) => x.币种)])];
  const 全冲 = new Map<string, number>();
  const 钱字 = (n: number, 币: string) => (币 === "CNY" ? `${元(n).toLocaleString("zh-CN")} 元（人民币）` : `${元(n).toLocaleString("zh-CN")} ${币种名(币)}`);
  const 按币 = 币们.map((币种) => {
    const 阶 = 段们.filter((s) => s.currency === 币种).map(换段);
    const 改的 = 手.map((a) => ({ paymentId: a.paymentId, stageId: a.stageId, 金额分: 分(a.amount) }));
    const 费段 = new Map<string, number>(); // 各段里有多少是银行手续费补的
    const 冲 = { 每段: new Map(分组(段们.filter((s) => s.currency === 币种), 钱).flatMap((g) => {
      const 段 = g.段们.map(换段), 款 = g.到账们.filter((x) => x.币种 === 币种), 真 = 冲抵(段, 款, 钱.退款们, 改的).每段;
      const 抵后 = 手续费抵(段, 真, 款, 钱.退款们);
      for (const [id, n] of 抵后) if (n > (真.get(id) ?? 0)) 费段.set(id, n - (真.get(id) ?? 0));
      return [...抵后];
    })) };
    for (const [id, n] of 冲.每段) 全冲.set(id, n);
    const 齐 = 换币 ? null : 款齐of(阶, 冲), 多 = 多收of(钱, 币种);
    return {
      币种, 合同总额: 总.find((r) => r.币种 === 币种) ? 元(总.find((r) => r.币种 === 币种)!.分) : null, 已收: 元(净收(币种)),
      发货前: 齐 ? { 应收: 元(齐.发货前应收), 已收: 元(齐.已收), 还差: 元(齐.还差), 款齐: 齐.款齐 } : null,
      ...(费段.size ? { 各段手续费: Object.fromEntries([...费段].map(([id, n]) => [id, 元(n)])), 手续费: 元([...费段.values()].reduce((n, x) => n + x, 0)) } : {}),
      各段已冲: Object.fromEntries([...冲.每段].map(([id, n]) => [id, 元(n)])),
      多收: 多.多 ? { 金额: 元(多.多), 话: 阶段话.多收, ...(多.折算 != null ? { 折算: { 币种: 多.结币!, 金额: 元(多.折算) } } : {}) } : null,
    };
  });
  const 原钱 = 老 ? 钱.到账们.filter((x) => x.归 !== "新加的") : [];
  const 历史 = [...new Set(原钱.map((x) => x.币种))].filter((c) => c !== 结币).map((c) => ({ 币: c, 分: 净收(c, 原钱) })).filter((x) => x.分 > 0)
    .map((x) => 钱字(x.分, x.币));
  const 不自动判 = 换币 ? {
    话: 阶段话.换币结算(结币), 结算币种: 结币, 应收: 元(总[0].分),
    已收: 币们.map((币种) => ({ 币种, 金额: 元(净收(币种)) })).filter((x) => x.金额),
    历史已收: 历史.length ? `历史已收 ${历史.join("、")}` : null,
  } : null;
  const 份们 = (钱.分份 && 钱.后 ? [["原来的", 钱.后.历史], ["新加的", 钱.后.行们]] as const : [[null, 总]] as const).map(([归, 应收]) => {
    const 款 = 归 ? 钱.到账们.filter((p) => p.归 === 归) : 钱.到账们;
    const 退款们 = 钱.退款们.filter((r) => 款.some((p) => p.id === r.paymentId));
    return { 应收, 阶段们: 段们.filter((s) => !归 || 段归(s) === 归).map(换段), 收够: !!钱.应收 && !欠着({ 应收, 到账们: 款, 退款们 }, 钱.赢单汇率) };
  });
  // 系统开的段录的数是 0；整个币种都是这种段 = 改合同加了新币种（结算开的那种走上面的换币）
  const 追加款欠 = 币们.flatMap((币种) => {
    const 本 = 段们.filter((s) => s.currency === 币种);
    if (!本.length || 本.some((s) => 底of(s) || s.source === 结算段)) return [];
    const 欠 = 本.reduce((n, s) => n + 分(s.amount ?? 0) - (全冲.get(s.id) ?? 0), 0);
    return 欠 > 0 ? [{ 币种, 金额: 元(欠), 话: 阶段话.追加款欠(钱字(欠, 币种)) }] : [];
  });
  const 缺 = 算多收(钱) ?? { 缺汇率: 钱.缺汇率, 缺到账: [] };
  // 合同全作废（应收按 0）：算出来收齐了也不自动放行，转人工看；没收齐的照样拒
  const 算齐 = 整单款齐of(份们, { 每段: 全冲 }), 齐 = 钱.应收?.合同全废 ? (算齐 === true ? null : false) : 算齐;
  return {
    段们: 段们.map((s) => (调过.has(组键(s.part, s.currency)) ? { ...s, percent: null } : s)), // 比例跟着录的数，调过的时候不显示
    按币, 款齐: 换币 || 钱.混 ? null : 齐, 追加款欠, 不自动判, 提示: 钱.应收?.合同全废 ? 阶段话.合同已作废 : 钱.混 ? 阶段话.减款混币 : 缺话(缺),
  };
}
