import { 能力 } from "@/lib/capability";
import { 能力表 } from "@/lib/capability-data";

/** 没设算开，显式 false 才关（与第一步「默认关」相反）；付费项，有授权文件但没含 = 关（T-0814） */
export const 自动填入开着 = () => 能力(能力表.自动填入);
export const 自动推进开着 = () => 能力(能力表.自动推进);
