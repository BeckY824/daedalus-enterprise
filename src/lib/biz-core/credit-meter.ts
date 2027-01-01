/**
 * AI 计量包装（P2-L1e）：冻结 → 跑 → 结算 / 退回，套在每个 AI 入口的最外层。
 *
 * 硬约束：c2 现在没有授权文件，AI 行为必须零变化。
 *   只有 读授权() 是「有效」并且授权里写了点数，才冻结和结算；其余任何状态直接 return fn()，不写账、不查库。
 *   「写了点数」= 点数月额 不是 null，或 点数只记账 为 true（试验田月额不限、但要记账）。
 *   月额 null 且不记账 = 不限量不计量，同样直接放行。
 *   读授权() 要读盘验签，进程内缓存 60 秒（授权文件换了最多 60 秒生效）。
 *
 * 流程（计量模式）：
 *   1. 冻结预估点数；余额不足（只记账不会）抛 点数不足错，fn 不跑；
 *   2. 在 AsyncLocalStorage 上下文里跑 fn：llm.ts 的 chatMessagesOnce / chatTools / chatTextStream 读回包 usage 累计（没有按字符估）；
 *   3. 成功 → 结算（实耗 = 取实耗(结果) ?? 上下文累计 token 折点数）；抛错 → 退回再原样抛；
 *   4. 记账本身出错（库忙等）只 console.warn，不影响业务结果：冻结就失败的，这一次不计量直接放行（宁可漏记，不丢 AI 回答）。
 *
 * 已经在计量上下文里（嵌套入口，如简报里再调背调的某一步）直接放行，不二次冻结：外层统一结算。
 *
 * 调过模型之后才抛错（回包认不出、流式中途断开）：累计用量大于 0 就按实耗结算，不退回（模型已经花了钱）；累计是 0 才退回。
 * 例外：抛的是「AI 调用超时」（TimeoutError，或 llm.ts 改写成人话后打了超时记号的）一律整笔退回，不管前面几步花了多少（E-771 第 2 条）。原因写「AI超时」。
 * 是超时错 认任何 TimeoutError（含非模型的 fetch），新加计量入口要注意。悬挂收回仍写「超时」，两个词不要并成一个。
 * 悬挂的冻结（结算 / 退回都没成、进程崩溃）由 启动超时退回钟 每 10 分钟收一次，只在计量模式下挂（instrumentation）。
 * 记账故障放行的次数记进 漏记统计()，并写一条审计，给管理员对账用（这次只记，不做界面）。
 *
 * 点数换算（每功能几点、1 点多少 token）12-05 才定价，这里先占位：1 点 = 1000 token（每点token），向上取整、至少 1 点。
 */
import { 读授权, type 授权, type 授权状态 } from "@/lib/license";
import { 冻结, 结算, 退回, 超时退回, 单笔上限, 今日已用点数, 本月已用点数, 余额, 请求号已有冻结 } from "@/lib/biz-core/credit";
import { 取月上限 } from "@/lib/biz-core/credit-cap";
import { 在用量里 } from "@/lib/ai-call-log";
import { 当前计量, 在计量里, 是超时错, 取实测用量, type 计量上下文 } from "@/lib/credit-meter-ctx";

export { 当前计量 } from "@/lib/credit-meter-ctx";

/** 占位换算：1 点 = 1000 token。12-05 定价后只改这一处 */
export const 每点token = 1000;
export function token折点数(token: number): number {
  if (!(token > 0)) return 0;
  return Math.min(单笔上限, Math.max(1, Math.ceil(token / 每点token)));
}

/**
 * 各入口的冻结预估点数默认值（读不到配置时用）。
 * X-187：普通对话（ai-ask）1、背调（ai-research）10；转写每 10 分钟 5（asr，这个数是「每 10 分钟」的基准，不是一次的预估，见 转写点数）。
 * 其余入口 X-187 没定，沿用原占位值（按各入口最长输出估），等 Even 定。
 */
export const 默认预估点数 = {
  "ai-paste": 20,
  "ai-parse": 10,
  "ai-brief": 10,
  "ai-wakeup": 5,
  "ai-reply": 5,
  "ai-invite": 5,
  "ai-research": 10,
  "ai-profile-suggest": 8,
  "ai-coach-rec": 10,
  "ai-follow-rec": 10,
  "ai-ask": 1,
  "asr": 5,
  "ai-prebrief": 10,
  "ai-review-card": 10,
} as const;
export type 计量入口名 = keyof typeof 默认预估点数;

/** 组织设置里存点数基准的 key：值形如 { "ai-ask": 2, "ai-research": 12 }；没存 / 读不到 / 不是正数的项用默认 */
export const 点数配置键 = "entCreditCost";

/** 取某入口的预估点数：读设置，读不到（没存、库忙、值不合法）用默认值。只记账不拦，所以这里出任何错都不能挡 AI */
export async function 取预估点数(入口: 计量入口名): Promise<number> {
  const 默认 = 默认预估点数[入口];
  try {
    const { getSetting } = await import("@/lib/settings");
    const 配 = await getSetting<Record<string, unknown>>(点数配置键);
    const v = 配 && typeof 配 === "object" ? 配[入口] : undefined;
    return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(单笔上限, Math.ceil(v)) : 默认;
  } catch {
    return 默认;
  }
}

/** 转写按时长计：每满 / 不满 10 分钟算一档（向上取整、至少一档），每档 基准 点（基准取 取预估点数("asr")，默认 5） */
export const 转写档毫秒 = 10 * 60_000;
export function 转写点数(时长毫秒: number, 每档点数: number): number {
  const 档 = Math.max(1, Math.ceil((Number.isFinite(时长毫秒) ? 时长毫秒 : 0) / 转写档毫秒));
  return Math.min(单笔上限, 档 * Math.max(1, Math.ceil(每档点数)));
}

export class 点数不足错 extends Error {
  readonly 点数不足 = true;
  readonly status = 402;
  constructor(public 需要: number, public 余额: number) {
    super(`AI 点数不够了（这次最多要 ${需要} 点，还剩 ${余额} 点），请联系系统管理员兑换充值码`);
  }
}

/** 请求号已收口 / 冲突：不能放行（放行 = 免费用一次），也不是记账故障 */
export class 请求号错 extends Error {
  constructor(public readonly 状态: "请求号已收口" | "请求号冲突") {
    super(`这次 AI 请求已经处理过或请求号冲突（${状态}），请刷新后重试`);
  }
}

/** 单人单日点数上限用完：不放行，也不是记账故障 */
export class 今日点数用完错 extends Error {
  readonly status = 402;
  constructor(public 已用: number, public 上限: number) {
    super("今日点数已用完，明天（北京时间零点后）再用，或联系系统管理员");
  }
}

/** 成员本月点数上限用完（二阶段 8.2）：不放行、不扣点，也不是记账故障；别人不受影响 */
export class 本月点数用完错 extends Error {
  readonly status = 402;
  constructor(public 已用: number, public 上限: number) {
    super("本月点数已用到上限，请找管理员调整");
  }
}

const 缓存毫秒 = 60_000;
let 缓存: { 时刻: number; 路径键: string; 状态: 授权状态 } | null = null;
export function 清授权缓存() {
  缓存 = null;
}

/** 读授权的进程内缓存。路径变了（测试改 ENT_LICENSE_PATH）自动失效 */
function 授权现状(现在 = Date.now()): 授权状态 {
  const 键 = `${process.env.ENT_LICENSE_PATH ?? ""}|${process.env.CRM_DATA_DIR ?? ""}|${process.env.DATABASE_URL ?? ""}`;
  if (缓存 && 缓存.路径键 === 键 && 现在 - 缓存.时刻 < 缓存毫秒 && 现在 >= 缓存.时刻) return 缓存.状态;
  const 状态 = 读授权();
  缓存 = { 时刻: 现在, 路径键: 键, 状态 };
  return 状态;
}

/** 这份授权要不要计量：有效，并且写了点数（月额 或 只记账） */
export function 计量授权(状态: 授权状态): 授权 | null {
  if (状态.状态 !== "有效") return null;
  const a = 状态.授权;
  if (a.点数月额 === null && a.点数只记账 !== true) return null;
  return a;
}

/** 现在是不是计量模式（授权有效且写了点数）：设置页据此决定摆不摆「月上限」列。读授权出任何错都按没开 */
export function 计量开着(): boolean {
  try {
    return 计量授权(授权现状()) !== null;
  } catch {
    return false;
  }
}

/** 当前登录用户的 id：入口里 requireUser 还没拿到时用（只在计量模式才会被调，c2 现在不会走到） */
export async function 当前用户id(): Promise<string> {
  const { requireUser } = await import("@/lib/auth");
  return (await requireUser()).id;
}

export type 计量参数<R = never> = {
  /** 入口名，写进冻结行 entry，如 "ai-paste" */
  入口: string;
  /** 用户 id；给函数就只在计量模式才去取（c2 没授权时不多一次 IO） */
  用户: string | (() => Promise<string>);
  /** 数，或到计量模式才去取的函数（c2 没授权时不多一次读设置） */
  预估点数: number | (() => Promise<number>);
  请求号?: string;
  /** 请求号命中「已冻结（重复）」（同一请求还在处理）时的返回值：给了就直接返回它，不再跑 fn（不再调模型）；没给保持原样（fn 照跑） */
  重复时?: () => R | Promise<R>;
  /** 自带 Key 的不扣点（目前企业版没有这个区分，留口子） */
  BYOK?: boolean;
  /** 免费入口（E-771：名片识别不扣点）：直接放行，不冻结、不记账。给函数 = 确认进了计量模式（授权有效）才去算，c2 没授权时零额外工作 */
  免费?: boolean | (() => boolean | Promise<boolean>);
  /** 事后记账（转写做完才记）：已发生的消耗照扣，超成员月上限只记一笔审计、不抛错、不拦 */
  事后记账?: true;
  /** 测试用：直接给授权状态，跳过读盘和缓存 */
  授权状态?: 授权状态;
};

/** 记账故障放行 / 结算没成的次数：进程内计数 + 审计一条，给管理员对账看「漏记 N 次」 */
const 漏记 = { 次数: 0, 最近: null as { 入口: string; 类型: string; 原因: string; 时刻: string } | null };
export function 漏记统计() {
  return { 次数: 漏记.次数, 最近: 漏记.最近 };
}
export function 清漏记统计() {
  漏记.次数 = 0;
  漏记.最近 = null;
}
export async function 记漏记(入口: string, 类型: "冻结没成" | "结算没成" | "退回没成" | "事后记账余额不足" | "事后记账超月上限" | "上限没判" | "请求号冲突", 用户: string | null, e: unknown, 附加: Record<string, unknown> = {}): Promise<void> {
  const 原因 = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  漏记.次数 += 1;
  漏记.最近 = { 入口, 类型, 原因, 时刻: new Date().toISOString() };
  console.warn(`[计量] ${入口} ${类型}，漏记第 ${漏记.次数} 次：${原因}`);
  try {
    const { recordAudit } = await import("@/lib/audit");
    await recordAudit({ user: { id: 用户 ?? "system", name: "AI 计量" }, action: "credit_leak", entity: "Ai", entityId: 入口, summary: `AI 计量${类型}，这次没记账（${入口}）`, detail: { 入口, 类型, 原因, ...附加 } });
  } catch {
    /* 审计自己写不进也不能挡业务 */
  }
}

/** 点数不足 / 请求号错 转成 server action 的 { ok:false, error }（Next 生产环境会把抛出的错抹成通用报错，用户看不到点数不够）；其他错原样抛。放在 带额度 的回调里，没给出结果的那次额度照退 */
export async function 计量回执<T extends { ok: boolean }>(p: Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof 点数不足错 || e instanceof 请求号错 || e instanceof 今日点数用完错 || e instanceof 本月点数用完错) return { ok: false, error: e.message };
    throw e;
  }
}

/** 超时退回的一轮：创建超过「超时毫秒」还冻结中的退回。出错只记 warn */
export async function 超时退回一轮(超时毫秒 = 30 * 60_000, 现在 = Date.now()): Promise<{ 笔数: number; 点数: number } | null> {
  try {
    const r = await 超时退回(new Date(现在 - 超时毫秒));
    if (r.笔数) console.warn(`[计量] 超时退回 ${r.笔数} 笔共 ${r.点数} 点`);
    return r;
  } catch (e) {
    console.warn("[计量] 超时退回这一轮没成：", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * 挂超时退回定时（instrumentation 起后台任务时调一次）：没有计量授权（c2 现状）什么都不挂，返回 null；
 * 计量模式下启动时先收一遍，之后每 10 分钟一遍（只收超过 30 分钟的）。授权文件是后放的，要重启一次进程才挂上。
 */
export function 启动超时退回钟(opt: { 授权状态?: 授权状态; 间隔毫秒?: number; 超时毫秒?: number } = {}): ReturnType<typeof setInterval> | null {
  let 授权: 授权 | null = null;
  try {
    授权 = 计量授权(opt.授权状态 ?? 授权现状());
  } catch {
    return null;
  }
  if (!授权) return null;
  void 超时退回一轮(opt.超时毫秒);
  const t = setInterval(() => void 超时退回一轮(opt.超时毫秒), opt.间隔毫秒 ?? 10 * 60_000);
  t.unref?.();
  return t;
}

/** 成员月上限挡下 / 超线的审计（审计写不进不影响判定） */
async function 记月上限审计(用户: string, 入口: string, 已用: number, 上限: number, 只记账: boolean, 事后记账 = false): Promise<void> {
  try {
    const { recordAudit } = await import("@/lib/audit");
    await recordAudit({
      user: { id: 用户, name: "AI 计量" }, action: "credit_member_cap", entity: "Ai", entityId: 入口,
      summary: 事后记账 ? `超月上限（事后记账未拦）：转写已完成，已发生的消耗照扣（${入口}）` : 只记账 ? `超月上限（只记账未拦）：成员本月点数已到上限，这次 AI 请求照常放行（${入口}）` : `成员本月点数已到上限，这次 AI 请求被挡（${入口}）`,
      detail: { 入口, 已用, 上限, ...(只记账 ? { 只记账: true } : {}), ...(事后记账 ? { 事后记账: true } : {}) },
    });
  } catch {
    /* 审计写不进也要照判 */
  }
}

/**
 * 成员月上限判定（二阶段 8.2），在冻结前、日上限之后。没给这个人设上限 = 不查账（只多一次设置读取，走缓存）。
 * 顺序：企业总池先判——池子不够（非只记账）先报「点数不足」，不让成员以为是自己的上限；再判本月已用 ≥ 上限就挡。
 * 只记账授权（点数只记账）：和日上限对齐，不挡，只记一笔审计「超月上限（只记账未拦）」。
 * 事后记账（转写做完才记）：已发生的消耗照扣，超上限只记一笔审计「超月上限（事后记账未拦）」，不抛错、不判池子（池子不够由冻结报点数不足）。
 * 读上限 / 查账出任何错都放行（和别的判定一致：宁可漏拦，不丢 AI 回答），写一条漏记（类型「上限没判」）。挡下时记一条审计，不扣点、不冻结。
 */
async function 判月上限(授权: 授权, 用户: string, 入口: string, 预估: number, 事后记账 = false): Promise<void> {
  const 只记账 = 授权.点数只记账 === true;
  let 上限: number | null;
  let 已用 = 0;
  try {
    上限 = await 取月上限(用户);
    if (上限 === null) return;
    if (!只记账 && !事后记账) {
      const 余 = await 余额();
      if (余 < 预估) throw new 点数不足错(预估, 余);
    }
    已用 = await 本月已用点数(用户);
  } catch (e) {
    if (e instanceof 点数不足错) throw e;
    await 记漏记(入口, "上限没判", 用户, e);
    return;
  }
  if (已用 < 上限) return;
  await 记月上限审计(用户, 入口, 已用, 上限, 只记账, 事后记账);
  if (只记账 || 事后记账) return;
  throw new 本月点数用完错(已用, 上限);
}

/**
 * 提交转写前先判月上限（二阶段 8.2）：转写是做完才记账的，被挡了就不发起转写（不白花转写费）。
 * 只判成员月上限（不判池子）；没开计量 / 只记账 / 没设上限 / 读不出来都放行；到上限抛 本月点数用完错并记审计。
 */
export async function 转写前判月上限(用户: string, 授权状态?: 授权状态): Promise<void> {
  let 授权: 授权 | null;
  try {
    授权 = 计量授权(授权状态 ?? 授权现状());
  } catch {
    return;
  }
  if (!授权 || 授权.点数只记账 === true) return;
  let 上限: number | null;
  let 已用: number;
  try {
    上限 = await 取月上限(用户);
    if (上限 === null) return;
    已用 = await 本月已用点数(用户);
  } catch (e) {
    await 记漏记("asr", "上限没判", 用户, e);
    return;
  }
  if (已用 < 上限) return;
  await 记月上限审计(用户, "asr", 已用, 上限, false);
  throw new 本月点数用完错(已用, 上限);
}

/** 入口外壳：先挂上「AI 调用明细」的上下文（谁、哪个入口，授权有没有都一样），再走原来的计量流程；上下文只是个标签，不改任何计量行为 */
export async function 计量调用<T, R = never>(参数: 计量参数<R>, fn: () => Promise<T>, 取实耗?: (结果: T) => number | null): Promise<T | R> {
  return 在用量里({ 功能: 参数.入口, 谁: 参数.用户 }, () => 计量调用内(参数, fn, 取实耗));
}

async function 计量调用内<T, R = never>(参数: 计量参数<R>, fn: () => Promise<T>, 取实耗?: (结果: T) => number | null): Promise<T | R> {
  if (参数.BYOK || 参数.免费 === true) return fn();
  let 授权: 授权 | null;
  try {
    授权 = 计量授权(参数.授权状态 ?? 授权现状());
  } catch {
    授权 = null; // 读授权出任何错都按不计量
  }
  if (!授权) return fn();
  if (当前计量()) return fn(); // 嵌套：外层已经在计量
  if (typeof 参数.免费 === "function") {
    let 免: boolean;
    try { 免 = await 参数.免费(); } catch { 免 = false; } // 判不了按收费算，不放过计量
    if (免) return fn();
  }

  // 取用户放在 try 外：requireUser 抛的跳转 / 未登录错误要原样出去，不能被当成记账故障吞掉
  const 用户 = typeof 参数.用户 === "function" ? await 参数.用户() : 参数.用户;
  let 冻结id: string | null = null;
  let 已重复 = false;
  try {
    // 单人单日硬上限（计量模式、授权写了才查）：当天已冻结 + 已结算 ≥ 上限就不放行；查在冻结前，不动账
    // 注意：先查后冻结，中间不加锁，是软上限——同一个人并发发起时可能多放行一笔，多出的只是一笔预估点数（单笔上限内），不追究
    const 日上限 = 授权.单人单日点数上限;
    // 只记账 = 不拦（CGM 试验田月额不限、只要记账）：不执行日上限
    if (typeof 日上限 === "number" && 授权.点数只记账 !== true) {
      const 已用 = await 今日已用点数(用户);
      if (已用 >= 日上限) throw new 今日点数用完错(已用, 日上限);
    }
    const 预估 = typeof 参数.预估点数 === "function" ? await 参数.预估点数() : 参数.预估点数;
    const 点 = Math.min(单笔上限, Math.max(1, Math.ceil(预估)));
    // 同一请求号重复进来（asr 记账重复、整理重试同号）：交给冻结里现成的去重，不先被月上限挡、也不记假漏记
    const 已有冻结 = 参数.请求号 ? await 请求号已有冻结(参数.请求号) : false;
    if (!已有冻结) await 判月上限(授权, 用户, 参数.入口, 点, 参数.事后记账 === true);
    const r = await 冻结({ 入口: 参数.入口, 用户, 点数: 点, 请求号: 参数.请求号, 授权 });
    if (r.状态 === "余额不足") throw new 点数不足错(r.需要, r.余额);
    if (r.状态 === "请求号已收口" || r.状态 === "请求号冲突") throw new 请求号错(r.状态);
    if ("重复" in r && r.重复 && 参数.重复时) 已重复 = true;
    冻结id = r.冻结id;
  } catch (e) {
    if (e instanceof 点数不足错 || e instanceof 请求号错 || e instanceof 今日点数用完错 || e instanceof 本月点数用完错) throw e;
    await 记漏记(参数.入口, "冻结没成", 用户, e);
    return fn();
  }

  // 同一请求号还在处理：原笔归第一次调用结算，这里不跑 fn、不动这笔冻结
  if (已重复 && 参数.重复时) return 参数.重复时();

  const ctx: 计量上下文 = { token: 0, 次数: 0, 估算次数: 0 };
  let 结果: T;
  try {
    结果 = await 在计量里(ctx, fn);
  } catch (e) {
    if (是超时错(e)) {
      // E-771 第 2 条：AI 调用超时那一次不扣点——哪怕前面几步已经调成功过，整笔冻结全数退回、不记实耗。原因写「AI超时」，和 超时退回() 的「超时」分开。
      // 任何 TimeoutError 都整笔退，新加计量入口要注意。
      await 退回(冻结id, "AI超时").catch((x) => 记漏记(参数.入口, "退回没成", 用户, x));
    } else if (ctx.token > 0) {
      // 已经调过模型：照累计用量结算，不退回
      await 结算(冻结id, Math.min(单笔上限, token折点数(ctx.token)), 取实测用量(ctx)).catch((x) => 记漏记(参数.入口, "结算没成", 用户, x));
    } else {
      await 退回(冻结id, "失败").catch((x) => 记漏记(参数.入口, "退回没成", 用户, x));
    }
    throw e;
  }
  try {
    let 实耗 = token折点数(ctx.token);
    try {
      const v = 取实耗 ? 取实耗(结果) : null;
      if (v !== null && v !== undefined && Number.isFinite(v)) 实耗 = v; // NaN / 无穷 / 取实耗自己抛错：改用上下文累计
    } catch {
      /* 同上 */
    }
    await 结算(冻结id, Math.min(单笔上限, Math.max(0, Math.round(实耗))), 取实测用量(ctx));
  } catch (e) {
    await 记漏记(参数.入口, "结算没成", 用户, e); // 这笔冻结留给超时退回
  }
  return 结果;
}
