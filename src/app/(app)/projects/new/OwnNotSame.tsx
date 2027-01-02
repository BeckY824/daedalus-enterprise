"use client";

import AttachEntry from "@/components/project/AttachEntry";
import { Change换公司按钮, type 带的人 } from "./ChangeCompany";
import type { 撞号露出 } from "@/lib/enterprise/dupe-ledger";

/**
 * 首页新建弹窗按号码认出本人名下的老客户后，号码那一段整个收起（T-1438）：出口摆在认出的客户下面，
 * 和同事名下同一张确认卡（这里是本人那一版：打开老客户 / 不是同一家，写明理由另建）。
 */
export default function 本人另建({ 查, 另建了, 号, 带 }: { 查: object | null; 另建了: (撞号id: string) => void; 号: { 类型: string; 值: string }; 带: (人: 带的人) => void }) {
  const 挂靠 = 查 && "挂靠" in 查 ? (查.挂靠 as 撞号露出 | null | undefined) : null;
  if (!挂靠?.本人) return null;
  return <AttachEntry key={挂靠.撞号id ?? 挂靠.客户id} 露出={挂靠} 选了不是={另建了} 多一个={<Change换公司按钮 原客户id={挂靠.客户id!} 原客户名={挂靠.客户名 ?? ""} 号={号} 带={带} />} />;
}
