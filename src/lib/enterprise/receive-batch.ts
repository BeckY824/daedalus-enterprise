/**
 * T-0427（Even E-1240 回 四、E-1399「管理员批量改接收开关」）：系统管理员一次给多人开 / 关本人那份「接收设置」里的一项。
 *
 * 改的就是本人自己那一格（receive-self.ts），不另存一份管理员的值：改完本人仍能自己再拨（E-1240 回 二.4「每个人仍然能自己关」），谁后存以谁为准。
 * 和「参与：暂停 / 禁止」、回收满暂停是两回事：那两种优先，这里打开也不解除（预览里点名）。
 * E-1141 第 3 条「本人拨」只对单个人的日常拨动仍然成立；日历、请假、夜间等没有批量入口。
 * 只被批量改过的格带「管理员改」标记，不算本人动过（新成员首登提示照弹，E-1240 回 二.2）。
 * 写和本人自己拨走同一个 写一人接收（同一口径记翻开时刻、追加设置版本），所以手上的线索不动、已走的计时不倒算。
 */
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { 查完再写 } from "@/lib/check-then-write";
import { 分段查 } from "@/lib/sql-chunk";
import { 本人接收key, 写一人接收, 认一人, 读本人接收表 } from "./receive-self";
import { 接收现在 } from "./receive-clock";
import { 北京日, 刷新公司自定日 } from "./cn-workday";
import { 认停表设置 } from "./stop-clock-version";
import { 停表开着, 真日历, 读请假 } from "./stop-clock-settings";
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
/** 空 = 不分日子 */
type 接收段 = "" | "周末" | "节假日";
/** 一次最多改几人（动作里拦，超了提示分批） */
export const 批量上限 = 100;
/** 改之前三项各自的值，进操作记录 */
export type 原值 = { 接收: boolean; 周末: boolean; 节假日: boolean };
const 原值of = (格: unknown): 原值 => { const { 接收, 周末, 节假日 } = 认停表设置(格); return { 接收, 周末, 节假日 }; };
const 开关话 = (v: boolean) => (v ? "开" : "关");
const 原值话 = (原: 原值, 项: 批量项) => (项 === "接收" ? 开关话(原.接收) : 原.周末 === 原.节假日 ? 开关话(原.周末) : `周末${开关话(原.周末)}、节假日${开关话(原.节假日)}`);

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
  const 名 = new Map((await 分段查(唯一, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, active: true } }))).map((u) => [u.id, u]));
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

export type 批量预览 = { 要改: string[]; 跳过: 跳过的人[]; /** 关掉后没人能接新线索的业务线；只有休息日没人的带上时段（内贸周末、内贸节假日、内贸周末、节假日） */ 没人接: string[]; /** 打开了也还分不到的人和原因 */ 仍停: 跳过的人[]; /** 打开了「接收新线索」，但周末 / 节假日那一项关着、休息日仍不分的人 */ 休息日仍不分: 跳过的人[]; /** 周末、节假日原来不一样，这次会被改成一样的 */ 会变一样: string[]; 停表: boolean; /** 付费接收日历开着：单独点亮 / 点灭、请假压过这两项 */ 日历: boolean; /** 规则「周末白天计时」开着：手上线索休息日计不计时也看这两项（weekend-clock.ts） */ 周末计时: boolean };
/** 点确定之前给人看的：改几个、跳过谁、关完还有没有人接。只读 */
export async function 预览批量接收(操作人id: string, ids: readonly string[], 项: 批量项, 开: boolean, 现在: Date = 接收现在()): Promise<批量预览> {
  const [{ 能改, 跳过 }, 表, 停, org, 停表, 设, 周末计时] = await Promise.all([名单(操作人id, ids), 读本人接收表(), 参与状态表(), 权限组织(), 停表开着(), 读线部门(), 规则开着("周末白天计时")]);
  const 要改 = 能改.filter((p) => 现值(表[p.id], 项) !== 开);
  for (const p of 能改) if (!要改.includes(p)) 跳过.push({ name: p.name, 因: 本来话(开) });
  const 关的 = new Set(要改.map((p) => p.id));
  const 日历 = 接收日历开着(), 今 = 北京日(现在);
  // 这个人休息日哪几段接（不看总开关）：停表关着只认合并的那一格；停表开、日历没开休息日不挡分配（标准版分配上下文）；都开着周末、节假日分开看
  const 休接 = (格: unknown): Record<"周末" | "节假日", boolean> => {
    if (停表) return 日历 ? 认停表设置(格) : { 周末: true, 节假日: true };
    const v = 认一人(格).周末假日接收;
    return { 周末: v, 节假日: v };
  };
  const 池们 = 开 || !org || !要改.length ? [] : 两条线.map((线) => ({ 线, 池: 自动分配池(org, null, 线, 设) }));
  const 看假 = 停表 && 日历; // 请假只在停表 + 付费日历都开着时才挡分配
  const 假 = 看假 ? await 读请假([...new Set(开 ? 要改.map((p) => p.id) : 池们.flatMap((x) => x.池))]) : new Map<string, { 起: string; 止: string }[]>();
  const 今天请假 = (id: string) => !认停表设置(表[id]).请假 && !!假.get(id)?.some((x) => x.起 <= 今 && 今 <= x.止);
  if (看假) await 刷新公司自定日();
  const 今类 = 看假 ? 真日历().日类型(今) : null;
  const 接得了 = (id: string, 段: 接收段, 改前 = false) => {
    if (停[id] || (!改前 && 关的.has(id)) || !认停表设置(表[id]).接收) return false;
    if ((!段 || 段 === 今类) && 今天请假(id)) return false; // 今天的假只说明今天这类日子：工作日请假不等于周末没人
    return !段 || 休接(表[id])[段];
  };
  const 没人接 = 池们.flatMap(({ 线, 池 }) => {
    const 有人 = (段: 接收段, 改前 = false) => 池.some((id) => 接得了(id, 段, 改前));
    if (!池.length) return [];
    if (项 === "接收" && !有人("")) return [线];
    // 关「接收新线索」只报这次造成的休息日空档，原来就没人的不报
    const 空段 = (["周末", "节假日"] as const).filter((段) => !有人(段) && (项 !== "接收" || 有人(段, true)));
    return 空段.length ? [`${线}${空段.join("、")}`] : [];
  });
  const 仍停 = !开 ? [] : 要改.flatMap((p) => {
    const 格 = 认停表设置(表[p.id]), 因们: string[] = [];
    if (停[p.id]) 因们.push("在「线索分配」里是暂停 / 禁止或回收次数已满");
    if (项 !== "接收" && !格.接收) 因们.push("「接收新线索」关着");
    if (今天请假(p.id)) 因们.push("正在请假");
    return 因们.length ? [{ name: p.name, 因: 因们.join("，") }] : [];
  });
  const 休息日仍不分 = !开 || 项 !== "接收" ? [] : 要改.flatMap((p) => {
    const { 周末, 节假日 } = 休接(表[p.id]);
    return 周末 && 节假日 ? [] : [{ name: p.name, 因: `「${周末 ? "节假日" : 节假日 ? "周末" : "周末、节假日"}也接收」关着` }];
  });
  const 会变一样 = 要改.filter((p) => 现值(表[p.id], 项) === null).map((p) => p.name);
  return { 要改: 要改.map((p) => p.name), 跳过, 没人接, 仍停, 休息日仍不分, 会变一样, 停表, 日历, 周末计时 };
}

/** 一个事务写完所有人和操作记录（每人一条，同一批同一个批次号）：现值在事务里重读，和目标一样的跳过；中途出错、记录写不进去都整批回滚。返回真改了的人（带改前三项的值）和跳过的人 */
export async function 批量写接收(操作人: 人, ids: readonly string[], 项: 批量项, 开: boolean, 现在: Date): Promise<{ 改了: (人 & { 原: 原值 })[]; 跳过: 跳过的人[] }> {
  const { 能改, 跳过 } = await 名单(操作人.id, ids);
  const 批次 = crypto.randomUUID();
  const 出 = await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 本人接收key } });
    let 表: Record<string, unknown> = {};
    try { 表 = (行 ? JSON.parse(行.value) : null) ?? {}; } catch { /* 坏了当空，同 写一人接收 */ }
    const 改了: (人 & { 原: 原值 })[] = [], 没动: 跳过的人[] = [];
    for (const p of 能改) {
      if (现值(表[p.id], 项) === 开) { 没动.push({ name: p.name, 因: 本来话(开) }); continue; }
      await 写一人接收(tx, p.id, { [项]: 开 }, 现在, true);
      改了.push({ ...p, 原: 原值of(表[p.id]) });
    }
    if (改了.length) await tx.auditLog.createMany({
      data: 改了.map((p) => ({
        userId: 操作人.id, userName: 操作人.name, action: "update", entity: "User", entityId: p.id,
        summary: `批量改接收设置：${p.name} 的「${批量项名[项]}」${原值话(p.原, 项)} → ${开关话(开)}（这一批共 ${改了.length} 人）`,
        detail: JSON.stringify({ 批量: true, 批次, 项, from: p.原, to: 开 }),
      })),
    });
    return { 改了, 没动 };
  }, { timeout: 30_000 });
  invalidateSettingsCache();
  return { 改了: 出.改了, 跳过: [...跳过, ...出.没动] };
}
