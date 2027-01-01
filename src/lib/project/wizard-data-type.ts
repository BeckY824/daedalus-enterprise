import type { 常用项 } from "@/lib/enterprise/recent-pick";
import type { 可选渠道们 } from "@/lib/enterprise/channel-options";
import type { 线 } from "@/lib/enterprise/lead-assign";
import type { 指定候选表 } from "@/lib/enterprise/assign-direction-pick-core";
import type { 可选成员 } from "@/lib/utils";

/** 建档向导的服务端数据长什么样：单独放在不带组件的文件里，取数（wizard-data.ts）和动作引它，不用引向导组件 */
type 可选渠道 = Awaited<ReturnType<typeof 可选渠道们>>[number];

/** 企业版新建线索（10-26）：负责人、渠道必选；只留联系方式、首次沟通记录、跟进节点、下一步这几格预设 */
/** 分配方式们：这个人能用、还启用着的分配方式（10-27 A7：五种都生效，只有「指定分配」要选负责人） */
/** 默认分配方式：按业务角色（11-01 会议 §1 / §3：市场 → 自动分配，销售 → 个人自持，其他 → 暂不分配）；是销售：选自动分配要再确认（A9） */
export type 企业建档 = { 常用?: 常用项; 渠道们: 可选渠道[]; 节点们: readonly string[]; 分配方式们: { i: number; 名: string }[]; 默认分配方式?: number | null; 是销售?: boolean; 没角色?: boolean;
  /** 市场成员（按岗位：市场管理、渠道运营）：选自动分配时业务线换成「分配方向」，默认按客户区域 → 电话 → 本人事业部（P-转-26，11-18） */
  按区域?: boolean;
  /** 本人事业部（分配方向的第三步默认，after-create-assign 新建分配方式数据） */
  本人线?: 线 | null;
  /** 销售录线索时业务线默认带本人那条（多条线的认不出 = null，仍留空必填） */
  销售线?: 线 | null;
  /** 企业版普通销售（10-27 会议）：新建客户负责人只能是自己，没开项目时「客户负责人」不摆（wizard-data.ts） */
  客户只给自己?: boolean;
  /** 市场成员（市场管理、渠运、按部门 / 逐人认的，X-93）：没开项目时摆「项目分配方式」（11-18，new-cust-assign.ts） */
  是市场?: boolean;
  /** 市场判定（E-951）：开关开着 + 我是市场成员才 true，分配方式那一格多摆「终止」；别的人 / 开关关着没有这格，界面和原来一样（after-create-assign 新建分配方式数据） */
  市场判定?: boolean;
  /** 指定分配的负责人下拉只列这些人（审核 11-18 追加，after-create-assign 新建分配方式数据 → assign-eta 可指定的人）；没给 = 不筛 */
  可指定?: string[];
  /** 除了被管理员暂停其余都合格的人：下拉里只许灰着露这些（T-0384 审后改） */
  暂停可指定?: string[];
  /** 市场成员指定分配按方向筛（P-转-26，11-20）：业务线选了内贸 / 外贸，负责人下拉再只留这个方向能挑的人；没给 = 不按方向筛 */
  指定候选表?: 指定候选表 | null; 暂停候选表?: 指定候选表 | null;
  /** 新建项目的回收日预估（wizard-data.ts 回收预估）：起点日 + 各进程天数（内贸 / 外贸）；超时回收关着 = null */
  回收预估?: { 起点日: string; 内贸: Record<string, number>; 外贸: Record<string, number> } | null } | null;
/** 向导要的服务端数据（wizard-data.ts 建档向导数据）：页面和弹窗共用 */
export type 建档数据 = { users: 可选成员[]; 要下一步: boolean; 企业: 企业建档 };
