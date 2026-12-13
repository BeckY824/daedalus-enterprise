/**
 * 五项能力打分（二阶段 6.3 第四块，第一段：权重配置 + 参与方开关 + 空矩阵）的纯规则，不碰库。
 * 口径：Even E-1197（五项名称）、E-1201 第一条 + E-1203（以方案第 7 节为准）：
 *   - 五项固定，名称与说明照她定的，不增不减；表头只写名称、说明放悬停
 *   - 权重：公司一套默认 + 可按人另设一套；每套五项各 0–100 整数、合计必须 = 100（服务端校验，回差多少）；某项可为 0（不参与）
 *   - 参与方：上级评 / 本人自评各一个开关；两边都开时「上级比例」可配（自评 = 100 − 上级），不固定各半；至少开一方
 *   - 矩阵每人每月标「本月用哪套权重」；改权重不回改旧月份（打分录入第二段落地时按打分当月快照，这一段不存分）
 * 默认值只在设置键不存在时补（公司各 20、上级评开 / 自评关、比例 50），代码里不写死别的数。
 */
export const 能力们 = [
  { 键: "cognition", 名: "认知力", 说明: "站在客户角度，挖透他的业务痛点、战略目标和内部谁说了算" },
  { 键: "expertise", 名: "专业力", 说明: "懂产品、懂行业，能按客户情况配出解决方案，而不只是报参数" },
  { 键: "relationship", 名: "关系力", 说明: "在客户公司里搭起多层人脉，和关键决策人建立长期信任" },
  { 键: "negotiation", 名: "谈判力", 说明: "不靠压价，而是在价格、条款、交付上找到双方都能接受的结果" },
  { 键: "execution", 名: "执行力", 说明: "把目标拆成每一步动作，跟进、复盘，让单子真正落地" },
] as const;
export type 能力键 = (typeof 能力们)[number]["键"];
export const 能力键们: readonly 能力键[] = 能力们.map((x) => x.键);
export type 权重 = Record<能力键, number>;
export const 权重合计 = 100;
export const 月份格式 = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 整块功能开关 = 能力 key「skill-score」（库里存成 Setting「enterprise.cap.skill-score」）；与主管工作台（coach-desk）、话术库的开关各自独立 */
export const 开关键 = "skill-score";
export const 权重键 = "coach.skill.weights.v1";
export const 参与键 = "coach.skill.parties.v1";

export const 默认公司权重 = (): 权重 => Object.fromEntries(能力键们.map((k) => [k, 权重合计 / 能力键们.length])) as 权重;

/** 校验一套权重：五项齐、各 0–100 整数、合计 100；不合格给原因（含差多少） */
export function 校验权重(x: unknown): { ok: true; 权重: 权重 } | { ok: false; error: string } {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || Array.isArray(o)) return { ok: false, error: "权重格式不对" };
  if (Object.keys(o).some((k) => !(能力键们 as readonly string[]).includes(k))) return { ok: false, error: "只有认知力、专业力、关系力、谈判力、执行力五项" };
  const 出 = {} as 权重;
  for (const { 键, 名 } of 能力们) {
    const v = o[键];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 权重合计) return { ok: false, error: `${名}要填 0 到 ${权重合计} 的整数` };
    出[键] = v;
  }
  const 和 = 能力键们.reduce((a, k) => a + 出[k], 0);
  if (和 !== 权重合计) return { ok: false, error: `五项合计要正好 ${权重合计}，现在是 ${和}（${和 < 权重合计 ? "还差" : "多了"} ${Math.abs(权重合计 - 和)}）` };
  return { ok: true, 权重: 出 };
}

/**
 * 存的整份权重：公司默认 + 按人覆盖；版本每改一次 +1（第二段按月快照时用）。
 * 12-13（E-1269 第 5 条）权重从次月生效：公司 / 按人这两块永远是「到现在为止已生效的那一套」，改的时候把整套新值先放进「待」（带「从 YYYY-MM 起」），
 * 月份一到（现月 ≥ 待.起）读的时候折进来；同一个月改几次，待 被整个覆盖 = 以最后一次为准。旧存档没有「待」= 全部已生效，照读。
 */
export type 待权重 = { 起: string; 公司: 权重; 按人: Record<string, 权重>; /** 这套待生效的权重存时的版本号（到了起始月才换上） */ 版本?: number };
/** 版本：每改一次 +1（也是页面比对「别人刚改过」用的）。现行版本：当前已生效那一套标的版本号（改了次月起的，当月仍标旧版本）；没有 = 同版本 */
export type 权重存档 = { 版本: number; 现行版本?: number; 公司: 权重; 按人: Record<string, 权重>; 待?: 待权重 };
const 非负整数 = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0;

export const 默认权重存档 = (): 权重存档 => ({ 版本: 0, 公司: 默认公司权重(), 按人: {} });

/** 读存的值：没存 = 默认；公司套坏了回默认；某个人的套坏了只丢那一个人（回公司套），都返回「坏」说明 */
export function 解读权重存档(存: unknown): { 存档: 权重存档; 坏: string[] } {
  const 坏: string[] = [];
  const 出 = 默认权重存档();
  if (存 == null) return { 存档: 出, 坏 };
  const o = 存 as { 版本?: unknown; 公司?: unknown; 按人?: unknown };
  if (typeof 存 !== "object") return { 存档: 出, 坏: ["整份"] };
  if (typeof o.版本 === "number" && Number.isInteger(o.版本) && o.版本 >= 0) 出.版本 = o.版本;
  const 公司 = 校验权重(o.公司);
  if (公司.ok) 出.公司 = 公司.权重;
  else 坏.push("公司默认");
  if (o.按人 && typeof o.按人 === "object") {
    for (const [id, w] of Object.entries(o.按人 as Record<string, unknown>)) {
      const r = 校验权重(w);
      if (r.ok) 出.按人[id] = r.权重;
      else 坏.push(id);
    }
  }
  const 现行 = (存 as { 现行版本?: unknown }).现行版本;
  if (非负整数(现行)) 出.现行版本 = 现行;
  const 待 = (存 as { 待?: unknown }).待;
  if (待 != null) {
    const t = 待 as { 起?: unknown; 公司?: unknown; 按人?: unknown };
    const 公 = 校验权重(t.公司);
    const 按人: Record<string, 权重> = {};
    let 好 = typeof t.起 === "string" && 月份格式.test(t.起) && 公.ok && !!t.按人 && typeof t.按人 === "object";
    if (好) for (const [id, w] of Object.entries(t.按人 as Record<string, unknown>)) { const r = 校验权重(w); if (r.ok) 按人[id] = r.权重; else 好 = false; }
    const 待版本 = (t as { 版本?: unknown }).版本;
    if (好 && 公.ok) 出.待 = { 起: t.起 as string, 公司: 公.权重, 按人, ...(非负整数(待版本) ? { 版本: 待版本 } : {}) };
    else 坏.push("待生效的权重");
  }
  return { 存档: 出, 坏 };
}

/** 到「月」这个月，已生效的那一套（待 的起始月到了就折进来；去掉 待）。月不传 = 不折，只看已生效的 */
export function 生效存档(存档: 权重存档, 月?: string): 权重存档 {
  const { 待, ...余 } = 存档;
  if (待 && 月 && 月 >= 待.起) return { ...余, 公司: 待.公司, 按人: 待.按人 };
  return { ...余 };
}

/** 到「月」这个月，标哪个版本号：待生效的起始月到了 = 待的版本，否则 = 现行版本（没有就是存档版本）；月不传 = 已生效的 */
export function 现行版本of(存档: 权重存档, 月?: string): number {
  if (存档.待 && 月 && 月 >= 存档.待.起) return 存档.待.版本 ?? 存档.版本;
  return 存档.现行版本 ?? 存档.版本;
}
export type 选用套 = { 来源: "公司默认" | "单独一套"; 版本: number; 权重: 权重 };
/** 这个人在「月」用哪套（月不传 = 已生效的）：有单独一套用单独的，否则公司默认；版本是整份存档的版本 */
export function 选用权重(存档: 权重存档, userId: string, 月?: string): 选用套 {
  const 用 = 生效存档(存档, 月);
  const 单 = 用.按人[userId];
  return 单 ? { 来源: "单独一套", 版本: 现行版本of(存档, 月), 权重: 单 } : { 来源: "公司默认", 版本: 现行版本of(存档, 月), 权重: 用.公司 };
}

export const 权重串 = (w: 权重) => 能力键们.map((k) => w[k]).join(" / ");

/** 参与方：上级评、本人自评；上级比例只在两边都开时有意义（自评 = 100 − 上级比例） */
export type 参与方 = { 上级评: boolean; 自评: boolean; 上级比例: number };
/** 上级占比从次月起（E-1269 第 5 条）：存在 parties.v1 里的「比例待」；两个开关即时生效，不走这里 */
export type 比例待 = { 起: string; 上级比例: number };
/** 读到「月」这个月的上级占比：待 起始月到了就用待里的；月不传 = 已生效的 */
export function 折比例(p: 参与方, 待: 比例待 | null, 月?: string): 参与方 {
  return 待 && 月 && 月 >= 待.起 ? { ...p, 上级比例: 待.上级比例 } : p;
}
export function 解读比例待(存: unknown): 比例待 | null {
  const t = (存 as { 比例待?: { 起?: unknown; 上级比例?: unknown } } | null)?.比例待;
  return t && typeof t.起 === "string" && 月份格式.test(t.起) && typeof t.上级比例 === "number" && Number.isInteger(t.上级比例) && t.上级比例 >= 0 && t.上级比例 <= 100 ? { 起: t.起, 上级比例: t.上级比例 } : null;
}
export const 默认参与方: Readonly<参与方> = { 上级评: true, 自评: false, 上级比例: 50 };

export function 校验参与方(x: unknown): { ok: true; 参与方: 参与方 } | { ok: false; error: string } {
  const o = x as Partial<参与方> | null;
  if (!o || typeof o !== "object") return { ok: false, error: "参与方格式不对" };
  if (typeof o.上级评 !== "boolean" || typeof o.自评 !== "boolean") return { ok: false, error: "上级评、自评只能是开或关" };
  if (!o.上级评 && !o.自评) return { ok: false, error: "上级评和自评至少开一个" };
  if (typeof o.上级比例 !== "number" || !Number.isInteger(o.上级比例) || o.上级比例 < 0 || o.上级比例 > 100) return { ok: false, error: "上级比例要填 0 到 100 的整数" };
  return { ok: true, 参与方: { 上级评: o.上级评, 自评: o.自评, 上级比例: o.上级比例 } };
}

export function 解读参与方(存: unknown): { 参与方: 参与方; 坏: boolean } {
  if (存 == null) return { 参与方: { ...默认参与方 }, 坏: false };
  const r = 校验参与方(存);
  return r.ok ? { 参与方: r.参与方, 坏: false } : { 参与方: { ...默认参与方 }, 坏: true };
}

/** 实际折算比例（合计 100）：只开一方 = 那一方 100；两边都开 = 上级比例 / 其余给自评 */
export function 生效比例(p: 参与方): { 上级: number; 自评: number } {
  if (p.上级评 && p.自评) return { 上级: p.上级比例, 自评: 100 - p.上级比例 };
  return p.上级评 ? { 上级: 100, 自评: 0 } : { 上级: 0, 自评: 100 };
}

/** 「本月」的月份标签（YYYY-MM），按北京时间（UTC+8）切月，时钟由调用方注入 */
export function 月份标签(现在: Date): string {
  const t = new Date(现在.getTime() + 8 * 3600 * 1000);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * 月快照（12-12 并入）：打分录入（第二段）存每月分记录时，把「这个月这个人用的那套权重本身 + 版本 + 参与方」整份拷进去。
 * 只存版本号查不回旧权重（改权重 = 覆盖那一键，没有历史），所以快照连权重一起存；之后怎么改权重都不动已存的月份。
 * 纯函数：深拷贝（改原对象不影响快照），可直接 JSON 存；这一段还没有存分的表，由第二段落库时调用。
 */
export type 月快照 = { 月: string; 来源: 选用套["来源"]; 版本: number; 权重: 权重; 参与方: 参与方; 比例: { 上级: number; 自评: number } };
export function 做月快照(月: string, 套: 选用套, p: 参与方): 月快照 {
  return { 月, 来源: 套.来源, 版本: 套.版本, 权重: { ...套.权重 }, 参与方: { ...p }, 比例: 生效比例(p) };
}

// ───────── 第二段：打分录入 + 存分（12-13）─────────

/** 打分方：上级（直属上级、有范围的管理角色）/ 自评（本人）。存库的字面就是这两个字 */
export type 打分方 = "上级" | "自评";
export const 打分方们: readonly 打分方[] = ["上级", "自评"];
/**
 * 量表：每项 1–5 的整数（方案第 5 节建议值，E-1201 请 Even 定量表，她 E-1203 没改量表 = 先按这个做；常量集中一处，改量表只改这里和文案）。
 * 综合分按百分制显示：Σ(单项 × 权重 / 100) / 最高分 × 100，四舍五入到整数
 */
export const 分数范围 = { 最小: 1, 最大: 5 } as const;
export type 五项分 = Record<能力键, number>;

export function 校验分数(x: unknown): { ok: true; 分: 五项分 } | { ok: false; error: string } {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || Array.isArray(o)) return { ok: false, error: "分数格式不对" };
  if (Object.keys(o).some((k) => !(能力键们 as readonly string[]).includes(k))) return { ok: false, error: "只有认知力、专业力、关系力、谈判力、执行力五项" };
  const 出 = {} as 五项分;
  for (const { 键, 名 } of 能力们) {
    const v = o[键];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 分数范围.最小 || v > 分数范围.最大) return { ok: false, error: `${名}要打 ${分数范围.最小} 到 ${分数范围.最大} 的整数` };
    出[键] = v;
  }
  return { ok: true, 分: 出 };
}

/** 月份往前 / 往后挪一个月（纯字符串算，不碰时钟） */
export function 挪月(月: string, 步: 1 | -1): string {
  const [y, m] = 月.split("-").map(Number);
  const 序 = y * 12 + (m - 1) + 步;
  return `${Math.floor(序 / 12)}-${String((序 % 12) + 1).padStart(2, "0")}`;
}

export type 合成结果 = {
  /** 每项合成分（保留 1 位小数）；没有可用的分 = null */
  单项: Record<能力键, number | null>;
  /** 百分制综合分（整数）；没有可用的分 = null */
  综合: number | null;
  /** 两边都参与、但只有一方打了：按已打的那一方算，标出是哪一方；其余 = null */
  仅: 打分方 | null;
};
const 一位 = (n: number) => Math.round(n * 10) / 10;
/**
 * 按当月快照合成：单项 = 各方分按「比例」加权平均，只有一方打了就按那一方（不把没打的当 0）；比例为 0 的一方不参与。
 * 综合 = Σ(单项 × 该月权重 / 100) 折成百分制。权重、比例都用传进来的当月快照，不读现行设置（改权重不回改旧月份）
 */
export function 合成综合(权重: 权重, 比例: { 上级: number; 自评: number }, 上级: 五项分 | null, 自评: 五项分 | null): 合成结果 {
  const 参 = [
    { 方: "上级" as const, 分: 上级, 比: 比例.上级 },
    { 方: "自评" as const, 分: 自评, 比: 比例.自评 },
  ];
  const 在 = 参.filter((x) => x.分 && x.比 > 0);
  const 和 = 在.reduce((a, x) => a + x.比, 0);
  const 空 = { 单项: Object.fromEntries(能力键们.map((k) => [k, null])) as Record<能力键, number | null>, 综合: null, 仅: null };
  if (!在.length || 和 <= 0) return 空;
  const 原 = Object.fromEntries(能力键们.map((k) => [k, 在.reduce((a, x) => a + x.分![k] * x.比, 0) / 和])) as Record<能力键, number>;
  const 总 = 能力键们.reduce((a, k) => a + (原[k] * 权重[k]) / 权重合计, 0);
  const 应有 = 参.filter((x) => x.比 > 0);
  return {
    单项: Object.fromEntries(能力键们.map((k) => [k, 一位(原[k])])) as Record<能力键, number | null>,
    综合: Math.round((总 / 分数范围.最大) * 100),
    仅: 应有.length > 1 && 在.length === 1 ? 在[0].方 : null,
  };
}
