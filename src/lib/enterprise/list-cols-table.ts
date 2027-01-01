/**
 * 列表默认显示列（1214A，T-0171 第 2 条；E-1095 第 2 条选 A）：系统管理员在设置里按业务角色设一套「默认显示哪几列」，
 * 每个人在此基础上自己调（DataList 的「列」设置存在各人浏览器里，调过的人不受影响）。
 *
 * 纯数据和纯函数（设置页客户端组件也 import）：别在这里 import 服务端模块。读库、按人算在 list-cols.ts。
 *
 * 存法：Setting `enterprise.list_default_cols`，{ 列表: { 全员 | 业务角色: [列键…] } }，只存设过的；没设 = 不存。
 * 一人几个角色取哪套：按 角色优先 第一个设过的角色；都没设过用「全员」那套；都没设 = null（列表照旧）。
 * 列键 = DataList 里那一列的 key（有 存键 的写 key，DataList 两个都认）；常驻列（名字、操作）不进来，永远显示。
 */
import { 是业务角色, type 业务角色 as 业务角色类型 } from "@/lib/role-policy";
import type { 字段名 } from "@/lib/biz-core/field-perm-table";

export const 列表默认列key = "enterprise.list_default_cols";

export type 列项 = { 键: string; 名: string; 字段?: 字段名; /** 要哪个功能开关开着，设置里才列这一列（目录不删键、已存的键保留，只是关着时不出勾） */ 要开关?: "market_judge" };
export type 列表目录项 = { 名: string; 页: string[]; 列: 列项[]; 说明?: string };

/** 项目页和新线索页同一套列；DataList 的 页 键不同（见 ProjectsView） */
const 项目列: 列项[] = [
  { 键: "customer", 名: "客户" },
  { 键: "phase", 名: "阶段" },
  { 键: "node", 名: "进程" },
  { 键: "nextStepAt", 名: "下一步时间" },
  { 键: "amount", 名: "金额" },
  { 键: "level", 名: "级别" },
  { 键: "projTag", 名: "项目标签" },
  { 键: "stockStatus", 名: "备货状态" },
  { 键: "logisticsStatus", 名: "物流状态" },
  { 键: "trackingNo", 名: "物流单号" },
  { 键: "replyAt", 名: "指定回复" },
  { 键: "expectedDealAt", 名: "预计成交日期" },
  { 键: "age", 名: "已立项" },
  { 键: "source", 名: "渠道" },
  { 键: "createdAt", 名: "创建时间" },
  { 键: "owner", 名: "负责人" },
  { 键: "recycleAt", 名: "回公海日" },
  { 键: "updatedAt", 名: "最近更新" },
];

/** 五个列表（企业版的列）。键要和各 View 里的列 key 对上：tests/ent-list-cols-table.test.ts 逐个在源码里找 */
export const 列表目录: Record<string, 列表目录项> = {
  customers: {
    名: "客户",
    页: ["customers"],
    列: [
      { 键: "customerNo", 名: "客户编号" },
      { 键: "phone", 名: "联系电话", 字段: "电话" },
      { 键: "projectNode", 名: "当前节点" },
      { 键: "projectCount", 名: "项目数" },
      { 键: "triState", 名: "回收状态" },
      { 键: "custStatus", 名: "客户状态", 字段: "跟进状态" },
      { 键: "expectedSignAt", 名: "预计签约", 字段: "预计签约" },
      { 键: "salesOwnerName", 名: "负责人", 字段: "销售负责人" },
      { 键: "lastFollowAt", 名: "最近跟进" },
      { 键: "createdAt", 名: "创建时间" },
      { 键: "transferInAt", 名: "转入时间" },
      { 键: "level", 名: "级别" },
      { 键: "customerType", 名: "客户类型" },
      { 键: "customerAttr", 名: "客户属性" },
      { 键: "addrCountry", 名: "国家" },
      { 键: "address", 名: "地址" },
      { 键: "website", 名: "官网" },
      { 键: "assignWay", 名: "分配方式" },
      { 键: "channelName", 名: "客户来源" },
      { 键: "contactName", 名: "联系人" },
      { 键: "bizLine", 名: "业务线" },
      { 键: "entEmail", 名: "邮箱" },
      { 键: "entWechat", 名: "微信" },
      { 键: "referrer", 名: "介绍人" },
      { 键: "archiveTier", 名: "归档档位" },
    ],
  },
  // 有市场身份的人（市场管理、渠道运营、市场成员）看的项目页是另一页键 ent-projects-market（ProjectsView 市场列）：同一套默认列也认；那套里阶段、进程、验证结果、负责人是锁定列
  projects: { 名: "项目", 页: ["ent-projects", "ent-projects-market"], 列: 项目列, 说明: "有市场身份的人（如市场管理、渠道运营）看到的项目页同样按这一套；那一页的阶段、进程、验证结果、负责人是锁定列，一直显示，不受这里勾选影响。" },
  // 新线索页没有「阶段」这一列（只有线索阶段），目录里不列
  leads: { 名: "新线索", 页: ["ent-leads-v2"], 列: 项目列.filter((c) => c.键 !== "phase") },
  pool: {
    名: "公海",
    页: ["pool"],
    列: [
      { 键: "属性", 名: "公海属性" },
      { 键: "项目", 名: "项目名称" },
      { 键: "进程", 名: "当前进程" },
      { 键: "时间", 名: "入池 / 跟进" },
      { 键: "跟进", 名: "最后跟进" },
      { 键: "入池", 名: "入池时间" },
      { 键: "创建", 名: "创建时间" },
      { 键: "原因", 名: "入池原因" },
      { 键: "电话", 名: "有无电话", 字段: "电话" },
    ],
  },
  channels: {
    名: "渠道",
    页: ["channels"],
    列: [
      { 键: "attr", 名: "渠道属性" },
      { 键: "关联线索", 名: "关联线索" },
      { 键: "有效线索", 名: "有效线索" },
      { 键: "市场合格率", 名: "MQL 合格率", 要开关: "market_judge" },
      { 键: "SQL有效率", 名: "SQL 有效率", 要开关: "market_judge" },
      { 键: "关联商机", 名: "关联商机" },
      { 键: "关联订单", 名: "关联订单" },
      { 键: "线索转商机", 名: "线索→商机" },
      { 键: "商机转订单", 名: "商机→订单" },
      { 键: "关联项目", 名: "关联项目" },
      { 键: "产出比", 名: "投入产出比" },
      { 键: "strategies", 名: "运营策略" },
      { 键: "createdAt", 名: "创建日期" },
      { 键: "累计运营天数", 名: "累计运营天数" },
      { 键: "channelOwnerName", 名: "负责人" },
      { 键: "endDate", 名: "结束日期" },
      { 键: "createdByName", 名: "创建人" },
      { 键: "remark", 名: "备注" },
    ],
  },
};
export const 列表ids = Object.keys(列表目录);

export type 范围 = "all" | 业务角色类型;
export type 列表默认列配置 = Record<string, Partial<Record<范围, string[]>>>;

/** 一人多个角色取哪套：按这个顺序第一个设过的（总管理 > 市场管理 > 销售管理 > 渠道运营 > 销售，其余排后面） */
export const 角色优先: readonly 业务角色类型[] = ["director", "marketing_mgr", "sales_mgr", "channel_ops", "sales", "project_ops", "admin", "coach"];
export const 设置范围们: readonly 范围[] = ["all", ...角色优先];

/** 页 键（DataList 的 页）→ 列表 id；不在目录里 = undefined */
export const 列表idOf页 = (页: string): string | undefined => 列表ids.find((id) => 列表目录[id].页.includes(页));

/** 读存的原文：不认识的列表、范围、列键丢掉，同一范围去重，空的不留。读库时用（宽松），不报错 */
export function 读列表默认列(x: unknown): 列表默认列配置 {
  const out: 列表默认列配置 = {};
  if (!x || typeof x !== "object" || Array.isArray(x)) return out;
  for (const [id, 各范围] of Object.entries(x as Record<string, unknown>)) {
    const 目录 = Object.hasOwn(列表目录, id) ? 列表目录[id] : null;
    if (!目录 || !各范围 || typeof 各范围 !== "object" || Array.isArray(各范围)) continue;
    const 行: Partial<Record<范围, string[]>> = {};
    for (const [范围名, 键们] of Object.entries(各范围 as Record<string, unknown>)) {
      if (!(范围名 === "all" || 是业务角色(范围名)) || !Array.isArray(键们)) continue;
      const 认得 = new Set(目录.列.map((c) => c.键));
      const 留 = [...new Set(键们.filter((k): k is string => typeof k === "string" && 认得.has(k)))];
      if (留.length) 行[范围名 as 范围] = 留;
    }
    if (Object.keys(行).length) out[id] = 行;
  }
  return out;
}

/** 写之前的严格校验：任何不认识的列表 / 范围 / 列键都拒绝，说是哪一个；通过的按目录顺序排好、去重、空的不留 */
export function 校验列表默认列(x: unknown): { ok: true; 配置: 列表默认列配置 } | { ok: false; error: string } {
  if (!x || typeof x !== "object" || Array.isArray(x)) return { ok: false, error: "列表默认列的格式不对" };
  const out: 列表默认列配置 = {};
  for (const [id, 各范围] of Object.entries(x as Record<string, unknown>)) {
    if (!Object.hasOwn(列表目录, id)) return { ok: false, error: `不认识的列表「${id}」` };
    if (!各范围 || typeof 各范围 !== "object" || Array.isArray(各范围)) return { ok: false, error: `「${列表目录[id].名}」的设置格式不对` };
    const 目录 = 列表目录[id];
    const 行: Partial<Record<范围, string[]>> = {};
    for (const [范围名, 键们] of Object.entries(各范围 as Record<string, unknown>)) {
      if (!(范围名 === "all" || 是业务角色(范围名))) return { ok: false, error: `不认识的角色「${范围名}」` };
      if (!Array.isArray(键们) || 键们.some((k) => typeof k !== "string")) return { ok: false, error: `「${目录.名}」的列要写成列名清单` };
      const 坏 = (键们 as string[]).find((k) => !目录.列.some((c) => c.键 === k));
      if (坏 !== undefined) return { ok: false, error: `「${目录.名}」没有「${坏}」这一列` };
      const 选 = new Set(键们 as string[]);
      const 排好 = 目录.列.filter((c) => 选.has(c.键)).map((c) => c.键);
      if (排好.length) 行[范围名 as 范围] = 排好;
    }
    if (Object.keys(行).length) out[id] = 行;
  }
  return { ok: true, 配置: out };
}

/** 这个人在这个列表上的那一套（列键清单）；没设 = null */
export function 选一套(配置: 列表默认列配置, 列表: string, 角色们: readonly string[]): string[] | null {
  const 各范围 = 配置[列表];
  if (!各范围) return null;
  for (const r of 角色优先) if (角色们.includes(r) && 各范围[r]?.length) return 各范围[r]!;
  return 各范围.all?.length ? 各范围.all : null;
}

