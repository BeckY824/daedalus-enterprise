/**
 * 异议通知的共用出口（T-1211）：客户发通知这一刻在公海，标题、正文里系统拼的「名字」按页面同一把尺打（公海名打码，对所有收件人一样）。
 * 只换和原名整个对上的「…」，人手写的理由、裁定说明不动。
 */
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { notify } from "./notify";
import { 在公海的客户们 } from "@/lib/biz-core/phone-mask";

type 对象 = { customerId: string; targetName: string | null | undefined };

export async function 异议通知(行们: 对象 | 对象[], userIds: Parameters<typeof notify>[0], n: Parameters<typeof notify>[1]): Promise<number> {
  const 列 = [行们].flat();
  const 公海 = await 在公海的客户们(列.map((r) => r.customerId)).catch(() => new Set<string>());
  let { title, body } = n;
  for (const { customerId, targetName } of 列) {
    if (!targetName || !公海.has(customerId)) continue;
    const [原, 打] = [`「${targetName}」`, `「${公海名打码(targetName, true)}」`];
    title = title.split(原).join(打);
    body = body?.split(原).join(打);
  }
  return notify(userIds, { ...n, title, body });
}
