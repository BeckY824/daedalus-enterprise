"use server";

import { requireUser } from "@/lib/auth";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 取新线索卡数据 } from "@/lib/enterprise/new-lead-card-data";

/** 右侧 X³ 面板打开时取新线索卡要的几格：只读，按本人取，和首页同一份（打码、可指定人都一样）；不是只用项目的回 null */
export async function 取面板新线索数据() {
  if (!(await 企业版只用项目())) return null;
  return 取新线索卡数据(await requireUser());
}
