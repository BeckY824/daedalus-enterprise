/** 发货单的通知：发给谁、怎么发（shipment-db.ts 用） */
import type { 组织 } from "@/lib/enterprise/org-core";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 指定人们 } from "@/lib/enterprise/finance-people";
import { 财务收件 } from "./finance-send";
import type { 指定人岗位 } from "@/lib/enterprise/finance-people-core";
import { notify } from "@/lib/enterprise/notify";
import { 发货待办通知种类 } from "@/lib/enterprise/notice-kinds";
import type { 项目 } from "./shipment-write";
import type { 发货收 } from "./states";
import { 发项目通知 } from "./owner-notify";

const 管理员们 = (org: 组织 | null) => [...(org?.成员.keys() ?? [])].filter((id) => 是系统管理员({ id, role: "" }, org!));
/** 名单空着直接给系统管理员 */
export const 岗位人 = (岗位: 指定人岗位, org: 组织 | null) => { const x = 指定人们(岗位, org); return x.length ? x : 管理员们(org); };

export async function 发(p: 项目, 收: readonly string[], n: Parameters<typeof notify>[1]) {
  try { await 发项目通知(p, [...new Set(收)], n); } catch (e) { console.warn("[发货] 通知没发出：", e); }
}
export const 给岗位 = (收: readonly string[], p: 项目, 事: string, key: string) =>
  发(p, 收, { kind: 发货待办通知种类, title: `客户「${p.customer.name}」${事}`, body: "请到「发货待办」处理。", link: "/shipping", key });
/** 通知谁照发货表那一格。财务那一份带客户名、项目名，先过「能看项目」 */
export const 收件 = async (通知: readonly 发货收[], org: 组织 | null, p: 项目, 追款人?: string | null): Promise<string[]> => {
  const 财 = 通知.includes("财务") ? await 财务收件(org, 指定人们("财务", org), p.id) : [];
  return 通知.flatMap((谁) =>
    谁 === "负责人" ? [p.ownerId] : 谁 === "追款人" ? (追款人 ? [追款人] : []) : 谁 === "管理员" ? 管理员们(org) : 谁 === "财务" ? 财 : 岗位人(谁, org));
};
export const 给负责人 = (收: readonly string[], p: 项目, 事: string, key: string, body = "请到项目页查看。") =>
  发(p, 收, { kind: "财务待办", title: `项目「${p.name}」${事}`, body, link: `/projects/${p.id}`, key });
