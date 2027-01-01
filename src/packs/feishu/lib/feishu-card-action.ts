import { 读沟通原文 } from "@/lib/pack-read";
import { 选定后 } from "@/packs/feishu/lib/feishu-two-customers"; import { createHash } from "node:crypto";
import { 按昵称定客户 } from "@/packs/feishu/lib/feishu-who";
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
import { 包库 } from "@/lib/pack-db";
import { 代某人跑, type SessionUser } from "@/lib/auth";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";
import { recordAudit } from "@/lib/audit";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 飞书直写开着 } from "@/packs/feishu/lib/feishu-events";
import { 默认写卡, 默认出卡, 读草稿 } from "@/packs/feishu/lib/feishu-direct"; import { 项目回执, 停下回执, type 项目写 } from "@/packs/feishu/lib/feishu-todo-receipt"; import { 按日期近到远, 归改期, 改期标记 } from "@/lib/agent/plan-order"; import type { 写入凭据 } from "@/packs/feishu/lib/feishu-who";
import { 回执客户名 } from "@/packs/feishu/lib/feishu-receipt-names";
import { 候选按钮文们 } from "@/lib/enterprise/customer-candidate-label";
import { 标上次选的, 读上次选的, 读否认们, 标建档, 读建档候选, 建档理由话 } from "@/packs/feishu/lib/feishu-pick-hints";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox"; import { 写后补画像 } from "@/packs/feishu/lib/feishu-card-autofill"; import { 要问联系人, 卡上记进程 } from "@/packs/feishu/lib/feishu-contact-pick";
import { 重算未计入话 } from "@/packs/feishu/lib/feishu-short-raw";
import { 再总结一次, 总结落态 } from "@/packs/feishu/lib/feishu-resummary"; import { 日子已过, 日子过了话, 过期钮, 能记数 } from "@/packs/feishu/lib/feishu-todo-past";
import { 认补拟, 限时 } from "@/packs/feishu/lib/feishu-late-plan"; import { 记原有, 读原有, 去原有, 改不了了 } from "@/packs/feishu/lib/feishu-late-resched"; import { 改成时刻 } from "@/packs/feishu/lib/feishu-late-resched-words"; import { 读改前, 记改日 } from "@/packs/feishu/lib/feishu-late-resched-undo"; import { 真能删附件, 真能改内容 } from "@/packs/feishu/lib/feishu-card-perm"; import { 清别家补拟 } from "@/packs/feishu/lib/feishu-late-plan-state";
import type { 总结依赖 } from "@/packs/feishu/lib/feishu-summary";
import { 认发送人, 取UnionId, 读行成员id, 读行甲号, 按成员id读, 卡片认人总限毫秒, type 认人依赖 } from "@/packs/feishu/lib/feishu-identity";
import { 读机器人配置 } from "@/packs/feishu/lib/feishu-bot";
import {
  抢忙详, 存态, 存态持锁, 还持锁, 去忙, 读卡片态, 项们of, 画卡, 更新卡, 挂附件或记失败, 昵称候选, 展开勾, 列出附件们, 剩待办卡, 搜索页链接, AI总限毫秒,
  type 卡片态, type 发卡依赖, type 抢到,
} from "@/packs/feishu/lib/feishu-card-flow";
import { 读表单勾选, 键of, type 卡片 } from "@/packs/feishu/lib/feishu-card";
import { 判项目, 认点的项目, 项目对得上, 点的是现卡, 查项目在推, 不在推话, 卡已更新话, 暂时没取到话, type 项目判 } from "@/packs/feishu/lib/feishu-project-pick"; import { 重核点的项目, 选人时重核售后, 套写卡, 售后旧卡话 } from "@/packs/feishu/lib/feishu-after-sale";
import { 沟通要选项目话 } from "@/lib/project/follow-needs-project";
import { 看不到客户话 } from "@/lib/project/follow-needs-project-text";
import { 拼文 } from "@/lib/enterprise/wechat-zip";
import { 读未变跟进, 撤这条 } from "@/packs/feishu/lib/feishu-undo-core";
import { 卡片刚记的能撤, 飞书撤销过时话 } from "@/lib/enterprise/follow-perm";
const prisma = 包库("飞书");
export type 回调响应 = { toast: { type: "info" | "success" | "error" | "warning"; content: string } };
const 吐 = (type: 回调响应["toast"]["type"], content: string): 回调响应 => ({ toast: { type, content } });
export const 已变动话 = "已变动，请到系统里改";

export type 回调依赖 = 发卡依赖 & {
  写卡?: (我: SessionUser, 卡: Proposal, 凭据?: 写入凭据, 选项?: { 同批已占客户?: string[]; 来源项目?: string; 同批多张?: boolean; 同批项目?: string }) => Promise<ApplyResult>;
  撤销?: (我: SessionUser, 跟进: { customerId: string; id: string }) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** 重新出要点后改跟进正文：null = 改好了，否则原因。版本 = 写前读到的 updatedAt（版本闸门，期间被改过就一行不写） */
  改内容?: (我: SessionUser, 跟进id: string, 新内容: string, 版本?: string) => Promise<string | null>;
  /** 客户 = 库里这条跟进所属的客户（重出要点时告诉 AI 是谁，不让它再猜） */
  出卡?: (问: { 文: string; 我: SessionUser; 客户?: { id: string; 名: string }; 围?: boolean; 转发?: boolean }) => Promise<{ 卡们: Proposal[]; 写不了?: string }>;
  /** 测试注入：AI 重出要点的总限（毫秒），默认 AI总限毫秒 */
  AI总限?: number;
  /** 测试注入：「再总结一次」的模型（不连真 AI） */
  总结?: 总结依赖;
  搜昵称?: (名: string, 我: string) => Promise<string[]>;
  /** 删附件前核一遍权限 / 时限（只读不动）：null = 能删 */
  能删附件?: (附件id: string, 跟进id: string) => Promise<string | null>;
  /** 测试注入：配了乙时 union_id → 甲 open_id 的查询与时钟（不连真飞书） */
  认人?: 认人依赖;
  /** 改内容前核权限 / 时限（只读不动）：null = 能改 */
  能改内容?: (我: SessionUser, 跟进: { id: string; customerId: string; ownerId: string; createdAt: Date; type: string; title: string }, 现在: Date) => Promise<string | null>;
};

type 回调 = { 事件id: string; openId: string; 消息号: string; act: string; i: number | null; /** 写入钮带的清单版本 / 项目标识（只用来比对，不用来写） */ v: number | null; /** 写前确认卡的选版（写入 / 不是这位钮带）；老卡没有 = null，不比 */ sv: number | null; p: string | null; 表单: Record<string, unknown> | null };
const 对象 = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const 文 = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const 动作们 = ["update", "undo", "todo", "move", "write", "pick", "notthis", "resum", "contact", "process"] as const;
const 动作对模式: Record<string, 卡片态["模式"][]> = { update: ["已写入"], undo: ["已写入"], todo: ["已写入"], move: ["已写入"], write: ["写前确认"], notthis: ["写前确认"], pick: ["选人"], resum: ["已写入", "选人", "写前确认"], contact: ["写前确认"], process: ["写前确认"] };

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
  const 版 = typeof 值.v === "number" && Number.isFinite(值.v) ? 值.v : null;
  const 选版标 = typeof 值.sv === "number" && Number.isFinite(值.sv) ? 值.sv : null;
  const 项标 = 文(值.p) || null;
  const 事件id = 文(头.event_id) || `h-${createHash("sha1").update(JSON.stringify(事件)).digest("hex")}`;
  const openId = 文(op.open_id);
  const 消息号 = 文(ctx.open_message_id);
  if (!事件id || !openId || !消息号) return null;
  return { 事件id, openId, 消息号, act: 文(值.act), i: 号, v: 版, sv: 选版标, p: 项标, 表单: 对象(ac.form_value) ? ac.form_value : null };
}

async function 找卡(消息号: string) {
  const 候 = await prisma.inboundCommunicationIngest.findMany({ where: { channel: "feishu", draftJson: { contains: `"消息号":${JSON.stringify(消息号)}` } }, take: 5 });
  return 候.find((r) => 读卡片态(r.draftJson)?.消息号 === 消息号) ?? null;
}

const 加提示 = (卡: 卡片, 话原: string, 客户id?: string | null): 卡片 => {
  const 话 = 话原.length > 200 ? `${话原.slice(0, 200)}…` : 话原;
  const body = (卡.body ?? {}) as { elements?: unknown[] };
  return { ...卡, body: { ...body, elements: [{ tag: "div", text: { tag: "plain_text", text_size: "notation", content: 话 } }, ...过期钮(话原, 客户id), ...(body.elements ?? [])] } };
};

type 核结果 = { 变动: string } | { 拒: string } | { 计划: 计划 } | { 无变化: true };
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
  // 点的人 = 发送人（乙 open_id 比对，上一行）；再认成员：配了乙且行上记了成员id → 直接按成员id查库（在职、绑定还在，不等飞书）；
  // 行上没记的才走 认发送人（用行上存的、验过签的事件里的 union_id 查甲 open_id，同步段总限 2 秒，超时当「暂时没能确认」）
  const 行成员 = 读机器人配置().状态 !== "没配" ? 读行成员id(行.draftJson) : null;
  let 我: SessionUser | null;
  if (行成员) {
    我 = await 按成员id读(行成员, 读行甲号(行.draftJson));
  } else {
    const 认 = await 认发送人({ openId: 点.openId, unionId: 取UnionId(行.rawContent) ?? 取UnionId(事件) }, { ...依赖.认人, 总限毫秒: 依赖.认人?.总限毫秒 ?? 卡片认人总限毫秒 });
    if (!认.ok && 认.原因 === "暂时查不到") return { 响应: 吐("error", "暂时没能确认你的身份（通讯录查询没成功），请稍后再点") };
    我 = 认.ok ? 认.我 : null;
  }
  if (!我) return { 响应: 吐("error", "你的账号已停用或没有绑定，不能操作") };
  const 草 = 读草稿(行.draftJson);
  const 态0 = 读卡片态(行.draftJson);
  const 补刷 = async () => { if (态0 && !态0.忙) await 更新卡(态0, 画卡(态0, await 以谁的身份(我!.id, () => 候选名们(行.id, 态0, 我!)), 搜索页链接()), 依赖); };
  if (!态0 || !动作对模式[点.act]?.includes(态0.模式)) return { 响应: 吐("warning", "这张卡已变动，请看最新的卡片"), 后台: 补刷() };
  if (点.act === "pick" && (点.i === null || 点.i < 0 || 点.i >= Math.min(5, 草?.候选.length ?? 0))) return { 响应: 吐("error", "选择无效，请重新点") };

  // 点了「不是这位」后候选会少一位、序号往前挪：旧的选客户卡不认（序号对着新候选会写给别的客户）
  if (点.act === "pick" && 点.v !== (态0.选版 ?? null)) return { 响应: 吐("warning", "这张卡已变动，请看最新的卡片"), 后台: 补刷() };
  const 抢结果 = await 抢忙详(行.id, 现在, 点.事件id);
  if (!抢结果.ok) {
    const 抢 = 抢结果;
    const 话: Record<string, [回调响应["toast"]["type"], string]> = {
      没有这张卡: ["error", "这张卡找不到了，请到系统里操作"],
      已处理过: ["info", "这张卡已经处理过了"],
      重复事件: ["info", "这次点击已经处理过了"],
      在忙: ["warning", "上一步还在处理，请稍等几秒再点"],
      被抢先: ["warning", "这张卡刚点过一次，请看最新的卡片"],
    };
    const [t, c] = 话[抢.原因];
    return { 响应: 吐(t, c), ...(抢.原因 === "已处理过" ? { 后台: 补刷() } : {}) };
  }
  const 抢 = 抢结果.抢;
  // 抢到锁后用重读的态再核一次「动作对模式」「候选序号」「点.v === 选版」：上面那次核的是抢锁前的草稿，
  // 期间若飞书里回了客户名（换卡 / 换候选）或页面改了，旧按钮的序号会对着新候选写给别的客户。对不上 = 放锁、什么都不动
  const 重读草 = 读草稿(抢.行.draftJson);
  const 对得上 = 动作对模式[点.act]?.includes(抢.态.模式) && (点.act !== "pick" || (点.i !== null && 点.i >= 0 && 点.i < Math.min(5, 重读草?.候选.length ?? 0) && 点.v === (抢.态.选版 ?? null))) &&
    // 写前确认卡的「写入」「不是这位」带选版 sv：回名改人后旧卡的钮对不上就作废（老卡不带 sv 的照旧能点）
    (!["write", "notthis", "contact", "process"].includes(点.act) || 点.sv === null || 点.sv === (抢.态.选版 ?? null));
  if (!对得上) {
    await 存态持锁(行.id, 去忙(抢.态), 抢.态.忙主).catch(() => false);
    const 新态 = 去忙(抢.态);
    return { 响应: 吐("warning", "这张卡已变动，请看最新的卡片"), 后台: 更新卡(新态, 画卡(新态, await 以谁的身份(我.id, () => 候选名们(行.id, 新态, 我!)), 搜索页链接()), 依赖).then(() => {}) };
  }
  return 代某人跑(我, () =>
    以谁的身份(我.id, async () => {
      let 核: 核结果;
      try {
        核 = await 核变动(点, 抢, 我, 现在, 依赖);
      } catch (e) {
        console.warn(`[feishu-card-action] 核对出错 id=${行.id} ${e instanceof Error ? e.message : ""}`);
        核 = { 拒: "没能核对这条记录，请稍后再点" };
      }
      if ("无变化" in 核) {
        await 存态持锁(行.id, 去忙(抢.态), 抢.态.忙主);
        return { 响应: 吐("info", "没有改动") };
      }
      if ("拒" in 核) {
        // 这次点不成，但记录没变：放忙锁、卡片留着按钮、加一行原因（不落终态）
        const 原 = 去忙(抢.态);
        await 存态持锁(行.id, 原, 抢.态.忙主);
        const 卡 = 加提示(画卡(原, await 候选名们(行.id, 原, 我!), 搜索页链接()), `这次没有成功：${核.拒}`);
        return { 响应: 吐("warning", 核.拒), 后台: 更新卡(原, 卡, 依赖).then(() => {}) };
      }
      if ("变动" in 核) {
        // 什么都不动：卡片改成「已变动」（没有按钮），库里记终态
        const 终态: 卡片态 = { ...去忙(抢.态), 终: "已变动" };
        await 存态(行.id, 终态);
        return { 响应: 吐("error", 核.变动), 后台: 更新卡(终态, 画卡(终态), 依赖).then(() => {}) };
      }
      const 后台 = 跑后台(行.id, 点, 抢, 我, 核.计划, 现在, 依赖, 行.customerId);
      return { 响应: 吐("info", "收到，正在处理…"), 后台 };
    }),
  );
}

const 页面在写话 = "页面上正在处理这条消息，请几秒后再点";

async function 核变动(点: 回调, 抢: 抢到, 我: SessionUser, 现在: number, 依赖: 回调依赖): Promise<核结果> {
  const { 态, 行 } = 抢;
  const 变 = (话 = 已变动话) => ({ 变动: 话 });
  const 拒 = (话: string) => ({ 拒: 话 });
  // 页面上正在写（processing）不是「变了」：别落终态，让页面收尾能照常挂附件，过一会儿再点
  if (点.act === "todo" || 点.act === "move") {
    if (点.i !== null && 剩待办卡(态).length > 0 && !剩待办卡(态).some((x) => x.序 === 点.i)) return 拒("这条待办已经记过了");
    return 剩待办卡(态).length > 0 && 行.customerId ? { 计划: { 种: "其他" } } : 变();
  }
  // 处理中（上一次写成了收尾出错 / 没写成又没能核对 / 另一次还在写）：写入 / 选客户的再点放行，交给写入那段（挑客户写入）判：
  // 没满 2 分钟说正在写；有编号认已写成；满了没编号放回待写。不在这里挡，否则没记上编号的处理中行在卡上永远点不动
  const 能再点 = 行.status === "draft" || 行.status === "processing";
  if (点.act === "write" || 点.act === "contact" || 点.act === "process") return 能再点 && 行.customerId ? { 计划: { 种: "其他" } } : 行.status === "processing" ? 拒(页面在写话) : 变();
  if (点.act === "notthis") return 行.status === "draft" ? { 计划: { 种: "其他" } } : 行.status === "processing" ? 拒(页面在写话) : 变();
  if (点.act === "pick") return 能再点 ? { 计划: { 种: "其他" } } : 变();
  if (点.act === "resum") return (行.status === "confirmed" && 行.followUpId) || 行.status === "draft" ? { 计划: { 种: "其他" } } : 行.status === "processing" ? 拒(页面在写话) : 变();
  // update / undo：跟进还在、没被撤销、内容没被人改过
  if (行.status === "processing") return 拒(页面在写话);
  const f = await 读未变跟进(态, 行);
  if (!f) return 变();
  // 超过可撤的时限只是这次撤不了，记录没变：不落终态
  const 要撤 = (): 核结果 => (卡片刚记的能撤(我, f, new Date(现在)) ? { 计划: { 种: "undo" } } : 拒(飞书撤销过时话));
  if (点.act === "undo") return 要撤();
  if (!点.表单) return 拒("没读到勾选，请重试");
  const 键们 = 项们of(态).map((x) => x.键);
  const 勾 = 读表单勾选(点.表单, 键们);
  if (键们.length && 勾.size === 0) return 要撤();
  const 勾实 = 展开勾(态, 勾);
  const 列内 = new Set(列出附件们(态).map((a) => 键of(a.类, a.序号)));
  const 去附件们 = 态.附.filter((a) => a.附件id && 列内.has(键of(a.类, a.序号)) && !勾实.has(键of(a.类, a.序号))).map((a) => ({ 序号: a.序号, 类: a.类, 名: a.名, 附件id: a.附件id! }));
  const 去文字 = 键们.includes("text") && !勾.has("text");
  if (!去附件们.length && !去文字) return { 无变化: true };
  const 要重出 = 去文字 || !!态.条 && 去附件们.some((a) => a.类 === "图片" && !!态.附.find((x) => x.序号 === a.序号)?.识出);
  // 先全部核过再动：删附件的权限 / 时限、改内容的权限 / 时限
  for (const a of 去附件们) {
    const 挡 = await (依赖.能删附件 ?? 真能删附件)(a.附件id, f.id);
    if (挡) return 拒(挡);
  }
  if (要重出) {
    const 挡 = await (依赖.能改内容 ?? 真能改内容)(我, f, new Date(现在));
    if (挡) return 拒(挡);
    if (!态.条) return 拒("这条没有保存聊天原文，没法重出要点，请到系统里改");
  }
  return { 计划: { 种: "update", 去附件们, 去文字, 要重出 } };
}

/* ───────────────────────── 后台段：动手、存态、更新卡片 ───────────────────────── */

type 结果 = { 态: 卡片态; 提示?: string } | { 败: string } | { 变: string } | { 丢锁: true };

function 跑后台(入站id: string, 点: 回调, 抢: 抢到, 我: SessionUser, 计: 计划, 现在: number, 依赖: 回调依赖, 客id?: string | null): Promise<void> {
  return (async () => {
    const 忙主 = 抢.态.忙主;
    let r: 结果;
    try {
      r = await 动手(点, 入站id, 抢, 我, 计, 现在, 依赖);
    } catch (e) {
      console.warn(`[feishu-card-action] 处理出错 id=${入站id} act=${点.act} ${e instanceof Error ? e.message : ""}`);
      r = { 败: "处理中出了点问题，请稍后再点一次" };
    }
    // 丢了忙锁（锁过期被别的点击接走）：这一次什么都不存、不改卡
    if ("丢锁" in r) return;
    // 库里先落态（放忙）再画卡；失败 = 回到点之前的样子（去掉忙）加一行原因，仍可点。存态一律「忙还是我那次」才写
    if ("败" in r) {
      const 原 = 去忙(抢.态);
      if (!(await 存态持锁(入站id, 原, 忙主).catch(() => false))) return;
      await 更新卡(原, 加提示(画卡(原, await 候选名们(入站id, 原, 我), 搜索页链接()), `没有成功：${r.败}`, 客id), 依赖);
      await 记(我, 点, 入站id, `飞书卡片点「${动作名[点.act]}」没有成功：${r.败}`);
      return;
    }
    if ("变" in r) {
      const 终: 卡片态 = { ...去忙(抢.态), 终: "已变动" };
      if (!(await 存态持锁(入站id, 终, 忙主).catch(() => false))) return;
      await 更新卡(终, 画卡(终), 依赖);
      await 记(我, 点, 入站id, `飞书卡片点「${动作名[点.act]}」没有成功：${r.变}`);
      return;
    }
    const 新 = 去忙(r.态);
    if (!(await 存态持锁(入站id, 新, 忙主).catch(() => false))) return;
    const 看 = await 认补拟(入站id, 点.act, 新, 我, 依赖, 依赖.现在 ?? Date.now);
    const 卡 = 画卡(点.act === "todo" || 点.act === "move" ? { ...看.态, 已记话: undefined } : 看.态, await 候选名们(入站id, 看.态, 我), 搜索页链接()); // 记待办那句这次由提示写在最上面，之后重画才由卡自己带
    await 更新卡(看.态, r.提示 ? 加提示(卡, r.提示, 客id) : 卡, 依赖);
    await 记(我, 点, 入站id, `飞书卡片点「${动作名[点.act]}」${r.提示 ? `：${r.提示}` : "：已处理"}`);
    await 看.再拟?.(); await 写后补画像(入站id, 点.act, 新, 我, 依赖); // 跟进已写、卡已回，再补待办（T-1255）、补画像（T-0814）
  })();
}

const 动作名: Record<string, string> = { update: "按勾选更新", undo: "撤销这条跟进", todo: "记下这条待办", move: "改成这个日子", write: "写入", pick: "选客户", notthis: "不是这位", resum: "再总结一次", contact: "选联系人", process: "记为项目进程" };
async function 记(我: SessionUser, 点: 回调, 入站id: string, 话: string): Promise<void> {
  await recordAudit({ user: 我, action: "update", entity: "InboundCommunicationIngest", entityId: 入站id, summary: 话, detail: { 来源: "飞书卡片", act: 点.act, 事件: 点.事件id } }).catch(() => null);
}

/** 选人卡的按钮名：从库里的候选现取（候选 id 来自草稿，不来自回调） */
async function 候选名们(入站id: string, 态: 卡片态, 我: SessionUser): Promise<string[]> {
  if (态.模式 !== "选人") return [];
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } });
  const 候选 = (读草稿(行?.draftJson ?? null)?.候选 ?? []).slice(0, 5);
  return 候选按钮文们(候选, 我).then((文们) => 标建档(标上次选的(文们, 候选, 读上次选的(行?.draftJson ?? null)), 候选, 读建档候选(行?.draftJson ?? null))).catch(() => []);
}

async function 动手(点: 回调, 入站id: string, 抢: 抢到, 我: SessionUser, 计: 计划, 现在: number, 依赖: 回调依赖): Promise<结果> {
  const { 态, 行 } = 抢;
  const 写卡 = (c: Proposal) => (依赖.写卡 ?? 默认写卡)(我, c, { 种: "人点" });
  switch (点.act) {
    case "undo":
      return 撤这条(入站id, 态, 行, 我, 依赖.撤销);
    case "update": {
      if (计.种 === "undo") return 撤这条(入站id, 态, 行, 我, 依赖.撤销);
      if (计.种 !== "update") return { 败: 已变动话 };
      return 更新(入站id, 态, 行, 我, 计, 依赖);
    }
    case "resum": {
      const 总 = await 再总结一次(我, 入站id, { 不改卡: true, ...(依赖.总结 ? { 总结: 依赖.总结 } : {}), ...(依赖.改内容 ? { 改内容: (id, 文, 版本) => 依赖.改内容!(我, id, 文, 版本) } : {}) });
      return 总.ok ? { 态: 总结落态(态, 总.总结), 提示: 总.message } : { 败: 总.error };
    }
    case "move": case "todo": {
      // 逐条记已写的卡：先记「这条已写」再写，中途死了不会写第二遍；某条没写成就把它的记号拿掉，下次只补没写的
      let 已写 = [...(态.已写待办 ?? [])]; if (!已写.length) 态.待办卡 = 归改期(态.待办卡); // 同一件下一步只让一张改日子；写过的不重分（T-1418）
      let 退回 = 0;
      const 项目写话: 项目写[] = []; let 停 = "", 略过 = false; // 有计划卡退回再看：同批其余计划卡这次都不写（T-1418）
      const 点名们: string[] = []; // 退回写客户计划、认不准是不是改期的（T-1364）
      let 首项目: string | undefined; // 同批后面没指明项目的沿用它，不另挑一个项目顶掉那边的下一步
      const 同批已占客户: string[] = []; // 这一批里已写进项目下一步的客户：同客户后面的 add_plan 退回写客户计划，不覆盖（T-0563）
      // 补写（上次部分失败后再点）：已写的卡里有 add_plan，不知道它是写了项目还是客户计划，保守当作已占，这次的 add_plan 退回写客户计划
      if (态.待办卡.some((c, 序) => c.kind === "add_plan" && 已写.includes(String(序)))) 同批已占客户.push(行.customerId!);
      // T-1360：待办出自哪条沟通，那条记在哪个项目上就带哪个（项目下一步的落点照旧按卡上的 projectId）
      const 来源 = 行.followUpId ? await 读沟通原文("飞书").followUp.findUnique({ where: { id: 行.followUpId }, select: { afterSale: true, projectNode: { select: { projectId: true } } } }) : null, 来源项目 = 来源?.projectNode?.projectId;
      let 成 = 0;
      const 败: string[] = [];
      const 同批多张 = 能记数(态.待办卡) > 1;
      for (const { 序, 卡 } of 按日期近到远(剩待办卡(态), (x) => x.卡)) {
        // 带钮点的只写那一张；「记下这条待办」不碰对上原来一条的（它们等人自己选）
        const 原有 = 读原有(卡);
        if (点.i === null ? 原有 : 序 !== 点.i) continue;
        if (点.act === "move" && (!原有 || 原有.变了 || 卡.kind !== "add_plan")) return { 败: "原来那条已经变了，要记请点「另记一条」" };
        if (停 && 卡.kind === "add_plan") { 略过 = true; continue; } 已写.push(String(序));
        if (!(await 存态持锁(入站id, { ...态, 已写待办: 已写, 忙: 现在 }, 抢.态.忙主))) return { 丢锁: true };
        // 飞书卡上没有补「方式」的地方：聊天没说用什么方式就按「其他方式」记，不然点了存不进去（T-1249）
        const 补方式 = 卡.kind === "add_plan" && !卡.method ? { method: "其他方式" } : {};
        const 净 = 去原有(卡), 写的 = 点.act === "move" ? ({ ...净, 改下一步: { ...原有!.标, 只换日子: true }, projectId: 原有!.标.项目, plannedAt: 改成时刻((卡 as { plannedAt: string }).plannedAt, 原有!.标.时) } as Proposal) : 净;
        const 改前 = 点.act === "move" ? await 读改前(原有!.标.项目) : null; const r = 日子已过((写的 as { plannedAt?: unknown }).plannedAt, 现在) ? { ok: false as const, error: 日子过了话 } : await (依赖.写卡 ?? 默认写卡)(我, { ...写的, ...补方式, customerId: 行.customerId! } as Proposal, { 种: "人点" }, { 同批已占客户: [...同批已占客户], ...(来源项目 ? { 来源项目 } : {}), ...(同批多张 ? { 同批多张 } : {}), ...(首项目 ? { 同批项目: 首项目 } : {}), ...(来源?.afterSale && 来源项目 ? { 回访项目: 来源项目 } : {}) }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "出错" }));
        if (r.ok) {
          成++; const 改了 = 改前 ? await 记改日(原有!.标.项目, 改前) : null; if (改了) 态.改日 = [...(态.改日 ?? []), 改了];
          if (卡.kind === "add_plan" && r.项目) { 同批已占客户.push(行.customerId!); 首项目 ??= r.项目; if (r.项目话) 项目写话.push({ 项目: r.项目, 件: 卡.subject, 话: r.项目话 }); }
          if (r.退回) 退回++;
          if (r.点名) 点名们.push(r.点名);
        } else if (点.act === "move" && ("改下一步" in r || await 改不了了(我.id, 行.customerId!, 原有!.标))) {
          // 原来那条被改过 / 办完 / 删了，或这位改不了了（转走、进公海）：不写，收掉改日子的钮，卡上留原因和「另记一条」
          const 因 = "改下一步" in r ? "原来那条已经变了" : r.error, 话 = `${因}，这条还没记；要记请点「另记一条」`;
          态.待办卡[序] = { ...卡, 原有: { ...原有!, 变了: true, 因 } } as unknown as Proposal;
          return { 态: { ...态, 已写待办: 已写.filter((x) => x !== String(序)), 已记话: 话 }, 提示: 话 };
        } else {
          败.push(r.error); if ("改下一步" in r) { 停 = r.error; 态.待办卡[序] = { ...态.待办卡[序], ...改期标记(r.改下一步) } as Proposal; } // 换上现在的标记，再点才记得进去（T-1418）
          已写 = 已写.filter((x) => x !== String(序));
        }
      }
      if (!成) return { 败: `待办没写成：${停 ? 停下回执(停, 略过, 0, 败) : 败[0] ?? ""}` };
      const 开: 卡片态 = { ...态, 已写待办: 已写, ...(态.待办卡.every((_, k) => 已写.includes(String(k))) ? { 已记待办: true } : {}) };
      const 回执 = 停 ? 停下回执(停, 略过, 成, 败) : 败.length ? `写了 ${成} 条待办，另有 ${败.length} 条没写成${败.includes(日子过了话) ? "" : "（可再点一次补上）"}：${败[0]}` : `已记下 ${成} 条待办${项目回执(项目写话, 同批多张)}${退回 ? `；其中 ${退回} 条不比项目下一步更近，记成了客户跟进计划（没覆盖）` : ""}${点名们.length ? `；${点名们[0]}` : ""}`; return { 态: { ...开, 已记话: 回执.slice(0, 200) }, 提示: 回执 };
    }
    case "write": {
      // 同 pick：处理中的先核对上一次。这一下没核项目，恰好被放回待写也不许写（免得写到别的项目），让人再点
      if (行.status === "processing") return 写入(入站id, 态, 行.customerId!, 点, 我, 依赖, async () => ({ ok: false, error: "这条消息刚才没有写成，请再点一次写入" }), 态.要点, 点的是现卡(态.项目, 点) ? 点.p ?? undefined : undefined, 现在); // 带上点的项目：上次记到别的项目时要说明
      // 卡上有项目（几个 = 清单，一个 = 它的 id）：点的这下必须带现在这张卡的版本和项目标识，对不上（旧卡 / 老卡不带版本 / 清单已换过）不写，换成现在的卡；
      // 写哪个项目只取库里卡片态里存的，回调里的标识只拿来比对。项目仍属于这位客户且我仍能记，在写入链（saveFollowUp）里再核
      let 项目id: string | undefined;
      if (态.项目?.种 === "多个") {
        if (态.项目.选.客户id === 行.customerId && !点的是现卡(态.项目, 点)) return 换新项目卡(态, 行.customerId, 我, 现在, 卡已更新话, undefined, true);
        const 认 = 认点的项目(态.项目.选, 点.i, 行.customerId, 现在);
        if ("错" in 认) {
          // 过了有效期：当场按现在的项目重出一份新清单，不写、不只说「已过期」
          if (认.过期) return 换新项目卡(态, 行.customerId, 我, 现在, 认.错);
          return { 败: 认.错 };
        }
        // 点的项目已结束（含交付结清）/ 进公海 / 不在了或不属于这位客户：按项目状态判（不比文案），不写，原卡换成现在在推的清单，这一次点击不写
        const 挡 = await 重核点的项目(态.项目, 我, 行.customerId!, 认.项目id, 现在);
        if (挡) return "败" in 挡 ? 挡 : 换新项目卡(态, 行.customerId, 我, 现在, 挡.话, 挡.换, true);
        项目id = 认.项目id;
      } else if (态.项目?.种 === "单个" && 态.项目.项目id) {
        if (!点的是现卡(态.项目, 点)) return 换新项目卡(态, 行.customerId, 我, 现在, 卡已更新话, undefined, true);
        // 「只有一个项目」也点时重核：现在还是同一个才写；对不上（项目有增减 / 换了）换成新卡让人再点，不写，免得卡上写甲写进乙
        const 现判 = await 判项目(我, 行.customerId!, 现在).catch(() => null);
        if (!现判) return { 败: 暂时没取到话 };
        const 对 = 项目对得上(态.项目, 现判);
        if ("换" in 对) {
          const 在 = await 查项目在推(态.项目.项目id, 行.customerId!);
          return 换新项目卡(态, 行.customerId, 我, 现在, 在 === "结束" || 在 === "公海" || 在 === "不在" ? 不在推话(在) : "这位客户的项目有变化，请看清项目再点一次", 对.换, true);
        }
        项目id = 对.项目id;
      } else if (态.项目?.种 === "不能") {
        // 卡上写的是「先建项目」：点之前客户建了项目，不悄悄写进去，先换成「将记到项目：某某」（或几个项目的清单），人看清了再点一次才写；还是没有项目就照旧走写入链（它自己拦）
        const 现判 = await 判项目(我, 行.customerId!, 现在).catch(() => null);
        if (现判 && 现判.种 !== "不能") return { 态: { ...态, 项目: 现判 }, 提示: 现判.种 === "多个" && 现判.选.售后 ? 售后旧卡话 : 现判.种 === "单个" ? `这位客户现在有项目了，将记到项目：${现判.项目名}，请再点一次写入` : "这位客户现在有几个项目，请点一个项目再写" };
      } else if (点.v !== null || 点.p !== null || 点.i !== null) {
        return 换新项目卡(态, 行.customerId, 我, 现在, 卡已更新话, undefined, true);
      }
      return 写入(入站id, 态, 行.customerId!, 点, 我, 依赖, 写卡, 态.要点, 项目id, 现在);
    }
    case "process": return 卡上记进程(我, 入站id, 态, 行.customerId, 点.i);
    case "contact": {
      const 人 = 态.联系人?.客户id === 行.customerId ? 态.联系人 : undefined;
      const 选 = 人?.项们[点.i ?? -1];
      if (!选) return { 败: "选择无效，请重新点" };
      const 挡 = 行.status === "processing" ? null : await 选人时重核售后(态.项目, 我, 行.customerId!, 人!.项目id, 现在);
      if (挡) return "败" in 挡 ? 挡 : 换新项目卡({ ...态, 联系人: undefined }, 行.customerId, 我, 现在, 挡.话, 挡.换, true);
      return 写入(入站id, 态, 行.customerId!, 点, 我, 依赖, 写卡, 态.要点, 人!.项目id, 现在, 选.id);
    }
    case "pick": {
      const 草 = 读草稿(行.draftJson);
      const cid = 草?.候选[点.i ?? -1];
      if (!cid) return { 败: "选择无效，请重新点" };
      const 要点 = 草?.卡?.kind === "add_followup" ? String((草.卡 as { content?: string }).content ?? "") : "";
      // 客户定下来了：几个在推项目 → 先不写，卡改成「写前确认」并出项目按钮（按钮点了才写）；一个 / 没有 → 照旧写（没有的话被拒、卡留着，项目建好可再点）
      const 判 = await 判项目(我, cid, 现在).catch(() => null);
      // 处理中的行先核对上一次写成没有（挑客户写入判：有编号认已写成、满 2 分钟放回待写），不先谈选项目——转选项目只改得动待写的行，会一直回「正在处理」
      if (判?.种 === "多个" && 行.status !== "processing") return 转选项目(入站id, 态, cid, 判, 要点, 行.draftJson);
      return 写入(入站id, 态, cid, 点, 我, 依赖, 写卡, 要点, undefined, 现在);
    }
    case "notthis": {
      // 转选项目时留住了原来的候选：点错这位后并回来，不只剩昵称搜出来的那几位
      // 和进来时同一套候选（不删外文名里的空格）；刚否掉的这位下面会排除
      const 昵称们 = 依赖.搜昵称
        ? await 昵称候选(态.条, new Set([我.name.replace(/\s+/g, "")]), 我.id, 依赖.搜昵称).catch(() => [] as string[])
        : await 按昵称定客户({ 条: 态.条, 我: { id: 我.id, name: 我.name }, 发送人号: 行.senderExternalId ?? "" })
            .then((r) => (r.种 === "候选" ? r.候选 : r.种 === "唯一" ? [r.客户id, ...(r.其他候选 ?? [])] : []))
            .catch(() => [] as string[]);
      const 原候选 = 读草稿(行.draftJson)?.候选 ?? [];
      const 旧 = JSON.parse(行.draftJson ?? "{}") as Record<string, unknown>;
      // 选甲 → 不是 → 选乙 → 不是：只去掉当前这位，之前点掉的甲要回到候选里，所以另存一份「出现过的全部候选」
      const 出现过 = Array.isArray(旧.候选全) ? (旧.候选全 as unknown[]).filter((c): c is string => typeof c === "string") : [];
      const 候选全 = [...new Set([...出现过, ...原候选, ...昵称们, ...(行.customerId ? [行.customerId] : [])])];
      const 候 = 候选全.filter((c) => c !== 行.customerId);
      // 候选里还有「聊天那天新建」的，理由句保留（按钮仍带「聊天那天新建·」）
      const 原因 = "没认出是哪位客户，请选一位" + (读建档候选(行.draftJson).some((c) => 候.includes(c)) ? `（${建档理由话}）` : "");
      // AI 要点按每一轮读到的草稿重算（别处刚换了卡，重试要用新的，不用最先读到的旧的）
      const 按草稿出新态 = (草稿文: string | null): 卡片态 => {
        const AI要点 = String((读草稿(草稿文)?.卡 as { content?: string } | null | undefined)?.content ?? "").trim();
        return { ...清别家补拟(去项目(态), null), 模式: "选人", 选版: 现在, 要点: 原因, ...(AI要点 ? { AI要点: AI要点.slice(0, 600) } : {}) };
      };
      // 条件更新（草稿还是读到的那份才写；变了重读重合，别处刚写进去的总结等不被整份盖掉）
      let 底 = 行.draftJson, 换 = 0, 新态 = 按草稿出新态(底);
      for (let k = 0; k < 4 && 换 === 0 && 底; k++) {
        新态 = 按草稿出新态(底);
        换 = (await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, status: "draft", draftJson: 底 }, data: { draftJson: JSON.stringify({ ...(JSON.parse(底) as object), 补拟: undefined, 候选: 候, 候选全, 原因, 卡片态: 新态, ...(行.customerId ? { 否认: [...new Set([...读否认们(底), 行.customerId])] } : {}) }) } })).count;
        if (换 === 0) 底 = (await prisma.inboundCommunicationIngest.findFirst({ where: { id: 入站id, status: "draft" }, select: { draftJson: true } }))?.draftJson ?? null;
      }
      if (换 === 0) return { 败: 页面在写话 };
      return { 态: 新态 };
    }
  }
  return { 败: "不支持的操作" };
}

/** 项目对不上 / 过期：按现在的项目换一份新卡（几个出按钮、一个写明、都不能记就说原话），不写 */
async function 换新项目卡(态: 卡片态, 客户id: string | null, 我: SessionUser, 现在: number, 话: string, 已判?: 项目判 | null, 清单作废?: boolean): Promise<结果> {
  const 判 = 已判 !== undefined ? 已判 : await 判项目(我, 客户id ?? "", 现在).catch(() => null);
  if (!判) return { 败: 暂时没取到话 };
  // 看不到这位客户了：不带「已进公海 / 已不在名下」那半句，卡不换，客户在哪都回同一句（T-0893）
  if (判.种 === "不能" && 判.话 === 看不到客户话) return { 败: 看不到客户话 };
  // 点的项目已不在推、剩 0 个：卡上换成「先建项目」的说明（旧按钮作废），建了项目回头还能点
  if (判.种 === "不能") return 清单作废 && 判.话 ? { 态: { ...态, 项目: 判, 联系人: undefined }, 提示: `${话}。${判.话}` } : { 败: 判.话 || 话 };
  return { 态: { ...态, 项目: 判, 联系人: undefined }, 提示: 话 }; // 联系人那一问记着上次点的项目，清单换了一起作废
}

async function 更新(入站id: string, 态: 卡片态, 行: 抢到["行"], 我: SessionUser, 计: Extract<计划, { 种: "update" }>, 依赖: 回调依赖): Promise<结果> {
  const 忙主 = 态.忙主;
  const 去名 = new Set([...(态.去附 ?? []), ...计.去附件们.map((a) => a.名)]);
  let 新要点 = 态.要点;
  let 新内容 = 态.写入内容;
  if (计.要重出) {
    // 出要点之前先读一次：正文必须还是我们写进去的那份，并记下当时的 updatedAt 当「版本」，写的时候再核
    const 始 = await 读沟通原文("飞书").followUp.findUnique({ where: { id: 行.followUpId! } });
    if (!始 || 始.deletedAt || 始.content !== 态.写入内容) return { 变: 已变动话 };
    const 版本 = 始.updatedAt.toISOString();
    // 先出要点：AI 没跑成就什么都不改
    const 新文 = 拼文(态.条 ?? [], new Map(态.图字), { 不要文字: 态.去文字 || 计.去文字, 不要附件: 去名 });
    if (!新文.split("\n").some((l) => l.trim() && !l.startsWith("—— "))) return { 败: "去掉以后没有文字可以出要点；要全部去掉请点「撤销这条跟进」" };
    const 客户 = { id: 行.customerId!, 名: await 回执客户名(行.customerId!, true).catch(() => "该客户") };
    const 出 = await 限时((依赖.出卡 ?? 默认出卡)({ 文: 新文, 我, 客户, 围: true }).catch(() => null), 依赖.AI总限 ?? AI总限毫秒);
    if (!出 || 出.写不了) return { 败: "AI 这次没跑成，什么都没改；稍后再点一次" };
    // 只认恰好一张跟进卡、且就是这位客户的：两位客户出两张卡、取第一张会写串
    const 跟进卡们 = 出.卡们.filter((c) => c.kind === "add_followup");
    if (跟进卡们.length === 0) return { 败: "AI 没能从剩下的内容里出要点，更新不了，什么都没改；要改请到系统里改" };
    if (跟进卡们.length !== 1 || (跟进卡们[0] as { customerId?: string }).customerId !== 行.customerId) return { 败: "AI 这次出的跟进不是这位客户的（或不止一条），为免写串什么都没改；要改请到系统里改" };
    const 要点 = String((跟进卡们[0] as { content?: string }).content ?? "").trim();
    if (!要点) return { 败: "AI 这次没跑成，什么都没改；稍后再点一次" };
    // 写前再核：锁还在我手里、正文还是原来那份（AI 出要点期间有人改了就不盖）
    if (!(await 还持锁(入站id, 忙主))) return { 丢锁: true };
    const 现 = await 读沟通原文("飞书").followUp.findUnique({ where: { id: 行.followUpId! } });
    if (!现 || 现.deletedAt || 现.content !== 态.写入内容) return { 变: "AI 出要点期间这条跟进被改过，没有覆盖，附件也没动" };
    if (现.updatedAt.toISOString() !== 版本) return { 败: "这条跟进刚刚又变过，没有覆盖，什么都没改；请再点一次" };
    const 拒 = await (依赖.改内容 ?? 真改内容)(我, 行.followUpId!, 要点, 版本);
    if (拒) return { 败: 拒 };
    新要点 = 要点;
    新内容 = (await 读沟通原文("飞书").followUp.findUnique({ where: { id: 行.followUpId! }, select: { content: true } }))?.content ?? 要点;
  }
  if (计.去附件们.length && !(await 还持锁(入站id, 忙主))) return { 丢锁: true };
  const 删败: string[] = [];
  const 已删 = new Set<number>();
  for (const a of 计.去附件们) {
    const 撤 = await (依赖.撤附件 ?? (await import("@/packs/feishu/lib/feishu-attach")).撤附件)(a.附件id, 我, 行.followUpId!).catch(() => "没删成");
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
  const 重算 = 行.followUpId ? await 重算未计入话(新, 行.followUpId).catch(() => 新) : 新;
  return { 态: 重算, 提示: 删败.length ? `已更新，但有附件没删成：${删败.join("；")}` : "已按勾选更新" };
}

/** 写成之后的刷新（revalidatePath）失败不算失败：库里已经是新内容就当成功 */
export async function 真改内容(我: SessionUser, 跟进id: string, 新内容: string, 版本?: string): Promise<string | null> {
  const f = await 读沟通原文("飞书").followUp.findUnique({ where: { id: 跟进id } });
  if (!f || f.deletedAt) return 已变动话;
  const { saveFollowUp } = await import("@/app/(app)/customers/[id]/actions");
  const r = await saveFollowUp({
    id: f.id, customerId: f.customerId, type: f.type, method: f.method, initiator: f.initiator, title: f.title, content: 新内容, status: f.status,
    durationMinutes: f.duration != null ? f.duration / 60 : null, occurredAt: f.occurredAt.toISOString(), contactId: f.contactId, opportunityId: f.opportunityId, participants: f.participants,
    版本: 版本 ?? f.updatedAt.toISOString(),
  } as never).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "没改成" }));
  if (r.ok) return null;
  const 后 = await 读沟通原文("飞书").followUp.findUnique({ where: { id: 跟进id }, select: { content: true } });
  if (后?.content === 新内容 && f.content !== 新内容) return null; // 已经写进去了，只是写后的刷新没跑成
  return String((r as { error?: string }).error ?? "没改成");
}

async function 写入(入站id: string, 态: 卡片态, 客户id: string, 点: 回调, 我: SessionUser, 依赖: 回调依赖, 写卡: (c: Proposal) => Promise<ApplyResult>, 要点: string = 态.要点, 项目id?: string, 现在: number = Date.now(), 联系人id?: string): Promise<结果> {
  const 套 = 套写卡(写卡, 态.项目, 项目id, 联系人id), 问 = 联系人id ? null : 套.问(await 要问联系人(我, 入站id, 客户id, 项目id));
  if (问) { const 转 = await 转选项目(入站id, { ...态, 联系人: 问.联系人 }, 客户id, 态.项目?.种 === "单个" ? 态.项目 : await 判项目(我, 客户id, 现在).catch(() => null), 要点, 问.draftJson); return "态" in 转 ? { ...转, 提示: 问.话 } : 转; }
  const r = await 挑客户写入({ id: 我.id }, 入站id, 客户id, 套.写卡, 项目id);
  if (!r.ok) {
    // 点之前只有一个项目、点的时候又多了：不丢这条，改出选项目的卡让人再点
    if (r.error === 沟通要选项目话) {
      const 判 = await 判项目(我, 客户id, 现在).catch(() => null);
      if (判?.种 === "多个") {
        if (态.模式 === "选人") return 转选项目(入站id, 态, 客户id, 判, 要点, (await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { draftJson: true } }))?.draftJson ?? null);
        return { 态: { ...态, 项目: 判 }, 提示: "这位客户的项目有变化，请点一个项目再写" };
      }
    }
    return { 败: 套.换错(r.error) };
  }
  if (r.认到?.看不到) return { 态: { ...态, 终: "已变动" }, 提示: r.message };
  const 后 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id } });
  const 跟进id = 后?.followUpId;
  if (!跟进id) return { 败: "写入没有成功" };
  const f = await 读沟通原文("飞书").followUp.findUnique({ where: { id: 跟进id }, select: { content: true } });
  const 键们 = 项们of(态).map((x) => x.键);
  const 勾 = 展开勾(态, 点.表单 ? 读表单勾选(点.表单, 键们) : new Set(态.勾));
  const 分 = await 选定后(入站id, 后?.customerId ?? 客户id, 态.待办卡), 基: 卡片态 = {
    ...态,
    模式: "已写入",
    客户名: await 回执客户名(后?.customerId ?? 客户id).catch(() => "该客户"),
    要点: (分.另一位 ? "" : 要点) || f?.content || 态.要点,
    写入内容: f?.content ?? "", ...(分.另一位 ? { 另一位: true } : {}),
    待办卡: await 记原有(分.待办卡.map((c) => ({ ...c, customerId: 客户id }) as Proposal), { 客户id, 我id: 我.id }),
    ...(await 记到哪个项目(跟进id).then((名) => (名 ? { 记到项目: 名 } : {}), () => ({}))),
  };
  delete 基.项目; delete 基.联系人;
  // 写进去了：挂勾着的附件（单个失败跳过并写明，不影响跟进）
  const 新 = await 挂附件或记失败(入站id, 我, 基, 跟进id, 点.act === "pick" ? null : 勾, 依赖);
  // 附件挂完后再算一次：带录音 / 通话记录等算有效的，就去掉写前那句（审后修 3）
  const 终 = await 重算未计入话(新, 跟进id).catch(() => 新);
  return { 态: 终, ...(r.认到 && r.message !== "已记" ? { 提示: r.message } : {}) };
}


export const 去项目 = (态: 卡片态): 卡片态 => {
  const { 项目: _p, 记到项目: _q, 记忆话: _r, 联系人: _s, 另一位: _t, ...余 } = 态;
  void _p; void _q; void _r; void _s; void _t;
  return 余 as 卡片态;
};

export async function 记到哪个项目(跟进id: string): Promise<string | null> {
  const 链 = await 读沟通原文("飞书").followUpProject.findUnique({ where: { followUpId: 跟进id }, select: { project: { select: { name: true } } } });
  return 链?.project?.name ?? null;
}

/** 选完客户、客户有几个在推项目：卡改成写前确认并带项目按钮，客户记到入站行上（点项目按钮才写）。换客户（不是这位）会把它作废 */
async function 转选项目(入站id: string, 态: 卡片态, 客户id: string, 判: Awaited<ReturnType<typeof 判项目>>, 要点: string, draftJson: string | null): Promise<结果> {
  const 客户名 = await 回执客户名(客户id).catch(() => "该客户");
  const 分 = await 选定后(入站id, 客户id, 态.待办卡), 新: 卡片态 = { ...去项目(态), 模式: "写前确认", 客户名, 要点: 分.内容 || 要点 || 态.AI要点 || 态.要点, 待办卡: 分.待办卡, ...(分.另一位 ? { 另一位: true } : {}), ...(判 ? { 项目: 判 } : {}), ...(态.联系人 ? { 联系人: 态.联系人 } : {}) };
  新.勾 = 项们of({ ...新, 勾: undefined as never }).map((i) => i.键).concat(新.去文字 ? [] : ["text"]);
  // 条件更新（草稿还是读到的那份才写；变了重读重合，别处刚写进去的总结等不被整份盖掉；同「不是这位」，最多 4 轮）
  let 底: string | null = draftJson, 换 = 0;
  for (let k = 0; k < 4 && 换 === 0 && 底; k++) {
    const 旧 = JSON.parse(底) as Record<string, unknown>;
    换 = (await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, status: "draft", draftJson: 底 }, data: { customerId: 客户id, draftJson: JSON.stringify({ ...旧, 候选: Array.isArray(旧.候选) && (旧.候选 as unknown[]).includes(客户id) ? 旧.候选 : [客户id], 原因: 新.联系人 ? "已认出客户，等你选联系人" : "已认出客户，等你选项目", 卡片态: { ...新, 忙: 态.忙, 忙主: 态.忙主 } }) } })).count;
    if (换 === 0) 底 = (await prisma.inboundCommunicationIngest.findFirst({ where: { id: 入站id, status: "draft" }, select: { draftJson: true } }))?.draftJson ?? null;
  }
  if (换 === 0) return { 败: 页面在写话 };
  return { 态: 新 };
}
