/**
 * 飞书卡片点击回调（T-0389 第三段甲）：card.action.trigger 进 /api/feishu/events 之后的业务。
 *
 * 分两段：
 *   同步段（3 秒内要回 toast，HTTP 200）：认人（点的人 open_id = 这条消息的发送人、在职、已绑定）→ 认卡（按 open_message_id 找入站行）
 *     → 抢忙（条件更新，事件 id 一起写进卡片态，重投不重做）→ 先把「会不会变」全核过（跟进还在、内容没被改、没过可撤 / 可删时限、权限）→ 回 toast；
 *   后台段：真正动手（撤附件 / 重出要点 / 写 / 撤销 / 写待办 / 换选客户卡）→ 存新态、放忙 → PATCH 更新卡片；
 *     失败 = 把卡改回可点的样子并说人话原因（库里的态才是准的）。
 * 回调里的东西只认 act、候选序号 i、勾选键；客户 / 跟进 / 附件 / 待办内容一律取库里的入站行。
 * 权限走发送人本人的现有写入 / 撤销 / 删附件链（代某人跑 + 以谁的身份），不绕。不看真实今天：时钟由依赖注入。
 */
import { prisma } from "@/lib/prisma";
import { 代某人跑, type SessionUser } from "@/lib/auth";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";
import { recordAudit } from "@/lib/audit";
import { 以谁的身份 } from "./visibility";
import { 飞书直写开着 } from "./feishu-events";
import { 读成员, 默认写卡, 默认出卡, 回执客户名, 读草稿 } from "./feishu-direct";
import { 挑客户写入 } from "./feishu-inbox";
import {
  抢忙详, 存态, 放忙, 读卡片态, 项们of, 画卡, 更新卡, 挂附件并转已写入, 昵称候选,
  type 卡片态, type 发卡依赖, type 抢到,
} from "./feishu-card-flow";
import { 读表单勾选, 键of, type 卡片 } from "./feishu-card";
import { 拼文 } from "./wechat-zip";
import { 卡片刚记的能撤, 卡片撤销过时话, 能改这条沟通, 本人限时改挡 } from "./follow-perm";

export type 回调响应 = { toast: { type: "info" | "success" | "error" | "warning"; content: string } };
const 吐 = (type: 回调响应["toast"]["type"], content: string): 回调响应 => ({ toast: { type, content } });
export const 已变动话 = "已变动，请到系统里改";

export type 回调依赖 = 发卡依赖 & {
  写卡?: (我: SessionUser, 卡: Proposal) => Promise<ApplyResult>;
  撤销?: (我: SessionUser, 跟进: { customerId: string; id: string }) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** 重新出要点后改跟进正文：null = 改好了，否则原因 */
  改内容?: (我: SessionUser, 跟进id: string, 新内容: string) => Promise<string | null>;
  出卡?: (问: { 文: string; 我: SessionUser }) => Promise<{ 卡们: Proposal[]; 写不了?: string }>;
  搜昵称?: (名: string, 我: string) => Promise<string[]>;
  /** 删附件前核一遍权限 / 时限（只读不动）：null = 能删 */
  能删附件?: (附件id: string, 跟进id: string) => Promise<string | null>;
  /** 改内容前核权限 / 时限（只读不动）：null = 能改 */
  能改内容?: (我: SessionUser, 跟进: { id: string; customerId: string; ownerId: string; createdAt: Date; type: string; title: string }, 现在: Date) => Promise<string | null>;
};

type 回调 = { 事件id: string; openId: string; 消息号: string; act: string; i: number | null; 表单: Record<string, unknown> | null };
const 对象 = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const 文 = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const 动作们 = ["update", "undo", "todo", "write", "pick", "notthis"] as const;
const 动作对模式: Record<string, 卡片态["模式"]> = { update: "已写入", undo: "已写入", todo: "已写入", write: "写前确认", notthis: "写前确认", pick: "选人" };

export function 读回调(事件: Record<string, unknown>): 回调 | null {
  const 头 = 对象(事件.header) ? 事件.header : {};
  const ev = 对象(事件.event) ? 事件.event : {};
  const op = 对象(ev.operator) ? ev.operator : {};
  const ctx = 对象(ev.context) ? ev.context : {};
  const ac = 对象(ev.action) ? ev.action : {};
  let v: unknown = ac.value;
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { v = null; }
  }
  const 值 = 对象(v) ? v : {};
  const 号 = typeof 值.i === "number" && Number.isInteger(值.i) ? 值.i : null;
  const 事件id = 文(头.event_id);
  const openId = 文(op.open_id);
  const 消息号 = 文(ctx.open_message_id);
  if (!事件id || !openId || !消息号) return null;
  return { 事件id, openId, 消息号, act: 文(值.act), i: 号, 表单: 对象(ac.form_value) ? ac.form_value : null };
}

async function 找卡(消息号: string) {
  const 候 = await prisma.inboundCommunicationIngest.findMany({ where: { channel: "feishu", draftJson: { contains: `"消息号":${JSON.stringify(消息号)}` } }, take: 5 });
  return 候.find((r) => 读卡片态(r.draftJson)?.消息号 === 消息号) ?? null;
}

const 加提示 = (卡: 卡片, 话: string): 卡片 => {
  const body = (卡.body ?? {}) as { elements?: unknown[] };
  return { ...卡, body: { ...body, elements: [{ tag: "div", text: { tag: "plain_text", text_size: "notation", content: 话 } }, ...(body.elements ?? [])] } };
};

type 计划 =
  | { 种: "undo" }
  | { 种: "update"; 去附件们: { 序号: number; 类: "图片" | "视频" | "文件"; 名: string; 附件id: string }[]; 去文字: boolean; 要重出: boolean }
  | { 种: "其他" };

/* ───────────────────────── 同步段：认人、认卡、抢忙、先核变动 ───────────────────────── */

export async function 处理卡片回调(事件: Record<string, unknown>, 依赖: 回调依赖 = {}): Promise<{ 响应: 回调响应; 后台?: Promise<void> }> {
  if (!飞书直写开着()) return { 响应: 吐("warning", "此功能暂未开放") };
  const 点 = 读回调(事件);
  if (!点 || !(动作们 as readonly string[]).includes(点.act)) return { 响应: 吐("error", "没能识别这次点击，请重试") };
  const 现在 = (依赖.现在 ?? Date.now)();
  const 行 = await 找卡(点.消息号);
  if (!行) return { 响应: 吐("error", "这张卡找不到了，请到系统里操作") };
  if (!行.senderExternalId || 行.senderExternalId !== 点.openId) return { 响应: 吐("error", "这张卡不是你的，不能代点") };
  const 我 = await 读成员(点.openId);
  if (!我) return { 响应: 吐("error", "你的账号已停用或没有绑定，不能操作") };
  const 草 = 读草稿(行.draftJson);
  const 态0 = 读卡片态(行.draftJson);
  if (!态0 || 态0.模式 !== 动作对模式[点.act]) return { 响应: 吐("warning", "这张卡已变动，请看最新的卡片") };
  if (点.act === "pick" && (点.i === null || 点.i < 0 || 点.i >= Math.min(5, 草?.候选.length ?? 0))) return { 响应: 吐("error", "选择无效，请重新点") };

  const 抢结果 = await 抢忙详(行.id, 现在, 点.事件id);
  if (!抢结果.ok) {
    const 抢 = 抢结果;
    const 话: Record<string, [回调响应["toast"]["type"], string]> = {
      没有这张卡: ["error", "这张卡找不到了，请到系统里操作"],
      已处理过: ["info", "这张卡已经处理过了"],
      重复事件: ["info", "这次点击已经处理过了"],
      在忙: ["warning", "上一步还在处理，请稍等几秒再点"],
      被抢先: ["warning", "同时有人点了，请看最新的卡片"],
    };
    const [t, c] = 话[抢.原因];
    return { 响应: 吐(t, c) };
  }
  const 抢 = 抢结果.抢;
  return 代某人跑(我, () =>
    以谁的身份(我.id, async () => {
      let 核: { 变动: string } | { 计划: 计划 } | { 无变化: true };
      try {
        核 = await 核变动(点, 抢, 我, 现在, 依赖);
      } catch (e) {
        console.warn(`[feishu-card-action] 核对出错 id=${行.id} ${e instanceof Error ? e.message : ""}`);
        核 = { 变动: "没能核对这条记录，请稍后再点" };
      }
      if ("无变化" in 核) {
        await 放忙(行.id, 抢.态);
        return { 响应: 吐("info", "没有改动") };
      }
      if ("变动" in 核) {
        // 什么都不动：卡片改成「已变动」（没有按钮），库里记终态
        const 终态: 卡片态 = { ...抢.态, 终: "已变动" };
        delete 终态.忙;
        await 存态(行.id, 终态);
        return { 响应: 吐("error", 核.变动), 后台: 更新卡(终态, 画卡(终态), 依赖).then(() => {}) };
      }
      const 后台 = 跑后台(行.id, 点, 抢, 我, 核.计划, 现在, 依赖);
      return { 响应: 吐("info", "收到，正在处理…"), 后台 };
    }),
  );
}

async function 核变动(点: 回调, 抢: 抢到, 我: SessionUser, 现在: number, 依赖: 回调依赖): Promise<{ 变动: string } | { 计划: 计划 } | { 无变化: true }> {
  const { 态, 行 } = 抢;
  const 变 = (话 = 已变动话) => ({ 变动: 话 });
  if (点.act === "todo") return 态.待办卡.length > 0 && !态.已记待办 && 行.customerId ? { 计划: { 种: "其他" } } : 变();
  if (点.act === "write" || 点.act === "notthis") return 行.status === "draft" && (点.act === "notthis" || 行.customerId) ? { 计划: { 种: "其他" } } : 变();
  if (点.act === "pick") return 行.status === "draft" ? { 计划: { 种: "其他" } } : 变();
  // update / undo：跟进还在、没被撤销、内容没被人改过
  const f = 行.followUpId ? await prisma.followUp.findUnique({ where: { id: 行.followUpId } }) : null;
  if (行.status !== "confirmed" || !f || f.deletedAt || 态.写入内容 === undefined || f.content !== 态.写入内容 || f.customerId !== 行.customerId) return 变();
  const 要撤 = (): { 变动: string } | { 计划: 计划 } => (卡片刚记的能撤(我, f, new Date(现在)) ? { 计划: { 种: "undo" } } : 变(`${卡片撤销过时话}。${已变动话}`));
  if (点.act === "undo") return 要撤();
  if (!点.表单) return 变("没读到勾选，请重试");
  const 键们 = 项们of(态).map((x) => x.键);
  const 勾 = 读表单勾选(点.表单, 键们);
  if (键们.length && 勾.size === 0) return 要撤();
  const 去附件们 = 态.附.filter((a) => a.附件id && 键们.includes(键of(a.类, a.序号)) && !勾.has(键of(a.类, a.序号))).map((a) => ({ 序号: a.序号, 类: a.类, 名: a.名, 附件id: a.附件id! }));
  const 去文字 = 键们.includes("text") && !勾.has("text");
  if (!去附件们.length && !去文字) return { 无变化: true };
  const 要重出 = 去文字 || 去附件们.some((a) => a.类 === "图片" && !!态.附.find((x) => x.序号 === a.序号)?.识出);
  // 先全部核过再动：删附件的权限 / 时限、改内容的权限 / 时限
  for (const a of 去附件们) {
    const 拒 = await (依赖.能删附件 ?? 真能删附件)(a.附件id, f.id);
    if (拒) return 变(`${已变动话}（${拒}）`);
  }
  if (要重出) {
    const 拒 = await (依赖.能改内容 ?? 真能改内容)(我, f, new Date(现在));
    if (拒) return 变(`${已变动话}（${拒}）`);
    if (!态.条) return 变();
  }
  return { 计划: { 种: "update", 去附件们, 去文字, 要重出 } };
}

async function 真能删附件(附件id: string, 跟进id: string): Promise<string | null> {
  const { 认附件父记录 } = await import("@/app/api/attachments/access");
  const a = await prisma.attachment.findFirst({ where: { id: 附件id, followUpId: 跟进id } });
  if (!a) return null; // 已经不在了，不算拦
  const 父 = await 认附件父记录(a, "删");
  return "错" in 父 ? 父.错 : null;
}

async function 真能改内容(我: SessionUser, f: { id: string; customerId: string; ownerId: string; createdAt: Date; type: string; title: string }, 现在: Date): Promise<string | null> {
  if (await 能改这条沟通(我, { customerId: f.customerId, id: f.id })) return null;
  return 本人限时改挡(我, f, 现在);
}

/* ───────────────────────── 后台段：动手、存态、更新卡片 ───────────────────────── */

type 结果 = { 态: 卡片态; 提示?: string } | { 败: string };

function 跑后台(入站id: string, 点: 回调, 抢: 抢到, 我: SessionUser, 计: 计划, 现在: number, 依赖: 回调依赖): Promise<void> {
  return (async () => {
    let r: 结果;
    try {
      r = await 动手(点, 入站id, 抢, 我, 计, 现在, 依赖);
    } catch (e) {
      console.warn(`[feishu-card-action] 处理出错 id=${入站id} act=${点.act} ${e instanceof Error ? e.message : ""}`);
      r = { 败: "处理中出了点问题，请稍后再点一次" };
    }
    // 库里先落态（放忙）再画卡；失败 = 回到点之前的样子（去掉忙）加一行原因，仍可点
    const 去忙 = (t: 卡片态): 卡片态 => { const { 忙: _x, ...余 } = t; void _x; return 余 as 卡片态; };
    if ("败" in r) {
      const 原 = 去忙(抢.态);
      await 放忙(入站id, 原).catch(() => {});
      await 更新卡(原, 加提示(画卡(原, await 候选名们(入站id, 原)), `没有成功：${r.败}`), 依赖);
      await 记(我, 点, 入站id, `飞书卡片点「${动作名[点.act]}」没有成功：${r.败}`);
      return;
    }
    const 新 = 去忙(r.态);
    await 存态(入站id, 新);
    const 卡 = 画卡(新, await 候选名们(入站id, 新));
    await 更新卡(新, r.提示 ? 加提示(卡, r.提示) : 卡, 依赖);
    await 记(我, 点, 入站id, `飞书卡片点「${动作名[点.act]}」${r.提示 ? `：${r.提示}` : "：已处理"}`);
  })();
}

const 动作名: Record<string, string> = { update: "按勾选更新", undo: "撤销这条跟进", todo: "记下这条待办", write: "写入", pick: "选客户", notthis: "不是这位" };
async function 记(我: SessionUser, 点: 回调, 入站id: string, 话: string): Promise<void> {
  await recordAudit({ user: 我, action: "update", entity: "InboundCommunicationIngest", entityId: 入站id, summary: 话, detail: { 来源: "飞书卡片", act: 点.act, 事件: 点.事件id } }).catch(() => null);
}

/** 选人卡的按钮名：从库里的候选现取（候选 id 来自草稿，不来自回调） */
async function 候选名们(入站id: string, 态: 卡片态): Promise<string[]> {
  if (态.模式 !== "选人") return [];
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
  const 名们: string[] = [];
  for (const c of (读草稿(行?.draftJson ?? null)?.候选 ?? []).slice(0, 5)) 名们.push(await 回执客户名(c).catch(() => "该客户"));
  return 名们;
}

async function 动手(点: 回调, 入站id: string, 抢: 抢到, 我: SessionUser, 计: 计划, 现在: number, 依赖: 回调依赖): Promise<结果> {
  const { 态, 行 } = 抢;
  const 写卡 = (c: Proposal) => (依赖.写卡 ?? 默认写卡)(我, c);
  switch (点.act) {
    case "undo":
      return 撤这条(入站id, 态, 行, 我, 依赖);
    case "update": {
      if (计.种 === "undo") return 撤这条(入站id, 态, 行, 我, 依赖);
      if (计.种 !== "update") return { 败: 已变动话 };
      return 更新(入站id, 态, 行, 我, 计, 点, 依赖);
    }
    case "todo": {
      const 开 = { ...态, 已记待办: true };
      await 存态(入站id, { ...开, 忙: 现在 }); // 先记「已写」再写：中途死了不会写第二遍
      let 成 = 0;
      const 败: string[] = [];
      for (const c of 态.待办卡) {
        const r = await 写卡({ ...c, customerId: 行.customerId! } as Proposal).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "出错" }));
        if (r.ok) 成++;
        else 败.push(r.error);
      }
      if (!成) return { 败: `待办没写成：${败[0] ?? ""}` };
      return { 态: 开, 提示: 败.length ? `写了 ${成} 条待办，另有 ${败.length} 条没写成：${败[0]}` : `已记下 ${成} 条待办` };
    }
    case "write":
      return 写入(入站id, 态, 行.customerId!, 点, 我, 依赖, 写卡);
    case "pick": {
      const 草 = 读草稿(行.draftJson);
      const cid = 草?.候选[点.i ?? -1];
      if (!cid) return { 败: "选择无效，请重新点" };
      return 写入(入站id, 态, cid, 点, 我, 依赖, 写卡, 草?.卡?.kind === "add_followup" ? String((草.卡 as { content?: string }).content ?? "") : "");
    }
    case "notthis": {
      const 候 = (await 昵称候选(态.条, new Set([我.name.replace(/\s+/g, "")]), 我.id, 依赖.搜昵称).catch(() => [] as string[])).filter((c) => c !== 行.customerId);
      const 原因 = "没认出是哪位客户，请选一位";
      const 旧 = JSON.parse(行.draftJson ?? "{}") as Record<string, unknown>;
      const 新态: 卡片态 = { ...态, 模式: "选人", 要点: 原因 };
      await prisma.inboundCommunicationIngest.update({ where: { id: 入站id }, data: { draftJson: JSON.stringify({ ...旧, 候选: 候, 原因, 卡片态: 新态 }) } });
      return { 态: 新态 };
    }
  }
  return { 败: "不支持的操作" };
}

async function 撤这条(入站id: string, 态: 卡片态, 行: 抢到["行"], 我: SessionUser, 依赖: 回调依赖): Promise<结果> {
  const 撤 = 依赖.撤销 ?? (async (_我, f) => {
    const { undoProposal } = await import("@/app/(app)/dashboard/apply");
    return undoProposal({ kind: "add_followup", customerId: f.customerId, id: f.id });
  });
  const r = await 撤(我, { customerId: 行.customerId!, id: 行.followUpId! });
  if (!r.ok) return { 败: r.error };
  await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, status: "confirmed" }, data: { status: "discarded" } });
  return { 态: { ...态, 终: "撤销" } };
}

async function 更新(入站id: string, 态: 卡片态, 行: 抢到["行"], 我: SessionUser, 计: Extract<计划, { 种: "update" }>, 点: 回调, 依赖: 回调依赖): Promise<结果> {
  const 去名 = new Set([...(态.去附 ?? []), ...计.去附件们.map((a) => a.名)]);
  let 新要点 = 态.要点;
  let 新内容 = 态.写入内容;
  if (计.要重出) {
    // 先出要点：AI 没跑成就什么都不改
    const 新文 = 拼文(态.条 ?? [], new Map(态.图字), { 不要文字: 态.去文字 || 计.去文字, 不要附件: 去名 });
    if (!新文.split("\n").some((l) => l.trim() && !l.startsWith("—— "))) return { 败: "去掉以后没有文字可以出要点；要全部去掉请点「撤销这条跟进」" };
    const 出 = await (依赖.出卡 ?? 默认出卡)({ 文: 新文, 我 }).catch(() => null);
    const 卡 = 出 && !出.写不了 ? 出.卡们.find((c) => c.kind === "add_followup") : undefined;
    const 要点 = String((卡 as { content?: string } | undefined)?.content ?? "").trim();
    if (!要点) return { 败: "AI 这次没跑成，什么都没改；稍后再点一次" };
    const 拒 = await (依赖.改内容 ?? 真改内容)(我, 行.followUpId!, 要点);
    if (拒) return { 败: 拒 };
    新要点 = 要点;
    新内容 = (await prisma.followUp.findUnique({ where: { id: 行.followUpId! }, select: { content: true } }))?.content ?? 要点;
  }
  const 删败: string[] = [];
  const 已删 = new Set<number>();
  for (const a of 计.去附件们) {
    const 撤 = await (依赖.撤附件 ?? (await import("./feishu-attach")).撤附件)(a.附件id, 我, 行.followUpId!).catch(() => "没删成");
    if (撤) 删败.push(`《${a.名}》${撤}`);
    else 已删.add(a.序号);
  }
  const 新: 卡片态 = {
    ...态,
    要点: 新要点,
    ...(新内容 !== undefined ? { 写入内容: 新内容 } : {}),
    去文字: 态.去文字 || 计.去文字,
    去附: [...去名].filter((n) => 态.附.some((a) => a.名 === n && 已删.has(a.序号)) || (态.去附 ?? []).includes(n)),
    附: 态.附.filter((a) => !已删.has(a.序号)),
  };
  新.勾 = 项们of(新).map((x) => x.键);
  void 点;
  void 入站id;
  return { 态: 新, 提示: 删败.length ? `已更新，但有附件没删成：${删败.join("；")}` : "已按勾选更新" };
}

async function 真改内容(我: SessionUser, 跟进id: string, 新内容: string): Promise<string | null> {
  const f = await prisma.followUp.findUnique({ where: { id: 跟进id } });
  if (!f || f.deletedAt) return 已变动话;
  const { saveFollowUp } = await import("@/app/(app)/customers/[id]/actions");
  const r = await saveFollowUp({
    id: f.id, customerId: f.customerId, type: f.type, method: f.method, initiator: f.initiator, title: f.title, content: 新内容, status: f.status,
    durationMinutes: f.duration != null ? f.duration / 60 : null, occurredAt: f.occurredAt.toISOString(), contactId: f.contactId, opportunityId: f.opportunityId, participants: f.participants,
  } as never);
  return r.ok ? null : String((r as { error?: string }).error ?? "没改成");
}

async function 写入(入站id: string, 态: 卡片态, 客户id: string, 点: 回调, 我: SessionUser, 依赖: 回调依赖, 写卡: (c: Proposal) => Promise<ApplyResult>, 要点: string = 态.要点): Promise<结果> {
  const r = await 挑客户写入({ id: 我.id }, 入站id, 客户id, 写卡);
  if (!r.ok) return { 败: r.error };
  const 后 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id } });
  const 跟进id = 后?.followUpId;
  if (!跟进id) return { 败: "写入没有成功" };
  const f = await prisma.followUp.findUnique({ where: { id: 跟进id }, select: { content: true } });
  const 键们 = 项们of(态).map((x) => x.键);
  const 勾 = 点.表单 ? 读表单勾选(点.表单, 键们) : new Set(态.勾);
  const 基: 卡片态 = {
    ...态,
    模式: "已写入",
    客户名: await 回执客户名(客户id).catch(() => "该客户"),
    要点: 要点 || f?.content || 态.要点,
    写入内容: f?.content ?? "",
    待办卡: 态.待办卡.map((c) => ({ ...c, customerId: 客户id }) as Proposal),
  };
  // 写进去了：挂勾着的附件（单个失败跳过并写明，不影响跟进）
  const 新 = await 挂附件并转已写入(入站id, 我, 基, 跟进id, 点.act === "pick" ? null : 勾, 依赖).catch((e: unknown) => {
    console.warn(`[feishu-card-action] 挂附件出错 ${e instanceof Error ? e.message : ""}`);
    return { ...基, 附: [] };
  });
  return { 态: 新 };
}

