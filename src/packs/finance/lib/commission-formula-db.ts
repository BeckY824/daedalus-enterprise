/**
 * 每人提成公式的读写（T-0699）。只在服务端用；算法和校验在 commission-formula.ts，谁能配在 commission-db.ts 能配每人提成比例。
 * 公式存 Setting 提成公式键，口径「公式」存在 按人提成比例键 那一格，两处同一笔写事务
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 查完再写 } from "@/lib/check-then-write"; import { 事务里读 } from "@/lib/pack-read";
import { invalidateSettingsCache } from "@/lib/settings";
import { 读组织 } from "@/lib/enterprise/org";
import { 看全部, 比例写, 结算写 } from "@/lib/team-scope";
import { 按人提成比例键, 提成公式键, 结算口径们, 规整按人提成比例, type 结算口径 } from "@/packs/finance/lib/commission";
import { 能配每人提成比例, 固定实际提成, 可配的人, 算固定 } from "@/packs/finance/lib/commission-db";
import { 补固定名下, 待固定的项目, type 补固定条 } from "@/packs/finance/lib/commission-autofix";
import { 格of, 读对象, 读某人公式, 读公式费用项们 } from "@/packs/finance/lib/commission-formula-calc";
import { 写回按人设置 } from "@/packs/finance/lib/commission-tiers-db";
import { 公式一样, 公式引用, 公式问题, 看到的版本of, 规整存的公式, 规整公式, type 公式, type 公式费用项, type 存的公式 } from "@/packs/finance/lib/commission-formula";
import { 结算状态值 } from "@/lib/project/order-amount";
import { 每人选口径开着 } from "@/lib/project-core/settle-pick-switch";
import { 提成公式动作 } from "@/lib/project-core/settle-words";
import type { 包库型 } from "@/lib/pack-db";

type 谁 = { id: string; role: string; name?: string };
type 错 = { ok: false; error: string };

export { 读某人公式, 读公式费用项们 };

/** 保存一批人的公式。看到的 = 打开页面时库里的版本（看到的版本of）和口径 */
export type 公式提交 = Record<string, { 公式: 公式; 看到的: { 版本: number | null; 口径: 结算口径 } }>;
export type 公式改动 = { userId: string; 前: { 口径: 结算口径; 公式: 存的公式 | "坏" | null }; 后: { 口径: "公式"; 公式: 存的公式 } };

/** 公式齐、能用：没就绪 → 就绪 那一次保存才补固定 */
export const 就绪 = (f: 存的公式 | "坏" | null, 费用们: readonly 公式费用项[]): boolean => !!f && f !== "坏" && 公式问题({ 行: f.行, 下限: f.下限, 上限: f.上限 }, 费用们) === null;

/** 结算已确认、按原来那条公式算不出所以一直没固定的单（T-1633）：公式改到算得出时要补上，不然没人再碰它；原来就算得出的不在里面 */
export async function 旧公式算不出的(db: 包库型<"财务">, userId: string, 旧: 存的公式): Promise<{ id: string; name: string }[]> {
  const 出: { id: string; name: string }[] = [];
  for (const p of await 待固定的项目(db, userId, { settleStatus: 结算状态值.已确认 })) if (!("数据" in (await 算固定(db, p.id, undefined, undefined, 旧)))) 出.push(p);
  return 出;
}

/**
 * 保存公式并把口径换成「公式」。有一个人的版本或口径和库里对不上、有一条公式不对，整批拒绝、一字不写。
 * 公式内容没变不升版本；什么都没变不写、不留痕。操作记录同一事务，一人一条，存前后完整公式。
 * 已固定的提成不动。同一事务里给他名下待固定的订单补固定：只在「没就绪 → 就绪」那一次（原来不是公式口径，或公式缺了、坏了、引用停用的费用项）；就绪之后再改公式，只补按原公式算不出、一直没固定的那几单（T-1633），别的不补，和改结算金额比例一致
 */
export async function 存提成公式(me: 谁, input: unknown, 现在: Date = new Date()): Promise<错 | { ok: true; 变了: boolean; 改了: 公式改动[]; 补固定: 补固定条[] }> {
  const org = await 读组织();
  if (!能配每人提成比例(me, org)) return { ok: false, error: "没有权限改提成公式" };
  // 不是企业版时这一项恒关（新功能开着 先判版本），一律在这里拒
  if (!每人选口径开着()) return { ok: false, error: "「每人选结算口径」没开，先打开再配公式" };
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "公式的格式不对，刷新再试" };
  const 交 = Object.entries(input as Record<string, Partial<公式提交[string]> | null>);
  // 财务的业务角色是只读管理员：写这两个设置键要 比例写，补固定写 EntCommission 要 结算写
  const r = await 比例写(() => 结算写(() => 看全部(() => 查完再写(async (tx): Promise<错 | { ok: true; 变了: boolean; 改了: 公式改动[]; 补固定: 补固定条[] }> => {
    const [公式们, 比例们, 费用们] = [await 读对象(tx, 提成公式键), await 读对象(tx, 按人提成比例键), await 读公式费用项们(tx)];
    if (!公式们 || !比例们) return { ok: false, error: "库里的提成设置认不出来，没存；请联系系统管理员" };
    const 按人 = 规整按人提成比例(比例们);
    const 叫 = async (id: string) => (await 事务里读("财务", "人员", tx).user.findUnique({ where: { id }, select: { name: true } }))?.name ?? "有一个人";
    const 改了: 公式改动[] = [];
    for (const [uid] of 交) if (!(await 可配的人(tx, org, uid, 按人))) return { ok: false, error: "有人已经不在组织里了（离职或停用），刷新看看" };
    for (const [userId, x] of 交) {
      const 原 = 格of(公式们, userId), 前 = { 口径: 按人[userId]?.口径 ?? ("底价" as const), 公式: 规整存的公式(原) };
      const 看 = x?.看到的, 库版本 = 看到的版本of(原);
      if (!看 || 看.版本 !== 库版本 || !结算口径们.includes(看.口径) || 看.口径 !== 前.口径) return { ok: false, error: `${await 叫(userId)}的公式刚被别人改过，没存；请刷新页面再改` };
      const 问题 = 公式问题(x.公式, 费用们);
      if (问题) return { ok: false, error: `${await 叫(userId)}：${问题}` };
      const 新 = 规整公式(x.公式)!;
      const 同 = 前.公式 !== null && 前.公式 !== "坏" && 公式一样(前.公式, 新);
      if (同 && 前.口径 === "公式") continue;
      改了.push({ userId, 前, 后: { 口径: "公式", 公式: { 版本: 同 ? 库版本! : (库版本 ?? 0) + 1, ...新 } } });
    }
    if (!改了.length) return { ok: true, 变了: false, 改了, 补固定: [] };
    const 存 = async (key: string, v: unknown) => { const value = JSON.stringify(v); await tx.setting.upsert({ where: { key }, update: { value }, create: { key, value } }); };
    await 存(提成公式键, { ...公式们, ...Object.fromEntries(改了.map((x) => [x.userId, x.后.公式])) });
    await 存(按人提成比例键, 写回按人设置(比例们, 改了.map((x) => ({ userId: x.userId, 后: { ...按人[x.userId], 口径: "公式" as const } }))));
    for (const x of 改了) {
      const 前公式 = x.前.公式 === "坏" ? null : x.前.公式;
      const 引 = new Set([前公式, x.后.公式].flatMap((f) => (f ? 公式引用(f).费用Ids : [])));
      await 记操作("财务", tx, {
          userId: me.id, userName: me.name ?? "", action: 提成公式动作, entity: "Setting", entityId: 提成公式键, at: 现在,
          summary: `提成公式：${await 叫(x.userId)}${x.前.公式 ? `第 ${看到的版本of(x.前.公式) || "?"} 版` : "没配过"} → 第 ${x.后.公式.版本} 版${x.前.口径 === "公式" ? "" : `，结算口径 ${x.前.口径} → 公式`}`,
          // 前认不出：原样留一份，好查当时存了什么
          detail: JSON.stringify({ userId: x.userId, 前: x.前.公式 === "坏" ? { ...x.前, 原文: 格of(公式们, x.userId) } : x.前, 后: x.后, 费用项: Object.fromEntries(费用们.filter((f) => 引.has(f.id)).map((f) => [f.id, f.name])) }),
        });
    }
    const 补固定: 补固定条[] = [];
    for (const x of 改了) {
      const 只补 = x.前.口径 === "公式" && 就绪(x.前.公式, 费用们) ? (await 旧公式算不出的(tx, x.userId, x.前.公式 as 存的公式)).map((p) => p.id) : null;
      if (只补 && !只补.length) continue;
      补固定.push(...await 补固定名下(tx, me, x.userId, async (t, id) => (!只补 || 只补.includes(id)) && 固定实际提成(t, id, 现在, true), (名, 钱) => ({
        summary: `配好提成公式，项目「${名}」没固定的提成已按它固定：${钱}`, detail: { 公式版本: x.后.公式.版本 },
      })));
    }
    return { ok: true, 变了: true, 改了, 补固定 };
  }))));
  if (r.ok && r.变了) invalidateSettingsCache();
  return r;
}
