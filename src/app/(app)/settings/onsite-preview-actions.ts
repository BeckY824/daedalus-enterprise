"use server";
import { requireUser } from "@/lib/auth";
import { 预览填错撤销 } from "@/lib/enterprise/tri-state-onsite";

/** 驻场暂缓撤销框里「填错了」那行的位数（T-0857）：只读；谁能看同撤销（只有系统管理员，在 预览填错撤销 里判） */
export async function 三态预览填错撤销(userId: string, 起日: string, 已结束 = false) {
  return 预览填错撤销(await requireUser(), userId, 起日, new Date(), 已结束 === true);
}
