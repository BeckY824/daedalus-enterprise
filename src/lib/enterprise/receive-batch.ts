/**
 * T-0427（Even E-1240 回 四、E-1399「管理员批量改接收开关」）：系统管理员一次给多人开 / 关本人那份「接收设置」里的一项。
 *
 * 改的就是本人自己那一格（receive-self.ts），不另存一份管理员的值：改完本人仍能自己再拨（E-1240 回 二.4「每个人仍然能自己关」），谁后存以谁为准。
 * 和「参与：暂停 / 禁止」、回收满暂停是两回事：那两种优先，这里打开也不解除（预览里点名）。
 * E-1141 第 3 条「本人拨」只对单个人的日常拨动仍然成立；日历、请假、夜间等没有批量入口。
 * 写和本人自己拨走同一个 写一人接收（同一口径记翻开时刻、追加设置版本），所以手上的线索不动、已走的计时不倒算。
 */
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { 查完再写 } from "@/lib/check-then-write";
import { 本人接收key, 写一人接收, 读本人接收表 } from "./receive-self";
import { 认停表设置 } from "./stop-clock-version";
import { 停表开着 } from "./stop-clock-settings";
import { 接收日历开着, 付费项话 } from "./receive-tier";
import { 参与状态表, 自动分配池, 读线部门 } from "./assign-eta";
import { 两条线 } from "./assign-line";
import { 不能当负责人话 } from "./permissions";
import { 权限组织 } from "./org";
import { 规则开着 } from "./rules";

export type 批量项 = "接收" | "周末假日接收";
export const 批量项名: Record<批量项, string> = { 接收: "接收新线索", 周末假日接收: "周末、节假日也接收" };
export type 跳过的人 = { name: string; 因: string };
type 人 = { id: string; name: string };

/** 这一项此刻能不能批量改：按人停表开着、又没有付费日历时，周末那一项不起作用，界面上本人也没有，拒 */
export async function 批量项问题(项: 批量项): Promise<string | null> {
  return 项 === "周末假日接收" && (await 停表开着()) && !接收日历开着() ? 付费项话 : null;
}

/** 这一格现在的值：null = 周末和节假日不一样（付费日历里分开拨过），当「和目标不同」处理 */
function 现值(格: unknown, 项: 批量项): boolean | null {
  const 设 = 认停表设置(格);
  return 项 === "接收" ? 设.接收 : 设.周末 === 设.节假日 ? 设.周末 : null;
}

/** 逐个核身份（在职、能当负责人、不是操作人自己），再按现值分成 要改 / 跳过 */
async function 名单(操作人id: string, ids: readonly string[]): Promise<{ 能改: 人[]; 跳过: 跳过的人[] }> {
  const org = await 权限组织();
  const 唯一 = [...new Set(ids)];
  const 名 = new Map((await prisma.user.findMany({ where: { id: { in: 唯一 } }, select: { id: true, name: true, active: true } })).map((u) => [u.id, u]));
  const 能改: 人[] = [], 跳过: 跳过的人[] = [];
  for (const id of 唯一) {
    const u = 名.get(id);
    const 因 = !u ? "找不到这个人" : !u.active ? "已停用" : id === 操作人id ? "自己的请到「个人资料 → 接收设置」里改" : 不能当负责人话(org, id);
    if (因) 跳过.push({ name: u?.name ?? "（不在了）", 因 });
    else 能改.push({ id, name: u!.name });
  }
  return { 能改, 跳过 };
}
const 本来话 = (开: boolean) => `本来就是${开 ? "开" : "关"}着的`;

export type 批量预览 = { 要改: string[]; 跳过: 跳过的人[]; /** 关掉后没人能接新线索的业务线 */ 没人接: string[]; /** 打开了也还接不了的（被暂停 / 禁止） */ 仍暂停: string[]; 停表: boolean; /** 规则「周末白天计时」开着：手上线索休息日计不计时也看这两项（weekend-clock.ts） */ 周末计时: boolean };
/** 点确定之前给人看的：改几个、跳过谁、关完还有没有人接。只读 */
export async function 预览批量接收(操作人id: string, ids: readonly string[], 项: 批量项, 开: boolean): Promise<批量预览> {
  const [{ 能改, 跳过 }, 表, 停, org, 停表, 设, 周末计时] = await Promise.all([名单(操作人id, ids), 读本人接收表(), 参与状态表(), 权限组织(), 停表开着(), 读线部门(), 规则开着("周末白天计时")]);
  const 要改 = 能改.filter((p) => 现值(表[p.id], 项) !== 开);
  for (const p of 能改) if (!要改.includes(p)) 跳过.push({ name: p.name, 因: 本来话(开) });
  const 关的 = new Set(要改.map((p) => p.id));
  const 接得了 = (id: string) => {
    if (停[id] || 关的.has(id)) return false;
    const 格 = 认停表设置(表[id]);
    return 格.接收 && (项 === "接收" || 格.周末 || 格.节假日);
  };
  const 没人接 = 开 || !org || !要改.length ? [] : 两条线.filter((线) => { const 池 = 自动分配池(org, null, 线, 设); return 池.length > 0 && !池.some(接得了); });
  return { 要改: 要改.map((p) => p.name), 跳过, 没人接, 仍暂停: 开 ? 要改.filter((p) => 停[p.id]).map((p) => p.name) : [], 停表, 周末计时 };
}

/** 一个事务写完所有人：现值在事务里重读，和目标一样的跳过；中途出错整批回滚。返回真改了的人（带改前的值）和跳过的人 */
export async function 批量写接收(操作人id: string, ids: readonly string[], 项: 批量项, 开: boolean, 现在: Date): Promise<{ 改了: (人 & { 原: boolean | null })[]; 跳过: 跳过的人[] }> {
  const { 能改, 跳过 } = await 名单(操作人id, ids);
  const 出 = await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 本人接收key } });
    let 表: Record<string, unknown> = {};
    try { 表 = (行 ? JSON.parse(行.value) : null) ?? {}; } catch { /* 坏了当空，同 写一人接收 */ }
    const 改了: (人 & { 原: boolean | null })[] = [], 没动: 跳过的人[] = [];
    for (const p of 能改) {
      const 原 = 现值(表[p.id], 项);
      if (原 === 开) { 没动.push({ name: p.name, 因: 本来话(开) }); continue; }
      await 写一人接收(tx, p.id, { [项]: 开 }, 现在);
      改了.push({ ...p, 原 });
    }
    return { 改了, 没动 };
  }, { timeout: 30_000 });
  invalidateSettingsCache();
  return { 改了: 出.改了, 跳过: [...跳过, ...出.没动] };
}
