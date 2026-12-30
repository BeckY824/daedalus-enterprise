/**
 * 企业版项目模式的左栏（10-29 客户定稿；12-25 改版分组）：常用 首页 / 客户 / 公海 / 复盘，业务工作台 渠道 …。
 * 客户原话：「联系人划掉了，不再是根目录，新增联系人放到客户里」。
 * 11-12 客户详情合并第 3 批去掉「项目」这一项（用户：「项目页就去掉了，因为我们把客户和项目页合并了」）：
 * 只去入口，/projects、/projects/<id>、/projects/handover 等路由都留着（旧链接、通知不 404）；复盘页的卡片、链接照旧指 /projects。
 * 市场成员、市场管理也只有「客户」（X-107 用户 11-12 定）：他们的客户页就是原来项目页给他们的那套只读视图（customers/page.tsx）
 *
 *   - 复盘 = /overview（原来叫「数据」，10-29 叫过「看板」；定稿 -2 版改叫「复盘」），页头也叫「复盘」
 *   - 公海 = /pool（P7 统一公海：客户公海 + 项目公海一张表）；客户页、项目页带 pool=1 的老链接服务端转过去
 *   - 跟进、新线索、联系人不进左栏：路由都留着，⌘K 搜得到；新线索、跟进的入口在项目页页头，
 *     联系人在客户档案里加（左栏亮「客户」）
 *
 * 只给 企业版() && projectMode 用；别的版本的左栏照旧在 AppShell 里拼。纯函数，不碰界面，好测。
 */

/** P7 统一公海（10-29）；之前指客户页的公海页签 /customers?pool=1 */
import { 页面没装 } from "@/lib/pack-keys";
export const 公海入口 = "/pool";

export type 根目录图 = "首页" | "复盘" | "渠道" | "公海" | "客户" | "项目" | "开票" | "教练台" | "能力矩阵" | "话术" | "发货";

/** 财务开票列表（E-593 一）：只给财务和系统管理员（packs/finance/lib/invoice-list.ts 能用开票列表），左栏最后一项 */
export const 开票入口 = "/invoicing";
/** 发货待办（T-1056）：生产、发运名单里的人和系统管理员；没有业务角色的岗位账号登录只有这一页 */
export const 发货待办入口 = "/shipping";
/** 销售管理工作台（二阶段 6.3）：功能开关开着、且是销售管理 / 总管理 / 系统管理员 / 销售教练 / 管理员才有这一项；开关关着没有入口，地址直开说「还没打开」 */
export const 教练台入口 = "/coach-desk";
/** 能力矩阵（二阶段 6.3 第四块）：能力打分开关开着、且有资格看（同销售管理工作台）才有这一项；开关关着没有入口，地址直开 404 */
export const 能力矩阵入口 = "/skill-score";
/** 话术库（6.3，12-11）：功能开关开着才有，名单里的角色可见（script-roles.ts；只因勾了录音确认角色的人也有，直达待确认）；左栏最后一项 */
export const 话术库入口 = "/script-library";
export type 根目录 = {
  /** 链接去哪、也是亮哪一项的键 */
  key: string;
  label: string;
  图: 根目录图;
  /** 挂「要跟」那个红数（原来挂在「项目」上；11-12 C1 挪到「客户」，口径不变，56px 图标态的角标同一个） */
  挂要跟?: true;
  /** 左栏分组（12-25）：没给 = 上面常用那组；业务工作台 = 下面那组。只分位置，谁看得到哪项不变 */
  区?: "业务工作台";
};

/**
 * 左栏五项（财务和系统管理员多一项「开票」）。客户叫法跟着业务配置（客户 / 学员…）。
 * 12-25 分组：常用（首页、客户、公海、复盘；「消息」那一行外壳插在首页后面）在上，其余归「业务工作台」
 */
export function 企业版根目录(客户叫法: string, 有开票: boolean | "财务" = false, 有话术库 = false, 有教练台 = false, 有能力矩阵 = false, 有发货待办 = false): 根目录[] {
  const 台 = "业务工作台" as const;
  const 全: 根目录[] = [
    { key: "/dashboard", label: "首页", 图: "首页" },
    { key: "/customers", label: 客户叫法, 图: "客户", 挂要跟: true },
    { key: 公海入口, label: "公海", 图: "公海" },
    { key: "/overview", label: "复盘", 图: "复盘" },
    { key: "/channels", label: "渠道", 图: "渠道", 区: 台 },
    ...(有开票 ? [{ key: 开票入口, label: 有开票 === "财务" ? "财务" : "开票", 图: "开票" as const, 区: 台 }] : []),
    ...(有发货待办 ? [{ key: 发货待办入口, label: "发货待办", 图: "发货" as const, 区: 台 }] : []),
    ...(有教练台 ? [{ key: 教练台入口, label: "教练台", 图: "教练台" as const, 区: 台 }] : []),
    ...(有能力矩阵 ? [{ key: 能力矩阵入口, label: "能力矩阵", 图: "能力矩阵" as const, 区: 台 }] : []),
    ...(有话术库 ? [{ key: 话术库入口, label: "话术库", 图: "话术" as const, 区: 台 }] : []),
  ];
  return 全.filter((x) => !页面没装(x.key));
}

const 在 = (pathname: string, k: string) => pathname === k || pathname.startsWith(k + "/");

/**
 * 当前地址亮哪一项。不在左栏的页挂到它的入口那一项上，左栏总有一项亮着，人知道自己在哪条线上：
 *   项目（11-12 并进客户详情，左栏不再有「项目」）、新线索、跟进 → 客户（原来亮「项目」，跟着它一起挂到客户上）；联系人 → 客户（联系人在客户档案里加）
 * /pool 和客户列表带着 pool=1（老链接，服务端转去 /pool）都是公海；客户档案页认不出是不是公海里的，亮「客户」。
 * 认不出的路径返回 null，交给 AppShell 按原来的办法算（设置、反馈之类）。
 */
export function 企业版亮项(pathname: string, pool: string | null): string | null {
  if (pathname === "/customers" && pool === "1") return 公海入口;
  // 消息页：左栏亮的是铃铛那一行，别的项都不亮
  if (在(pathname, "/messages")) return "/messages";
  if (在(pathname, "/customers") || 在(pathname, "/contacts")) return "/customers";
  if (在(pathname, "/projects") || 在(pathname, "/leads") || 在(pathname, "/follow-ups/plans")) return "/customers";
  for (const k of ["/dashboard", "/overview", "/channels", 公海入口, 开票入口, 发货待办入口, 教练台入口, 能力矩阵入口, 话术库入口]) if (在(pathname, k)) return k;
  return null;
}

/**
 * 网页版标签页标题用的页名（「公海 · 产品名」）。不在左栏的几页也写上自己的名字，不跟着亮项叫「项目」。
 * 认不出的返回空串，不碰标题。
 */
export function 企业版页名(pathname: string, pool: string | null, 客户叫法: string, 开票叫财务 = false): string {
  if (pathname === "/customers" && pool === "1") return "公海";
  if (在(pathname, "/messages")) return "消息";
  if (在(pathname, "/leads")) return "新线索";
  if (在(pathname, "/follow-ups/plans")) return "跟进";
  if (在(pathname, "/contacts")) return "联系人";
  if (在(pathname, "/settings")) return "设置";
  if (在(pathname, "/projects/handover")) return "离职交接";
  if (在(pathname, "/objections")) return "转让与合并异议";
  if (在(pathname, 教练台入口)) return "销售管理工作台";
  if (在(pathname, 能力矩阵入口)) return "能力矩阵";
  if (在(pathname, "/projects/attach")) return "重复客户处理";
  // 项目页亮「客户」（左栏没有「项目」了），标签页标题照旧叫「项目」
  if (在(pathname, "/projects")) return "项目";
  const k = 企业版亮项(pathname, pool);
  return 企业版根目录(客户叫法, 开票叫财务 ? "财务" : true, true, true, true, true).find((x) => x.key === k)?.label ?? "";
}
