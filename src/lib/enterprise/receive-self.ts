/**
 * E-1141 / T-0222 接收设置首批：本人开关（Even 12-10 定：放在设置页，不放首页）。
 *
 * 每人两个开关，存一份 Setting `enterprise.receive_self`（表 { [userId]: { 接收?, 周末假日接收? } }，没存 = 默认；本人存过的一律显式存，不再靠「和默认一样就删格」）：
 *   接收          默认 开。关 = 不再接收自动 / 指定 / 流转给自己的客户和项目，本人去公海领也拦（M-公海-81）
 *   周末假日接收  默认 开（E-1240 12-12 改：新成员默认也接休息日；原 E-1143 d1 默认关）。关 = 北京「休息日」当天不接收；休息日按公司日历现算（cn-workday 是工作日：
 *                 国务院放假、调休上班、公司自定放假 / 补班），不在这里写任何日期
 * 「现在是不是接收」每次现算（设置 + 注入的「现在」），不存状态，所以没有「到点自动翻」的逻辑，也不会有积压集中补发：
 *   开关一翻回来只是「以后能分给他」，已留在待分配里的不会自己分出去（E-1143 d6：上线前在计时的不补发，按新规则往后算）。
 *
 * 和管理员暂停（recycle-cap.ts，E-926 回收次数满）的关系：管理员暂停优先。两者各存各的、读的时候才合（回收暂停问题 先看管理员暂停、
 * 再看本人），本人的开关不会覆盖或解除管理员暂停；管理员解除也不会翻本人的开关。本人写只动自己那一格（查完再写，同一事务里读改写），
 * 两个人同时存不会互相覆盖；本人在两个窗口同时存，后存的为准（只有这一个人的两个开关，没有别的人受影响）。
 *
 * 不管的：按天的钟（回收、冷项目、沉睡）、联系人共享审核（2B）、超时钟停表——这些是后面批次，本批只管「能不能接新的」。
 */
import { getSetting } from "@/lib/settings";
import { invalidateSettingsCache } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { 北京日, 是工作日, 刷新公司自定日 } from "./cn-workday";
import { 有规矩 } from "@/lib/house-rules";
import { 接收现在 } from "./receive-clock";

export type 本人接收设置 = { 接收: boolean; 周末假日接收: boolean };
export type 不接收原因 = "关了" | "周末假日" | "请假中" | "这天设了不接收"; // 后两种只在按人停表总开关开着时出现（225）
/**
 * 接收的方式（12-10 总控定）：
 *   被动       他人指定分配、自动分配、他人转让给他：「接收 = 关」与「休息日不接收」都拦
 *   主动       本人公海自领、本人确认交接、转给自己：只拦「接收 = 关」；休息日不拦（本人主动要的）
 *   管理员交接 管理员做的离职 / 停用交接：只拦「接收 = 关」；休息日不拦（运维动作，避免休息日交接卡死）
 */
export type 接收方式 = "被动" | "主动" | "管理员交接";
/** 目标就是操作人自己 = 主动，否则被动 */
export const 接收方式of = (操作人id: string, 接收人id: string): 接收方式 => (操作人id === 接收人id ? "主动" : "被动");

export const 本人接收key = "enterprise.receive_self";
/**
 * 每人「周末假日接收」最近一次从不接收翻到接收的时刻（1213A-69，首次跟进钟用）：{ [userId]: ISO }。只在本人存设置时写（见 存本人接收）；
 * 没存过的人没有这一格 = 从没翻过，首次跟进钟只看总开关打开的时刻（weekend-clock.ts）
 */
export const 周末开于key = "enterprise.weekend_clock.user_on";
export const 默认本人接收: 本人接收设置 = { 接收: true, 周末假日接收: true };

export const 认一人 = (v: unknown): 本人接收设置 => {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  return {
    接收: typeof o.接收 === "boolean" ? o.接收 : 默认本人接收.接收,
    周末假日接收: typeof o.周末假日接收 === "boolean" ? o.周末假日接收 : 默认本人接收.周末假日接收,
  };
};
const 认表 = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export async function 读本人接收表(): Promise<Record<string, unknown>> {
  return 认表(await getSetting<unknown>(本人接收key));
}
export async function 读本人接收(userId: string): Promise<本人接收设置> {
  return 认一人((await 读本人接收表())[userId]);
}

/**
 * 1213A-69：从「不会在休息日接收」翻到「会」的那一刻记下来（接收关 → 开、周末假日接收关 → 开都算）；首次跟进钟不回头算翻开以前的时间。
 * 老入口（存本人接收）和新入口（存停表设置）都调这里，同一个事务里写
 */
export async function 记翻开(tx: Parameters<Parameters<typeof 查完再写>[0]>[0], userId: string, 旧: 本人接收设置, 合: 本人接收设置, 现在: Date): Promise<void> {
  if (!(旧.接收 && 旧.周末假日接收) && 合.接收 && 合.周末假日接收) {
    const 行2 = await tx.setting.findUnique({ where: { key: 周末开于key } });
    let 开于: Record<string, unknown> = {};
    try { 开于 = 认表(行2 ? JSON.parse(行2.value) : {}); } catch { /* 坏了当空 */ }
    开于[userId] = 现在.toISOString();
    const v2 = JSON.stringify(开于);
    await tx.setting.upsert({ where: { key: 周末开于key }, update: { value: v2 }, create: { key: 周末开于key, value: v2 } });
  }
}

/** 接收表格子上的标记：这一格只被系统管理员批量改过、本人没动过（T-0427）。本人一存就去掉；没有标记的旧格子一律算本人动过。只给首次登录提示用 */
export const 管理员改标记 = "管理员改";
/** 事务里写一个人的开关：本人存（存本人接收）和系统管理员批量改（receive-batch.ts）共用，只动这一格、其余人原样写回；同一事务记翻开时刻、追加版本 */
export async function 写一人接收(tx: Parameters<Parameters<typeof 查完再写>[0]>[0], userId: string, 新: Partial<本人接收设置>, 现在: Date, 管理员改 = false): Promise<本人接收设置> {
  const 行 = await tx.setting.findUnique({ where: { key: 本人接收key } });
  let 表: Record<string, unknown> = {};
  try { 表 = 认表(行 ? JSON.parse(行.value) : {}); } catch { /* 坏了当空 */ }
  const 前 = await (await import("./stop-clock-version")).取快照(tx, userId); // 写之前先取改前快照（226 复审：首次改设置不倒改历史）
  const 旧 = 认一人(表[userId]);
  const 合: 本人接收设置 = {
    接收: typeof 新.接收 === "boolean" ? 新.接收 : 旧.接收,
    周末假日接收: typeof 新.周末假日接收 === "boolean" ? 新.周末假日接收 : 旧.周末假日接收,
  };
  // 一律显式存（12-12）：默认改成开以后，「和默认一样就删格」会把本人关掉的又还原成开；显式存的格也让「本人动过」可查
  // 按人停表（T-0423）加的新字段（夜间接收等）原样留着；改了合并开关就同步写 周末接收 / 节假日接收（225 第 2 条：不然新字段还停在旧值，开关开着时读到的是旧的）
  const 同步 = typeof 新.周末假日接收 === "boolean" ? { 周末接收: 合.周末假日接收, 节假日接收: 合.周末假日接收 } : {};
  const 标 = 管理员改 && (!(userId in 表) || 认表(表[userId])[管理员改标记] === true) ? { [管理员改标记]: true } : {}; // 本人动过的，管理员再改也仍算本人动过
  const { 批次: _批次, [管理员改标记]: _标, ...余 } = 认表(表[userId]); // 默认翻开那批的标记：一存就没了（ent-receive-default-on）
  表[userId] = { ...余, ...合, ...同步, ...标 };
  const value = JSON.stringify(表);
  await tx.setting.upsert({ where: { key: 本人接收key }, update: { value }, create: { key: 本人接收key, value } });
  await 记翻开(tx, userId, 旧, 合, 现在);
  await (await import("./stop-clock-version")).追加版本(tx, userId, 现在, 前); // 225：同一事务追加一份接收设置版本
  return 合;
}
/** 本人存自己的两个开关（调用方保证 userId 就是登录人） */
export async function 存本人接收(userId: string, 新: Partial<本人接收设置>, 现在: Date = 接收现在()): Promise<本人接收设置> {
  const 出 = await 查完再写((tx) => 写一人接收(tx, userId, 新, 现在));
  invalidateSettingsCache();
  return 出;
}

/** 纯函数：这份设置在「现在」接不接收；null = 接收。休息日由调用方按公司日历算好传进来 */
export function 此刻不接收(设: 本人接收设置, 是休息日: boolean): 不接收原因 | null {
  if (!设.接收) return "关了";
  if (是休息日 && !设.周末假日接收) return "周末假日";
  return null;
}

/**
 * 按人停表（T-0423）：总开关「enterprise.stop_clock.on」默认关，关着下面全部走原来的判断、什么都不加；
 * 开着时「能不能接收」只走新判断（停表不接收原因 / 停表不接收名单），替换旧判断、不叠加（225 第 1 条）。动态引入避免和 stop-clock-settings.ts 互相引用
 */
const 停表设置模块 = () => import("./stop-clock-settings");

/** 北京「今天」是不是休息日（周末、法定放假、公司自定放假；调休上班算工作日）。用注入的现在，不读真实时钟 */
export async function 今天是休息日(现在: Date): Promise<boolean> {
  await 刷新公司自定日();
  return !是工作日(北京日(现在));
}

/** 开关可能是本人关的、也可能是管理员批量关的（T-0427），话里只说「是关着的」，不说谁关的 */
export const 不接收话 = (原因: 不接收原因, 名?: string | null) =>
  `${名 ? `「${名}」` : "他"}${原因 === "关了" ? "的「接收新线索」是关着的" : 原因 === "请假中" ? "今天在请假中" : 原因 === "这天设了不接收" ? "把今天设成了不接收" : "的「周末、节假日也接收」是关着的，今天是休息日"}，暂不能分给他`;
export const 自领不接收话 = (原因: 不接收原因) =>
  原因 === "关了" ? "你的「接收新线索」是关着的，可到「设置 → 个人资料 → 接收设置」打开，打开后才能自己去公海领取" : "你的「周末、节假日也接收」是关着的，今天是休息日，可到「设置 → 个人资料 → 接收设置」打开，打开后才能领取";

/** 这个人此刻为什么不接收；null = 接收 */
export async function 本人不接收原因(userId: string, 现在: Date = 接收现在(), 方式: 接收方式 = "被动"): Promise<不接收原因 | null> {
  if (!有规矩("线索分配")) return null; // 团队版、桌面端没有接收设置，行为不变
  const 设 = 认一人((await 读本人接收表())[userId]);
  // 主动 / 管理员交接不看休息日、请假：只拦「接收 = 关」
  if (方式 !== "被动") return 设.接收 ? null : "关了";
  // 总开关开着：被动接收只走新判断（接收、请假、这天点亮 / 点灭、周末与节假日分开），替换下面旧判断
  const m = await 停表设置模块();
  if (await m.停表开着()) return m.停表不接收原因(userId, 现在);
  // 开着接收、也开了周末假日接收的人不用查日历
  if (设.接收 && 设.周末假日接收) return null;
  return 此刻不接收(设, 设.接收 ? await 今天是休息日(现在) : false);
}

/** 接收闸（分配 / 转让 / 交接接手）：null = 能；否则是给分配人看的话 */
export async function 本人不接收问题(userId: string, 现在: Date = 接收现在(), 方式: 接收方式 = "被动"): Promise<string | null> {
  const 因 = await 本人不接收原因(userId, 现在, 方式);
  if (!因) return null;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }).catch(() => null);
  return 不接收话(因, u?.name);
}

/** 自领公海闸：null = 能；否则是给本人看的话 */
export async function 本人自领问题(userId: string, 现在: Date = 接收现在()): Promise<string | null> {
  const 因 = await 本人不接收原因(userId, 现在, "主动"); // 自领是主动：只拦「接收 = 关」
  return 因 ? 自领不接收话(因) : null;
}

/**
 * 自动分配挑人用：此刻不接收的人 = 表里存过、且此刻不接收的（关了接收；休息日没开周末假日接收）。
 * 没存过的人按默认（接收开、周末假日接收开）算，不在名单里（12-12 默认翻开；原来休息日把没存过的当不接收）
 */
export async function 本人不接收名单(现在: Date = 接收现在()): Promise<string[]> {
  if (!有规矩("线索分配")) return [];
  const m = await 停表设置模块();
  if (await m.停表开着()) return m.停表不接收名单(现在); // 开着：只走新判断，人员 = 接收表 ∪ 请假表 ∪ 当天例外表
  const 表 = await 读本人接收表();
  const 休 = await 今天是休息日(现在);
  const 出 = new Set<string>();
  for (const [id, v] of Object.entries(表)) if (此刻不接收(认一人(v), 休)) 出.add(id);
  return [...出];
}

/**
 * 新成员「周末、节假日也接收」首次登录提示（E-1240 12-12）：新建成员时记一格「待提示」（Setting enterprise.receive_notice，{ [userId]: true }），
 * 只有记过的人才弹，老成员没有这一格不弹；不比较任何日期。弹出时（客户端一挂上）就消掉，所以关掉、刷新、换设备都不再弹。
 * 本人已在设置里存过接收设置（表里有这一格、且不是只被管理员批量改过）= 自己动过，不弹；只被批量改过的照弹，但接收或周末那一项被关着时先不弹（话对不上）、待提示留着，等管理员都打开了再弹；不能当负责人的身份（只读管理员、没业务角色）不弹，格留着（以后能接收了再弹一次）。
 */
export const 接收提示key = "enterprise.receive_notice";
export { 接收提示话 } from "./receive-notice-text";
const 读提示表 = async (): Promise<Record<string, unknown>> => 认表(await getSetting<unknown>(接收提示key));
async function 改提示表(改: (表: Record<string, unknown>) => boolean): Promise<void> {
  await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 接收提示key } });
    let 表: Record<string, unknown> = {};
    try { 表 = 认表(行 ? JSON.parse(行.value) : {}); } catch { /* 坏了当空 */ }
    if (!改(表)) return;
    const value = JSON.stringify(表);
    await tx.setting.upsert({ where: { key: 接收提示key }, update: { value }, create: { key: 接收提示key, value } });
  });
  invalidateSettingsCache();
}
/** 新建成员时调：记一格待提示（团队版建号也会记一格，没人读，无害；不另判企业版：企业版() 调用数有基线守卫）。失败不挡建号 */
export async function 记新成员待提示(userId: string): Promise<void> {
  try { await 改提示表((表) => { 表[userId] = true; return true; }); } catch { /* 提示是锦上添花，不挡建号 */ }
}
/** 此刻要不要给这个人弹；调用方先确认他能接收线索（不能当负责人 = 不弹） */
export async function 该弹接收提示(userId: string): Promise<boolean> {
  if (!(userId in (await 读提示表()))) return false;
  const 格 = (await 读本人接收表())[userId];
  if (格 === undefined) return true;
  const 设 = 认一人(格);
  return 认表(格)[管理员改标记] === true && 设.接收 && 设.周末假日接收; // 没标记 = 自己已在设置里动过（渲染里不写库，格留着无害）
}
export async function 消接收提示(userId: string): Promise<void> {
  await 改提示表((表) => { if (!(userId in 表)) return false; delete 表[userId]; return true; });
}
