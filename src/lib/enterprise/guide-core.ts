/**
 * 场景引导（二阶段 7.1 第一段 + 第二段）的纯逻辑：6 个节点（第二段加系统管理员的「把系统配齐」）、按角色出、触发条件、文案。
 * 不碰库、不看时间：老用户只靠 User.guideSeen 标记判（迁移给已有账号打标，导入成员打标，新建没标记就弹）。
 * 客户端组件也 import 这份，所以不能 import prisma。
 */
export type 引导节点id = "import" | "project" | "assign" | "review" | "ai" | "admin-setup";
/** admin-setup 排最前：系统管理员在设置页先看到配齐卡；其余节点的路径各不相同，互不抢位 */
export const 全部节点: readonly 引导节点id[] = ["admin-setup", "import", "project", "assign", "review", "ai"];

export type 引导身份 = {
  /** 只读业务角色（只读管理员等，不兼总管理）：不出需要写的节点 */
  只读: boolean;
  /** 能分配线索（总管理、销售管理） */
  能分配: boolean;
  /** 管理角色（总管理、销售管理、只读管理员）：看复盘 */
  看复盘: boolean;
  /** 能管设置的系统管理员（是系统管理员、没勾「不管设置」）：出「把系统配齐」 */
  系统管理员: boolean;
};
export type 引导事实 = { 客户数: number; 项目数: number; 待分配数: number; 有AI: boolean; 有第二成员: boolean; 已设角色: boolean };

/** 仅详情 = 只在 路径/xxx 的详情页出，列表页本身不出（企业版没有 /projects 入口，项目在客户详情里） */
export const 引导文案: Record<引导节点id, { 路径: string; 标题: string; 说明: string; 仅详情?: true }> = {
  "admin-setup": { 路径: "/settings", 标题: "先把系统配齐", 说明: "还没加第二位成员，或还没给成员设业务角色。到设置里的成员、组织架构把人和角色配好，其他人才能开始用。" },
  import: { 路径: "/customers", 标题: "先把客户放进来", 说明: "还没有客户。可以从 Excel 导入，也可以手动新建一个。" },
  project: { 路径: "/customers", 仅详情: true, 标题: "推进你的第一个项目", 说明: "在客户详情里选中一个项目，把它推进到下一个阶段，进度就会记下来。" },
  assign: { 路径: "/leads", 标题: "有新线索等着分配", 说明: "把线索分给合适的同事，对方会收到通知。" },
  review: { 路径: "/overview", 标题: "这里是复盘看板", 说明: "团队的线索、项目和跟进情况都汇总在这一页。" },
  ai: { 路径: "/dashboard", 标题: "试试首页 AI", 说明: "在首页直接问一句，比如「今天先跟谁」，它会给出建议。" },
};
export const 跳过文案 = "跳过";

function 角色出(节点: 引导节点id, 身: 引导身份): boolean {
  switch (节点) {
    case "admin-setup":
      return 身.系统管理员;
    case "import":
    case "project":
      return !身.只读;
    case "assign":
      return 身.能分配 && !身.只读;
    case "review":
      return 身.看复盘;
    case "ai":
      return true;
  }
}
function 条件成立(节点: 引导节点id, 事: 引导事实): boolean {
  switch (节点) {
    case "admin-setup":
      return !(事.有第二成员 && 事.已设角色);
    case "import":
      return 事.客户数 === 0;
    case "project":
      return 事.项目数 > 0;
    case "assign":
      return 事.待分配数 > 0;
    case "review":
      return true;
    case "ai":
      return 事.有AI;
  }
}
function 路径对上(路径: string, 节点: 引导节点id): boolean {
  const { 路径: p, 仅详情 } = 引导文案[节点];
  return 仅详情 ? 路径.startsWith(p + "/") : 路径 === p;
}

/**
 * 这个节点「已经算完成」：条件不成立（此刻对这个人不适用）就不用点跳过，也不会再出现。让 guideSeen 能翻成 true，
 * 不会因为条件一直不成立（没有项目的销售、没有待分配线索、没配 AI、库里已有客户）而永远挂着、每次切页多查库。
 */
export function 已完成(节点: 引导节点id, 事: 引导事实): boolean {
  return !条件成立(节点, 事);
}

/** 这个人在这个路径上该看到哪个节点（没有 = null）。已跳过的不再出 */
export function 选节点(路径: string, 身: 引导身份, 事: 引导事实, 已跳过: ReadonlySet<string>): 引导节点id | null {
  for (const n of 全部节点) {
    if (已跳过.has(n) || 已完成(n, 事)) continue;
    if (角色出(n, 身) && 条件成立(n, 事) && 路径对上(路径, n)) return n;
  }
  return null;
}
/** 这个人一共会出哪几个节点（不看条件）。用来判断「全跳完了」 */
export function 角色节点们(身: 引导身份): 引导节点id[] {
  return 全部节点.filter((n) => 角色出(n, 身));
}
export function 拆已跳过(s: string | null | undefined): Set<string> {
  return new Set((s ?? "").split(",").map((x) => x.trim()).filter(Boolean));
}
