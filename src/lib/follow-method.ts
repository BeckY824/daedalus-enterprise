/**
 * 企业版跟进记录的沟通方式（2026-10-31）。纯函数，客户端表单和服务端都 import。
 *
 * 企业版选的是企业字典 followMethod 里的选项名（19 种，存 FollowUp.method）；type 照旧存，
 * 按方式对出来——首页、统计、提醒、颜色图标还认 type。对不上的（其他方式、Telegram、人自己加的……）记 OTHER。
 * 方式按名字对：对得上的这几项在设置里不能改名（dict-lock.ts 按名认的项话），改了名新记的会全归成 OTHER、默认方式也跟着跳走。
 * 个人版、团队版不填 method，只有 type。
 */
import { FOLLOW_TYPE_MAP } from "./constants";

const 对类型: Record<string, string> = {
  手机通话: "PHONE",
  线上会议: "MEETING",
  线下拜访: "VISIT",
  客户来访: "VISIT",
  邮件沟通: "EMAIL",
  手机短信: "SMS",
  WhatsApp: "WHATSAPP",
  微信沟通: "WECHAT",
};

const 对方式: Record<string, string> = {
  PHONE: "手机通话",
  MEETING: "线上会议",
  VISIT: "线下拜访",
  EMAIL: "邮件沟通",
  SMS: "手机短信",
  WHATSAPP: "WhatsApp",
  WECHAT: "微信沟通",
  OTHER: "其他方式",
};

/** 系统按名字认的方式：能对出类型的，加上给老记录补的「其他方式」、见面提醒认的「展会面聊」（prebrief-push.ts） */
export const 按名认的方式: readonly string[] = [...Object.keys(对类型), 对方式.OTHER, "展会面聊"];

/** 选的方式对哪个 type */
export function 方式对类型(方式: string): string {
  return 对类型[方式] ?? "OTHER";
}

/** 没选方式的老记录按 type 补一个；任务、提醒不是沟通，没有方式 */
export function 类型对方式(type: string): string | null {
  return 对方式[type] ?? null;
}

/**
 * 没选方式时按 type 补的那个方式（编辑框预选、服务端补）：「其他」类不补（11-17）——没填就是空，
 * 不自动填成「其他方式」（那是人选了才算的一种方式）；任务、提醒没有方式
 */
export function 补的方式(type: string): string | null {
  return type === "OTHER" ? null : 类型对方式(type);
}

/**
 * 筛选下拉上的叫法。筛选按 type 走，OTHER 这一档既有选了「其他方式」的，也有没填方式的（导入时的「未注明」11-17 已清成空），
 * 叫「其他方式」后者对不上；没填一律显示「—」（11-17 第 2 题 A），所以叫「其他 / —」。
 * 只改筛选的叫法：类型对方式 还要拿去给老记录补方式，不能动；行内显示记录自己的方式（跟进方式名）
 */
export function 筛选方式名(type: string): string {
  return type === "OTHER" ? "其他 / —" : 类型对方式(type) ?? type;
}

/**
 * 列表、时间线上显示的叫法：有方式显示方式；没填方式的「其他」类（11-17：c2 上导入时的「未注明」已清成空）显示「—」，
 * 不再显示成「其他记录」（看着像填了一种方式）；任务、提醒和只存了类型的老记录显示类型名。
 * 空 = 没填时显示什么：列表、时间线「—」（全站空值口径）；拼在一行里的（项目名单那行小字、导出表格）传 "" 省掉
 */
export function 跟进方式名(f: { type: string; method?: string | null }, 空 = "—"): string {
  if (f.method) return f.method;
  if (f.type === "OTHER") return 空;
  return FOLLOW_TYPE_MAP[f.type]?.label || f.type;
}

/** 表单上的方式还对得上类型才交（AI 解析、默认 WhatsApp 这些只改了类型）；对不上交 undefined，服务端按类型补 */
export function 对得上的方式(type: string | undefined, method: string | null | undefined): string | undefined {
  return method && type && 方式对类型(method) === type ? method : undefined;
}

/** 提议卡上带的编号（项目、联系人）：有字才留 */
export const 卡上编号 = (args: Record<string, unknown>, ...键们: string[]): Record<string, string> =>
  Object.fromEntries(键们.flatMap((k) => { const v = args[k]; return typeof v === "string" && v ? [[k, v.slice(0, 64)]] : []; }));
