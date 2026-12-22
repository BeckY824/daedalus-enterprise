/**
 * 每人提成公式的读写（T-0699）。只在服务端用；算法和校验在 commission-formula.ts，谁能配在 commission-db.ts 能配每人提成比例。
 * 公式存 Setting 提成公式键，口径「公式」存在 按人提成比例键 那一格，两处同一笔写事务
 */
import type { Prisma } from "@/generated/prisma";
import { 查完再写 } from "../check-then-write";
import { invalidateSettingsCache } from "../settings";
import { 企业版 } from "@/lib/enterprise/switch";
import { 读组织 } from "@/lib/enterprise/org";
import { 看全部, 比例写 } from "@/lib/team-scope";
import { 按人提成比例键, 提成公式键, 结算口径们, 规整按人提成比例, type 结算口径 } from "./commission";
import { 能配每人提成比例 } from "./commission-db";
import { 写回按人设置 } from "./commission-tiers-db";
import { 公式一样, 公式引用, 公式问题, 看到的版本of, 规整存的公式, 规整公式, type 公式, type 公式费用项, type 存的公式 } from "./commission-formula";
import { 读费用字段们, 其他费用迁出标记键 } from "./fee-algo";
import { 每人选口径开着 } from "./settle-pick-switch";
import { 提成公式动作 } from "./settle-words";

type 谁 = { id: string; role: string; name?: string };
type 错 = { ok: false; error: string };
type 设置库 = Pick<Prisma.TransactionClient, "setting">;

/** 存的是一个对象才往上加；没存过 = 空对象；坏 JSON、不是对象 = null（不敢整份盖掉） */
async function 读对象(db: 设置库, key: string): Promise<Record<string, unknown> | null> {
  const r = await db.setting.findUnique({ where: { key } });
  if (!r) return {};
  try {
    const v: unknown = JSON.parse(r.value);
    return v == null ? {} : typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
}
const 格of = (o: Record<string, unknown> | null, uid: string): unknown => (o && Object.hasOwn(o, uid) ? o[uid] : undefined);

/** 某人存着的公式（事务里用 tx 读）：没配 = null，认不出 = 「坏」。口径是不是「公式」另看 事务里负责人的口径 */
export async function 读某人公式(db: 设置库, userId: string): Promise<存的公式 | "坏" | null> {
  const o = await 读对象(db, 提成公式键);
  return o ? 规整存的公式(格of(o, userId)) : "坏";
}

/** 公式能挑的费用项：全部自定义费用字段（停用的也在，好说出名字）；由标准字段「其他费用」迁出来的那个标不可选（E-1146-4） */
export async function 读公式费用项们(db: Pick<Prisma.TransactionClient, "setting" | "entCustomFeeField">): Promise<公式费用项[]> {
  const 迁 = 格of(await 读对象(db, 其他费用迁出标记键), "字段Id");
  return (await 读费用字段们(db)).map((f) => ({ id: f.id, name: f.name, enabled: f.enabled, ...(f.id === 迁 ? { 不可选: true as const } : {}) }));
}

/** 保存一批人的公式。看到的 = 打开页面时库里的版本（看到的版本of）和口径 */
export type 公式提交 = Record<string, { 公式: 公式; 看到的: { 版本: number | null; 口径: 结算口径 } }>;
export type 公式改动 = { userId: string; 前: { 口径: 结算口径; 公式: 存的公式 | "坏" | null }; 后: { 口径: "公式"; 公式: 存的公式 } };

/**
 * 保存公式并把口径换成「公式」。有一个人的版本或口径和库里对不上、有一条公式不对，整批拒绝、一字不写。
 * 公式内容没变不升版本；什么都没变不写、不留痕。操作记录同一事务，一人一条，存前后完整公式。
 * 已固定的提成不动；配好后给没固定的补固定不在这里（T-0699 U2）
 */
export async function 存提成公式(me: 谁, input: unknown, 现在: Date = new Date()): Promise<错 | { ok: true; 变了: boolean; 改了: 公式改动[] }> {
  if (!企业版()) return { ok: false, error: "提成是企业版的功能" };
  const org = await 读组织();
  if (!能配每人提成比例(me, org)) return { ok: false, error: "没有权限改提成公式" };
  if (!每人选口径开着()) return { ok: false, error: "「每人选结算口径」没开，先打开再配公式" };
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "公式的格式不对，刷新再试" };
  const 交 = Object.entries(input as Record<string, Partial<公式提交[string]> | null>);
  if (交.some(([uid]) => !org.成员.has(uid))) return { ok: false, error: "有人已经不在组织里了（离职或停用），刷新看看" };
  // 财务的业务角色是只读管理员：写这两个设置键要 比例写
  const r = await 比例写(() => 看全部(() => 查完再写(async (tx): Promise<错 | { ok: true; 变了: boolean; 改了: 公式改动[] }> => {
    const [公式们, 比例们, 费用们] = [await 读对象(tx, 提成公式键), await 读对象(tx, 按人提成比例键), await 读公式费用项们(tx)];
    if (!公式们 || !比例们) return { ok: false, error: "库里的提成设置认不出来，没存；请联系系统管理员" };
    const 按人 = 规整按人提成比例(比例们);
    const 叫 = async (id: string) => (await tx.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? "有一个人";
    const 改了: 公式改动[] = [];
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
    if (!改了.length) return { ok: true, 变了: false, 改了 };
    const 存 = async (key: string, v: unknown) => { const value = JSON.stringify(v); await tx.setting.upsert({ where: { key }, update: { value }, create: { key, value } }); };
    await 存(提成公式键, { ...公式们, ...Object.fromEntries(改了.map((x) => [x.userId, x.后.公式])) });
    await 存(按人提成比例键, 写回按人设置(比例们, 改了.map((x) => ({ userId: x.userId, 后: { ...按人[x.userId], 口径: "公式" as const } }))));
    for (const x of 改了) {
      const 前公式 = x.前.公式 === "坏" ? null : x.前.公式;
      const 引 = new Set([前公式, x.后.公式].flatMap((f) => (f ? 公式引用(f).费用Ids : [])));
      await tx.auditLog.create({
        data: {
          userId: me.id, userName: me.name ?? "", action: 提成公式动作, entity: "Setting", entityId: 提成公式键, at: 现在,
          summary: `提成公式：${await 叫(x.userId)}${x.前.公式 ? `第 ${看到的版本of(x.前.公式) || "?"} 版` : "没配过"} → 第 ${x.后.公式.版本} 版${x.前.口径 === "公式" ? "" : `，结算口径 ${x.前.口径} → 公式`}`,
          // 前认不出：原样留一份，好查当时存了什么
          detail: JSON.stringify({ userId: x.userId, 前: x.前.公式 === "坏" ? { ...x.前, 原文: 格of(公式们, x.userId) } : x.前, 后: x.后, 费用项: Object.fromEntries(费用们.filter((f) => 引.has(f.id)).map((f) => [f.id, f.name])) }),
        },
      });
    }
    return { ok: true, 变了: true, 改了 };
  })));
  if (r.ok && r.变了) invalidateSettingsCache();
  return r;
}
