/**
 * 企业版超时回收（2026-10-24，D-34）：线索、商机阶段的项目在一个节点上太久没跟进，自动回到项目公海。
 * 这里只算日子（界面也引，不能碰 prisma）；扫库、回收、提醒在 lib/project/db.ts 的 公海超时收回。
 *
 * 规矩：
 *   - 老板按节点设最长处理天数，没设的节点不回收；订单阶段、已有结局的、已在公海的都不回收
 *   - 企业版（10-26，清单 C7）：没设的节点按字典的默认天数（7 天）算；设了的按设的，改了以后新的回收日按新天数
 *   - 企业版按项目业务线分两套天数（11-01 清单 C7）：外贸项目先看外贸那套，没单设的节点跟内贸一样；内贸、暂不分配、老数据按内贸
 *   - 起点 = 最近一次「有人管」：建项目、换节点、接手（转让/领取）、客户上记了跟进，取最晚的
 *     超时未跟进自动转（系统轮转）不算接手、不重置（客户 11-19 第 14 题 B），见 是超时自动转痕；主动放弃（豁免）转出同超时转（32H）
 *   - 起算日（10-31，超时回收设置里配，没设 = 不设）：起点早于起算日的一律从起算日算，之前的日子不计入超时
 *   - 起点 + 节点天数 那天还没新动静 → 回收（按自然日，和客户公海一样）
 *   - 下一步时间只提醒、不收回（11-18 客户定）：填没填、过没过都不改回收日，只按节点天数收；到期 / 逾期提醒照旧（lib/enterprise 下 due-notice.ts，只从夜里的钟上发）
 *   - 回收前一天（10-27）：夜扫给负责人一条待办提醒；项目看板、列表标「即将回收」
 */
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { dayjs } from "@/lib/utils";
import type { 组织规则 } from "./org-rules";
import { 团队版字典, 同名们, type 阶段字典 } from "@/lib/project-core/stage-dict";
// system-created.ts 也引这里的 系统（只在函数里用），两边都不在模块顶层用对方的值，互引安全
import { 是仅记录用 } from "./system-created";

export const 超时理由 = "超过进程处理时长没跟进，自动回到项目公海";
/** 企业版手动放回公海时选的「回收原因」（字典）记成「回收原因：X」（10-27） */
export const 回收原因前缀 = "回收原因：";

/**
 * 超时回收是系统做的：节点留痕（ProjectNodeLog.userId）、操作日志记在「系统」名下，不记在谁碰巧打开了页面、或夜扫找的那位老板名下（QA #16）。
 * 两列都不建外键（指向人的列），id 不是真成员；界面上按这个 id 显示「系统」
 */
export const 系统 = { id: "system", name: "系统" } as const;

/**
 * 超时未跟进自动转（lib/enterprise/reply-overdue.ts）记的那行转让留痕：操作人 系统，
 * 原因 =「分配方式：X；超时未跟进自动转（原负责人 … 超时没记有效沟通）」，带这几个字
 */
export const 超时自动转理由 = "超时未跟进自动转";
/**
 * 主动放弃（豁免）转出（32H，lib/enterprise/lead-giveup.ts）记的那行转让留痕原因里带这几个字：操作人 系统，
 * 原因 =「分配方式：X；同事 … 主动放弃（豁免）转给你，原因：…」。挑人、接手人计时都照超时自动转那一套，
 * 所以同样不重置回收起点、不挪超时链的分配基准（是超时自动转痕 一并认它）
 */
const 旧豁免转理由 = "主动放弃（豁免）";
/** T-0737 改名后写的字；老线索上的旧字照认，不然它们的回收日会变 */
export const 放弃转理由 = "按豁免转出";
/** 不算接手、不重置回收起点的转让痕原因字：超时自动转、豁免转出（新旧两种字）。认痕、库里条件、详情页那句 SQL（load.ts 留痕概况）共用这一份 */
export const 不算接手的字们: readonly string[] = [超时自动转理由, 放弃转理由, 旧豁免转理由];

/**
 * 是不是超时自动转那行：它不重置项目超时回收的起点（客户 11-19 第 14 题 B：超时自动轮转不重置超时回收日；手动转让、领取照旧归零）。
 * 认法 = 转让（kind transfer）+ 操作人 系统 + 原因含 超时自动转理由（或 放弃转理由：主动放弃转出同超时转），三样都对上才算，不加列、不迁移：
 *   手动转让 / 分配、领取、导入的操作人是真成员；系统做的别的转让（定时分配到点、市场随客户转）原因里没有这几个字。
 * 只管回收起点：reply-overdue.ts 接手时刻、项目详情的换人记录照常认这一行
 */
export function 是超时自动转痕(l: { kind: string; userId: string; reason: string | null }): boolean {
  return l.kind === "transfer" && l.userId === 系统.id && 不算接手的字们.some((x) => !!l.reason?.includes(x));
}

/**
 * 同 是超时自动转痕 取反，写成库里的条件：算回收起点取「最近一条留痕」时套上。
 * reason 可空：NOT 包三样遇到 reason 为空会算成 NULL、把那行也筛掉（系统做的没原因的转让），所以拆成 OR
 */
export const 算回收起点的留痕 = {
  OR: [
    { kind: { not: "transfer" } }, { userId: { not: 系统.id } }, { reason: null },
    { AND: 不算接手的字们.map((x) => ({ NOT: { reason: { contains: x } } })) },
  ],
} satisfies Prisma.ProjectNodeLogWhereInput;

export type 超时项目 = {
  phase: string;
  node: string;
  result?: string | null;
  pooledAt?: Date | string | null;
  nextStepAt?: Date | string | null;
  /** 项目来源（Project.source）：仅记录用的（X-147）默认不收，见 超时回收日；不给 = 不是 */
  source?: string | null;
};

/** 起点：这几个时间里最晚的那个（建项目、最后一行节点变更 / 转让 / 领取、客户上最后一次跟进），空的跳过 */
export function 超时起点(...时间: (Date | string | null | undefined)[]): Date {
  return 时间
    .filter((t): t is Date | string => !!t)
    .map((t) => new Date(t))
    .reduce((a, b) => (b > a ? b : a));
}

/** 计时真正的起点（当天零点）：max(原来的起点, 起算日)。起算日没设 / 存坏了 = 原来的起点 */
export function 计时起点(规则: 组织规则, 起点: Date | string) {
  const 起 = dayjs(起点).startOf("day");
  const 算 = 规则.超时回收.起算日 ? dayjs(规则.超时回收.起算日).startOf("day") : null;
  return 算 && 算.isValid() && 算.isAfter(起) ? 算 : 起;
}

/**
 * 这个节点按几天收：设了按设的，没设按字典默认（团队版 null = 不收）。项目存的旧名、配置里的旧 key 都认（企业版 10-31 改名）。
 * 线 = 项目业务线（企业版 C7，lib/enterprise/assign-line.ts 项目业务线）：外贸、且外贸那套单设了这个节点 → 外贸的天数；
 * 其余（内贸、暂不分配、老数据、外贸没单设、团队版不传）都按内贸那套（节点天数）
 */
export function 节点超时天数(规则: 组织规则, node: string, 字典: 阶段字典 = 团队版字典, 线?: string | null): number | null {
  const 找 = (们: Record<string, number>) => 们[node] || 同名们(node).map((n) => 们[n]).find(Boolean);
  if (线 === "外贸") {
    const 外贸 = 找(规则.超时回收.外贸节点天数 ?? {});
    if (外贸) return 外贸;
  }
  return 找(规则.超时回收.节点天数) || 字典.默认超时天数 || null;
}

/**
 * 项目超时回收在不在跑（T-1174）：开着，且不是企业版客户三态开着（三态开着时唯一的自动动作是待回收期满进客户公海）。
 * 夜扫和写回收日、发提醒、预演、筛选都认这一个；只在服务端用（企业版() 在浏览器里恒为假）
 */
export function 超时回收在跑(规则: 组织规则): boolean {
  return 规则.超时回收.开 && !(有规矩("项目") && 规则.三态?.开);
}

/** 哪天会被收回（YYYY-MM-DD）；不会被收回 = null。字典不传 = 团队版（没设天数不收）。线 = 项目业务线，外贸按外贸那套天数（C7） */
export function 超时回收日(规则: 组织规则, p: 超时项目, 起点: Date | string, 字典: 阶段字典 = 团队版字典, 线?: string | null): string | null {
  if (!超时回收在跑(规则)) return null;
  if (p.phase !== "线索" && p.phase !== "商机") return null;
  if (p.result || p.pooledAt) return null;
  // 仅记录用的（X-147，还停在潜客培育）：客户「不算在推」，默认不收（也就不发「明天收回」、不进 3 天内回公海、记沟通不预演）；
  // 组织规则 超时回收.仅记录用也回收 打开才照普通项目收
  if (是仅记录用(p) && !规则.超时回收.仅记录用也回收) return null;
  const 天数 = 节点超时天数(规则, p.node, 字典, 线);
  if (!天数) return null;
  // 下一步时间（p.nextStepAt）不参与：只提醒、不收回（11-18）
  return 计时起点(规则, 起点).add(天数, "day").format("YYYY-MM-DD");
}

/**
 * 记沟通要不要强制填下一步时间（开了超时回收，线索 / 商机阶段、没结局的项目要填，记沟通的组员另判）。
 * 仅记录用的（X-147 待定 6，还停在潜客培育）：不回收时（仅记录用也回收 关着）不强制——它本来就不会被收，填了只提醒；
 * 仅记录用也回收 开着照普通项目要。超时回收整个关着本来就不要。source / node 不给 = 不是仅记录用
 */
export function 记沟通要下一步时间(规则: 组织规则, p: { phase: string; result?: string | null; node?: string | null; source?: string | null }): boolean {
  if (!规则.超时回收.开 || p.result) return false;
  if (p.phase !== "线索" && p.phase !== "商机") return false;
  if (是仅记录用({ source: p.source ?? null, phase: p.phase, node: p.node ?? null }) && !规则.超时回收.仅记录用也回收) return false;
  return true;
}

/** 到了回收日就算超时 */
export function 已超时(回收日: string | null, 今: Date | string = new Date()): boolean {
  if (!回收日) return false;
  return dayjs(今).format("YYYY-MM-DD") >= 回收日;
}

/** 回收日是明天（或今天还没扫到）：给负责人提前一天提醒、看板 / 列表标「即将回收」（10-27） */
export function 即将回收(回收日: string | null, 今: Date | string = new Date()): boolean {
  if (!回收日) return false;
  return dayjs(回收日).diff(dayjs(今).startOf("day"), "day") <= 1;
}

/** 回收前一天给负责人的待办提醒标题（同一天同一个项目只提醒一次，按标题查重） */
export function 将回收提醒(项目名: string, 节点: string, 回收日: string): string {
  return `${将回收提醒头(项目名, 节点)}${回收日} 会自动回到线索公海`;
}

/** 提醒标题去掉回收日的那截：记了沟通后按它找这个项目这个节点还没勾的提醒 */
export function 将回收提醒头(项目名: string, 节点: string): string {
  return `项目「${项目名}」在「${节点}」再不跟进，`;
}

/** 标题是不是将回收提醒（认法同 将回收提醒头 的句式：项目名、节点名不含「」） */
export function 是将回收提醒(标题: string): boolean {
  const 头 = 将回收提醒头("\u0000", "\u0001");
  const [前, 中, 后] = 头.split(/[\u0000\u0001]/);
  return 标题.startsWith(前) && 标题.indexOf(中, 前.length) > 前.length - 1 && 标题.includes(后);
}
