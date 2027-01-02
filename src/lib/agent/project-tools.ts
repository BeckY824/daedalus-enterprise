/**
 * 首页 AI 的项目类「出卡」工具（全页面 AI 写入，企业版只用项目时才给，见 run.ts 这一家的工具）。
 *
 * 和 tools.ts 的 proposeTool 同一个分寸：工具只按名字找到那一条、算好落点、往 ctx.proposals 里放一张卡，
 * 一个字都不写库。人在卡上确认后才由 dashboard/apply.ts → agent/apply-project.ts 转给页面上同一个 server action。
 * 找人找项目都走带团队范围的 prisma（看不到的找不到）；公海里同事客户的项目不露客户名（和 list_projects 一个规矩）。
 * 找到不止一个不猜：全放进 候选，人在卡上挑。
 */
import { 删客户录音数, 将收起的录音数 } from "@/lib/enterprise/recording/rec-count"; import { 能力 } from "@/lib/capability"; import { 金额遮的项目ids } from "@/lib/project/amount-mask";
import type { Tool, ToolContext, ToolResult } from "./tools";
import { 认英文键 } from "./arg-keys"; import { 删除原因原话 } from "./delete-reason"; import { 删除申请开着 } from "../enterprise/delete-request-core"; import { 是系统管理员 } from "@/lib/biz-core/permissions";
import { prisma } from "../prisma";
import { 异常类别字典 } from "../project/db"; import { 能管项目 } from "@/lib/biz-core/project-can"; import { 看得到的客户 } from "@/lib/biz-core/visible-customers"; import { 露客户 } from "@/lib/project-core/db";
import { 记沟通要下一步时间 } from "../project-core/timeout"; import { 核沟通日子 } from "./plan-week-check";
import { 权限组织 } from "@/lib/biz-core/org"; import { 签出卡负责 } from "@/lib/biz-core/own-project-follow";
import { 本套位置, 字典of, type 阶段字典 } from "@/lib/project-core/nodes";
import { 生效组织规则 } from "../project-core/org-rules-store";
import { 有效线索节点 } from "@/lib/biz-core/stage-gates";
import { 认金额, 金额字带币 } from "../money-input";
import { 在潜客培育, 潜客不出卡话, 有等着判的, 读线索验证, 待我复核的 } from "../project/lead-verify";
import { 推进卡提示 } from "./project-node-hints";
import { 隐藏潜客培育开着 } from "@/lib/project-core/first-node-db";
import { 下一步版of } from "@/lib/biz-core/follow-next-step";
import { buildProposal, describeProposal } from "./proposals";
import { 收手写 } from "@/lib/biz-core/reason-write";
import { 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import { 理由上限 } from "@/lib/biz-core/reject-reason";
import { 带理由, 无效原因选项 } from "./lead-verify-note";
import { 认签约日期 } from "@/lib/project-core/sign-date";
import { 卡上实情, 认目标, 要填签约日期, 能判, 联系人可改, type 候选, type 项目卡, type 项目卡Kind, type 验证步 } from "./project-proposals"; import { 步叫法 } from "@/lib/project-core/lead-verify-words";
import { 卡点类型们, 影响等级们, 卡点显示名, 清原因们, 新原因说明 } from "@/lib/project-core/blocker-rules";
import { 可选原因们, 发卡点判断 } from "@/lib/biz-core/blocker";
import { dayjs } from "../utils";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码, 公海文字打码 } from "@/lib/biz-core/phone-mask";
import { 名字打码器 as 取打码器, 教练文字打码, type 名字打码器 } from "@/lib/biz-core/name-mask";
import { 项目关键词条件, 客户名或整号 } from "@/lib/biz-core/search-keyword";
import type { Prisma } from "@/generated/prisma";
import { 在推项目条件 } from "@/lib/project-core/active";
import { 能往项目记沟通, 能记售后回访, 售后客户 } from "@/lib/biz-core/follow-needs-project";
import { 按最近在跟排, 最近在跟们 } from "@/lib/project-core/follow-needs-project";
import { 是交付, 同名们 } from "@/lib/project-core/stage-dict";
import { 有规矩 } from "@/lib/house-rules";
import { 非别线公海客户条件 } from "@/lib/biz-core/pool-line-view"; import { 去默认钟点, 默认已过话 } from "./default-clock"; import { 开AI口 } from "@/lib/biz-core/pool-line-gate";
import { 沟通不是组员话 } from "@/lib/project-core/follow-needs-project-text";
import { 本轮点名 } from "./project-named";
export { 本轮点名 } from "./project-named";
const str = (v: unknown, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const 候选上限 = 10; // 一次最多给人挑几个
const 项目列 = { id: true, name: true, customerId: true, ownerId: true, creatorId: true, pooledAt: true, awaitAssignAt: true, phase: true, node: true, result: true, source: true, signDate: true, updatedAt: true, nextStepText: true, nextStepAt: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } } as const;
type 项目行 = { id: string; name: string; customerId: string; ownerId: string; creatorId: string; pooledAt: Date | null; awaitAssignAt: Date | null; phase: string; node: string; result: string | null; source: string | null; signDate?: Date | null; updatedAt: Date; nextStepText: string | null; nextStepAt: Date | null; customer: { id: string; name: string; shortName: string | null; customerNo: number | null; pool: { customerId: string } | null } };
const 显项目名 = (p: 项目行) => 公海名打码(p.name, !!p.customer.pool);
const 打项目名 = (打: 名字打码器, p: 项目行) => 打.名(显项目名(p), p.customerId);
const 显客户 = (c: 项目行["customer"]) => 公海名打码(客户显名(c), !!c.pool);

type 找到 = { ok: true; 行: 项目行[]; 露: (p: 项目行) => boolean } | { ok: false; 话: string };

/**
 * 按 projectId 或名字（项目名、客户名）找项目：先精确、再包含；只在当前账号看得到的范围里。
 * 按客户名找到、但这位客户此刻看不到的（公海里同事的）剔掉，免得拿名字试出来
 */
export async function 找项目(ctx: ToolContext, a: Record<string, unknown>, 限?: Prisma.ProjectWhereInput, 要卡点 = false, 取 = 候选上限 + 1): Promise<找到> {
  const id = str(a.projectId, 40);
  const 名 = str(a.project, 60);
  if (!id && !名) return { ok: false, 话: "要说是哪个项目：给 project（项目名或客户名）或 projectId" };
  const me = { id: ctx.userId };
  let 可见 = new Set<string>();
  const 露 = (p: 项目行) => 露客户(me, p, 可见);
  const 打 = await 取打码器(ctx.userId); // 报错话里列的项目名按看的人打码（T-1099）
  // 按客户名找到、但这位客户此刻看不到的剔掉（看不到的客户名不能拿来试）
  const 口 = await 开AI口(ctx.userId); // 别线公海项目只给名（T-0803）：阶段、节点、回款要进候选，整个不找；放进查询里，不占候选名额
  const 查 = async (w: Prisma.ProjectWhereInput, 带限: boolean): Promise<项目行[]> => {
    const 们 = await prisma.project.findMany({ where: 口.项目({ AND: [w, ...(带限 && 限 ? [限] : [])] }), select: 项目列, take: 带限 ? 取 : 候选上限 + 1, orderBy: { updatedAt: "desc" } });
    可见 = new Set([...可见, ...(await 看得到的客户(们.map((p) => p.customerId)))]);
    return 们.filter((p) => !名 || p.name.includes(名) || 露(p));
  };
  /*
    交付结清那一句（11-25 复审）：只在找到的里有交付结清的才带（企业版才有售后回访）；「不能加卡点」只在加卡点工具里说。
    记沟通工具在企业版把交付结清的放进了候选（沟通卡 候选条件），一般到不了这里，到了（比如不是企业版）不说售后回访。
    企业版记沟通、找到的都已结束但没有交付结清的（丢单、线索流失……）：补半句交付结清的可以记售后回访（11-25 复审 S4），免得以为结束了的一概记不了
  */
  const 交付话 = (全: 项目行[]) => {
    if (!有规矩("麦麦")) return "";
    if (!全.some((p) => 是交付(p.result))) return 要卡点 ? "" : "；交付结清的可以记售后回访";
    return 要卡点 ? "；交付结清的不能加卡点，只能记售后回访（propose_project_followup）" : "；交付结清的只能记售后回访";
  };
  const 都不在推 = (全: 项目行[]): 找到 => ({
    ok: false,
    话: `${全.length > 1 ? `找到的这几个项目（${全.map((p) => 打项目名(打, p)).join("、")}）都已结束或在公海` : `项目「${打项目名(打, 全[0])}」已结束或在公海`}，沟通只能记在还在推进的项目上（没结局、不在公海）${交付话(全)}`,
  });
  /*
    限（记沟通 / 加卡点只找在推的，P-沟通-03）放进查询里：已结束、在公海的不占 候选上限 的名额，也不排在在推的前面。
    先精确、再包含，限只管「在推」，不改「精确优先」（11-20 审查）：精确名字对上了、但都不在推 → 照实说已结束，
    不落到「包含」去模糊匹配别的在推项目（说「远山三期」不能指到「远山三期扩建」，说「华东」不能指到别的客户「华东展具」）。
    精确一个都没对上才走「包含」；包含那轮带限，限内没有、不带限有 → 同样照实说
  */
  const 两轮 = async (w: Prisma.ProjectWhereInput): Promise<项目行[] | 找到> => {
    const 在推 = await 查(w, true);
    if (在推.length || !限) return 在推;
    const 全 = await 查(w, false);
    return 全.length ? 都不在推(全) : [];
  };
  let 行: 项目行[] | 找到;
  if (id) {
    行 = await 两轮({ id });
  } else {
    行 = await 两轮({ OR: [{ name: 名 }, { customer: { name: 名 } }] });
    // 客户那一半全称、简称、客户编号都认（11-19 客户名称选填）。公海里号码型名字只认整号。
    if (Array.isArray(行) && !行.length) {
      const 号 = /^(?:no\.?\s*)?0*(\d{1,9})$/i.exec(名);
      const 放宽 = await 项目关键词条件(名);
      行 = await 两轮(号 ? { OR: [放宽, { customer: { customerNo: Number(号[1]) } }] } : 放宽);
    }
  }
  if (!Array.isArray(行)) return 行;
  if (!行.length) return { ok: false, 话: `当前账号能看到的范围里没找到项目「${名 || id}」` };
  return { ok: true, 行, 露 };
}

const 客户of = (p: 项目行, 露: (p: 项目行) => boolean) => (露(p) ? { customerId: p.customerId, customerName: 显客户(p.customer) } : { customerId: "", customerName: "" });
const 项目说明 = (p: 项目行, 露: (p: 项目行) => boolean) => `${露(p) ? `${显客户(p.customer)} · ` : ""}${p.phase}·${p.node}${p.result ? `（${p.result}）` : ""}`;

/**
 * 出一张卡：去重 → buildProposal 收一遍 → 放进 ctx.proposals → 告诉模型还差什么。
 * 一个时：args 里带 targetId / targetName；多个时：targetId 空、带 候选
 */
/** 这一轮出过哪些卡（按 ctx.proposals 这个数组记，一轮一份）：同一个对象同一类只留一张 */
const 出过 = new WeakMap<object, Set<string>>();

async function 出卡(ctx: ToolContext, kind: 项目卡Kind, 客: { id: string; name: string }, 原参: Record<string, unknown>, 补话 = "", 现值?: Record<string, string>): Promise<ToolResult> {
  // 卡和模型看到的是同一份名字，这里一次打好（T-1099）；写库按编号，不用这些字
  const 打 = await 取打码器(ctx.userId);
  const 客户 = { id: 客.id, name: 打.名(客.name, 客.id) };
  const 认 = 客.id || String(原参.projectId || 原参.targetId || ""); // 待我复核并进来的线索没带客户编号，按项目认人
  // 「现在是什么」也下发到浏览器：联系人卡除生日外每格都过，别的卡只过名称和备注（金额这类数字不认作号码）
  const 核 = 核沟通日子(原参, kind, ctx.问题, 原参.日期依据); 原参 = 核.卡; if (核.注) 补话 += `${核.注}。`; const 打现值 = (值: Record<string, string>, cid: string) => Object.fromEntries(Object.entries(值).map(([k, v]) => [k, kind === "contact_update" && k === "remark" ? 打.名(教练文字打码(打, v, cid), cid) : (kind === "contact_update" && k !== "birthday") || /name|remark|名|备注/i.test(k) ? 打.名(v, cid) : v])); // 打码前先按原话核日子（T-1417）
  const args: Record<string, unknown> = !打.要打 ? 原参 : {
    ...原参,
    ...(typeof 原参.targetName === "string" ? { targetName: 打.名(原参.targetName, 认) } : {}),
    ...(原参.候选 ? { 候选: (原参.候选 as 候选[]).map((c): 候选 => {
      const cid = String(c.补?.customerId || c.补?.projectId || c.id);
      return { ...c, 名: 打.名(c.名, cid), 说明: 打.名(c.说明, cid), ...(c.补 ? { 补: { ...c.补, ...("customerName" in c.补 ? { customerName: 打.名(c.补.customerName as string, cid) } : {}), ...(c.补.现值 ? { 现值: 打现值(c.补.现值 as Record<string, string>, cid) } : {}) } } : {}) };
    }) } : {}),
  };
  const 候 = (args.候选 as 候选[] | undefined) ?? [];
  const 键 = `${kind}:${args.要卡点 === true ? "卡点" : ""}:${str(args.targetId) || 候.map((c) => c.id).join(",")}`;
  const 记 = 出过.get(ctx.proposals) ?? new Set<string>();
  if (记.has(键)) return { summary: "已经提过了", data: { note: "这张建议卡已经给出，不要重复提" } };
  const 序 = `${kind}-${ctx.proposals.length}-${str(args.targetId) || "pick"}`;
  const r = buildProposal(序, kind, 客户, args, ctx.b);
  if (!r.ok) return { summary: `建议不合法：${r.error}`, data: { error: r.error } }; if (r.proposal.kind === "project_followup" && str(args.下一步时间) && 卡上实情(r.proposal).还缺.includes("下一步时间")) 补话 += 默认已过话;
  const 签 = await 签出卡负责(ctx.userId, [args.projectId, args.targetId, ...候.flatMap((c) => [c.id, c.补?.projectId])], kind === "contact_update" || kind === "customer_delete" ? [客户.id, ...候.map((c) => c.补?.customerId)] : []); // 先签好再摆卡：签名查库出错时不留半张
  记.add(键); 出过.set(ctx.proposals, 记);
  ctx.proposals.push({ ...r.proposal, ...(现值 ? { 现值: 打现值(现值, 认) } : {}), ...(kind === "lead_verify" && args.步 === "销售认领" && args.targetId ? { 录音: await 将收起的录音数([str(args.targetId)]) } : {}), ...(kind === "customer_delete" && args.targetId ? { 录音: await 删客户录音数([客户.id]) } : {}), ...(kind === "customer_delete" && 删除申请开着() && !是系统管理员({ id: ctx.userId }, await 权限组织()) ? { 走申请: true } : {}), ...签 });
  const { 还缺: miss, 话: 实情话 } = 卡上实情(r.proposal as 项目卡); // 模型只看得到 data：填了什么、还缺什么得写在 note 里，不然它自己编
  const 挑 = 候.length ? `找到 ${候.length} 个，卡上让人挑` : "";
  /*
    回话和卡上对得上（11-19 实操：回话里说了一个卡上候选没有的项目）：模型看到的候选就是卡上的那一份，原样放进返回，
    并说明回答里只能提这几个——别的（已结束、在公海、记不了的，或前面查询里见过的）一概不提
  */
  const 候选清单 = 候.map((c) => (c.说明 ? `${c.名}（${c.说明}）` : c.名));
  const 只提话 = 候.length
    ? `卡上的候选只有这 ${候.length} 个：${候.map((c) => `「${c.名}」`).join("、")}；回答里提到候选只能说这几个，别的一概不提。`
    : str(args.targetName) ? `回答里只说「${str(args.targetName)}」这一个，不要提别的。` : "";
  return {
    summary: `建议：${describeProposal(r.proposal, ctx.b.customer, undefined, ctx.b)}${miss.length ? `（还差 ${miss.join("、")}）` : ""}`,
    data: {
      ok: true, missing: miss,
      note: `${候.length > 1 ? "找到不止一个，卡上列了几个让人自己挑，不要替人选，也不要再调同一个工具。" : 候.length ? "卡上列了它让人自己点选，不要替人选，也不要再调同一个工具。" : `这张卡只指向「${str(args.targetName) || "这一个"}」，卡上换不了，不要说「加错了在卡片上换一下」；不对请人在对话里说是哪一个。`}${miss.length ? "建议卡已给出，留空的人会在卡片上补。" : "建议卡已给出，等人确认。"}${实情话}不要再调同一个工具，回答里说清楚：确认后才会写入。${只提话}${补话}`,
      ...(挑 ? { 挑: 挑, 候选清单 } : {}),
    },
  };
}

/** 一个 → 直接指向它；多个 → 候选（每个带自己的 补）。要挑 = 原来找到不止一个、筛完只剩一个也照候选出，让人自己点 */
function 指向(行: 项目行[], 露: (p: 项目行) => boolean, 补of: (p: 项目行) => Record<string, unknown> = () => ({}), 要挑 = false) {
  const 前 = 行.slice(0, 候选上限);
  if (前.length === 1 && !要挑) {
    const p = 前[0];
    return { 客户: { id: 客户of(p, 露).customerId, name: 客户of(p, 露).customerName }, args: { targetId: p.id, targetName: 显项目名(p), projectId: p.id, ...补of(p) } };
  }
  return {
    客户: { id: "", name: "" },
    args: {
      targetId: "", targetName: "",
      候选: 前.map((p): 候选 => ({ id: p.id, 名: 显项目名(p), 说明: 项目说明(p, 露), 补: { ...客户of(p, 露), projectId: p.id, ...补of(p) } })),
    },
  };
}

async function 字典() {
  const 规则 = await 生效组织规则();
  return { 规则, 字典: 字典of(true, 规则.阶段.出口叫法) as 阶段字典 };
}

const 卡点类型说 = 卡点类型们.filter((t) => t !== "暂无卡点").join("/");
/** 系统提示、工具返回里最多列几个阻碍原因名（字典一般十几个；列太多占提示长度） */
export const 原因名列多少 = 40;

export const 项目写工具: Tool[] = ([
  {
    name: "propose_project_node",
    description: `建议把一个项目推到某个进程、或定结局（线索流失 / 丢单 / 成功交付 / 异常状态）、或终止进程。只出建议卡，人确认后才改。\
目标可以说进程名、出口（如「转商机」「丢单」）、「下一步」或「终止」。线索流失、丢单要写原因；异常状态要给异常类别（不知道就空着，卡上让人选）。`,
    args: `{"project": "项目名或客户名", "projectId": "项目 id，知道就给，可空", "目标": "进程名 / 出口 / 结局 / 下一步 / 终止", "原因": "流失、丢单原因或异常备注，可空", "异常类别": "定异常状态时的类别，可空", "签约日期": "推进到订单时，人在话里明说了「签约 / 签的 / 签合同」是哪一天才填：写成 YYYY-MM-DD，「昨天、上周五」这类说法按系统提示里的日期对照换成具体日期；交期、到货、预计成交、付款这类别的日期不是签约日期；没说、日期写得不对（如 13 月）、是未来的日子都空着，不要猜、不要凑一个", "reason": "一句话理由"}`,
    async run(a, ctx) {
      const 目标 = str(a.目标, 20);
      if (!目标) return { summary: "没说推到哪", data: { error: "目标 必填：进程名、出口、结局、「下一步」或「终止」" } };
      const 找 = await 找项目(ctx, a);
      if (!找.ok) return { summary: 找.话, data: { error: 找.话 } };
      const { 字典: 典 } = await 字典();
      const 认们 = 找.行.map((p) => ({ p, 认: 认目标(目标, 本套位置(p, 典), 典) }));
      const 能 = 认们.filter((x) => x.认.ok);
      if (!能.length) {
        const e = 认们[0].认;
        const 话 = !e.ok ? e.error : "推不过去";
        return { summary: `推不过去：${话}`, data: { error: 找.行.length > 1 ? `找到 ${找.行.length} 个，都推不到「${目标}」：${话}` : 话 } };
      }
      const 类行 = (await 异常类别字典()).filter((c) => c.active), 类们 = 类行.map((c) => c.name);
      const 类 = str(a.异常类别, 30);
      // 聊天里明说了签约日期就预填；格式不对 / 未来的不收（卡上让人补）
      const 日原 = str(a.签约日期, 20);
      const 日 = 日原 && 认签约日期(日原, new Date()).ok ? 日原 : "";
      if (类 && !类们.includes(类)) return { summary: "异常类别不认得", data: { error: `没有异常类别「${类}」，可选：${类们.join(" / ")}` } };
      const 到of = new Map(能.map((x) => [x.p.id, x.认.ok ? x.认.到 : null]));
      const 提示 = await 推进卡提示(能, 类行);
      const 指 = 指向(能.map((x) => x.p), 找.露, (p) => ({ ...提示.财务(p.id), 到: 到of.get(p.id), 从阶段: p.phase, 从节点: p.node, ...(要填签约日期(p.phase, 到of.get(p.id), p.signDate) ? { 要签约日期: true } : {}), ...提示.预告(p.id) }));
      return 出卡(ctx, "project_node", 指.客户, { ...指.args, 目标, 原因: a.原因, 异常类别: 类, 异常类别们: 类们, 签约日期: 日, reason: a.reason, ...(收手写() ? { 手写门槛: await 读原因门槛() } : {}) });
    },
  },
  {
    name: "propose_project_followup",
    description: `建议在一个项目上记一条沟通，同时定下一步（做什么、哪天）。只出建议卡，人确认后才记。\
开了超时回收的线索、商机项目，下一步时间必填。交付结清的项目只能记售后回访（卡上自动带标记，不要下一步）。要顺手新建卡点用 propose_blocker_add。`,
    args: `{"project": "项目名或客户名", "projectId": "项目 id，可空", "type": "沟通方式，默认电话", "content": "沟通内容", "下一步": "下一步计划", "下一步时间": "YYYY-MM-DD 或 YYYY-MM-DD HH:mm，可空；没说钟点就只给日期", "reason": "一句话理由", "日期依据": "员工原话里说下一步时间的那几个字，照抄；没说就不填"}`,
    async run(a, ctx) {
      return 沟通卡(a, ctx, false);
    },
  },
  {
    name: "propose_blocker_add",
    description: `建议给一个项目加一个卡点（卡点跟着一条沟通发布，和项目页「记沟通」里选卡点类型一样）。只出建议卡，人确认后才发。\
卡点类型：${卡点类型说}；影响等级：${影响等级们.join("/")}。阻碍原因必填（一个或几个，尽量用设置里已有的原因名，没有合适的可以写新的，发出去等总管理员审核）；\
卡在哪儿写进沟通内容。`,
    args: `{"project": "项目名或客户名", "projectId": "项目 id，可空", "卡点类型": "${卡点类型说}", "影响等级": "${影响等级们.join("/")}，可空", "阻碍原因": ["阻碍原因名，一个或几个"], "type": "沟通方式，默认电话", "content": "这次沟通内容（卡在哪儿写在这里）", "下一步": "下一步计划", "下一步时间": "YYYY-MM-DD，可空", "日期依据": "员工原话里说时间的那几个字，照抄，可空", "reason": "一句话理由"}`,
    async run(a, ctx) {
      return 沟通卡(a, ctx, true);
    },
  },
  {
    name: "propose_blocker_resolve",
    description: "建议在一个卡点上点「我已完成」。只有认领了这个卡点、自己那份还没完成的人才能确认；所有认领人都完成后卡点才变成已解决。只有最后一个完成的人要写解决方案和结果（记到卡点上），其余人只写一句处理说明（放 result，可空）。只出建议卡，人确认后才改。",
    args: `{"project": "项目名或客户名，可空", "blocker": "卡点编号（BLK…）或描述里的关键词，可空", "solution": "怎么解决的", "result": "解决结果", "reason": "一句话理由"}`,
    async run(a, ctx) {
      const 词 = str(a.blocker, 60);
      let 项目ids: string[] | null = null;
      let 露: (p: 项目行) => boolean = () => false;
      const 项目们 = new Map<string, 项目行>();
      if (str(a.project) || str(a.projectId)) {
        const 找 = await 找项目(ctx, a);
        if (!找.ok) return { summary: 找.话, data: { error: 找.话 } };
        项目ids = 找.行.map((p) => p.id);
        露 = 找.露;
        for (const p of 找.行) 项目们.set(p.id, p);
      }
      if (!项目ids && !词) return { summary: "没说是哪个卡点", data: { error: "给 project 或 blocker（卡点编号 / 描述关键词）" } };
      const 口 = await 开AI口(ctx.userId); // 只给关键词时不走 找项目：别线公海项目的卡点同样不给（T-0803）
      const 卡点们 = await prisma.entBlocker.findMany({
        where: 口.项目下的<Prisma.EntBlockerWhereInput>({
          status: { not: "已解决" },
          ...(项目ids ? { projectId: { in: 项目ids } } : {}),
          ...(词 ? { OR: [{ code: 词 }, { title: { contains: 词 } }, { description: { contains: 词 } }, { reasons: { some: { reason: { name: { contains: 词 } } } } }] } : {}),
        }),
        select: { id: true, code: true, title: true, type: true, description: true, reasons: { select: { reason: { select: { name: true } } } }, status: true, projectId: true, claims: { select: { userId: true, done: true } }, project: { select: 项目列 } },
        orderBy: { createdAt: "desc" },
        take: 候选上限 + 1,
      });
      if (!卡点们.length) return { summary: "没找到没解决的卡点", data: { error: "当前账号能看到的范围里没找到还没解决的卡点" } };
      if (!项目ids) {
        const 可见 = await 看得到的客户(卡点们.map((k) => k.project.customerId));
        露 = (p) => 露客户({ id: ctx.userId }, p, 可见);
      }
      // 同界面的显示名（老卡点用标题，新卡点「类型 · 阻碍原因」）
      const 名of = (k: (typeof 卡点们)[number]) => `${k.code} ${卡点显示名({ title: k.title, type: k.type, 原因们: k.reasons.map((l) => l.reason.name), description: k.description })}`;
      const 我的份 = (k: (typeof 卡点们)[number]) => k.claims.find((c) => c.userId === ctx.userId);
      const 说of = (k: (typeof 卡点们)[number]) => {
        const 我 = 我的份(k);
        return `${显项目名(k.project)} · ${k.status} · ${k.claims.filter((c) => c.done).length}/${k.claims.length}${我 ? (我.done ? " · 我已完成" : " · 我认领了") : ""}`;
      };
      // 我认领了、我那份没完成、别人都完成了 = 我点完成卡点就解决，方案 / 结果必填；其余情况不必填
      const 最后一个of = (k: (typeof 卡点们)[number]) => { const 我 = 我的份(k); return !!我 && !我.done && k.claims.every((c) => c.userId === ctx.userId || c.done); };
      const 补of = (k: (typeof 卡点们)[number]) => ({ projectId: k.projectId, 最后一个: 最后一个of(k), ...客户of(项目们.get(k.projectId) ?? k.project, 露) });
      const 前 = 卡点们.slice(0, 候选上限);
      const args =
        前.length === 1
          ? { targetId: 前[0].id, targetName: 名of(前[0]), projectId: 前[0].projectId, 最后一个: 最后一个of(前[0]) }
          : { targetId: "", targetName: "", 候选: 前.map((k): 候选 => ({ id: k.id, 名: 名of(k), 说明: 说of(k), 补: 补of(k) })) };
      const 客户 = 前.length === 1 ? (() => { const c = 补of(前[0]); return { id: c.customerId, name: c.customerName }; })() : { id: "", name: "" };
      const 不是我 = 前.length === 1 && !(我的份(前[0]) && !我的份(前[0])!.done);
      return 出卡(ctx, "blocker_resolve", 客户, { ...args, solution: a.solution, result: a.result, reason: a.reason },
        不是我 ? "注意：你没认领这个卡点（或你那份已经点过完成），确认时多半会被拒，回答里照实说。" : "");
    },
  },
  {
    name: "propose_payment_add",
    description: "建议给一个项目记一笔回款（日期、金额、币种）。只出建议卡，人确认后才记；记完可以在卡上撤销。",
    args: `{"project": "项目名或客户名", "projectId": "项目 id，可空", "paidAt": "回款日期 YYYY-MM-DD", "amount": 金额, "currency": "币种代码，可空（空 = 看 amount 里写的记号：没写记号或记号也能算本位币 = 本位币，写了别的币种记号 = 按记号）", "reason": "一句话理由"}`,
    async run(a, ctx) {
      const 找 = await 找项目(ctx, a);
      if (!找.ok) return { summary: 找.话, data: { error: 找.话 } };
      const 指 = 指向(找.行, 找.露);
      return 出卡(ctx, "payment_add", 指.客户, { ...指.args, paidAt: a.paidAt, amount: a.amount, currency: a.currency, reason: a.reason });
    },
  },
  {
    name: "propose_payment_delete",
    description: "建议删除一个项目的一笔回款（可按日期、金额缩小）。删了不能恢复。只出建议卡，人确认后才删。",
    args: `{"project": "项目名或客户名", "projectId": "项目 id，可空", "paidAt": "那笔的日期 YYYY-MM-DD，可空", "amount": 那笔的金额，可空, "reason": "一句话理由"}`,
    async run(a, ctx) {
      const 找 = await 找项目(ctx, a);
      if (!找.ok) return { summary: 找.话, data: { error: 找.话 } };
      const 日 = str(a.paidAt, 20);
      const d = 日 ? dayjs(日) : null;
      if (d && !d.isValid()) return { summary: "日期看不懂", data: { error: "paidAt 写成 YYYY-MM-DD" } };
      const 额 = typeof a.amount === "number" ? a.amount : str(a.amount) ? (认金额(str(a.amount)) ?? Number.NaN) : null;
      if (额 !== null && !Number.isFinite(额)) return { summary: "金额看不懂", data: { error: "amount 要是数字" } };
      // 金额里写了币种记号（「$5000」「5万元」）：只找那种币的，别把同数目的别种币那笔拿去删（审查 11-20）
      const 字币 = 金额字带币(a.amount);
      // 回款表不带团队范围：只在上面找到（看得到）的项目里找
      // E-1266：金额遮的项目（公海里的、下级建别人负责的，市场管理 / 渠道运营）：回款金额不给，查回款前先剔掉，不当没这个项目也不露金额
      const 遮们 = await 金额遮的项目ids({ id: ctx.userId }, 找.行.map((p) => p.id));
      const 项目们 = new Map(找.行.filter((p) => !遮们.has(p.id)).map((p) => [p.id, p]));
      const 笔们 = await prisma.entProjectPayment.findMany({
        where: {
          projectId: { in: [...项目们.keys()] },
          ...(d ? { paidAt: { gte: d.startOf("day").toDate(), lte: d.endOf("day").toDate() } } : {}),
          ...(额 !== null ? { amount: 额 } : {}),
          ...(字币 ? { currency: { in: 字币.可为 } } : {}),
        },
        select: { id: true, projectId: true, paidAt: true, currency: true, amount: true },
        orderBy: { paidAt: "desc" },
        take: 候选上限 + 1,
      });
      if (!笔们.length) return { summary: "没找到这笔回款", data: { error: `项目「${await 取打码器(ctx.userId).then((打) => 找.行.map((p) => 打项目名(打, p)).join("、"))}」上没找到对得上的回款` } };
      // 删了不能恢复：日期、金额放前面，项目名放后面（窄屏截也只截项目名；卡上「删除」那格折行，11-20 审查）
      const 名of = (x: (typeof 笔们)[number]) => `${dayjs(x.paidAt).format("YYYY-MM-DD")} ${x.currency} ${x.amount} · ${(() => { const p = 项目们.get(x.projectId); return p ? 显项目名(p) : ""; })()}`;
      const 前 = 笔们.slice(0, 候选上限);
      const 补of = (x: (typeof 笔们)[number]) => ({ projectId: x.projectId, ...客户of(项目们.get(x.projectId)!, 找.露) });
      const args =
        前.length === 1
          ? { targetId: 前[0].id, targetName: 名of(前[0]), projectId: 前[0].projectId }
          : { targetId: "", targetName: "", 候选: 前.map((x): 候选 => ({ id: x.id, 名: 名of(x), 补: 补of(x) })) };
      const 客户 = 前.length === 1 ? (() => { const c = 补of(前[0]); return { id: c.customerId, name: c.customerName }; })() : { id: "", name: "" };
      return 出卡(ctx, "payment_delete", 客户, { ...args, reason: a.reason });
    },
  },
  {
    name: "propose_lead_verify",
    description: `建议对一条在「${有效线索节点}」（或停在潜客培育、正等复核）的线索做验证这一步（初判 / 市场复核 / 销售终验 / 总管理终判 / 销售认领，走到哪步工具自己算）。只出建议卡，人确认后才判。\
判：初判 有效/无效/还需培育（组织隐藏了潜客培育时没有「还需培育」，选了会被拒，请改用跟进计划 / 待办）；市场复核、总管理终判 有效/无效；销售终验 接受/异议；销售认领 继续/退回公海。初判无效要给无效原因；还需培育要给下一步时间和计划内容；异议要写说明。`,
    args: `{"project": "项目名或客户名", "projectId": "项目 id，可空", "判": "这一步的判定", "说明": "说明，可空", "无效原因": "初判无效时的原因，可空", "下一步时间": "还需培育时 YYYY-MM-DD，可空", "计划内容": "还需培育时的计划，可空", "reason": "一句话理由", "日期依据": "员工原话里说下一步时间的那几个字，照抄；没说就不填"}`,
    async run(a, ctx) {
      const me = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, role: true } });
      if (!me) return { summary: "找不到当前账号", data: { error: "找不到当前账号" } };
      const { 字典: 典 } = await 字典();
      const 名 = str(a.project, 60);
      // 复核的人多半看不到销售的项目：除了看得到的，再并上「待我复核的」里名字对得上的
      const 找 = await 找项目(ctx, a, undefined, false, 候选上限 * 20); // 多取些：先判完能不能出卡，再截 候选上限（T-0870）
      const 行: 项目行[] = 找.ok ? [...找.行] : [];
      const 露 = 找.ok ? 找.露 : () => false;
      const 原名们 = new Map<string, string>(), 待我 = await 待我复核的(me, 原名们); // 按原名对，卡和话里是打码名
      const 并 = 待我.filter((x) => !行.some((p) => p.id === x.projectId) && (x.projectId === str(a.projectId, 40) || (!!名 && (原名们.get(x.projectId)?.includes(名) || x.项目.includes(名)))));
      const 在验证 = (p: 项目行) => { const 位 = 本套位置(p, 典); return 位.phase === "线索" && 位.node === 有效线索节点 && !p.result && !p.pooledAt; };
      const 等着的 = await 有等着判的(行.filter(在潜客培育).map((p) => p.id));
      let 潜客话 = "", 候们: { id: string; 名: string; 说明: string; 步: 验证步; 我能: boolean; 客户: { customerId: string; customerName: string } }[] = [];
      for (const p of 行.filter((x) => 在验证(x) || 在潜客培育(x))) {
        if (候们.filter((c) => c.我能).length >= 候选上限) break; const 验 = 在验证(p) || 等着的.has(p.id) ? await 读线索验证(me, { ...p, node: 本套位置(p, 典).node }) : null, 不出 = 在验证(p) ? null : 潜客不出卡话((await 取打码器(ctx.userId)).名(显项目名(p), p.customerId), 验); if (不出) { 潜客话 ||= 不出; continue; }
        const 步 = (验?.待 ?? "初判") as 验证步;
        候们.push({ id: p.id, 名: 显项目名(p), 说明: `${项目说明(p, 露)} · 该${步叫法[步] ?? 步}`, 步, 我能: !!验?.我能, 客户: 客户of(p, 露) });
      }
      for (const x of 并.slice(0, 候选上限)) {
        候们.push({ id: x.projectId, 名: x.项目, 说明: `负责人 ${x.负责人 || "—"} · 该${步叫法[x.步] ?? x.步}`, 步: x.步, 我能: true, 客户: { customerId: "", customerName: "" } });
      }
      候们 = [...候们.filter((c) => c.我能), ...候们.filter((c) => !c.我能)].slice(0, 候选上限); // 我能判的排前面，截掉的先是判不了的
      const 没有话 = 潜客话 || (找.ok ? `「${名 || str(a.projectId)}」现在不在「${有效线索节点}」，或者已经验证完了` : 找.话);
      if (!候们.length) return { summary: 没有话, data: { error: 没有话 } };
      const 判 = str(a.判, 10);
      const { 门, 原因们 } = await 无效原因选项();
      const 无效原因 = str(a.无效原因, 门 ? 200 : 100);
      if (无效原因 && 原因们.length && !原因们.includes(无效原因)) return { summary: "无效原因不认得", data: { error: `无效原因只能选：${原因们.join(" / ")}` } };
      const 隐藏培育 = await 隐藏潜客培育开着();
      const 共 = { 判, 说明: a.说明, 无效原因, ...(门 ? { 手写门槛: 门 } : { 无效原因们: 原因们 }), 隐藏培育, 下一步时间: a.下一步时间, 计划内容: a.计划内容, reason: a.reason, 日期依据: a.日期依据 };
      if (候们.length === 1) {
        const c = 候们[0];
        if (判 && !能判(c.步, 隐藏培育).includes(判)) return { summary: "这一步判不了这个", data: { error: `这条线索现在该「${步叫法[c.步] ?? c.步}」，只能判 ${能判(c.步, 隐藏培育).join(" / ")}` } };
        return 出卡(ctx, "lead_verify", { id: c.客户.customerId, name: c.客户.customerName }, { ...共, targetId: c.id, targetName: c.名, projectId: c.id, 步: c.步, ...带理由(判, c.步, str(a.说明, 理由上限) || str(a.reason, 理由上限)) },
          c.我能 ? "" : `注意：这一步（${步叫法[c.步] ?? c.步}）现在不归你拍板，确认时会被拒，回答里照实说。`);
      }
      return 出卡(ctx, "lead_verify", { id: "", name: "" }, {
        ...共, targetId: "", targetName: "", 步: "",
        候选: await Promise.all(候们.map(async (c): Promise<候选> => ({ id: c.id, 名: c.名, 说明: c.我能 ? c.说明 : `${c.说明}（你现在不能做这一步）`, 补: { ...c.客户, projectId: c.id, 步: c.步, ...带理由(判, c.步, str(a.说明, 理由上限) || str(a.reason, 理由上限)), ...(c.步 === "销售认领" ? { 录音: await 将收起的录音数([c.id]) } : {}) } }))),
      });
    },
  },
  {
    name: "propose_contact_update",
    description: `建议改一位联系人的${Object.values(联系人可改).join("、")}（电话、邮箱、微信不经 AI 改，请人到联系人页改）。只出建议卡，人确认后才改。`,
    args: `{"contact": "联系人姓名", "customer": "所属客户名，可空（同名时缩小）", "改": [{"field": "${Object.values(联系人可改).join("/")}", "value": "新值"}], "reason": "一句话理由"}`,
    async run(a, ctx) {
      const 名 = str(a.contact, 40);
      if (!名) return { summary: "没说是哪位联系人", data: { error: "contact 必填" } };
      const 客户名 = str(a.customer, 60);
      const 选 = { id: true, name: true, position: true, remark: true, gender: true, birthday: true, hobby: true, address: true, customerId: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } } as const;
      const 客户where = 客户名 ? await 客户名或整号(客户名) : null;
      const 条件 = (精确: boolean) => ({ deletedAt: null, name: 精确 ? 名 : { contains: 名 }, ...(客户where ? { customer: 客户where } : {}) });
      // 开关「公海按业务线」开着：别业务线公海客户的联系人不出卡，只能看到客户名（P-公海-21）。在库里先去掉再取前几位，别线同名多也挤不掉本线的（T-1153）
      const 非别 = await 非别线公海客户条件(ctx.userId);
      const 找 = (精确: boolean) => prisma.contact.findMany({ where: 非别 ? { AND: [条件(精确), { customer: { is: 非别 } }] } : 条件(精确), select: 选, take: 候选上限 + 1 });
      let 人们 = await 找(true);
      if (!人们.length) 人们 = await 找(false);
      // 别线公海客户有没有这位联系人，回话一个字都不许不同：不然换着字就能试出名字（T-1153）
      if (!人们.length) return { summary: "没找到这位联系人", data: { error: `当前账号能看到的范围里没找到联系人「${名}」` } };
      const r = buildProposal("probe", "contact_update", { id: "", name: "" }, { 改: a.改, reason: a.reason || "-" }, ctx.b);
      if (!r.ok) return { summary: `建议不合法：${r.error}`, data: { error: r.error } };
      const 改的 = r.proposal.kind === "contact_update" ? r.proposal.改.map((c) => c.field) : [];
      const 人名 = (p: (typeof 人们)[number]) => 公海名打码(p.name, !!p.customer.pool); // 公海客户的联系人姓名、备注、地址按公海规矩打（T-1193）；写库按编号
      const 打值 = (f: string, 值: string, 池: boolean) => (f === "name" ? 公海名打码(值, 池) : f === "remark" || f === "address" ? 公海文字打码(值, 池) : 值);
      const 现值of = (p: (typeof 人们)[number]) => Object.fromEntries(改的.map((f) => [f, 打值(f, String(p[f] ?? ""), !!p.customer.pool)]));
      const 客名 = (p: (typeof 人们)[number]) => 公海名打码(客户显名(p.customer), !!p.customer.pool);
      const 前 = 人们.slice(0, 候选上限);
      if (前.length === 1) {
        const p = 前[0];
        return 出卡(ctx, "contact_update", { id: p.customerId, name: 客名(p) }, { 改: a.改, reason: a.reason, targetId: p.id, targetName: 人名(p) }, "", 现值of(p));
      }
      return 出卡(ctx, "contact_update", { id: "", name: "" }, {
        改: a.改, reason: a.reason, targetId: "", targetName: "",
        候选: 前.map((p): 候选 => ({ id: p.id, 名: 人名(p), 说明: `${客名(p)}${p.position ? ` · ${p.position}` : ""}`, 补: { customerId: p.customerId, customerName: 客名(p), 现值: 现值of(p) } })),
      });
    },
  },
  {
    name: "propose_customer_delete",
    description: "建议删除一位客户（进回收站，联系人、项目、沟通记录一起进，30 天内能在回收站恢复）。只在人明确要删时用。只出建议卡，人确认后才删。",
    args: `{"customer": "客户名", "id": "客户 id，知道就给，可空", "reason": "一句话理由"}`,
    async run(a, ctx) {
      const id = str(a.id, 40), 名 = str(a.customer, 60);
      if (!id && !名) return { summary: "没说删哪位", data: { error: "给 customer（客户名）或 id" } };
      const 因 = await 删除原因原话(a.reason, ctx.问题); if (!因.ok) return { summary: "还缺删除原因", data: { error: 因.error } };
      // 客户名称选填（11-19）：按全称、简称、客户编号都找得到；卡上叫客户显名（落库日志在 deleteCustomers 里写全称或显名）
      const 选 = { ...显名列, pool: { select: { customerId: true } }, _count: { select: { projects: true } } } as const;
      // 别业务线公海客户只给名：不出删除卡，项目数、录音数都不带；在库里先去掉再取前几位，别线同名多也挤不掉本人的（T-1153）
      const 非别 = await 非别线公海客户条件(ctx.userId);
      const 找 = (w: Prisma.CustomerWhereInput) => prisma.customer.findMany({ where: 非别 ? { AND: [w, 非别] } : w, select: 选, take: 候选上限 + 1 });
      const 有 = async (w: Prisma.CustomerWhereInput) => !!(await prisma.customer.findFirst({ where: w, select: { id: true } }));
      // 全称先认、认不到再按包含；「认不认得到」只看给得出候选的那部分，别线有个完全同名的不能把本人名字包含的挤没了（T-1153）
      let 条件: Prisma.CustomerWhereInput = id ? { id } : { name: 名 };
      if (名 && !(id && (await 有(条件)))) 条件 = (await 有(非别 ? { AND: [{ name: 名 }, 非别] } : { name: 名 })) ? { name: 名 } : await 客户名或整号(名);
      const 们 = await 找(条件);
      if (!们.length && !(非别 && (await 有(条件)))) return { summary: "没找到这位客户", data: { error: `当前账号能看到的范围里没找到「${名 || id}」` } };
      if (!们.length) return { summary: "别业务线公海客户只给名", data: { error: "别业务线公海客户只给名，不能在这里删" } };
      const 叫of = (c: (typeof 们)[number]) => 公海名打码(客户显名(c), !!c.pool);
      const 前 = 们.slice(0, 候选上限);
      if (前.length === 1) {
        const 叫 = 叫of(前[0]);
        return 出卡(ctx, "customer_delete", { id: 前[0].id, name: 叫 }, { targetId: 前[0].id, targetName: 叫, reason: a.reason, ...因.带 });
      }
      return 出卡(ctx, "customer_delete", { id: "", name: "" }, {
        targetId: "", targetName: "", reason: a.reason, ...因.带,
        候选: await Promise.all(前.map(async (c): Promise<候选> => ({ id: c.id, 名: 叫of(c), 说明: `${c._count.projects} 个项目`, 补: { customerId: c.id, customerName: 叫of(c), 录音: await 删客户录音数([c.id]) } }))),
      });
    },
  },
] as Tool[]).map(认英文键);

/**
 * 让人挑的候选（T-0668，先筛过权限再进来、截断之前排）：在推的整组排在交付结清的前面，组内最近在跟的在前（按最近在跟排，同 可记沟通项目们）
 */
async function 排候选<T extends { id: string; updatedAt: Date; result: string | null }>(们: T[]): Promise<T[]> {
  if (们.length < 2) return 们;
  const 排好 = 按最近在跟排(们, await 最近在跟们(们.map((p) => p.id), new Date()));
  return [...排好.filter((p) => !p.result), ...排好.filter((p) => p.result)];
}

/** 回话里点项目名最多列 候选上限 个，超出写「等 N 个」 */
const 列几个名 = (打: 名字打码器, 们: 项目行[]) => 们.slice(0, 候选上限).map((p) => 打项目名(打, p)).join("、") + (们.length > 候选上限 ? ` 等 ${们.length} 个` : "");

/**
 * 记沟通 / 加卡点 两个工具共用：下一步时间要不要必填照 项目沟通须知 同一个判断。
 * 组员记（11-19 客户答复）：确认人不是能管这个项目的人（负责人 / 系统管理员），卡上不摆、不要求下一步，落库也不写项目的下一步。
 * 组员记 每个候选都明写 true / false：人在候选里换一个时，补 合进卡里会盖掉上一个的
 */
async function 沟通卡(a: Record<string, unknown>, ctx: ToolContext, 要卡点: boolean): Promise<ToolResult> {
  /*
    只找在推的项目（P-沟通-03：沟通只能挂在推项目——没结局、不在公海、没删；删了的项目本来就查不到）。加卡点卡也是记一条沟通
    （确认时走 记项目沟通Action，企业版已结束、在公海的整条拦下），同一条：已结束 / 公海的不进候选，不然列在前面、挑了也是死路
  */
  /*
    售后回访（11-25，E-283，入口清单 #25）：只记沟通（不加卡点）时，交付结清的项目也进候选——我能在上面记售后回访的（同 能记售后回访），
    卡上带 售后回访: true（锁着标记、不要下一步），确认时 记项目沟通Action 带上标记
  */
  const 带售后 = !要卡点 && 有规矩("麦麦");
  const 候选条件: Prisma.ProjectWhereInput = 带售后 ? { OR: [在推项目条件, { result: { in: 同名们("交付结清") } }] } : 在推项目条件;
  // 多取一些：排序、筛权限都在截断之前，最近改过的几个不能把最近在跟的挤出去
  const 找 = await 找项目(ctx, a, 候选条件, 要卡点, 候选上限 * 5);
  if (!找.ok) return { summary: 找.话, data: { error: 找.话 } };
  const { 规则 } = await 字典();
  const [我, org] = await Promise.all([prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, role: true } }), 权限组织()]);
  const 组员记 = (p: 项目行) => !我 || !能管项目(我, p, org);
  // 仅记录用的不回收时不强制（X-147 待定 6，同 记项目沟通）
  const 要时间 = (p: 项目行) => !组员记(p) && 记沟通要下一步时间(规则, p);
  /*
    加卡点：发不了卡点的项目（组员记、没卡点权限、在公海……同 发布卡点 的判断）不出卡——出了也是死路：卡上去不掉卡点，
    确认时 记项目沟通Action 先查后写整条拦下，沟通也记不上。几个候选的把发不了的剔掉，全剔光了才报错、指路去只记沟通。
    原来找到不止一个的，剔到只剩一个也照候选出、让人自己点（模糊匹配，他说的可能正是剔掉的那个），返回里写明剔掉了哪些，让模型照实说。
    权限和组织只读一次（发卡点判断），每个候选同步判断，和 能发卡点 同一个 能发
  */
  /*
    名字直接对上的主候选也要我能往里记沟通（11-20 审查：和下面兄弟项目、客户页 可记沟通项目们 同一个 能往项目记沟通）：
    看得到、记不了的（比如上级看下属的项目）不出卡——出了确认时 记项目沟通Action 也会拦下。原来找到不止一个的，剔掉后照旧让人挑
  */
  const 组员态 = new Map((await prisma.projectMember.findMany({ where: { userId: ctx.userId, projectId: { in: 找.行.map((p) => p.id) } }, select: { projectId: true, inviteStatus: true } })).map((m) => [m.projectId, m.inviteStatus]));
  /** 交付结清的候选：客户负责人、在不在公海按客户判（一位客户一句） */
  const 售后客们 = new Map<string, Awaited<ReturnType<typeof 售后客户>>>();
  const 取售后客 = async (ids: string[]) => { for (const id of new Set(ids)) if (!售后客们.has(id)) 售后客们.set(id, await 售后客户(id)); };
  if (带售后) await 取售后客(找.行.filter((p) => 是交付(p.result)).map((p) => p.customerId));
  const 售后可记 = (p: { ownerId: string; result: string | null; customerId: string }, 组员状态: string | null | undefined) =>
    !!我 && 带售后 && 是交付(p.result) && 能记售后回访(我, { ...p, ...(售后客们.get(p.customerId) ?? { 客户负责人: null, 客户在公海: true }) }, org, 组员状态);
  const 能记 = (p: 项目行) => !!我 && (是交付(p.result) ? 售后可记(p, 组员态.get(p.id)) : 能往项目记沟通(我, p, org, 组员态.get(p.id)));
  // 加卡点还要再筛 能发：先筛完再截，不然最近在跟、但我只是组员的几个会把我负责的挤掉（T-0711）
  let 行们 = await 排候选(找.行.filter(能记));
  if (!行们.length) {
    const 话 = 找.行.length > 1 ? `找到的这几个项目（${列几个名(await 取打码器(ctx.userId), 找.行)}）都记不了：${沟通不是组员话.replace("这个项目", "这些项目")}` : 沟通不是组员话;
    return { summary: 话, data: { error: 话 } };
  }
  let 剔话 = "";
  let 要挑 = 找.行.length > 1;
  const 判 = 要卡点 && 我 ? await 发卡点判断(我) : null;
  const 能发 = (p: 项目行) => !!判 && !组员记(p) && 判(p);
  if (要卡点) {
    const 剔掉 = 行们.filter((p) => !能发(p));
    行们 = 行们.filter(能发);
    if (!行们.length) {
      const 话 = 找.行.length > 1 ? "找到的这几个项目你都不能新建卡点，只能记沟通（propose_project_followup）" : "你不能在这个项目上新建卡点，只能记沟通（propose_project_followup）";
      return { summary: 话, data: { error: 话 } };
    }
    if (剔掉.length) 剔话 = `另有 ${剔掉.length} 个项目你不能新建卡点，已去掉：${列几个名(await 取打码器(ctx.userId), 剔掉)}。回答里照实说一句；用户说的要是这几个，只能记沟通（propose_project_followup）。`;
  }
  行们 = 行们.slice(0, 候选上限);
  /*
    按名字（或模型自己查来的 id）只对上一个项目，但这位客户名下还有别的、这个人也能记 / 能加卡点的在推项目：
    模型多半是先查了客户、自己挑了一个（11-19 实操：客户名和其中一个项目名一样，「给 X 那个项目加卡点」它直接挑了「X（2）」）。
    卡上换不了项目，所以不替人选：把这几个一起放进候选（同模糊名那条路：同一个 指向、要人点选）。
    记沟通卡同一条（#374 只堵了加卡点）：兄弟项目只认我能往里记沟通的在推项目（和客户页、首页 AI 记沟通卡的 可记沟通项目们 同一个判断），
    加卡点另要发得了卡点（能发）。
    人这一轮的原话点名说了是哪个项目（本轮点名：有它的 id，或它的名字不只是客户名里的一截、也没有同名或更长的兄弟项目一起露出）才直接指向
  */
  if (!要挑 && 行们.length === 1 && 找.露(行们[0])) {
    const p = 行们[0];
    // 先筛能记 / 能加卡点的再截：最近改过的几个要是都不行，别把后面行的挤掉（一位客户的项目不会很多，多取一些）
    const 们 = await prisma.project.findMany({
      where: (await 开AI口(ctx.userId)).项目({ customerId: p.customerId, id: { not: p.id }, ...候选条件 }),
      select: { ...项目列, members: { where: { userId: ctx.userId }, select: { inviteStatus: true } } },
      take: 候选上限 * 5, orderBy: { updatedAt: "desc" },
    });
    if (带售后) await 取售后客([p.customerId]);
    const 能的 = 们.filter((x) => !!我 && (是交付(x.result) ? 售后可记(x, x.members[0]?.inviteStatus) : 能往项目记沟通(我, x, org, x.members[0]?.inviteStatus)) && (!要卡点 || 能发(x)));
    const 同客户 = (await 排候选(能的))
      .map(({ members: _m, ...x }): 项目行 => x)
      .slice(0, 候选上限 - 1);
    if (同客户.length && !本轮点名(p, [p, ...同客户], ctx.问题)) {
      行们 = [p, ...同客户].slice(0, 候选上限);
      要挑 = true;
    }
  }
  // 售后回访：候选里有交付结清的就每个都明写 true / false（同 组员记：人在候选里换一个时，补 合进卡里会盖掉上一个的）；交付结清的不要下一步
  const 有售后 = 行们.some((p) => 是交付(p.result));
  const 指 = 指向(行们, 找.露, (p) => (是交付(p.result)
    ? { 组员记: 组员记(p), 售后回访: true, 下一步版: "" }
    : { ...(要时间(p) ? { 要时间: true } : {}), 组员记: 组员记(p), 下一步版: 能力("project") && !组员记(p) ? 下一步版of(p.id, p) : "", ...(有售后 ? { 售后回访: false } : {}) }), 要挑);
  // 11-19：卡点不再有标题、卡在哪儿；阻碍原因必填，卡上给设置里启用的原因当下拉（也能现打）
  const 原因可选们 = 要卡点 ? await 可选原因们() : [];
  // 不在字典里的原因：卡上标「新增·待审核」，返回里也告诉模型，让它照实说
  const 新的 = 要卡点 ? 清原因们(Array.isArray(a.阻碍原因) ? a.阻碍原因 : typeof a.阻碍原因 === "string" ? [a.阻碍原因] : []).filter((x) => !原因可选们.includes(x)) : [];
  const 原因话 = !要卡点 ? "" : `设置里启用的阻碍原因：${原因可选们.slice(0, 原因名列多少).join(" / ") || "（没有）"}。`
    + 新原因说明(新的);
  return 出卡(ctx, "project_followup", 指.客户, {
    ...指.args,
    type: a.type, content: str(a.content, 2000), 下一步: a.下一步, 下一步时间: 去默认钟点(a.下一步时间) /* T-1445 */, 日期依据: a.日期依据,
    要卡点, 卡点类型: 要卡点 ? a.卡点类型 : "", 影响等级: 要卡点 ? a.影响等级 : "", 阻碍原因: 要卡点 ? a.阻碍原因 : [],
    ...(要卡点 ? { 原因可选们 } : {}),
    reason: a.reason,
  }, 剔话 + 原因话);
}

/** 开着删除申请时删客户工具的说明改一句（T-1087）。每问现算：工具表在模块载入时就摊平了，写成取值器只会算一次 */
export const 按删除开关说 = (t: Tool): Tool => (t.name === "propose_customer_delete" && 删除申请开着()
  ? { ...t, description: t.description.replace("人确认后才删。", "人确认后是提交申请，系统管理员同意后才删；处理前可撤回（本人就是系统管理员时确认后直接删）。") }
  : t);

export const 项目写工具名: ReadonlySet<string> = new Set(项目写工具.map((t) => t.name));
