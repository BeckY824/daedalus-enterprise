/**
 * 麦麦取打法（T-0670）：行业层 + 本人选的那位教练的。教练停用后照取他审过的。
 */
import { getSetting } from "@/lib/settings";
import { 权限组织 } from "@/lib/enterprise/org";
import type { 打法口 } from "@/lib/playbook-slot";
import { 取生效的 } from "./playbook-db";
import { 打法开着, 跟谁键 } from "./playbook-gate";

export const 取打法们: 打法口 = async (问) => {
  if (!打法开着()) return [];
  const 业务线 = 问.业务线 ?? (await 权限组织())?.成员.get(问.userId)?.line ?? null;
  const 教练 = await getSetting<string>(跟谁键(问.userId));
  return [...(await 取生效的({ 层: "行业", 业务线 })), ...(教练 ? await 取生效的({ 层: "教练", 作者: 教练, 业务线 }) : [])];
};
