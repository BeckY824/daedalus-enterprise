import type { BusinessConfig } from "../business-config";
import type { 公海页面筛选, 页面客户筛选 } from "../ai-page-filters";
import type { Proposal } from "./proposals";

/** 工具执行时带的上下文（从 tools.ts 挪出，给文件行数让路） */
export type ToolContext = {
  userId: string;
  userName: string;
  /** 网页对话（不是飞书代人跑）：计划缺方式按习惯填，飞书没说方式照旧记「其他方式」（T-1249、T-1553） */
  网页?: boolean;
  页面筛选?: 页面客户筛选;
  /** 客户页上还有一样筛选没带上：范围话里要照实说 */
  页面未带上?: boolean;
  /** 程序直答问回款（payment-direct.ts）时接走算合计用到的料 */
  收回款?: (料: import("@/lib/pack-slots").回款料) => void;
  /** 公海页上的筛选（T-0828，pool-page-scope.ts 认）；空对象 = 人在公海页、没筛 */
  公海筛选?: 公海页面筛选;
  /** 公海页上没算进来的筛选叫什么：工具查的时候记，runAgent 在答案末尾说明 */
  没算进来的筛选?: string[];
  /** 数跟进时（T-0840，follow-mine.ts）：人要按内容分组、实际按什么分的；这次算的是谁记的（末尾那句）。工具查的时候记，runAgent 在答案开头、末尾说明 */
  跟进换分组?: string;
  跟进算的是谁?: Set<string>;
  /** 末尾补的复盘页同一时段的数（follow-board.ts） */
  跟进复盘?: Set<string>;
  /**
   * 在哪一页问的（页面范围的「表」：客户 / 公海 / 项目……）。首页、没带页面的入口为空。
   * 找客户的默认范围按它定（P-看-03，反馈第 1 批 1B）：公海页默认看公海，其余没有客户页筛选的入口默认只看我负责的
   */
  页面?: string;
  /**
   * 人这一轮的原话（不拼附件、不含前几轮；runAgent 的 原话）。项目类写工具判断「人是不是点名说了是哪个项目」用（project-tools.ts 本轮点名）：
   * 没点名、客户名下还有别的项目时列候选，不让模型替人挑。不给 = 当没点名
   */
  问题?: string;
  /** 这一问带着页面上下文（悬浮面板）；首页聊天不带（T-1899） */
  带页面?: boolean;
  /** 最近 3 轮员工自己的问句（不带 X³ 的回答）：核计划日期的出处用（plan-date-said.ts） */
  前问?: string[];
  /** 这一轮查回款漏带名字已经退回过一次（named-project.ts 漏带名字） */
  回款退过?: boolean;
  b: BusinessConfig;
  /** 已读过的记录编号偏移，保证多次读取时编号不重复 */
  recordOffset: number;
  /** 这一轮攒下的写入提议。工具只往里放，落库要人在卡片上点确认 */
  proposals: Proposal[];
  /** 这一轮模型已经看到过下一步的项目（查客户 / 查项目回过的），改期标记只认见过的（T-1373） */
  见过下一步?: Set<string>;
  /** 这一轮说过改期的计划卡（卡 id → 标记）：哪张真带标记按整批重算（plan-order 归改期，T-1418） */
  说改期?: Map<string, import("@/lib/agent/plan-to-project").改下一步标记>;
  /** 这段对话的同名客户序号表（enterprise/same-name.ts）：上一问带回来的接着用 */
  同名?: Map<string, string[]>;
  /** 只读的人这一轮要 AI 记 / 改 / 删，模型调了 say_read_only（设计语言 HC-2b）：回答里带一个固定标记，界面出一行带锁的说明 */
  拒了写?: boolean;
  /**
   * 号码脱敏器。共享工作区打码，自部署原样返回（lib/shared-ws/current.ts）。
   *
   * **2026-09-19 补上的洞**：那个脱敏器的注释写着「客户列表、联系人、记录页
   * 三处共用同一个出口」——而 AI 工具是没人接上的**第四个出口**。
   * 网页那个共享工作区是多个团队共用一套账号密码进来的，表格里显示 `139****1111`，
   * 问一句 AI 却能拿到完整号码，而且它还会原样写进回答、写进对话存档。
   * 数据多半是编的，但一串 11 位数字在截图和录屏里与真号无从分辨。
   *
   * 不给就是不打码（自部署实例、单测）——那也是 `号码脱敏器()` 在非多租户下的行为。
   */
  号?: <T extends string | null>(p: T) => T;
  /** 按客户版出口（T-0527）：只因市场下级建过项目才看得到的客户，号码一律藏；其余同 号。客户号码出口都走它（tools.ts 脱敏客户），不给 = 按 号 */
  按客户?: (customerId: string | null | undefined) => <T extends string | null>(p: T) => T;
};

/**
 * 工具上下文的号码出口（号 + 按客户）：首页 AI（run.ts）和 MCP（mcp/tools.ts）都过这一个，不各写一份（T-0527）。
 * 不走 cookie 的入口（MCP 令牌）传 userId；隔级才看得到的客户范围按当前请求的身份算（MCP 路由已用 以谁的身份 包住）。
 */
export async function 带号码出口<B extends Omit<ToolContext, "号" | "按客户">>(基础: B, userId?: string): Promise<B & Pick<ToolContext, "号" | "按客户">> {
  const { 号码脱敏器按客户全集 } = await import("@/lib/biz-core/phone-mask");
  const 按 = await 号码脱敏器按客户全集(userId);
  return { ...基础, 号: 按(null), 按客户: 按 };
}
