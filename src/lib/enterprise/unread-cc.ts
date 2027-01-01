/**
 * 企业版「超时提醒 15 分钟没读 → 抄送直属上级；超时收回 → 告知直属上级」（T-0207，二阶段 11.3 C；Even E-1105 三 A「都按建议」）。
 *
 * 口径（E-1105 / E-1104 三 A）：
 *   - 超时提醒（reply-overdue.ts 发给负责人的「超时未跟进：xxx」，键 reply-overdue:…，含再提醒、晨提醒、自留、转满那几种）发出后满 15 分钟还没读
 *     → 抄送接收人的直属上级一次；
 *   - 线索因超时被自动收回（键 reply-overdue-out:…，发给原负责人那条）→ 同时告知原负责人的直属上级，不等 15 分钟、不看读没读；
 *   - 移交待确认类、转满 3 次提醒（reply-overdue-full:）、转来的「分到」、验证时限（lead-verify-timeout）等别的提醒一律不抄送；
 *   - 免打扰时段不发：北京夜里（组织规则「免打扰」设的起止，默认 22:00–08:30）不扫；周末、法定节假日也不扫，只有一种例外（1213A-69）：组织规则「周末白天计时」开着、
 *     且原负责人本人开着「周末、节假日也接收」的那几条，休息日白天照常抄（首次跟进钟那一位的钟走到哪，抄送跟到哪）；别人的留到下一个工作日补抄。
 *     免打扰是整个公司一套（没有按人设置），发的是上级那一条，以发出这一刻为准，接收人和上级用同一套，不分人。
 *
 * 不新开定时器：挂在 nightly.ts 每分钟的钟上，紧跟超时自动转那一步。靠 EntNotice 的 (userId, dedupeKey) 唯一键去重：
 * 抄送键 = unread-cc:<原通知 id> / out-cc:<原通知 id>，同一条只抄一次；两台进程同时扫，upsert 只有一边算「新记」、只有它推飞书。
 *
 * 上线那一刻已在途的旧提醒不补发：生效时刻 = 第一遍扫记下的那一刻（Setting），早于它发出的提醒 / 收回通知一律不抄；
 * 值坏了改写成现在（不补发）。再加回看 7 天，停机很久后也不会翻出一大堆旧的。
 *
 * 过了 15 分钟的那一遍落在免打扰里：不丢，免打扰结束后第一遍扫到时仍没读、那条线索还在原负责人手上、链没停，就抄；
 * 线索已不在他手上（已收回）或链已停（他记了有效沟通）= 那条提醒已无意义，不抄；已收回的由「收回告知」那一条覆盖，所以收回和抄送撞在同一遍只发一条（告知）。
 * 没有直属上级 / 上级就是本人 / 上级已停用 = 没人可抄，不兜底给总管理（口径只说直属上级），记日志。
 * 不改 reply-overdue.ts 里发给负责人的那几条，只读 EntNotice。从不往外抛。
 */
import { prisma } from "@/lib/prisma"; import { 记夜扫没跑, 记夜扫结果 } from "@/lib/telemetry/job-error";
import { getSetting, setSetting } from "@/lib/settings";
import { 读组织于 } from "@/lib/biz-core/org";
import { 直属上级of, 离职直属上级 } from "@/lib/project-core/org-core";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 北京日, 是工作日, 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 在夜里, 在夜里时段, 超时自动转开着, 超时通知种类 } from "./reply-overdue";
import { 读周末钟, 他休息日照常 } from "./weekend-clock";
import { 推通知们, 推汇总 } from "@/packs/push";
import { 挂后台推 } from "./notify";
import { 按能开发 } from "./notice-open";
import { 通知里的客户名, 通知里的项目名 } from "@/lib/biz-core/notice-mask";
import { 看得到这些项目 } from "./notice-sources";

export const 抄送通知种类 = "超时抄送";
export const 未读抄送分钟 = 15;
export const 抄送回看天数 = 7;
export const 抄送生效key = "enterprise.reply_overdue.unread_cc.since";
/** 原通知键前缀：超时提醒（发给负责人）、收回（发给原负责人）。注意 reply-overdue-out: 不以 reply-overdue: 开头 */
export const 提醒键前缀 = "reply-overdue:";
export const 收回键前缀 = "reply-overdue-out:";
export const 提醒抄送键 = (原id: string): string => `unread-cc:${原id}`;
export const 收回告知键 = (原id: string): string => `out-cc:${原id}`;

export type 抄送明细 = { 抄送: number; 收回告知: number; 没人可抄: number; 已失效: number };

const 分 = 60_000;

/** 生效时刻：没记过 = 现在记下（上线那一刻）并返回现在；值坏了 = 改写成现在（不补发） */
async function 读生效(现在: Date): Promise<Date> {
  const v = await getSetting<unknown>(抄送生效key);
  const t = typeof v === "string" ? new Date(v) : null;
  if (t && !Number.isNaN(t.getTime())) return t;
  const 有行 = await prisma.setting.findUnique({ where: { key: 抄送生效key }, select: { value: true } });
  if (!有行) await setSetting(抄送生效key, 现在.toISOString());
  else {
    // 值坏了：改写成现在（等于这一刻重新上线，之前的不补发），不再每遍按现在算却不写
    await setSetting(抄送生效key, 现在.toISOString());
    console.warn(`[超时抄送] 生效时刻 ${抄送生效key} 存的值解析不出时刻（${String(有行.value).slice(0, 40)}），已改写成现在，之前的提醒不补发`);
  }
  return 现在;
}

const 项目idOf = (key: string, 前缀: string): string => key.slice(前缀.length).split(":")[0] ?? "";

export async function 扫未读抄送(现在: Date = new Date()): Promise<抄送明细> {
  const 明细: 抄送明细 = { 抄送: 0, 收回告知: 0, 没人可抄: 0, 已失效: 0 };
  try {
    await 刷新公司自定日();
    if (在夜里(现在)) { 记夜扫没跑("未读抄送"); return 明细; } // 免打扰夜里不发，下一遍能执行时再扫，没读的那时照样在
    // 休息日（周末、节假日）：只给「周末白天计时」开着、且本人开着「周末、节假日也接收」的人发（1213A-69，首次跟进钟的抄送跟着本人的钟走）；别人的下一个工作日再补抄
    const 休息日 = !是工作日(北京日(现在));
    const 钟 = 休息日 ? await 读周末钟(现在) : null;
    if (休息日 && (!钟?.开着 || 在夜里时段(现在))) { 记夜扫没跑("未读抄送"); return 明细; } // 休息日白天范围只看免打扰的起止，免打扰关着也不变成全天
    if (!(await 超时自动转开着())) { 记夜扫没跑("未读抄送"); return 明细; } // 含企业版判断：非企业版一律 false
    if (await 视图中跳过()) { 记夜扫没跑("未读抄送"); return 明细; }
    const 生效 = await 读生效(现在);
    const 起 = new Date(Math.max(生效.getTime(), 现在.getTime() - 抄送回看天数 * 24 * 60 * 分));
    const 满 = new Date(现在.getTime() - 未读抄送分钟 * 分); // 刚好 15 分钟算满（createdAt <= 现在 - 15 分）
    // 休息日：本人开着，且这条提醒是他的下限（总开关打开 / 他翻开）之后发的才抄；下限以前发的（周五晚的未读等）留到下一个工作日补抄，不在打开那天补
    const 本人照常 = (n: { userId: string; createdAt: Date }): boolean => {
      if (!休息日) return true;
      const 他 = 他休息日照常(钟, n.userId);
      return !!他 && n.createdAt.getTime() >= 他.下限.getTime();
    };
    const 提醒们 = (await prisma.entNotice.findMany({
      where: { kind: 超时通知种类, dedupeKey: { startsWith: 提醒键前缀 }, readAt: null, createdAt: { gte: 起, lte: 满 } },
      select: { id: true, userId: true, dedupeKey: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    })).filter(本人照常);
    const 收回们 = (await prisma.entNotice.findMany({
      where: { kind: 超时通知种类, dedupeKey: { startsWith: 收回键前缀 }, createdAt: { gte: 起, lte: 现在 } },
      select: { id: true, userId: true, dedupeKey: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    })).filter(本人照常);
    if (!提醒们.length && !收回们.length) return 明细;
    // 抄过的（任何一位上级收到过同一条原通知）不再抄
    const 键们 = [...提醒们.map((n) => 提醒抄送键(n.id)), ...收回们.map((n) => 收回告知键(n.id))];
    const 抄过 = new Set((await 分段查(键们, (段) => prisma.entNotice.findMany({ where: { kind: 抄送通知种类, dedupeKey: { in: 段 } }, select: { dedupeKey: true } }))).map((r) => r.dedupeKey));
    const 新提醒 = 提醒们.filter((n) => !抄过.has(提醒抄送键(n.id)));
    const 新收回 = 收回们.filter((n) => !抄过.has(收回告知键(n.id)));
    if (!新提醒.length && !新收回.length) return 明细;

    const org = await 读组织于(prisma);
    // 同一线索、同一负责人有多条未读超时提醒（首次 / :再 / :晨，键不同）：只抄最新那条，被更新提醒（无论读没读、满没满 15 分钟）覆盖的旧提醒失效
    const 提醒项目ids = [...new Set(新提醒.map((n) => 项目idOf(n.dedupeKey, 提醒键前缀)).filter(Boolean))];
    const 最新提醒 = new Map<string, { id: string; t: number }>();
    for (const r of await 分段查(提醒项目ids, (段) => prisma.entNotice.findMany({ where: { kind: 超时通知种类, createdAt: { gte: 起, lte: 现在 }, OR: 段.map((id) => ({ dedupeKey: { startsWith: `${提醒键前缀}${id}:` } })) }, select: { id: true, userId: true, dedupeKey: true, createdAt: true } }))) {
      const k = `${项目idOf(r.dedupeKey, 提醒键前缀)}|${r.userId}`;
      const 旧 = 最新提醒.get(k);
      if (!旧 || r.createdAt.getTime() > 旧.t || (r.createdAt.getTime() === 旧.t && r.id > 旧.id)) 最新提醒.set(k, { id: r.id, t: r.createdAt.getTime() });
    }
    const 项目ids = [...new Set([...新提醒.map((n) => 项目idOf(n.dedupeKey, 提醒键前缀)), ...新收回.map((n) => 项目idOf(n.dedupeKey, 收回键前缀))].filter(Boolean))];
    const 项目们 = new Map((await 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, ownerId: true, customer: { select: { id: true, name: true, shortName: true, customerNo: true } } } }))).map((p) => [p.id, p]));
    const 链们 = new Map((await 分段查(项目ids, (段) => prisma.entReplyOverdue.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, stoppedAt: true, holderId: true } }))).map((c) => [c.projectId, c]));
    const 人名 = new Map((await 分段查([...new Set([...新提醒, ...新收回].map((n) => n.userId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
    const 上级of = (id: string): string | null => 直属上级of(org, id) ?? (org.成员.has(id) ? null : 离职直属上级(org, id));

    const 收齐 = new Map<string, string[]>(); // 上级 → 这一遍新记的行 id（飞书按人合成）
    const 记 = async (上级: string, 原: { id: string }, 键: string, title: string, body: string, link: string | null, 找谁?: { id: string; name: string | undefined }): Promise<boolean> => {
      const 新记ids: string[] = [];
      await 按能开发([上级], { kind: 抄送通知种类, title, body, link, key: 键, 不推飞书: true, 新记ids }, 找谁);
      if (!新记ids[0]) return false; // 键已有（别的进程刚抄过）：不算、不推
      收齐.set(上级, [...(收齐.get(上级) ?? []), 新记ids[0]]);
      return true;
    };

    for (const n of 新收回) {
      const p = 项目们.get(项目idOf(n.dedupeKey, 收回键前缀));
      const 上 = 上级of(n.userId);
      if (!上) { 明细.没人可抄++; continue; }
      const 看得到 = p ? (await 看得到这些项目(上, [p.id])).has(p.id) : false; // 看得到才写是哪位客户、带链接
      const 名 = 通知里的项目名(p?.name, 看得到 ? p?.customer : null);
      const 客户话 = 看得到 ? `客户：${通知里的客户名(p!.customer)}。` : "";
      if (await 记(上, n, 收回告知键(n.id), `超时收回：${名}`, `${人名.get(n.userId) ?? "原负责人"} 名下的这条线索因超时一直没记有效沟通，系统已自动收回、分给了其他成员，告知你。${客户话}`, 看得到 ? `/projects/${encodeURIComponent(p!.id)}` : null)) 明细.收回告知++;
    }
    // 同一条项目在这条提醒之后（含同一刻）有过收回 = 提醒已被收回覆盖
    const 收回于 = new Map<string, number>();
    for (const n of 收回们) { const k = 项目idOf(n.dedupeKey, 收回键前缀); 收回于.set(k, Math.max(收回于.get(k) ?? 0, n.createdAt.getTime())); }
    for (const n of 新提醒) {
      const pid = 项目idOf(n.dedupeKey, 提醒键前缀);
      const p = 项目们.get(pid);
      const 链 = 链们.get(pid);
      // 已失效：线索不在他手上了（收回 / 手动转走）、链停了（记了有效沟通）、同一条已有收回告知（收回那条覆盖）
      if (!p || p.ownerId !== n.userId || 链?.stoppedAt || (收回于.get(pid) ?? -1) >= n.createdAt.getTime() || !org.成员.has(n.userId)) { 明细.已失效++; continue; }
      if (最新提醒.get(`${pid}|${n.userId}`)?.id !== n.id) { 明细.已失效++; continue; } // 有更新的提醒，只抄最新那条
      const 上 = 上级of(n.userId);
      if (!上) { 明细.没人可抄++; continue; }
      if (await 记(上, n, 提醒抄送键(n.id), `超时提醒未读：${通知里的项目名(p.name, p.customer)}`, `${人名.get(n.userId) ?? "负责人"} 收到的超时未跟进提醒已 ${未读抄送分钟} 分钟没读，这条线索还没记有效沟通，抄送给你。`, `/projects/${encodeURIComponent(pid)}`, { id: n.userId, name: 人名.get(n.userId) })) 明细.抄送++;
    }
    for (const [上, ids] of 收齐) {
      if (ids.length === 1) 挂后台推(推通知们(ids));
      else 挂后台推(推汇总(上, ids, { 标题: `超时抄送：${ids.length} 条`, 正文: `下属有 ${ids.length} 条超时提醒没读 / 线索被自动收回，请在站内通知里逐条查看。`, 链接: null }, 抄送通知种类));
    }
  } catch (e) {
    console.error("[超时抄送] 这一遍没扫成，下一遍再试", e); 记夜扫结果("未读抄送", { e }, 0); // 这里吞了错，外层看到的是成功，自己记一条
  }
  return 明细;
}

/** 钟上调的（每分钟一遍） */
export const 钟上未读抄送 = 扫未读抄送;
