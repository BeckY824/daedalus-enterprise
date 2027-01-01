/** 装配层：传附件时要财务做的两件事（解耦，T-1707）。没装：没有凭证、不排进发票录入 */
import { 在用, 装着 } from "./installed";
import { 列凭证Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { 排进发票录入 as 财务排进 } from "@/packs/finance/ui/projects/id/invoice-handoff";

export const 列凭证 = async (...参: Parameters<typeof 列凭证Action>): ReturnType<typeof 列凭证Action> => (装着("财务") ? 列凭证Action(...参) : { ok: false, error: "没有开通财务" });
export const 排进发票录入 = (...参: Parameters<typeof 财务排进>): void => { if (在用("财务")) 财务排进(...参); };
