import { 能力 } from "@/lib/capability";
import { 能力表 } from "@/lib/capability-data";

/** 自动分配（付费键 auto-assign，二阶段前已有：没设 = 开）能不能用。豁免（T-0737）没有它时改成退回待分配 */
export const 自动分配能用 = (): boolean => 能力(能力表.自动分配);
