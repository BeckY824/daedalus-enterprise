/**
 * 首页粘贴直写 · 第二步（Even E-1084，12-08）：第一步直写把跟进真写成之后，把沟通里客观说到的项目画像字段补进去，
 * 企业版两步都不代推（T-0662）：必填齐了只问一句；设了每步都问的项目第一步就不写。别的版本补完按必填推一格。全部复用现成的：
 *   - 抽字段 = 沟通保存后「补画像」那套（lib/project/profile-suggest.ts 取画像建议：只从字典启用项里选、每条带来源句）；
 *   - 写入 = 补画像卡的确认链（做项目卡 → 改项目画像：只有项目负责人能改、字典校验、留痕、按必填推进 + 权限都在里面）；
 *   - 撤销 = 画像卡的逐项退回（操作记录里那条 ai_apply 的「画像」明细，撤回画像卡；写入后又改过的项不退）。
 *
 * 两个开关（能力目录和设置开关表里都有），读法和第一步（home-paste-direct-write，没设 = 关）**相反**：
 *   - home-paste-autofill：没设 = 开，显式 false 才关；
 *   - home-paste-autoadvance：没设 = 开，显式 false 才关（关着 = 补画像这一下不顺带推进；只在非企业版起作用，企业版看项目选的档）。
 * 读法 = 能力(键)：付费项（T-0814），没设就开、显式 false 关；授权文件没含这一项 = 关。
 * 不看日期，只看开关。
 *
 * 只在第一步直写真的写成之后才跑（apply.ts 的 applyProposal 在 来源 = "粘贴直写" 且跟进写成后调这里）。
 * 规矩：只补空（现值有值的整条丢，覆盖 / 多选追加都不做）；原话在沟通里对不上的不写、回执里点名；等模型时节点变了只填不推；每次写入记一条 ai_apply 留痕（来源：粘贴直写、每项旧值 → 新值）；
 * 带了自动推进就不给撤（推不回去，照实说，同画像卡）；这里任何一步出错都只当没补，不影响已经写成的跟进。
 * 第一道开关跟着入口自己的直写开关走（入口参数，默认首页）：入口 = 首页 判 home-paste-direct-write；入口 = 飞书 判 飞书直写开着()
 * （飞书只开飞书直写、没开首页直写时，第二步照样跑；首页开关不管飞书）。写前确认、视图中跳过两道不分入口。
 * 入口无关：首页走 applyProposal；飞书入口（feishu-direct.ts）把「写跟进」成功后同样调 粘贴直写后续 即可。
 */
import { prisma } from "../prisma";
import { 读能力开关 } from "../capability-store";
import { 能力, 新功能开着 } from "../capability";
import { 能力表 } from "../capability-data";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 直写功能键, 写前确认键 } from "./direct-write";
import { 取画像建议, 原话在 } from "../project/profile-suggest";
import { 做项目卡, type 项目卡落库, type 项目卡撤销 } from "./apply-project";
import { 端口 } from "@/packs/agent-ports";
import type { BusinessConfig } from "../business-config";
import { 读放权档, 推进问 } from "../project/ai-level";

export const 自动填入键 = "home-paste-autofill";
export const 自动推进键 = "home-paste-autoadvance";

/** 没设算开，显式 false 才关（与第一步「默认关」相反）；付费项，有授权文件但没含 = 关（T-0814） */
export const 自动填入开着 = () => 能力(能力表.自动填入);
export const 自动推进开着 = () => 能力(能力表.自动推进);

type 我 = { id: string; name: string; role: string };

export type 后续结果 = {
  /** 一句话，接在回执后面 */
  话?: string;
  /** 原话对不上、没自动填的那一句（首页卡、飞书卡单独露出来） */
  没填?: string;
  /** 必填齐了要不要往下推的那一句（T-0662） */
  问?: string;
  项目?: string;
  /** 这次补进去的每一项（旧文 → 新文），和画像卡回执同形状 */
  画像项?: { 键: string; 名: string; 旧文: string; 新文: string }[];
  /** 带推进时没有；有 = 在操作记录里能逐项退回 */
  可撤?: boolean;
  推进?: string;
  /** 画像卡的撤销凭据（逐项退回用，走 undoProposal 的 project_profile）；带推进时没有 */
  撤销?: 项目卡撤销;
};

export async function 粘贴直写后续(我: 我, 入: { 跟进id: string; 业务: BusinessConfig; 入口?: "首页" | "飞书" }): Promise<后续结果> {
  try {
    /*
      不信客户端带来的「来源」标记（它只是浏览器传的参数）：服务端自己再判三道，任一不满足就当没这回事——
      本入口的直写开关没开（首页 / 飞书各看各的）；写前确认开着（这次本该是人点的确认）；切换视图中（只读预览，同 认客户）。
    */
    if (!((入.入口 ?? "首页") === "飞书" ? 端口.飞书直写开着() : 新功能开着(直写功能键))) return {};
    if (读能力开关(写前确认键) === true) return {};
    if (await 视图中跳过()) return {};
    const 沟通 = await prisma.followUp.findFirst({ where: { id: 入.跟进id }, select: { id: true, content: true, projectNode: { select: { projectId: true } } } });
    const 项目id = 沟通?.projectNode?.projectId;
    if (!沟通 || !项目id) return {};
    const 档 = await 读放权档(项目id);
    if (档 === "每步都问") return {};
    // 没填进字段也可能齐了（只差这条沟通）：照样问一句（T-0662）
    const 只问 = async (话 = ""): Promise<后续结果> => {
      const 问 = 档 ? await 推进问(我, 项目id) : undefined;
      return 话 || 问 ? { 话: [话, 问].filter(Boolean).join("；"), 项目: 项目id, ...(话 ? { 没填: 话 } : {}), ...(问 ? { 问 } : {}) } : {};
    };
    if (!自动填入开着()) return await 只问();
    // 节点在发给模型之前记下：等的时候有人推过或退过，只填不推
    const 原节点 = await prisma.project.findUnique({ where: { id: 项目id }, select: { phase: true, node: true } });
    // 非项目负责人 / 公海里的项目 / 模型没开 / 没有可补的 → 卡 = null（取画像建议 里判，权限同补画像）
    const { 卡 } = await 取画像建议(我, 项目id, 沟通.id, true);
    if (!卡) return await 只问();
    // 只补空：覆盖和多选追加（现值有值）整条丢；留下的都是原来为空的项
    const 空的 = 卡.条们.filter((c) => !c.覆盖);
    const 条们 = 空的.filter((c) => 原话在(沟通.content, c.来源)).map((c) => ({ ...c, 勾: true }));
    // 原话对不上的不直接写；这个入口没有建议卡，回执里点名，让人自己去填
    const 没对上 = 空的.filter((c) => !原话在(沟通.content, c.来源)).map((c) => c.名);
    const 待人 = 没对上.length ? `${没对上.join("、")}在沟通原话里对不上，没自动填，要填请到项目画像里填` : "";
    const 只点名 = (话: string) => 只问(待人 ? 话 : "");
    if (!条们.length) return await 只点名(`沟通已记下；${待人}`);
    // 企业版常规自动一律不代推（T-0662），齐了只问一句
    const 推 = !档 && 自动推进开着();
    // 等模型那十几秒里改成每步都问的，不写
    if (档 && (await 读放权档(项目id)) === "每步都问") return {};
    const r: 项目卡落库 = await 做项目卡({ ...卡, 条们 }, 我, 入.业务, { 来源: "粘贴直写", ...(推 ? {} : { 不推进: true }), ...(原节点 ? { 原节点 } : {}) });
    if (!r.ok) return await 只点名(待人);
    // 回执只用做项目卡实际写入的项（读回后的值）；没给就当没补，不拿「想补的」冒充
    const 项 = r.画像项;
    if (!项?.length) return await 只点名(待人);
    const 可撤 = !!r.撤销;
    const 问句 = 档 && !r.节点变了 ? await 推进问(我, 项目id) : undefined, 问 = 问句 ? `；${问句}` : "";
    // 照实说：推进了 / 留痕没落上 = 这次不能撤，不悄悄推；改错了去项目画像里自己改
    const 尾 = 可撤 ? "；不对的话在操作记录里逐项退回" : r.推进 ? "；已按规则推进，这次自动填入不能撤销，要改去项目画像里改" : "；这次自动填入不能撤销，要改去项目画像里改";
    return {
      话: `自动填入项目画像：${项.map((x) => `${x.名}（—→${x.新文}）`).join("、")}${尾}${r.节点变了 ? "；节点刚变过，这次只填字段、没有推进" : ""}${待人 ? `；${待人}` : ""}${问}`,
      ...(待人 ? { 没填: 待人 } : {}),
      项目: 项目id,
      画像项: 项,
      可撤,
      ...(r.推进 ? { 推进: r.推进 } : {}),
      ...(r.撤销 ? { 撤销: r.撤销 } : {}),
      ...(问句 ? { 问: 问句 } : {}),
    };
  } catch (e) {
    console.warn("[粘贴直写·自动填入] 失败（已忽略，跟进已写成）：", e instanceof Error ? e.message : e);
    return {};
  }
}
