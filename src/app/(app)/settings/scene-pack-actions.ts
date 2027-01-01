"use server";
/**
 * 场景包的服务端动作（P2-L3k 阶段 2，方案 P2-L3h.done.md 第二、三节 + 总控定）：
 *   预览场景包(包名)                         —— 按当前值出预览（含指纹），不写库
 *   应用场景包(包名, 预览指纹, 确认包名?)    —— 重判授权、重算指纹，一致才逐项写
 *
 * 门：先看 `新功能开着("scene-pack")`（c2 现状模式下是关的，所以对 c2 没有任何影响），再看「能进设置」（系统管理员；
 * 勾了「不管设置」的不算，同 switch-actions 的做法）。不是企业版 / 没开通 = 直接拒绝，不读库、不写库。
 *
 * 逐项写不自己拼 Setting：开关项调现有的单项 action（设规则 / 设不设配额 / 设扫库检测 / 设重复咨询沉睡自动分配 / 改组织规则），
 * 这样每一项各自的「上次谁改、几点」留痕（开关总览那一行读它）和原来手拨完全一样；能力开关写 `enterprise.cap.<key>`，各留一行 Setting 日志。
 * 最后另写一行总留痕：对象 Setting、entityId `scenePack`、动作 `scene-pack`，detail 带应用前的快照、改了哪些项、哪些没成。
 *
 * **中途失败不回滚**：已经写进去的项留着，结果里分「成功 / 失败」两张单列给调用方。理由：
 *   1. 单项 action 不在一个事务里（有的写 Setting、有的整份写 orgRules、改超时回收还会当场扫一遍公海回收），没法整体回滚；
 *   2. 手工把「已成功的项」反向写回，等于再来一轮没人看过预览的写入，比停在半路更危险（打开 / 关掉红项会动数据，反向写不一定能还原）；
 *   例外（T-0819）：每人限额刚开成、「不设配额」没写成时，把限额关回去——不然库里存着的旧配额当场开始限人。
 *   3. 每一项的单项留痕和总留痕里的「应用前快照」都在，管理员能看清停在哪、再点一次同一个包（已一致的项自动跳过，只补没成的）。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能进设置 } from "@/lib/biz-core/permissions";
import { 新功能开着, 授权允许 } from "@/lib/capability";
import { 能力表, 能力层级, type 能力key } from "@/lib/capability-data";
import { 写能力开关 } from "@/lib/capability-store";
import { 包名们, 预览, 高危等级, 指纹of, type 包名, type 场景包预览, type 预览条 } from "@/lib/enterprise/scene-packs";
import { 开关of, type 开关键 } from "@/lib/enterprise/switch-table";
import type { 规则名 } from "@/lib/biz-core/rules-table";
import type { 规则改动 } from "@/lib/project-core/org-rules";
import {
  读现状值, 记当前包, 轻量不可用原因, 读当前包, 读撤回快照, 写撤回快照, 条件写撤回快照, 条件清撤回快照, 新快照id, 清撤回快照并还原当前包, type 撤回项, type 撤回快照,
} from "./scene-pack-state";
import { 设规则 } from "./org-actions";
import { 改组织规则 } from "@/actions/project-rule-actions";
import { 设不设配额, 设扫库检测, 设重复咨询沉睡自动分配 } from "@/actions/lead-assign-actions";

type 单项结果 = { ok: boolean; error?: string };

export type 成功项 = { 键: string; 名: string; 从: boolean | string; 到: boolean | string };
export type 失败项 = { 键: string; 名: string; 从: boolean | string; 到: boolean | string; 错: string };
export type 应用结果 = { ok: boolean; error?: string; 提示?: string; 成功: 成功项[]; 失败: 失败项[] };
export type 预览结果 = { ok: true; 包: 包名; 预览: 场景包预览 } | { ok: false; error: string };

const 没开 = "场景包还没有开通";
const 只总管 = "只有系统管理员能用场景包";
const 改过了 = "设置已被别人改过，请重新预览";

/** 和 switch-actions 的 认人 同一判法（那份是 "use server" 文件里的私有函数，不能导出，这里照写） */
async function 认人() {
  const me = await requireUser();
  // 不是企业版时 能力() 本来就是 false，调用方已先拒绝
  if (!能进设置(me, await 权限组织())) return null;
  return me;
}

/** 规则类开关 → 规则名（同 switch-actions 的 规则开关，反过来） */
const 规则名of: Partial<Record<开关键, 规则名>> = {
  org_scope: "按组织看客户", field_perm: "字段权限", lead_assign: "线索分配", market_review: "市场复核",
  reply_overdue: "超时自动转", lead_giveup: "主动放弃", block_meaningless: "无意义沟通拦", short_judge: "短句AI看意思", wa_need_phone: "WhatsApp要手机号", quiet_hours: "免打扰", weekend_clock: "周末白天计时", share_confirm: "共享确认", return_judge: "退回前判断", no_reach: "没联系上顺延",
};
/** 整份组织规则里的开关 → 一次「改组织规则」的入参 */
const 组织规则入参: Partial<Record<开关键, (v: boolean | string) => 规则改动>> = {
  node_advance: (v) => ({ 节点推进: { 开: v === true } }),
  first_two: (v) => ({ 阶段: { 前两节点要沟通: v === true } }),
  hide_nurture: (v) => ({ 阶段: { 隐藏潜客培育: v === true } }),
  push_perm: (v) => ({ 阶段: { 推进权限: v as NonNullable<NonNullable<规则改动["阶段"]>["推进权限"]> } }),
  hold_cap: (v) => ({ 公海: { 持有上限开: v === true } }),
  node_timeout: (v) => ({ 超时回收: { 开: v === true } }),
  tri_state: (v) => ({ 三态: { 开: v === true } }),
};

/** 一个开关项走原来的单项 action；不认识的键报错（不会静默跳过） */
async function 写开关项(k: 开关键 | "node_range", 到: boolean | string): Promise<单项结果> {
  if (k === "node_range") return 改组织规则({ 节点推进: { 范围: 到 === "新建" ? "新建" : "全部" } });
  const 名 = 规则名of[k];
  if (名) return 设规则(到 === true, 名);
  const 入参 = 组织规则入参[k];
  if (入参) return 改组织规则(入参(到));
  if (k === "no_quota") return 设不设配额(到 === true);
  if (k === "scan_detect") return 设扫库检测(到 === true);
  if (k === "repeat_sleep_assign") return 设重复咨询沉睡自动分配(到 === true);
  return { ok: false, error: `开关「${k}」不在场景包里` };
}

const 现状 = 读现状值;

const 能力名of = (k: string): string => (Object.entries(能力表).find(([, v]) => v === k)?.[0] ?? k);


/** 一条（开关或功能模块）照 到 写一次，单项留痕照旧；出错收成失败，不抛 */
async function 写一条(条: { 键: string; 从: boolean | string; 到: boolean | string }, me: Awaited<ReturnType<typeof requireUser>>, 缘由: string): Promise<单项结果> {
  try {
    if (条.键.startsWith("cap:")) {
      const key = 条.键.slice(4) as 能力key;
      await 写能力开关(key, 条.到 === true);
      await recordAudit({
        user: me, action: "update", entity: "Setting", entityId: `enterprise.cap.${key}`,
        summary: `${条.到 === true ? "打开" : "关掉"}功能模块「${能力名of(key)}」（${缘由}）`,
        detail: { 从: 条.从, 到: 条.到 },
      });
      return { ok: true };
    }
    return await 写开关项(条.键 as 开关键 | "node_range", 条.到);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "写入出错" };
  }
}

/** 这次刚开了每人限额、「不设配额」却没写成：把限额关回原样，从 成功 挪到 失败；关不回去的留在 成功（还能撤回），话写在「不设配额」那条上，也回给调用方拼进 error（界面只摆 error） */
async function 限额关回(成功: 成功项[], 失败: 失败项[], me: Awaited<ReturnType<typeof requireUser>>, 包: 包名): Promise<string> {
  const 没成 = 失败.find((x) => x.键 === "no_quota" && x.到 === true);
  const i = 成功.findIndex((x) => x.键 === `cap:${能力表.每人限额}` && x.到 === true);
  if (!没成 || i < 0) return "";
  const 限额 = 成功[i];
  const r = await 写一条({ 键: 限额.键, 从: 限额.到, 到: 限额.从 }, me, `应用场景包「${包}」时「${没成.名}」没写成，关回原样`);
  if (r.ok) {
    成功.splice(i, 1);
    失败.push({ ...限额, 错: `「${没成.名}」没写成，这项已关回原样，免得按旧配额限人` });
    return "";
  }
  const 话 = `；「${限额.名}」也没关回去（${r.error ?? "没写成"}），现在按旧配额限人，请到功能开关里关掉它`;
  没成.错 += 话;
  return 话;
}

/**
 * 撤回时「不设配额」已还原成按配额、每人限额却没关成（T-0821）：把「不设配额」写回开，从 成功 挪到 失败，两项都留在快照里再撤。
 * 不能改成先关限额：限额关着时 设不设配额 会拒写。
 * 写不回的（库写失败；或「线索分配」应用前就关着、这次已先还原成关，设不设配额 照样拒写）留在 成功，回一句给调用方拼进 error，再撤一次只剩限额、撤得完
 */
async function 不设配额写回(成功: 成功项[], 失败: 失败项[], me: Awaited<ReturnType<typeof requireUser>>, 包: 包名): Promise<string> {
  const 没关 = 失败.find((x) => x.键 === `cap:${能力表.每人限额}` && x.到 === false);
  const i = 成功.findIndex((x) => x.键 === "no_quota" && x.到 === false);
  if (!没关 || i < 0) return "";
  const 配额 = 成功[i];
  const r = await 写一条({ 键: 配额.键, 从: 配额.到, 到: 配额.从 }, me, `撤回场景包「${包}」时「${没关.名}」没关成，写回原样`);
  if (r.ok) {
    成功.splice(i, 1);
    失败.push({ ...配额, 错: `「${没关.名}」没关成，这项已写回原样，免得按旧配额限人` });
    return "";
  }
  const 话 = `；「${配额.名}」也没写回去，现在按旧配额限人，请再撤回一次，或到功能开关里关掉${没关.名}`;
  没关.错 += 话;
  return 话;
}

export async function 预览场景包(包: 包名): Promise<预览结果> {
  if (!新功能开着(能力表.场景包)) return { ok: false, error: 没开 };
  const me = await 认人();
  if (!me) return { ok: false, error: 只总管 };
  if (!包名们.includes(包)) return { ok: false, error: "没有这个场景包" };
  if (包 === "轻量") {
    const 原因 = await 轻量不可用原因();
    if (原因) return { ok: false, error: 原因 };
  }
  const 现 = await 现状();
  if (!现.ok) return { ok: false, error: 现.error };
  return { ok: true, 包, 预览: 预览(包, 现.值) };
}

export async function 应用场景包(包: 包名, 预览指纹: string, 确认包名?: string): Promise<应用结果> {
  const 拒 = (error: string): 应用结果 => ({ ok: false, error, 成功: [], 失败: [] });
  // 1. 先看能力开关（c2 现状模式下是关的）：关着就不往下走，不读库
  if (!新功能开着(能力表.场景包)) return 拒(没开);
  const me = await 认人();
  if (!me) return 拒(只总管);
  if (!包名们.includes(包)) return 拒("没有这个场景包");
  if (typeof 预览指纹 !== "string" || !预览指纹) return 拒(改过了);
  if (包 === "轻量") {
    const 原因 = await 轻量不可用原因();
    if (原因) return 拒(原因);
  }
  // 2. 重新判授权、按当前值重算预览和指纹，和传入的不一致就拒绝
  const 现 = await 现状();
  if (!现.ok) return 拒(现.error);
  const 预 = 预览(包, 现.值);
  if (预.指纹 !== 预览指纹) return 拒(改过了);
  // 没有要改的：不写总留痕，照样回成功
  if (预.关掉.length + 预.打开.length === 0) return { ok: true, 提示: "没有要改的，当前设置已和这个包一致", 成功: [], 失败: [] };
  // 3. 红项 / 关掉 ≥3 项：必须把包名再打一遍
  if (预.需二次确认 && 确认包名 !== 包) return 拒(`这个包会改动影响较大的项，请输入包名「${包}」再确认一次`);

  // 先开后关：不设配额这类子开关要父开关（线索分配）开着才写得进；节点推进范围在打开末尾，排在节点推进之后
  // 每人限额这个模块最先开：它关着时「不设配额」写不进（撤回反着来，正好最后才关它）
  const 限额键 = `cap:${能力表.每人限额}`;
  const 条们: 预览条[] = [...预.打开.filter((x) => x.键 === 限额键), ...预.打开.filter((x) => x.键 !== 限额键), ...预.关掉];
  const 成功: 成功项[] = [];
  const 失败: 失败项[] = [];
  // 撤回快照：第一条写入之前先落库（应用前的值 + 应用前的当前包 / 上一档）；写完后只留真写成的项
  const 旧快照 = await 读撤回快照();
  const { 当前: 前当前包, 上一档: 前上一档 } = await 读当前包();
  const 我的快照id = 新快照id();
  await 写撤回快照({ id: 我的快照id, 包, 时间: new Date().toISOString(), 项: 条们.map((x) => ({ 键: x.键, 名: x.名, 从: x.从, 到: x.到 })), 前当前包, 前上一档 });
  for (const 条 of 条们) {
    const 结果 = await 写一条(条, me, `应用场景包「${包}」`);
    if (结果.ok) 成功.push({ 键: 条.键, 名: 条.名, 从: 条.从, 到: 条.到 });
    else 失败.push({ 键: 条.键, 名: 条.名, 从: 条.从, 到: 条.到, 错: 结果.error ?? "没写成" });
  }
  const 限额话 = await 限额关回(成功, 失败, me, 包);

  // 收尾只在库里还是自己那份时才动：别的管理员并发应用写了他的快照，就让他的留着（我们这次不再可撤，不报错）
  if (成功.length > 0) {
    await 条件写撤回快照(我的快照id, { id: 我的快照id, 包, 时间: new Date().toISOString(), 项: 成功.map((x) => ({ 键: x.键, 名: x.名, 从: x.从, 到: x.到 })), 前当前包, 前上一档 });
  } else if (旧快照) await 条件写撤回快照(我的快照id, 旧快照);
  else await 条件清撤回快照(我的快照id);

  // 4. 总留痕：应用前（只存会变的项的原值，不存全量快照和应用后的值）+ 这次改了哪些 + 哪些没成
  await recordAudit({
    user: me, action: "scene-pack", entity: "Setting", entityId: "scenePack",
    summary: `应用场景包「${包}」：改了 ${成功.length} 项${失败.length ? `，${失败.length} 项没成功` : ""}`,
    detail: {
      包,
      指纹: 预.指纹,
      需二次确认: 预.需二次确认,
      已打确认包名: 确认包名 === 包,
      应用前: Object.fromEntries(条们.map((x) => [x.键, x.从])),
      改了: 成功,
      ...(失败.length ? { 没成功: 失败 } : {}),
    },
  });
  // 全部写成才记「当前包」；改了为空（全没写成）不算套用过
  if (失败.length === 0 && 成功.length > 0) {
    // 开关都写成了，记当前包出错只记日志，不把已成功的套用报成失败
    try {
      await 记当前包(包);
    } catch (e) {
      console.error("记当前包失败（开关已写成）", e);
    }
  }
  revalidatePath("/settings");
  return { ok: 失败.length === 0, ...(失败.length ? { error: `有 ${失败.length} 项没写成，已写成的不回滚${限额话}` } : {}), 成功, 失败 };
}

/* ---------- 撤回上一次应用 / 把被关掉的功能模块开回来 ---------- */

export type 撤回预览 = {
  包: 包名;
  时间: string;
  /** 会还原的项（现值 = 应用时写的值） */
  还原: { 键: string; 名: string; 现: boolean | string; 回到: boolean | string; 级: "红" | "黄" | "无" }[];
  /** 不动的项和原因（应用之后被别人改过 / 本来就是应用前的值） */
  不动: { 名: string; 原因: string }[];
  指纹: string;
  需二次确认: boolean;
};
export type 撤回预览结果 = { ok: true; 有: false } | { ok: true; 有: true; 预览: 撤回预览 } | { ok: false; error: string };

const 现值of = (现: Extract<Awaited<ReturnType<typeof 读现状值>>, { ok: true }>["值"], 键: string): boolean | string =>
  键.startsWith("cap:") ? (现.能力[键.slice(4) as 能力key] ?? true) : 键 === "node_range" ? (现.节点范围 ?? "全部") : (现.开关[键 as 开关键] ?? 开关of[键 as 开关键].默认);

async function 算撤回(快: 撤回快照): Promise<{ ok: true; 预览: 撤回预览 } | { ok: false; error: string }> {
  const 现 = await 读现状值();
  if (!现.ok) return { ok: false, error: 现.error };
  const 还原: 撤回预览["还原"] = [];
  const 不动: 撤回预览["不动"] = [];
  const 料: [string, boolean | string][] = [];
  for (const x of 快.项) {
    // 旧快照里可能有后来取消的开关（T-0760「仅记录用」两项）：开关表里没有了，不动
    if (!x.键.startsWith("cap:") && x.键 !== "node_range" && !开关of[x.键 as 开关键]) {
      不动.push({ 名: x.名, 原因: "这个选项已经取消" });
      continue;
    }
    const 现在 = 现值of(现.值, x.键);
    料.push([x.键, 现在]);
    if (现在 === x.到 && 现在 !== x.从) 还原.push({ 键: x.键, 名: x.名, 现: 现在, 回到: x.从, 级: x.键 === "org_scope" ? "红" : 高危等级(x.键) });
    else if (现在 === x.从) 不动.push({ 名: x.名, 原因: "已经是应用前的值" });
    else 不动.push({ 名: x.名, 原因: "应用之后被改过，不动" });
  }
  const 指纹 = 指纹of(JSON.stringify([快.时间, ...料.sort((a, b) => (a[0] < b[0] ? -1 : 1))]));
  return { ok: true, 预览: { 包: 快.包, 时间: 快.时间, 还原, 不动, 指纹, 需二次确认: 还原.some((x) => x.级 === "红") || 还原.length >= 3 } };
}

export async function 预览撤回场景包(): Promise<撤回预览结果> {
  if (!新功能开着(能力表.场景包)) return { ok: false, error: 没开 };
  if (!(await 认人())) return { ok: false, error: 只总管 };
  const 快 = await 读撤回快照();
  if (!快) return { ok: true, 有: false };
  const r = await 算撤回(快);
  return r.ok ? { ok: true, 有: true, 预览: r.预览 } : r;
}

export async function 撤回场景包(预览指纹: string, 确认?: string): Promise<应用结果> {
  const 拒 = (error: string): 应用结果 => ({ ok: false, error, 成功: [], 失败: [] });
  if (!新功能开着(能力表.场景包)) return 拒(没开);
  const me = await 认人();
  if (!me) return 拒(只总管);
  const 快 = await 读撤回快照();
  if (!快) return 拒("没有可以撤回的场景包应用");
  const 算 = await 算撤回(快);
  if (!算.ok) return 拒(算.error);
  const 预 = 算.预览;
  if (typeof 预览指纹 !== "string" || 预.指纹 !== 预览指纹) return 拒(改过了);
  if (预.需二次确认 && 确认 !== "撤回") return 拒("这次撤回会改动影响较大的项，请输入「撤回」再确认一次");

  const 成功: 成功项[] = [];
  const 失败: 失败项[] = [];
  // 反着写回：应用时先开后关，撤回先把关掉的开回、最后才动节点范围 / 父开关
  for (const 条 of [...预.还原].reverse()) {
    const r = await 写一条({ 键: 条.键, 从: 条.现, 到: 条.回到 }, me, `撤回场景包「${快.包}」`);
    if (r.ok) 成功.push({ 键: 条.键, 名: 条.名, 从: 条.现, 到: 条.回到 });
    else 失败.push({ 键: 条.键, 名: 条.名, 从: 条.现, 到: 条.回到, 错: r.error ?? "没写成" });
  }
  const 配额话 = await 不设配额写回(成功, 失败, me, 快.包);
  await recordAudit({
    user: me, action: "scene-pack-undo", entity: "Setting", entityId: "scenePack",
    summary: `撤回场景包「${快.包}」：还原了 ${成功.length} 项${失败.length ? `，${失败.length} 项没成功` : ""}`,
    detail: { 包: 快.包, 应用于: 快.时间, 已打确认: 确认 === "撤回", 还原了: 成功, ...(失败.length ? { 没成功: 失败 } : {}), 不动: 预.不动 },
  });
  if (失败.length === 0) {
    // 快照还是自己读到的那份才清、才还原「当前包」；期间别人又应用了一次（快照换了），他的快照和当前包都不动
    await 清撤回快照并还原当前包(快.id, 快.前当前包, 快.前上一档);
  } else {
    // 只留没还原成的项，管理员可再撤一次（同样只改自己读到的那份）
    const 没成 = new Set(失败.map((x) => x.键));
    await 条件写撤回快照(快.id, { ...快, 项: 快.项.filter((x) => 没成.has(x.键)) });
  }
  revalidatePath("/settings");
  return { ok: 失败.length === 0, ...(失败.length ? { error: `有 ${失败.length} 项没写成，已写成的不回滚${配额话}` } : {}), 成功, 失败 };
}

/** 把一个被关掉的功能模块开回来（场景包页「已关掉的功能模块」逐个开；只许开，不在这里关） */
export async function 开回功能模块(key: string): Promise<单项结果> {
  if (!新功能开着(能力表.场景包)) return { ok: false, error: 没开 };
  const me = await 认人();
  if (!me) return { ok: false, error: 只总管 };
  const k = (Object.values(能力表) as string[]).includes(key) ? (key as 能力key) : null;
  if (!k || k === "scene-pack" || 能力层级(k) !== "增强") return { ok: false, error: "这个功能模块不能在这里开" };
  if (!授权允许(k)) return { ok: false, error: "授权文件没包含这个功能模块，开不了" };
  const 现 = await 读现状值();
  if (!现.ok) return { ok: false, error: 现.error };
  if (现.值.能力[k] === undefined) return { ok: false, error: "这个功能模块不归场景包管，请到它自己的地方开" };
  if (现.值.能力[k] !== false) return { ok: true }; // 已经开着
  const r = await 写一条({ 键: `cap:${k}`, 从: false, 到: true }, me, "手动开回");
  revalidatePath("/settings");
  return r;
}
