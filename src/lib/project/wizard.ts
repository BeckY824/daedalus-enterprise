/**
 * 项目模式的建档向导（2026-10-23，D-31）：查重 → 联系人 → 客户 → 项目 → 首条跟进，最后一步才落库，一笔事务。
 * 客户那部分整个交给 saveCustomer（查重、校验、外贸档案都是那一份），这里只管后面四样：
 * 先把交上来的规整好、该拦的先拦，再给 saveCustomer 一个「接着建」，在建客户的同一个事务里写下去。
 * 中途哪一步失败整笔回滚：客户、联系人、项目、跟进一行不留（tests/project-wizard.test.ts）。
 */
import { 清微信 } from "../enterprise/contact-format";
import { 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import type { Prisma } from "@/generated/prisma";
import { hasVisibleText } from "../form-validation";
import { 规整手机号 } from "../phone";
import { parseDateInput } from "../date-input";
import { 解析下一步时间 } from "@/lib/project-core/next-step-time";
import { FOLLOW_TYPES } from "../constants";
import { 是币种, 默认币种 } from "../currency";
import { dayjs } from "../utils";
import { 第一个节点, 企业版字典, 节点序号 } from "@/lib/project-core/nodes";
import { 有效线索节点, 建档不能过线索验证, 记沟通标记 } from "./stage-gates";
import { 登记接着建, type 接着建 } from "@/lib/project-core/hook";
import { 记沟通编号 } from "@/lib/project-core/followup-meta";
import { 下一步文字上限 } from "@/lib/project-core/project-fields";
import { 是占位值 } from "./required";
import { 新项目默认值 } from "./proj-fields";
import type { 补潜客培育 } from "./nurture";
import { 记主客户挂靠 } from "@/lib/enterprise/contact-main-link";
import { 认业务线, 业务线不认得, type 项目线 } from "@/lib/enterprise/assign-line";
import { 新项目所在地, type 新项目所在地输入 } from "./profile-rules";
import { 联系人姓名问题, type 客户地址 } from "@/lib/enterprise/customer-v2";
import { 规整指定回复, type 指定回复 } from "@/lib/project-core/time-fields";
// 清历史隐藏标记 只引类型：history-hide.ts 带 prisma / team-scope（Node API），ProjectDetail 等客户端组件会经本文件把它打进浏览器包；由调用方（projects/actions.ts）传进来，同 建潜客培育
import type { 清历史隐藏标记 as 清标记函数 } from "@/lib/enterprise/history-hide";

export const 项目名上限 = 60;
export const 备注上限 = 500;

/** address：联系人所在区域 / 地址（一格文字，11-04 首页录入把国家城市放这）；向导界面不传 = 不存 */
export type 向导联系人 = { name: string; position?: string | null; phone?: string | null; email?: string | null; wechat?: string | null; address?: string | null;
  /**
   * 联系方式几行（类型 + 号码，企业版，11-17）：首页 AI 新线索卡交的、建档向导第一行号码下面多加的几行，
   * 建档向导 / 只建客户验过（联系人表单同一套：号码类型字典、格式、全公司查重）记进这位联系人的联系方式子表；不写联系人主表那三格。
   * 向导界面不加行 = 不传，照旧只有上面三格
   */
  号码们?: readonly { kind: string; value: string }[] | null };
export const 联系人地址上限 = 100;
/** 分配方式：企业版才有，默认五项的序号（lib/enterprise/dict.ts 分配方式序号），只在 projects/actions.ts 建档向导里认 */
export type 向导项目 = { name: string; ownerId?: string | null; amount?: number | null; currency?: string | null; remark?: string | null; 分配方式?: number | null;
  /** 项目来源（企业版，迁移 077）：这个项目从哪个渠道来。建档向导没选 = 跟客户来源（项目来源默认）；建好有值就锁、空着的可补一次（P-删-03，lib/project/db.ts 改项目）。团队版不传、不认 */
  channelId?: string | null;
  /**
   * 业务线（企业版，11-01 清单 A1，16:1x 拍板三选一）：内贸 / 外贸 / 暂不分配；企业版新建必填（projects/actions.ts 建档向导、
   * 客户页 给客户建项目 里拦）。自动分配只在这条线勾的部门里挑人，暂不分配不进自动分配。团队版不传、不认
   */
  业务线?: string | null;
  /**
   * 项目所在地（企业版，11-02）：新建时可选填四格 + 详细地址，规整同编辑项目（profile-rules.ts 新项目所在地）；
   * 不填 = 照旧不存。界面上按它给业务线建议（assign-line.ts 所在地预填），人确认了才算。团队版不传、不认
   */
  所在地?: 新项目所在地输入 | null;
  /**
   * 指定回复时间（企业版，11-17）：客户要求联系的开始 / 结束，北京墙钟「YYYY-MM-DD HH:mm」，都选填、填一个也行（lib/project-core/time-fields.ts）。
   * 三处新建（建档向导、客户页新增项目、首页 AI 新线索卡）同一份；团队版不传、不认
   */
  指定回复开始?: string | null;
  指定回复结束?: string | null;
  /**
   * 指定分配时间（企业版，11-17 PR3）：分配方式选指定分配 / 自动分配时可选「指定时间」，北京墙钟「YYYY-MM-DD HH:mm」；
   * 空 / 不传 = 现在分配（照旧）。晚于现在、最远 30 天（time-fields.ts 认定时分配），建档向导 / 给客户建项目里认，到点见 lib/enterprise/scheduled-assign.ts
   */
  定时分配?: string | null;
  /**
   * 分配方向（企业版，11-18）：市场成员选自动分配时「内贸 / 外贸」那一格，人手动改过才交；没交按 客户区域 → 电话 → 本人事业部 现算
   * （customer-region.ts 默认分配方向）。只在 projects/actions.ts 建档向导里认
   */
  分配方向?: string | null;
  /**
   * 项目名空着时按客户起名（11-19 客户名称选填）：首页 AI 新线索卡没填客户名称、项目名跟着空，建好客户后按 全称或显名
   * （全称 → 简称 → 客户编号，customer-title.ts）起名，和潜客培育、新客户建好再分同一个口径。向导界面不传，项目名照旧必填
   */
  跟客户起名?: boolean;
  /**
   * 市场判定（E-951，开关 enterprise.market_judge.on 开着、操作人是市场成员才认，别的人 / 开关关着交了也忽略）：
   * { 去向?: 终止, 原因?: 终止原因 }（合格 / 不合格按分配方式推出，老前端交的结论忽略）；口径见 lib/enterprise/market-judge-core.ts。建档向导、首页 AI 新线索卡共用
   */
  市场判定?: unknown };
/** 下一步时间：企业版开了超时回收时线索、商机阶段必填（lib/project-core/timeout.ts），没开可不填 */
/**
 * 阶段：企业版记沟通必选（lib/project/stage-gates.ts 的 记沟通阶段问题），团队版不传、不看。
 * 明确回复：11-05 起不再问（有效沟通改看线索验证的必填项），老草稿、老调用方传了也不认
 */
export type 向导跟进 = { 提交号?: string; /** 麦麦整理原稿的卡号（T-1830） */ 卡号?: string; /** 沟通录音（T-0519）：和这条沟通同一事务存，见 follow-rec.ts */ 录音id?: string; type: string;
  /** 企业版沟通方式（10-31）：服务端先过 认跟进方式（dict.ts）定好方式和类型，这里只照带；别的版本不传 */
  method?: string | null;
  /** 企业版发起主体（11-01，迁移 105）：认跟进方式 里定好（没选补「我方发起」），这里只照带；别的版本不传 */
  initiator?: string | null;
  content: string; occurredAt: string; 下一步时间?: string | null; 阶段?: string; 明确回复?: boolean | null;
  /** 挂已有客户转项目（T-0727）：几位联系人时人点的那位，或点了「记为项目进程」；别处不认 */
  联系人Id?: string | null; 记进程?: boolean;
  /** 下一步计划（一句话，10-29）：项目详情记沟通必填；企业版开了超时回收时新建也必填（11-05，和下一步时间一起） */
  下一步?: string | null;
  /** 出卡、开表单时看到的项目下一步（follow-next-step.ts 下一步版of，T-1472）：和库里现在的不一样，就把现在那件另记成跟进计划；不带照旧 */
  下一步版?: string;
  /** 企业版建档向导：项目建在线索阶段的哪个节点（跟进节点，必选）；团队版不传，一律潜客培育 */
  节点?: string | null;
  /**
   * 售后回访（11-25，记项目沟通用）：交付结清的项目上记的必须带 true（不带被拦），在推项目上带 true 被拦。
   * 带了就不要下一步、不写项目任何一格、不跑自动推进，这条沟通打上 FollowUp.afterSale
   */
  售后回访?: boolean | null;
  /**
   * 下次回访（E-283，记项目沟通用，YYYY-MM-DD）：售后回访那条顺手排一条「售后回访 · 项目名」的跟进计划（afterSaleProjectId = 这个项目），
   * 同一个事务。只有过得了 客户事项挡 的人（客户负责人、这位客户下项目的负责人）才排；组员、不是售后回访的带了一律不认
   */
  下次回访?: string | null;
  /**
   * 客户页选了关联项目时（10-31）：标题、另选的联系人、状态、时长（分钟）、参与人一次建好。
   * 原来是记完再用 saveFollowUp 补改，普通成员不能改沟通了（M-权限-09）就不走那条。项目详情不传 = 照旧（空标题、已完成、项目的联系人）
   */
  额外?: { title?: string | null; contactId?: string | null; status?: string | null; durationMinutes?: number | null; participants?: string | null } | null };

export type 规整好的 = {
  联系人: { name: string; position: string | null; phone: string | null; email: string | null; wechat: string | null; address?: string | null };
  项目: { name: string; ownerId: string; amount: number; currency: string; remark: string | null };
  跟进: 规整好的沟通;
  /** 企业版建档（10-26）：项目落在哪个线索节点；团队版没有 */
  企业?: {
    节点: string; 项目来源?: string | null;
    /** 业务线（11-01 A1）：手动选的内贸 / 外贸 / 暂不分配；没选 = null（建档向导再拦必填） */
    业务线?: 项目线 | null;
    /** 项目所在地（11-02）：规整好的四格 + 详细地址；没填全是 null */
    所在地?: 客户地址 & { location: string | null };
    /** 分配方式的叫法（11-01 迁移 106，存 Project.assignMode）；调用方定好分配方式后填 */
    分配方式名?: string;
    /** 指定回复时间（11-17，迁移 148）：规整好的两个时刻，没填都是 null */
    指定回复?: 指定回复;
    /** 市场成员自动分配时手动改的分配方向（11-18 审核 P0-1，迁移 152 存 Project.assignDir）；没改 = 不传。建档向导里填 */
    手选方向?: "内贸" | "外贸";
  };
};

/**
 * 项目来源默认值（企业版建档向导）：这个项目自己选了渠道就用它；没选（空 / 没传）就带客户的来源。
 * 客户来源记的是客户第一次从哪来，项目来源各记各的——老客户再来一单可以是别的渠道，所以建档时能另选；建好之后有值就锁（P-删-03）
 */
export function 项目来源默认(项目选的: string | null | undefined, 客户来源: string | null | undefined): string | null {
  return 文字(项目选的) || 文字(客户来源) || null;
}

export type 规整好的沟通 = { type: string; method: string | null; initiator: string | null; content: string; occurredAt: Date; nextStepAt: Date | null; nextStepText: string | null };

export const 要下一步时间 = "开了超时回收：线索、商机阶段的项目记沟通要填下一步时间";
export const 要下一步文字 = "请写下一步计划";
/** 建档向导和待办上直接改共用：只比日期，同一天钟点更早仍算今天 */
export const 下一步不能早于今天 = "下一步时间不能早于今天";

/** 首条跟进记的是一次沟通；待办、提醒要带时间，进了项目页再排 */
const 首条能记的 = FOLLOW_TYPES.filter((t) => t.value !== "TASK" && t.value !== "REMIND").map((t) => t.value as string);

const 文字 = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const 可空 = (v: unknown) => 文字(v) || null;

/** 企业版建档名字填了占位（未知、待定、暂未确认…）的提示，向导前端同一句 */
export const 占位名提示 = (叫: string) => `${叫}不能填「未知」「待定」这类占位，请填真实的`;

/** 项目那几格（名称、负责人、金额、币种、备注）规整一遍：向导第四步和项目详情里「编辑」共用。负责人没选 = 默认那位 */
export function 规整项目(p: 向导项目, 默认负责人: string): 规整好的["项目"] | { error: string } {
  if (!hasVisibleText(p.name)) return { error: "请填写项目名称" };
  if (文字(p.name).length > 项目名上限) return { error: `项目名称请控制在 ${项目名上限} 字以内` };
  const amount = p.amount ?? 0;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) return { error: "项目金额不能为负数" };
  const currency = p.currency || 默认币种;
  if (!是币种(currency)) return { error: `币种「${currency}」认不出来` };
  if (文字(p.remark).length > 备注上限) return { error: `项目备注请控制在 ${备注上限} 字以内` };
  return { name: 文字(p.name), ownerId: p.ownerId || 默认负责人, amount, currency, remark: 可空(p.remark) };
}

/**
 * 一条项目沟通规整一遍：向导的首条跟进、项目详情里「记一条」共用。
 * 要下一步 = 开了超时回收、项目在线索 / 商机阶段（调用方判断）；下一步时间填了就得是今天或以后。
 * 要下一步文字 = 项目详情「记一条」（10-29）：下一步做什么必填一句话，时间照旧按要下一步
 */
export function 规整沟通(
  f: 向导跟进,
  opt: { 要下一步: boolean; now?: Date; 叫法?: string; 要下一步文字?: boolean; /** 这条带了待传附件（K-03）：文字可留空，存成空串；没带仍必填 */ 内容可空?: boolean },
): 规整好的沟通 | { error: string } {
  const now = opt.now ?? new Date(), 叫 = opt.叫法 ?? "";
  if (!首条能记的.includes(f.type)) return { error: `${叫}跟进的类型「${f.type}」不能选` };
  if (!hasVisibleText(f.content) && !(opt.内容可空 && typeof f.content === "string")) return { error: `请填写${叫}跟进的沟通内容` };
  const occurredAt = parseDateInput(f.occurredAt);
  if (!occurredAt) return { error: `${叫}跟进的时间格式不正确` };
  if (occurredAt.getTime() > now.getTime() + 60_000) return { error: `${叫}跟进的时间不能在未来` };
  let nextStepAt: Date | null = null;
  if (文字(f.下一步时间)) {
    // F-062：北京墙钟；纯日期补 08:30，YYYY-MM-DD HH:mm 原样；带 Z / 偏移的 ISO 照旧按瞬间
    nextStepAt = 解析下一步时间(f.下一步时间) ?? parseDateInput(f.下一步时间);
    if (!nextStepAt) return { error: "下一步时间格式不正确" };
    if (dayjs(nextStepAt).format("YYYY-MM-DD") < dayjs(now).format("YYYY-MM-DD")) return { error: 下一步不能早于今天 };
  } else if (opt.要下一步) return { error: 要下一步时间 };
  const nextStepText = 文字(f.下一步) || null;
  if (!nextStepText && opt.要下一步文字) return { error: 要下一步文字 };
  if (nextStepText && nextStepText.length > 下一步文字上限) return { error: `下一步请控制在 ${下一步文字上限} 字以内` };
  return { type: f.type, method: 可空(f.method), initiator: 可空(f.initiator), content: 文字(f.content), occurredAt, nextStepAt, nextStepText };
}

/** 主要联系人那几格规整一遍：建档（带项目）和只建客户共用。企业版占位名（11-03 A2-2）不算填了 */
function 规整联系人(c: 向导联系人, 企业: boolean): 规整好的["联系人"] | { error: string } {
  // 联系人姓名（11-17 姓名选填）：企业版姓名和联系方式至少一项（联系人那几格、号码行都算），空名存空串、显示「—」；
  // 别的版本照旧必填（带着号码行的 AI 新线索卡除外）
  const 号们 = [c.phone, c.email, c.wechat, ...(c.号码们 ?? []).map((x) => x?.value)];
  const 姓名问题 = 企业 ? 联系人姓名问题(true, c.name, 号们) : !hasVisibleText(c.name) && !c.号码们?.some((x) => typeof x?.value === "string" && x.value.trim()) ? "请填写联系人姓名" : null;
  if (姓名问题) return { error: 姓名问题 };
  if (企业 && 是占位值(c.name)) return { error: 占位名提示("联系人姓名") };
  const 原电话 = 可空(c.phone);
  if (原电话?.includes("*")) return { error: "联系人电话里不能有 *" };
  // 企业版存规整值（+86、空格横杠去掉），同 AI 新线索卡、联系人表单号码几行（审核 11-18 新建入口 P2-1）；规整完空了（全是符号）照原样
  const 电话 = 企业 && 原电话 ? 规整手机号(原电话) || 原电话 : 原电话;
  const 联系人地址 = 可空(c.address);
  if (联系人地址 && 联系人地址.length > 联系人地址上限) return { error: `联系人地址最多 ${联系人地址上限} 个字` };
  return { name: 文字(c.name), position: 可空(c.position), phone: 电话, email: 可空(c.email), wechat: 企业 ? 清微信(可空(c.wechat)).值 || null : 可空(c.wechat), ...(联系人地址 ? { address: 联系人地址 } : {}) };
}

/** 后四步交上来的规整一遍。负责人没选 = 自己；在不在职由调用方查库。要下一步 = 开了超时回收（项目建在线索阶段） */
export function 规整向导(
  me: { id: string },
  input: { 联系人?: 向导联系人; 项目?: 向导项目; 跟进?: 向导跟进 },
  now = new Date(),
  要下一步 = false,
  企业 = false,
): 规整好的 | { error: string } {
  const c = input.联系人, p = input.项目, f = input.跟进;
  if (!c || !p || !f) return { error: "建档信息不完整，请从头再走一遍" };
  const 联系人 = 规整联系人(c, 企业);
  if ("error" in 联系人) return 联系人;

  // 项目名跟客户起（AI 卡没填客户名称）：这里先放过空名，建好客户后在 向导接着建 里按 全称或显名 补上
  const 跟客户起名 = !!p.跟客户起名 && !hasVisibleText(p.name);
  const 项目 = 规整项目(跟客户起名 ? { ...p, name: "跟客户起名" } : p, me.id);
  if ("error" in 项目) return 项目;
  if (跟客户起名) 项目.name = "";

  // 企业版开了超时回收：下一步时间、下一步计划两格都必填（11-05）
  const 跟进 = 规整沟通(f, { 要下一步, now, 叫法: "首条", 要下一步文字: 要下一步 && 企业 });
  if ("error" in 跟进) return 跟进;

  // 企业版新建线索（10-26）：负责人必选（不默认自己）、跟进节点必选；渠道必选在 建档向导 里查库
  let 企业档: 规整好的["企业"];
  if (企业) {
    // 占位值不算填了（11-03 A2-2）：「未知」「待定」「暂未确认」这类建出来详情也算缺；联系人姓名在 规整联系人 里拦
    if (!跟客户起名 && 是占位值(p.name)) return { error: 占位名提示("项目名称") };
    if (!文字(p.ownerId)) return { error: "请选项目负责人" };
    const 节点 = 文字(f.节点);
    if (!企业版字典.节点们.线索.includes(节点)) return { error: "请选当前进程（线索阶段的哪一步）" };
    // 11-05 去掉「客户明确回复了吗」：过了线索验证要看线索验证的必填项，新建时还填不了，所以只能落在它及之前
    if (节点序号({ phase: "线索", node: 节点 }, 企业版字典) > 节点序号({ phase: "线索", node: 有效线索节点 }, 企业版字典)) return { error: 建档不能过线索验证 };
    企业档 = { 节点 };
    const 线 = 认业务线(p.业务线);
    if (线 === undefined) return { error: 业务线不认得 };
    企业档.业务线 = 线;
    const 地 = 新项目所在地(p.所在地);
    if (!地.ok) return { error: 地.error };
    企业档.所在地 = 地.值;
    const 回复 = 规整指定回复(p.指定回复开始, p.指定回复结束);
    if (!回复.ok) return { error: 回复.error };
    企业档.指定回复 = 回复.值;
  }

  return {
    联系人,
    项目,
    跟进,
    ...(企业档 ? { 企业: 企业档 } : {}),
  };
}

export type 建好的 = { contactId: string; projectId: string; followUpId: string };

/**
 * 给 saveCustomer 的「接着建」：主要联系人、建档人、项目（落在潜客培育，记第一行节点变更）、首条跟进挂上项目。
 * 只用 tx；建好的 id 写进 出参，事务提交了才算数
 */
/** 二期重复标记（lib/enterprise/meaningless-dup.ts 记重复标记）由服务端调用方传进来：本文件会被前端引，直接引会把 prisma 拖进前端包（同 建潜客培育） */
export type 记重复 = (tx: Prisma.TransactionClient, followUpId: string) => Promise<unknown>;

/** 隐藏潜客培育的落点（first-node-db.ts 新项目起点）由服务端调用方传进来：这个文件浏览器也引，不能直接引带 prisma 的那份 */
export type 起点节点 = (分配方式名: string | null | undefined, 原节点: string) => Promise<string>;

/** 换公司带联系人（T-1335）：给了就把这位挪到新客户上，不新建联系人。同样由服务端传（这个文件浏览器也引） */
export type 沿用联系人 = (tx: Prisma.TransactionClient, customerId: string) => Promise<{ id: string }>;

export function 向导接着建(me: { id: string }, 好: 规整好的, 出参: Partial<建好的>, 清历史隐藏标记: typeof 清标记函数, 记重复?: 记重复, 起点?: 起点节点, 沿用?: 沿用联系人): 接着建 {
  return 登记接着建(async (tx: Prisma.TransactionClient, customerId: string) => {
    const 联系人 = 沿用 ? await 沿用(tx, customerId) : await tx.contact.create({ data: { ...好.联系人, isPrimary: true, customerId, createdById: me.id } });
    if (!沿用) await 记主客户挂靠(tx, 联系人.id, customerId);
    await tx.customerCreator.create({ data: { customerId, userId: me.id } });
    // 企业版建档选了跟进节点就落在那，团队版一律潜客培育
    const 原节点 = 好.企业?.节点 ?? 第一个节点.node;
    const 落 = { phase: 第一个节点.phase, node: 好.企业 && 起点 ? await 起点(好.企业.分配方式名, 原节点) : 原节点 };
    // 项目名跟客户起（规整向导 放过的空名）：客户这时已建好、有编号，按 全称或显名 起；改在 好 上，后面的操作记录跟着用这个名
    if (!好.项目.name) 好.项目.name = 全称或显名(await tx.customer.findUniqueOrThrow({ where: { id: customerId }, select: 显名列 })).slice(0, 项目名上限);
    const 项目 = await tx.project.create({
      data: {
        ...好.项目, customerId, contactId: 联系人.id, creatorId: me.id,
        phase: 落.phase, node: 落.node, nextStepAt: 好.跟进.nextStepAt, nextStepText: 好.跟进.nextStepText,
        // 业务线（11-01）：只有企业版建档才写
        ...(好.企业?.业务线 ? { bizLine: 好.企业.业务线 } : {}),
        // 手动改的分配方向（11-18 审核 P0-1）：之后每一次自动分配都先认它
        ...(好.企业?.手选方向 ? { assignDir: 好.企业.手选方向 } : {}),
        // 项目所在地（11-02）：企业版建档填了才有值，没填五格都是 null
        ...(好.企业?.所在地 ?? {}),
        // 指定回复时间（11-17）：企业版建档填了才有值
        ...(好.企业?.指定回复 ?? {}),
        // 合同状态（迁移 101）落「起草中」；分配方式（11-01）、项目来源（建档向导里查过库）只有企业版建档才写，团队版一律空，渠道统计回落到客户来源
        ...新项目默认值(true, { 分配方式: 好.企业?.分配方式名 ?? null, 项目来源: 好.企业?.项目来源 ?? null }),
      },
    });
    await tx.projectNodeLog.create({ data: { projectId: 项目.id, userId: me.id, toPhase: 落.phase, toNode: 落.node } });
    const 跟进 = await tx.followUp.create({
      data: { type: 好.跟进.type, method: 好.跟进.method, initiator: 好.跟进.initiator, content: 好.跟进.content, occurredAt: 好.跟进.occurredAt, title: "", status: "已完成", customerId, contactId: 联系人.id, ownerId: me.id },
    });
    // 二期（P-沟通-16 ③）：E-564 定 5 个入口都标，重复标记和「未计入」标签都走正常判定
    await 记重复?.(tx, 跟进.id);
    // 建项目带出的首条沟通（M-公海-54：建项目 + 首条沟通合计 1 次，补录早日期也回满额度，tri-state-quota.ts 额度沟通日of）
    await tx.followUpProject.create({ data: { followUpId: 跟进.id, projectId: 项目.id, node: 落.node, withProjectCreate: true } });
    await 记沟通编号(tx, 跟进.id, 项目.id, 好.跟进.nextStepAt);
    if (好.企业) await 记沟通标记(tx, 跟进.id, 项目.id, 落.phase, false);
    await tx.customer.update({ where: { id: customerId }, data: { lastFollowAt: 好.跟进.occurredAt } });
    await 清历史隐藏标记(tx, customerId);
    Object.assign(出参, { contactId: 联系人.id, projectId: 项目.id, followUpId: 跟进.id });
  });
}

/**
 * 只建客户（P-界面-36，11-15）：新建弹窗没开「项目」开关——建客户、主要联系人和首条沟通。
 * 团队版（用户 11-15「没有开项目，就只能算客户沟通」）：首条沟通只挂客户、不挂项目，不写项目节点、沟通编号；
 * 下一步时间不跟超时回收（那是项目的钟），填了就记成客户上的一条跟进计划（和客户页记沟通「下次计划」同一张表）。
 * 企业版（11-17 客户定「沟通必须挂项目」）：新客户本来就带一个潜客培育项目（M-公海-14），首条沟通挂在它上面，
 * 下一步时间 / 下一步计划记成这个项目的下一步（同建档带项目），不另记客户上的跟进计划 —— 潜客培育 = true
 */
export type 规整好的只建客户 = { 联系人: 规整好的["联系人"]; 跟进: 规整好的沟通; 潜客培育?: true };

export function 规整只建客户(
  input: { 联系人?: 向导联系人; 跟进?: 向导跟进 },
  now = new Date(),
  企业 = false,
): 规整好的只建客户 | { error: string } {
  const c = input.联系人, f = input.跟进;
  if (!c || !f) return { error: "建档信息不完整，请从头再走一遍" };
  const 联系人 = 规整联系人(c, 企业);
  if ("error" in 联系人) return 联系人;
  const 跟进 = 规整沟通(f, { 要下一步: false, now, 叫法: "首条" });
  if ("error" in 跟进) return 跟进;
  return { 联系人, 跟进, ...(企业 ? { 潜客培育: true as const } : {}) };
}

/** 下一步计划没写时跟进计划的主题 */
export const 只建客户计划主题 = "下一步跟进";

export type 建好的客户 = { contactId: string; followUpId: string; planId: string | null; projectId: string | null };

/**
 * 给 saveCustomer 的「接着建」（只建客户）：主要联系人、建档人、首条沟通。
 * 团队版沟通不挂项目、有下一步时间就记一条跟进计划；企业版先把潜客培育项目建了（saveCustomer 后面那次补就不再建），沟通挂上去
 */
/**
 * 建潜客培育 由服务端调用方传进来（lib/project/nurture.ts 的 补潜客培育）：这个文件新建弹窗（浏览器）也引，
 * 直接引 nurture 会把 team-scope、同步那一串服务端代码拖进前端包
 */
export function 只建客户接着建(me: { id: string }, 好: 规整好的只建客户, 出参: Partial<建好的客户>, 清历史隐藏标记: typeof 清标记函数, 建潜客培育?: typeof 补潜客培育, 记重复?: 记重复, 沿用?: 沿用联系人): 接着建 {
  return 登记接着建(async (tx: Prisma.TransactionClient, customerId: string) => {
    const 联系人 = 沿用 ? await 沿用(tx, customerId) : await tx.contact.create({ data: { ...好.联系人, isPrimary: true, customerId, createdById: me.id } });
    if (!沿用) await 记主客户挂靠(tx, 联系人.id, customerId);
    await tx.customerCreator.create({ data: { customerId, userId: me.id } });
    const 跟进 = await tx.followUp.create({
      data: { type: 好.跟进.type, method: 好.跟进.method, initiator: 好.跟进.initiator, content: 好.跟进.content, occurredAt: 好.跟进.occurredAt, title: "", status: "已完成", customerId, contactId: 联系人.id, ownerId: me.id },
    });
    // 二期（P-沟通-16 ③）：E-564 定 5 个入口都标，重复标记和「未计入」标签都走正常判定
    await 记重复?.(tx, 跟进.id);
    if (好.潜客培育) {
      // 潜客培育项目（M-公海-14）：名字、负责人同 saveCustomer 补的那个（客户名、客户负责人），落在第一个节点
      // 项目名用客户显名（11-19 全称选填：空着兜简称 / 客户编号，同 saveCustomer 补的那个）
      const 客 = await tx.customer.findUniqueOrThrow({ where: { id: customerId }, select: { ...显名列, salesOwnerId: true } });
      if (!建潜客培育) throw new Error("企业版只建客户要带上建潜客培育");
      const projectId = await 建潜客培育(tx, { customerId, 客户名: 全称或显名(客), ownerId: 客.salesOwnerId, creatorId: me.id });
      if (!projectId) throw new Error("新客户已经有项目了，潜客培育项目没建");
      if (好.跟进.nextStepAt || 好.跟进.nextStepText) {
        await tx.project.update({ where: { id: projectId }, data: { nextStepAt: 好.跟进.nextStepAt, nextStepText: 好.跟进.nextStepText } });
      }
      // 同一次操作带出的首条沟通（这条路沟通先写、项目后建，建项目本来就挡不住它；标上和别的建项目路一致）
      const 落节点 = (await tx.project.findUnique({ where: { id: projectId }, select: { node: true } }))?.node ?? 第一个节点.node;
      await tx.followUpProject.create({ data: { followUpId: 跟进.id, projectId, node: 落节点, withProjectCreate: true } });
      await 记沟通编号(tx, 跟进.id, projectId, 好.跟进.nextStepAt);
      await 记沟通标记(tx, 跟进.id, projectId, 第一个节点.phase, false);
      await tx.customer.update({ where: { id: customerId }, data: { lastFollowAt: 好.跟进.occurredAt } });
      await 清历史隐藏标记(tx, customerId);
      return void Object.assign(出参, { contactId: 联系人.id, followUpId: 跟进.id, planId: null, projectId });
    }
    let planId: string | null = null;
    if (好.跟进.nextStepAt) {
      planId = (await tx.followPlan.create({
        data: {
          subject: 好.跟进.nextStepText ?? 只建客户计划主题, plannedAt: 好.跟进.nextStepAt, plannedOn: dayjs(好.跟进.nextStepAt).format("YYYY-MM-DD"), plannedHasTime: false,
          ...(好.跟进.method ? { method: 好.跟进.method } : {}), customerId, ownerId: me.id,
        },
      })).id;
    }
    await tx.customer.update({ where: { id: customerId }, data: { lastFollowAt: 好.跟进.occurredAt } });
    await 清历史隐藏标记(tx, customerId);
    Object.assign(出参, { contactId: 联系人.id, followUpId: 跟进.id, planId, projectId: null });
  });
}
