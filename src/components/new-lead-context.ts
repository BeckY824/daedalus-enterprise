/**
 * 首页给新建线索卡的三样（ProposalCard 读、HomeChat 给）。单独放：HomeChat 进首屏，
 * 从 ProposalCard 引会把整张确认卡带进首屏 JS。
 */
import { createContext } from "react";
import type { 新线索企业格 } from "@/lib/biz-core/new-lead-grid";

/**
 * 企业版只用项目的首页：新建线索卡上「来源」要选启用中的渠道（建成项目按渠道认，dashboard/apply.ts），
 * 不是业务配置里的来源。没给就照旧用来源
 */
export const 新线索来源 = createContext<readonly string[] | null>(null);
/** 同一处：开了超时回收，新线索卡的「下一步时间」也必填（和 dashboard/apply.ts 的拦截同一份 missingFields） */
export const 新线索要下一步 = createContext(false);
export const 新线索企业 = createContext<新线索企业格 | null>(null);
/** 右侧面板的几格是打开后才取的：没取到之前这里是一句话，新线索卡不让确认（T-1380） */
export const 新线索取数 = createContext<string | null>(null);
