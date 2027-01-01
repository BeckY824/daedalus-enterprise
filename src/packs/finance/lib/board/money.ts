/**
 * 财务板块算钱（T-1056）：应收、已收、余额、预收 / 待退、款齐、平台待结转、汇率差、老单两份，全系统只此一套。规则见方案 v7「二之二」。
 * 纯函数，不读库、不读时钟、不看开关。进出都是整数「分」：库里的元先过 分()，给人看再过 元()。
 */
import { 原到账编号, 转抵尾 } from "@/lib/project/finance-board/origin-no";
import { 整, 分 } from "@/lib/project/finance-board/cents";
import { 手续费合, 手续费抵 } from "@/packs/finance/lib/board/bank-fee";

export type 币额 = { 币种: string; 分: number };
export type 归哪份 = "新加的" | "原来的";
/** 汇率 = 到账那天 1 单位折多少人民币；人民币不用给。归：收新加的 / 收原来的，只有老单用，空 = 原来的 */
export type 到账 = { id: string; 金额分: number; 币种: string; 汇率: number | null; 已确认: boolean; 时刻: number; 归?: 归哪份 | null; 转抵分?: number; /** 银行扣的手续费，同币种：只补「还差」，不算到账（bank-fee.ts） */ 费分?: number };
/** 金额记正数；币种同它退的那笔到账 */
export type 退款 = { paymentId: string; 金额分: number; 币种: string; 已确认: boolean };
/** 只传有效的段（没作废的） */
export type 阶段 = { id: string; 序: number; 金额分: number; 币种: string; 发货前要收: boolean; 质保金: boolean };
export type 五数 = { 应收: number; 已收: number; 余额: number; 预收: number; 汇率差: number };

const 人民币 = "CNY";
export { 分 };
export const 元 = (分数: number): number => 分数 / 100;
const 加 = (ns: number[]): number => ns.reduce((a, b) => a + b, 0);
const 折 = (分数: number, 汇率: number): number => 整(分数 * 汇率);
/** 同币种加在一起，按头一回出现的先后 */
const 按币种加 = (行们: readonly 币额[]): 币额[] => {
  const m = new Map<string, number>();
  for (const r of 行们) m.set(r.币种, (m.get(r.币种) ?? 0) + r.分);
  return [...m].map(([币种, 数]) => ({ 币种, 分: 数 }));
};

export type 应收入参 = {
  /** 纠纷取消 / 作废；财务没核（已核 = false）应收不变。留下分 = 约定不退的，空 = 0 */
  取消?: { 已核: boolean; 留下分: number | null; 币种: string } | null;
  /** 只给项目页看这一单：减去分 = 这一单财务确认过的退货。整批的应收、待结算、待结转走 平台合计 */
  平台单?: { 订单分: number; 币种: string; 减去分: number } | null;
  结算?: { 已确认: boolean; 金额分: number | null; 币种: string } | null;
  /** 只传生效的，主合同和补充协议都在内 */
  合同们?: readonly { 金额分: number; 币种: string }[];
  /** 没有合同记录时用项目上那格合同金额（空 = 没填，传 null，别传 0） */
  项目合同金额?: { 金额分: number; 币种: string } | null;
  订单确认?: { 金额分: number; 币种: string } | null;
};
/** 有没有合同金额：填了 0 也算有，null 才是没填。应收、订单确认、开票卡都问这里 */
export const 填了合同金额 = <T,>(x: T): x is NonNullable<T> => x != null;
/** 应收：按先后取第一个对得上的；主合同和补充协议币种不同的分行。行们 = null 是「没填金额」，别当 0 */
export function 应收of(x: 应收入参): { 来源: "取消" | "平台单" | "结算" | "合同" | "项目合同金额" | "订单确认" | "没填"; 行们: 币额[] | null } {
  if (x.取消?.已核) return { 来源: "取消", 行们: [{ 币种: x.取消.币种, 分: x.取消.留下分 ?? 0 }] };
  if (x.平台单) return { 来源: "平台单", 行们: [{ 币种: x.平台单.币种, 分: x.平台单.订单分 - x.平台单.减去分 }] };
  if (x.结算?.已确认 && x.结算.金额分 !== null) return { 来源: "结算", 行们: [{ 币种: x.结算.币种, 分: x.结算.金额分 }] };
  // 0 元补充协议不带出一个币种（全是 0 元时照记）
  if (x.合同们?.length) return { 来源: "合同", 行们: 按币种加((x.合同们.some((c) => c.金额分 !== 0) ? x.合同们.filter((c) => c.金额分 !== 0) : x.合同们).map((c) => ({ 币种: c.币种, 分: c.金额分 }))) };
  if (填了合同金额(x.项目合同金额)) return { 来源: "项目合同金额", 行们: [{ 币种: x.项目合同金额.币种, 分: x.项目合同金额.金额分 }] };
  if (x.订单确认) return { 来源: "订单确认", 行们: [{ 币种: x.订单确认.币种, 分: x.订单确认.金额分 }] };
  return { 来源: "没填", 行们: null };
}

export type 一份结果 = {
  /** 逐币种原币数；要点收齐 = true 时这里的余额、预收没有意义，看人民币那份 */
  按币: { 币种: string; 应收: number; 已收: number; 余额: number; 预收: number; 待确认: number }[];
  /** 应收没填金额：余额、预收算不出来，按币里只有已收、待确认有意义 */
  没填: boolean;
  /** 折成人民币；没填金额或缺汇率 = null */
  人民币: 五数 | null;
  缺汇率: string[];
  /** 到账币种合同里没有、合同几种币而客户拿一种多付去顶另一种、或一种币的补充协议减另一种币：折人民币比，由财务点是否收齐 */
  要点收齐: boolean;
  /** 手续费补掉的余额，有才带（逐币种原币） */
  手续费?: 币额[];
};
/** 一单（老单是其中一份）的应收、已收、余额、预收 / 待退、汇率差。平台单不走这里，走 平台合计 */
export function 算一份(x: { 应收: readonly 币额[] | null; 到账们: readonly 到账[]; 退款们: readonly 退款[]; 赢单汇率: Readonly<Record<string, number | null | undefined>>; 点收齐?: boolean }): 一份结果 {
  const 没填 = x.应收 === null, 收 = 按币种加(x.应收 ?? []), 确 = x.到账们.filter((p) => p.已确认), 退 = x.退款们.filter((r) => r.已确认);
  // 每笔到账先减掉退它的，再用那笔的汇率折；找不到原到账的退款单独成一笔、没有汇率
  const 净 = 确.map((p) => ({ 币种: p.币种, 汇率: p.汇率, 分: p.金额分 - 加(退.filter((r) => r.paymentId === p.id).map((r) => r.金额分)) }));
  for (const r of 退) if (!确.some((p) => p.id === r.paymentId)) 净.push({ 币种: r.币种, 汇率: null, 分: -r.金额分 });
  const 已 = 按币种加(净);
  const 币们 = [...new Set([...收.map((r) => r.币种), ...x.到账们.map((p) => p.币种), ...已.map((r) => r.币种)])];
  const 取 = (行们: 币额[], 币: string) => 行们.find((r) => r.币种 === 币)?.分 ?? 0;
  const 费of = (币: string) => 手续费合(x.到账们, x.退款们, 币);
  const 按币 = 币们.map((币种) => {
    const 应收 = 取(收, 币种), 已收 = 取(已, 币种);
    return { 币种, 应收, 已收, 余额: Math.max(0, 应收 - 已收 - 费of(币种)), 预收: 没填 ? 0 : Math.max(0, 已收 - 应收), 待确认: 加(x.到账们.filter((p) => !p.已确认 && p.币种 === 币种).map((p) => p.金额分)) };
  });
  // 应收几种币有正有负（补充协议用另一种币减钱）：分币种看会又欠又多收，一样折人民币比
  const 有减 = 收.some((r) => r.分 > 0) && 收.some((r) => r.分 < 0);
  // 拆老单 会给两份都带上应收 0 的币种行：0 不算「合同里有这种币」，不然那笔到账哪边都没扣（T-1611）
  const 要点收齐 = 有减 || 收.some((r) => r.分 !== 0) && (已.some((r) => r.分 !== 0 && !收.some((s) => s.币种 === r.币种 && s.分 !== 0))
    || (按币.some((r) => r.应收 > 0 && r.已收 > r.应收) && 按币.some((r) => r.余额 > 0)));

  const 缺 = new Set<string>();
  const 折算 = (数: number, 币: string, 汇率: number | null | undefined): number => {
    if (!数) return 0;
    if (币 === 人民币) return 数;
    if (!汇率) { 缺.add(币); return 0; }
    return 折(数, 汇率);
  };
  const 赢 = (数: number, 币: string) => 折算(数, 币, x.赢单汇率[币]);
  const 合 = 加(收.map((r) => 赢(r.分, r.币种))), 应收 = 要点收齐 ? Math.max(0, 合) : 合, 已收 = 加(净.map((r) => 折算(r.分, r.币种, r.汇率)));
  // 手续费折人民币用同一笔到账的汇率；只算真补掉的那部分，汇率差里不混进手续费
  const 补 = 没填 ? [] : 按币.flatMap((r) => { const 费 = 费of(r.币种), 抵 = Math.min(费, Math.max(0, r.应收 - r.已收)); return 费 ? [{ 币种: r.币种, 费, 抵 }] : []; });
  const 费折 = (币: string) => 加(确.filter((p) => p.币种 === 币 && p.费分 && 手续费合([p], x.退款们, 币)).map((p) => 折算(p.费分!, 币, p.汇率)));
  const 差 = 应收 - 已收;
  const 抵 = 要点收齐 ? Math.min(Math.max(0, 差), 加(补.map((r) => 费折(r.币种)))) : 加(补.map((r) => 整((费折(r.币种) * r.抵) / r.费)));
  const 余额 = 要点收齐 ? (x.点收齐 ? 0 : Math.max(0, 差 - 抵)) : 加(按币.map((r) => 赢(r.余额, r.币种)));
  const 预收 = 要点收齐 ? (x.点收齐 ? 0 : Math.max(0, -差)) : 加(按币.map((r) => 赢(r.预收, r.币种)));
  return { 按币, 没填, 人民币: 没填 || 缺.size ? null : { 应收, 已收, 余额, 预收, 汇率差: 差 - 抵 - 余额 + 预收 }, 缺汇率: [...缺], 要点收齐, ...(补.some((r) => r.抵) && !要点收齐 ? { 手续费: 补.filter((r) => r.抵).map((r) => ({ 币种: r.币种, 分: r.抵 })) } : {}) };
}

/** 客户合计、总数：各单直接加，不拿预收抵别的单；没填金额、缺汇率的不进合计，回几份没算进 */
export function 合计们(份们: readonly Pick<一份结果, "人民币">[]): 五数 & { 没算进: number } {
  const 有 = 份们.flatMap((f) => (f.人民币 ? [f.人民币] : []));
  const 列 = (k: keyof 五数) => 加(有.map((f) => f[k]));
  return { 应收: 列("应收"), 已收: 列("已收"), 余额: 列("余额"), 预收: 列("预收"), 汇率差: 列("汇率差"), 没算进: 份们.length - 有.length };
}

/**
 * 到账冲到各段（一个币种的阶段；整单 = 同一单 算一份 的结果，传了预收才和它一致）：财务手改过的那几笔先按手改的冲，剩下的钱（含手改那笔没用完的）先冲最早没结清的；冲不完的是预收。
 * 退款先冲预收，不够的从最后一段往前扣。币种和阶段不同的到账不冲（要财务自己看）
 */
export function 冲抵(阶段们: readonly 阶段[], 到账们: readonly 到账[], 退款们: readonly 退款[], 手改们: readonly { paymentId: string; stageId: string; 金额分: number }[] = [], 整单?: Pick<一份结果, "要点收齐" | "人民币">): { 每段: Map<string, number>; 预收: number } {
  const 段 = [...阶段们].sort((a, b) => a.序 - b.序), 币 = 段[0]?.币种;
  const 每段 = new Map(段.map((s) => [s.id, 0]));
  const 冲 = (id: string, 数: number) => 每段.set(id, (每段.get(id) ?? 0) + 数);
  const 款 = 到账们.filter((p) => p.已确认 && (币 === undefined || p.币种 === 币)).sort((a, b) => a.时刻 - b.时刻);
  let 预收 = 0;
  const 自动: number[] = [];
  for (const p of 款) {
    let 剩 = p.金额分;
    const 手 = 手改们.filter((m) => m.paymentId === p.id);
    for (const m of 手) {
      const s = 段.find((y) => y.id === m.stageId);
      const 数 = s ? Math.max(0, Math.min(m.金额分, 剩, s.金额分 - (每段.get(s.id) ?? 0))) : 0;
      if (s && 数) { 冲(s.id, 数); 剩 -= 数; }
    }
    自动.push(剩);
  }
  for (let 剩 of 自动) {
    for (const s of 段) { const 数 = Math.max(0, Math.min(剩, s.金额分 - (每段.get(s.id) ?? 0))); if (数) { 冲(s.id, 数); 剩 -= 数; } }
    预收 += 剩;
  }
  let 要扣 = 加(退款们.filter((r) => r.已确认 && 款.some((p) => p.id === r.paymentId)).map((r) => r.金额分));
  const 先 = Math.min(要扣, 预收); 预收 -= 先; 要扣 -= 先;
  for (const s of [...段].reverse()) { const 数 = Math.min(要扣, 每段.get(s.id) ?? 0); if (数) { 冲(s.id, -数); 要扣 -= 数; } }
  // 要财务点收齐的单，别的币种欠的钱这里看不见：多出来多少以 算一份 为准（人民币段取它的数，别的币种的段不单报）
  if (整单?.要点收齐) 预收 = 币 === 人民币 ? 整单.人民币?.预收 ?? 0 : 0;
  return { 每段, 预收 };
}

/** 款齐（发货放行用）：约定发货前要收的几段都到账，质保金不算。没有付款阶段 = null，财务自己看 */
export function 款齐of(阶段们: readonly 阶段[], 冲: { 每段: ReadonlyMap<string, number> }): { 发货前应收: number; 已收: number; 还差: number; 款齐: boolean } | null {
  if (!阶段们.length) return null;
  const 要 = 阶段们.filter((s) => s.发货前要收 && !s.质保金);
  const 发货前应收 = 加(要.map((s) => s.金额分)), 已收 = 加(要.map((s) => 冲.每段.get(s.id) ?? 0));
  return { 发货前应收, 已收, 还差: 发货前应收 - 已收, 款齐: 已收 >= 发货前应收 };
}

/**
 * 整单款齐（发货放行只认 true）。份们：新单一份；老单分份时原来的、新加的各一份。收够 = 这一份应收都收到了。
 * 任一币种发货前的款没到 = false，优先。判 true 前不分新老单、不看原因过三道，过不了 = null，财务点确认：
 *   ① 哪一份的应收算不出来（应收 = null）；② 哪一份的哪个币种付款阶段合计小于应收（没录全，差 1 分以内是四舍五入）；
 *   ③ 发货前应收合计 0（含一段都没勾「发货前要收」），且整单没收够
 */
export function 整单款齐of(份们: readonly { 应收: readonly 币额[] | null; 阶段们: readonly 阶段[]; 收够: boolean }[], 冲: { 每段: ReadonlyMap<string, number> }): boolean | null {
  const 全 = 份们.flatMap((x) => x.阶段们);
  if (!全.length) return null;
  const 齐 = [...new Set(全.map((s) => s.币种))].map((币) => 款齐of(全.filter((s) => s.币种 === 币), 冲)!);
  if (齐.some((r) => !r.款齐)) return false;
  const 录了 = (段们: readonly 阶段[], 币: string) => 加(段们.filter((s) => s.币种 === 币).map((s) => s.金额分));
  if (份们.some((份) => !份.应收 || 份.应收.some((r) => r.分 - 录了(份.阶段们, r.币种) > 1))) return null;
  return 齐.some((r) => r.发货前应收 > 0) || 份们.every((x) => x.收够) ? true : null;
}

/** 应收变了，各段合计跟到新应收：变少从最后一段往前减（收了的段也减）；变多不动老段，回还要加多少，由写入口加一段或加在没收的段上 */
export function 阶段调到应收(阶段们: readonly 阶段[], 新应收分: number): { 段们: 阶段[]; 还要加: number } {
  const 段们 = [...阶段们].sort((a, b) => a.序 - b.序).map((s) => ({ ...s }));
  const 差 = 新应收分 - 加(段们.map((s) => s.金额分));
  let 要减 = Math.max(0, -差);
  for (const s of [...段们].reverse()) { const 数 = Math.min(要减, Math.max(0, s.金额分)); s.金额分 -= 数; 要减 -= 数; }
  return { 段们, 还要加: Math.max(0, 差) };
}

/**
 * 调平每次都从录的数（底分）重算，减过的加回来就回原样：阶段们传现在的金额。超过底的部分按先后：
 *   ① 现在就挂在段上、超过它底数的，原地留着（收到钱的先留，再留没收的）：减的时候不把没收的钱挪去另开一段
 *   ② 剩下的加在最后一个没收清的段上
 *   ③ 都收清了、手上还有没落段的钱、最后一段现在就挂着超过底数的款：接着加在它上面（T-1112，不另开）
 *   ④ 都不是，回 还要加，由写入口开追加款
 * 已知缺口（T-1112，要多记一个数才补得上）：挂在段上的超出部分被减没了或正好减到已收的数，且那时各段都收清，加回来没有记录可查，会走到 ④
 */
export function 按底调到应收(阶段们: readonly (阶段 & { 底分: number })[], 新应收分: number, 到账们: readonly 到账[], 退款们: readonly 退款[]): { 段们: 阶段[]; 还要加: number } {
  const { 段们, 还要加 } = 阶段调到应收(阶段们.map((s) => ({ ...s, 金额分: s.底分 })), 新应收分);
  let 剩 = 还要加;
  if (剩) {
    const 现收 = 手续费抵(阶段们, 冲抵(阶段们, 到账们, 退款们).每段, 到账们, 退款们);
    const 留 = (能留: (原: 阶段 & { 底分: number }) => number) => {
      for (const s of 段们) {
        const 原 = 阶段们.find((x) => x.id === s.id)!, 数 = Math.max(0, Math.min(剩, 原.底分 + 能留(原) - s.金额分));
        s.金额分 += 数; 剩 -= 数;
      }
    };
    留((原) => (现收.get(原.id) ?? 0) - 原.底分);
    留((原) => 原.金额分 - 原.底分);
  }
  if (剩) {
    const 收 = 手续费抵(段们, 冲抵(段们, 到账们, 退款们).每段, 到账们, 退款们);
    let 段 = [...段们].reverse().find((s) => (收.get(s.id) ?? 0) < s.金额分 || !s.金额分);
    const 末 = [...段们].sort((a, b) => a.序 - b.序).at(-1);
    if (!段 && 末 && 末.金额分 > 阶段们.find((x) => x.id === 末.id)!.底分) {
      // 后面接一个装不满的段，落到它上面的就是还没落段的钱
      const 兜: 阶段 = { ...末, id: "~多收", 序: Number.MAX_SAFE_INTEGER, 金额分: Number.MAX_SAFE_INTEGER };
      if (冲抵([...段们, 兜], 到账们, 退款们).每段.get(兜.id)) 段 = 末;
    }
    if (段) { 段.金额分 += 剩; 剩 = 0; }
  }
  return { 段们, 还要加: 剩 };
}

/**
 * 有减款时分两层调（T-1112）：减款前的那一层照「从没减过」的应收 控目 走一遍，现在的金额再从这一层减到 实目。
 * 所以减款作废、改小以后各段和没减过的单一样，先后、次数、中间又签没签加款都不影响。
 * 减款前 = 库里记的那一层，空 = 就是现值。回的 减前分 对应每一段；还要加 = 这一层要新开的一段（控）和它现在的金额（实）
 */
export function 按减款前调到应收(阶段们: readonly (阶段 & { 底分: number; 减前分: number | null })[], 实目: number, 控目: number, 到账们: readonly 到账[], 退款们: readonly 退款[]): { 段们: 阶段[]; 减前分: Map<string, number>; 新段: { 金额分: number; 减前分: number } | null } {
  const 合 = (段: readonly 阶段[]) => 加(段.map((s) => s.金额分));
  const 调 = (段: readonly (阶段 & { 底分: number })[], 目: number) => (合(段) === 目 ? { 段们: [...段], 还要加: 0 } : 按底调到应收(段, 目, 到账们, 退款们));
  const 前 = 阶段们.map((s) => ({ ...s, 金额分: s.减前分 ?? s.金额分 }));
  const 控 = 调(前, 控目);
  const 层 = 控.段们.map((s) => ({ ...s, 底分: 前.find((x) => x.id === s.id)!.底分 }));
  const 新号 = "~新开";
  if (控.还要加) 层.push({ id: 新号, 序: Number.MAX_SAFE_INTEGER, 金额分: 控.还要加, 币种: 阶段们[0]?.币种 ?? "", 发货前要收: false, 质保金: false, 底分: 0 });
  const 现 = 调(层, 实目);
  const 新 = 现.段们.find((s) => s.id === 新号);
  return {
    段们: 现.段们.filter((s) => s.id !== 新号),
    减前分: new Map(层.filter((s) => s.id !== 新号).map((s) => [s.id, s.金额分])),
    新段: 控.还要加 || 现.还要加 ? { 金额分: (新?.金额分 ?? 0) + 现.还要加, 减前分: 控.还要加 + 现.还要加 } : null,
  };
}

/** 平台单里的一单。已取消（财务核过）= 只算约定留下的金额（没约定 = 0），订单金额和退货都不算；留下分的币种要和批次一样。退货没确认不减 */
export type 平台单 = { 订单分: number; 退货分: number; 退货已确认: boolean; 已取消?: boolean; 留下分?: number | null };
/** 一批：订单金额、退货由 单们 加起来；优惠、开票、到账只在批上。先开票后到账时 到账分 = null，到账分、到账已确认、时刻用 批到账of 从逐次到账换；期初差额只有第一批填，带正负，用 期初分() 换 */
export type 平台批 = { id: string; 平台: string; 币种: string; 时刻: number | null; 单们: readonly 平台单[]; 到账分: number | null; 到账已确认: boolean; 已结清: boolean; 开票分: number | null; 优惠分: number; 优惠已确认: boolean; 期初差额分?: number | null; 作废?: boolean };
/** 期初差额：界面只给两个选项加一个正数。少付了（以后会补）记正，多付了（以后会扣）记负 */
export const 期初分 = (选: "少付了" | "多付了", 正数分: number): number => (选 === "多付了" && 正数分 ? -正数分 : 正数分);
/** 退货前的订单金额；取消了的 = 留下的 */
const 单订单额 = (d: 平台单): number => (d.已取消 ? d.留下分 ?? 0 : d.订单分);
const 单应收 = (d: 平台单): number => 单订单额(d) - (!d.已取消 && d.退货已确认 ? d.退货分 : 0);
/** 平台批次的一次到账；作废的也可以传进来，不算 */
export type 批次到账 = { 金额分: number; 币种: string; 时刻: number; 已确认: boolean; 作废?: boolean };
/**
 * 一批的逐次到账加总成 平台批 要的三项，批次上不存累计。只加确认过、币种同批次的；一次都没确认 = 到账分 null。时刻 = 最后一次确认过的到账日。
 * 待确认分 = 登记了没确认的；币种不符 = 几次没算进（写入口该拦住，不会有）
 */
export function 批到账of(币种: string, 到账们: readonly 批次到账[]): Pick<平台批, "到账分" | "到账已确认" | "时刻"> & { 待确认分: number; 币种不符: number } {
  const 有效 = 到账们.filter((p) => !p.作废), 同 = 有效.filter((p) => p.币种 === 币种), 确 = 同.filter((p) => p.已确认);
  return {
    到账分: 确.length ? 加(确.map((p) => p.金额分)) : null, 到账已确认: 确.length > 0, 时刻: 确.length ? Math.max(...确.map((p) => p.时刻)) : null,
    待确认分: 加(同.filter((p) => !p.已确认).map((p) => p.金额分)), 币种不符: 有效.length - 同.length,
  };
}
const 批已收 = (b: 平台批): number => (b.到账已确认 ? b.到账分 ?? 0 : 0);
/**
 * 每批：应收 = 各单订单金额减确认的退货，再减确认的优惠；开票差 = 订单金额 - 开票，只供核对。
 * 没结清的：到得比应收多的那部分单列 多到待结转，待结算最低 0。
 * 财务点了结清才有 差额 = 应收 - 到账、累计 = 上批累计 + 期初差额 + 差额（同平台同币种，按到账先后）；没结清的两个都是 null，应收减已确认的到账算 待结算
 */
export function 平台结转(批们: readonly 平台批[]): (平台批 & { 应收: number; 待结算: number; 多到待结转: number; 差额: number | null; 累计: number | null; 开票差: number | null })[] {
  const 累 = new Map<string, number>(), 到了 = (b: 平台批) => b.已结清, 排 = (b: 平台批) => (到了(b) ? b.时刻 ?? 0 : Infinity);
  return 批们.filter((b) => !b.作废).sort((a, b) => (排(a) === 排(b) ? (a.id < b.id ? -1 : 1) : 排(a) - 排(b))).map((b) => {
    const 应收 = 加(b.单们.map(单应收)) - (b.优惠已确认 ? b.优惠分 : 0);
    const 开票差 = b.开票分 === null ? null : 加(b.单们.map(单订单额)) - b.开票分;
    if (!到了(b)) return { ...b, 应收, 待结算: Math.max(0, 应收 - 批已收(b)), 多到待结转: Math.max(0, 批已收(b) - 应收), 差额: null, 累计: null, 开票差 };
    const 差额 = 应收 - 批已收(b), 键 = JSON.stringify([b.平台, b.币种]), 累计 = (累.get(键) ?? 0) + (b.期初差额分 ?? 0) + 差额;
    累.set(键, 累计);
    return { ...b, 应收, 待结算: 0, 多到待结转: 0, 差额, 累计, 开票差 };
  });
}
export type 平台合计行 = { 平台: string | null; 币种: string; 应收: number; 已收: number; 余额: 0; 待结算: number; 待结转: number; 多到待结转: number };
/**
 * 同平台同币种一行，总数里平台单只从这里来。余额一直是 0：待结算（没进批次的、进了没到账的）和待结转都不算欠款、不催、不算预收。
 * 没进批的 = 没有挂在任何没作废批次上的平台单，只传新单（老单进批次前算在 拆老单 的历史未核，进了批次才从那边拿掉）；还不知道哪个平台时 平台 = null
 */
export function 平台合计(批们: readonly 平台批[], 没进批的: readonly (平台单 & { 平台: string | null; 币种: string })[] = []): 平台合计行[] {
  const m = new Map<string, 平台合计行>();
  const 行 = (平台: string | null, 币种: string): 平台合计行 => {
    const 键 = JSON.stringify([平台, 币种]), v = m.get(键) ?? { 平台, 币种, 应收: 0, 已收: 0, 余额: 0 as const, 待结算: 0, 待结转: 0, 多到待结转: 0 };
    m.set(键, v);
    return v;
  };
  for (const b of 平台结转(批们)) {
    const v = 行(b.平台, b.币种);
    v.应收 += b.应收; v.待结算 += b.待结算; v.多到待结转 += b.多到待结转; v.已收 += 批已收(b);
    if (b.累计 !== null) v.待结转 = b.累计;
  }
  for (const d of 没进批的) { const v = 行(d.平台, d.币种), n = 单应收(d); v.应收 += n; v.待结算 += n; }
  return [...m.values()];
}

/**
 * 老单拆两份，各自再过 算一份。应收 = 应收of 的结果（整单）；变更们 = 打开以后各次生效变更的增减额（作废重签 = 新旧金额的差）。
 *   - 启用后 = 变更加起来，最低 0、不超过整单应收（结算金额可能比加的还少）；历史未核 = 整单应收 - 启用后、最低 0，所以净减少、结算差额都落在历史未核
 *   - 结算把整单定成一种币、变更里有别的币：按赢单汇率把变更净增加折成结算币种再卡上限；缺汇率不折，各币种照原样算，回 缺汇率
 *   - 段应收 = 付款阶段「新加的」那份按什么开：结算确认后只剩结算币种一个数（变更里别的币种折进来），别的币种段归 0；缺汇率照原币种
 *   - 已取消（财务核过）：启用后 0，留下的钱全归历史未核
 *   - 老平台单（来源 = 平台单）加过钱也不分：应收、到账、退款全归历史未核
 *   - 原来没填 = 打开前合同和项目上那格都没有金额。后来有了结算金额、平台单金额（来源 = 应收of 的来源），或整单数超出打开后加的那部分（补录了合同），按数算；
 *     都没有才把历史未核的应收回 null（没填金额），不当 0。那格有金额的，发起第一次变更时先补成主合同再算
 *   - 老单标成平台单、还没进批次的照样拆（落在历史未核）；进了批次就别再传进来，只在 平台合计 算
 *   - 退款跟着原来那笔到账；到账没选过归哪份的算原来的
 */
export function 拆老单(x: { 应收: readonly 币额[] | null; 来源?: ReturnType<typeof 应收of>["来源"]; 原来没填?: boolean; 变更们: readonly 币额[]; 到账们: readonly 到账[]; 退款们: readonly 退款[]; 已取消: boolean; 赢单汇率?: Readonly<Record<string, number | null | undefined>> }) {
  const 总 = 按币种加(x.应收 ?? []), 变 = 按币种加(x.变更们);
  const 币们 = [...new Set([...总, ...变].map((r) => r.币种))];
  const 总of = (币: string) => 总.find((r) => r.币种 === 币)?.分 ?? 0;
  const 平台 = x.来源 === "平台单";
  let 新 = 币们.map((币种) => {
    const 增 = Math.max(0, 变.find((r) => r.币种 === 币种)?.分 ?? 0);
    return { 币种, 分: x.已取消 || 平台 ? 0 : x.应收 === null ? 增 : Math.max(0, Math.min(增, 总of(币种))) };
  });
  const 新款 = 平台 ? [] : x.到账们.filter((p) => p.归 === "新加的"), 是新 = (id: string) => 新款.some((p) => p.id === id);
  // 别的币种有正数时，负的行留着给 算一份 折着抵
  const 有正 = 总.some((r) => r.分 > 0);
  let 史 = 币们.map((币种) => { const 剩 = 总of(币种) - (新.find((r) => r.币种 === 币种)?.分 ?? 0); return { 币种, 分: 有正 ? 剩 : Math.max(0, 剩) }; });
  const 结 = x.来源 === "结算" && !x.已取消 && 总.length === 1 ? 总[0] : null;
  const 异 = 结 ? 变.filter((r) => r.分 && r.币种 !== 结.币种) : [];
  const 率 = (币: string): number => (币 === 人民币 ? 1 : x.赢单汇率?.[币] || 0);
  const 缺汇率 = 结 && 异.length ? [结, ...异].map((r) => r.币种).filter((币) => !率(币)) : [];
  let 段应收: 币额[] | null = null;
  if (结 && 异.length && !缺汇率.length) {
    const 净 = 整(加(变.map((r) => r.分 * 率(r.币种))) / 率(结.币种)), 增 = Math.max(0, Math.min(净, 结.分));
    // 没卡到、也没有减项：启用后保留原币种
    新 = 净 <= 结.分 && 变.every((r) => r.分 >= 0) ? 变 : [{ 币种: 结.币种, 分: 增 }];
    史 = [{ 币种: 结.币种, 分: Math.max(0, 结.分 - 增) }];
    段应收 = [{ 币种: 结.币种, 分: 增 }];
  }
  const 有确定数 = x.来源 === "结算" || x.来源 === "平台单" || 史.some((r) => r.分 !== 0);
  const 没填 = !x.已取消 && (x.应收 === null || (!!x.原来没填 && !有确定数));
  return {
    缺汇率,
    段应收: 段应收 ?? 新,
    启用后: { 应收: 新, 到账们: 新款, 退款们: x.退款们.filter((r) => 是新(r.paymentId)) },
    历史未核: { 应收: 没填 ? null : 史, 到账们: x.到账们.filter((p) => !是新(p.id)), 退款们: x.退款们.filter((r) => !是新(r.paymentId)) },
  };
}
export { 原到账编号 };
/** 新加的钱里财务选了转抵原来的那部分，单拆成一笔「原来的」（编号带记号，原到账编号 换回）；退款先算在留下的那部分 */
export function 拆转抵(到账们: readonly 到账[], 退款们: readonly 退款[]): { 到账们: 到账[]; 退款们: 退款[] } {
  const 款: 到账[] = [], 退 = [...退款们];
  for (const p of 到账们) {
    const 转 = p.归 === "新加的" && p.已确认 ? Math.min(p.转抵分 ?? 0, p.金额分) : 0;
    if (!转) { 款.push(p); continue; }
    // 手续费只跟一边走：留着的那部分；整笔转走了跟着转
    const 全转 = 转 === p.金额分, 费 = p.费分 ? [全转 ? 0 : p.费分, 全转 ? p.费分 : 0] : null;
    款.push({ ...p, 金额分: p.金额分 - 转, ...(费 ? { 费分: 费[0] } : {}) }, { ...p, id: p.id + 转抵尾, 归: "原来的", 金额分: 转, 转抵分: 0, ...(费 ? { 费分: 费[1] } : {}) });
    let 剩 = p.金额分 - 转;
    for (const [i, r] of 退.entries()) {
      if (r.paymentId !== p.id || !r.已确认) continue;
      const 留 = Math.min(剩, r.金额分); 剩 -= 留;
      if (留 < r.金额分) { 退[i] = { ...r, 金额分: 留 }; 退.push({ ...r, paymentId: p.id + 转抵尾, 金额分: r.金额分 - 留 }); }
    }
  }
  return { 到账们: 款, 退款们: 退 };
}

/**
 * 一份（新单整单；老单的原来的或新加的）现在多收了多少。到账们是这一份、拆转抵 以后的；退款们的「已确认」要把在等确认、要先占掉的也算上。
 *   - 应收全是 0（取消没约定留下、新加的减没了）：收的全是多收
 *   - 结币（结算确认、取消核定后应收只剩这一种币）：别的币种按到账日汇率折人民币、再按赢单汇率折成结币，超过应收的才算多
 *   - 没结算：分币种看；应收里别的币种还没顶完的先从多出来的里扣（折算）。应收里没有的币种：应收的几种都收清了整笔列，没收清的按到账日汇率折过来先顶欠的（几种外币接着顶），超出的才列
 * 缺汇率的那部分不猜、不算进去（缺汇率 = 缺赢单日的，缺到账 = 缺到账日的）。上限 = 这笔到账现在最多能退多少（原币）：剩下的和多出来的折回原币取小。分到 = 从最后收的那笔往前摊，折算 = 占了多少结币
 */
export function 一份多收(x: {
  应收: readonly 币额[]; 到账们: readonly 到账[]; 退款们: readonly 退款[]; 结币: string | null;
  赢单汇率: Readonly<Record<string, number | null | undefined>>;
}): { 上限: Map<string, number>; 分到: { paymentId: string; 币种: string; 分: number; 折算: number | null }[]; 缺汇率: string[]; 缺到账: string[] } {
  const 款 = x.到账们.filter((p) => p.已确认).sort((a, b) => b.时刻 - a.时刻)
    .map((p) => ({ id: p.id, 币种: p.币种, 汇率: p.币种 === 人民币 ? 1 : p.汇率, 净: Math.max(0, p.金额分 - 加(x.退款们.filter((r) => r.已确认 && r.paymentId === p.id).map((r) => r.金额分))) }));
  const 应 = (币: string) => 加(x.应收.filter((r) => r.币种 === 币).map((r) => r.分));
  const 收 = (币: string) => 加(款.filter((p) => p.币种 === 币).map((p) => p.净));
  const 率 = (币: string): number => (币 === 人民币 ? 1 : x.赢单汇率[币] || 0);
  const 缺 = new Set<string>(), 缺到账 = new Set<string>(), 上限 = new Map<string, number>();
  const 分到: { paymentId: string; 币种: string; 分: number; 折算: number | null }[] = [];
  const 记 = (p: (typeof 款)[number], 分数: number, 折算: number | null = null) => { if (分数 > 0) 分到.push({ paymentId: p.id, 币种: p.币种, 分: 分数, 折算 }); };
  /** 一种币里从最后收的那笔往前摊 */
  const 摊 = (币: string, 多: number) => {
    let 剩 = 多;
    for (const p of 款.filter((y) => y.币种 === 币)) { 上限.set(p.id, Math.max(0, Math.min(p.净, 多))); const 数 = Math.max(0, Math.min(剩, p.净)); 剩 -= 数; 记(p, 数); }
  };
  const 币们 = [...new Set(款.map((p) => p.币种))], 要收 = [...new Set(x.应收.map((r) => r.币种))];
  /** 超出的人民币数，按到账日汇率折回原币，从最后收的那笔往前摊（几种币混着） */
  const 按人民币摊 = (本: typeof 款, 超: number) => {
    let 剩 = 超;
    for (const p of 本) {
      const 回 = (人: number) => Math.floor(人 / p.汇率! + 1e-6);
      上限.set(p.id, Math.min(p.净, 回(超)));
      const 占 = Math.min(剩, p.净 * p.汇率!);
      剩 -= 占;
      记(p, Math.min(p.净, 回(占)));
    }
  };
  if (要收.every((币) => 应(币) <= 0)) {
    for (const 币 of 币们) 摊(币, 收(币));
  } else if (x.结币) {
    const 结 = x.结币, r = 率(结), 折来 = new Map<string, number>();
    for (const p of 款) {
      if (p.币种 === 结) continue;
      if (!r) 缺.add(结); else if (!p.汇率) 缺到账.add(p.币种); else 折来.set(p.id, (p.净 * p.汇率) / r);
    }
    const 本 = 收(结), 多 = Math.max(0, 整(本 - 应(结) + 加([...折来.values()])));
    let 剩 = 多;
    const 本份 = Math.max(0, Math.min(多, 本 - 应(结)));
    摊(结, 本份);
    for (const p of 款) if (p.币种 === 结) 上限.set(p.id, Math.min(p.净, 多));
    剩 -= 本份;
    for (const p of 款) {
      const 值 = 折来.get(p.id);
      if (值 === undefined) continue;
      const 回 = (结分: number) => Math.floor((结分 * r) / p.汇率! + 1e-6);
      上限.set(p.id, Math.min(p.净, 回(多)));
      const 占 = Math.min(剩, 值), 数 = Math.min(p.净, 回(占));
      剩 -= 占;
      记(p, 数, 整(占));
    }
  } else {
    let 顶掉 = 0; // 应收里没有的币种已经顶掉的欠款（人民币分）
    for (const 币 of 币们) {
      const 别 = 要收.filter((d) => d !== 币);
      let 多: number;
      if (应(币) > 0) {
        let 欠 = 0;
        for (const d of 别) {
          const 数 = 应(d) > 0 ? Math.max(0, 应(d) - 收(d)) : 应(d);
          if (!数) continue;
          if (!率(d)) 缺.add(d);
          欠 += 数 * 率(d);
        }
        if (欠 && !率(币)) 缺.add(币);
        多 = 缺.size || 缺到账.size ? 0 : 整(收(币) - 应(币) - (欠 ? 欠 / 率(币) : 0));
      } else if (别.every((d) => 收(d) >= 应(d))) 多 = 收(币);
      else {
        const 本 = 款.filter((p) => p.币种 === 币), 缺的 = 别.filter((d) => 应(d) > 收(d) && !率(d)), 没到账率 = 本.some((p) => !p.汇率);
        for (const d of 缺的) 缺.add(d);
        if (没到账率) 缺到账.add(币);
        if (缺的.length || 没到账率) continue;
        const 欠 = Math.max(0, 加(别.map((d) => Math.max(0, 应(d) - 收(d)) * 率(d))) - 顶掉);
        const 值 = 加(本.map((p) => p.净 * p.汇率!)), 超 = Math.max(0, 值 - 欠);
        顶掉 += Math.min(值, 欠);
        按人民币摊(本, 超);
        continue;
      }
      摊(币, Math.max(0, 多));
    }
  }
  return { 上限, 分到, 缺汇率: [...缺], 缺到账: [...缺到账] };
}
/** 转抵最多转到原来的还欠的数：按笔往下摊 */
export function 摊到上限(分到: readonly { paymentId: string; 分: number }[], 上限: number): { paymentId: string; 分: number }[] {
  let 剩 = 上限;
  return 分到.flatMap((x) => { const 分 = Math.min(剩, x.分); 剩 -= 分; return 分 > 0 ? [{ paymentId: x.paymentId, 分 }] : []; });
}

/** 登记到账时默认选哪份：启用后有增加 = 新加的 */
export const 默认归 = (启用后应收: readonly 币额[]): 归哪份 => (启用后应收.some((r) => r.分 > 0) ? "新加的" : "原来的");

/** 同一份、同一币种算一组 */
export const 组键 = (part: string | null, 币: string) => `${part ?? ""}|${币}`;
