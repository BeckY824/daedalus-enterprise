/** 分错业务线的叫法和开关（浏览器也能引，不碰库）：规矩见 line-fix.ts */
import { 能力表, 新功能开着 } from "@/lib/capability";

export const 分错线状态 = { 待: "待确认", 中: "处理中", 同意: "已同意", 退回: "已退回", 撤回: "已撤回", 作废: "已作废" } as const;
export const 分错线页 = "/line-fixes";
export const 分错线开着 = (): boolean => 新功能开着(能力表.分错业务线);
export const 另一条线 = (线: string | null | undefined): "内贸" | "外贸" | null => (线 === "内贸" ? "外贸" : 线 === "外贸" ? "内贸" : null);
export const 分错线拦话 = "这位客户报了分错业务线，等市场管理确认";
