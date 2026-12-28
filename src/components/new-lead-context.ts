/**
 * 首页给新建线索卡的三样（ProposalCard 读、HomeChat 给）。单独放：HomeChat 进首屏，
 * 从 ProposalCard 引会把整张确认卡带进首屏 JS。
 */
import { createContext } from "react";
import type { 指定候选表 } from "@/lib/enterprise/assign-direction-pick-core";

/**
 * 企业版只用项目的首页：新建线索卡上「来源」要选启用中的渠道（建成项目按渠道认，dashboard/apply.ts），
 * 不是业务配置里的来源。没给就照旧用来源
 */
export const 新线索来源 = createContext<readonly string[] | null>(null);
/** 同一处：开了超时回收，新线索卡的「下一步时间」也必填（和 dashboard/apply.ts 的拦截同一份 missingFields） */
export const 新线索要下一步 = createContext(false);
/**
 * 同一处（11-04）：新线索卡和「新建项目」向导走同一套分配 —— 分配方式（按业务角色能用的那几种）、
 * 指定分配时的负责人候选、业务线、当前进程（11-05 起只到线索验证，不再问客户明确回复）。服务端算好传进来（dashboard/page.tsx，同 wizard-data.ts）
 */
export type 新线索企业格 = { 成员: { value: string; label: string }[]; 分配方式们: { i: number; 名: string }[]; 默认分配方式: number | null; 是销售: boolean;
  /** 市场成员（按岗位，P-转-26）：选自动分配时业务线换成可改的「分配方向」，默认按客户区域 → 电话 → 本人事业部（和建档向导一样，11-18） */
  按区域?: boolean;
  /** 本人事业部（分配方向第三步的默认） */
  本人线?: "内贸" | "外贸" | null;
  /** 指定分配的负责人下拉只列这些人（审核 11-18 追加，同建档向导；没给 = 不筛） */
  可指定?: string[];
  /** 除了被管理员暂停其余都合格的人：下拉里只许灰着露这些（T-0384 审后改） */
  暂停可指定?: string[];
  /** 市场成员指定分配按方向筛（P-转-26，同建档向导）：每条线能指定 / 暂停灰着露的人；没给 = 不按方向筛 */
  指定候选表?: 指定候选表 | null; 暂停候选表?: 指定候选表 | null;
  /** 市场判定（E-951）：开关开着 + 我是市场成员才 true，卡上分配方式多摆「终止」（不再摆合不合格）；别的人 / 开关关着没有这格，卡和原来一样 */
  市场判定?: boolean;
  /** 我的 id：负责人下拉认自己（T-0605）；市场判定开着时，卡上指定分配、负责人是自己 = 按暂不分配记，还差的折算要认得 */
  我id?: string;
  /** 新建客户限角色开着、我的角色不够（服务端 不能新建项目话，1212A-71）：新线索卡不让确认，卡上说这句；没有 = 能新建 */
  不能新建?: string };
export const 新线索企业 = createContext<新线索企业格 | null>(null);
/** 右侧面板的几格是打开后才取的：没取到之前这里是一句话，新线索卡不让确认（T-1380） */
export const 新线索取数 = createContext<string | null>(null);
