import { 企业版 } from "@/lib/enterprise/switch";

/** 签约日期这套只在企业版有；新写的入口都问这一个，不各写一处 企业版()（capability-guard 基线不抬）。 */
export const 签约日期开着 = (): boolean => 企业版();
