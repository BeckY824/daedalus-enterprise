"use server";

import { 没开, 开着 } from "@/actions/project-action-common";
import { 读项目详情 } from "./[id]/load";
import type { 项目详情Props } from "./[id]/ProjectDetail";
import { requireUser } from "@/lib/auth";
import { 名字打过码 } from "@/lib/biz-core/name-mask";

/**
 * 看板拖动缺必填时就地补填（原型 pr.drag / cu.board「小框里直接填」）：给小框读和项目页同一份项目料（同一个 读项目详情，看得见才回）。
 * 能不能就地改的口径照项目页：能改 && 不在公海 && 企业版
 */
export async function 看板补必填料(projectId: string): Promise<
  | { ok: true; p: 项目详情Props["p"]; 联系人们: 项目详情Props["联系人们"]; 能就地改: boolean; 改不了话: string }
  | { ok: false; error: string }
> {
  // 认人放在 try 外：没登录照常抛（按未登录处理），不被下面「没读到这个项目」那句盖住
  const me = await requireUser();
  try {
    if (!(await 开着())) return 没开;
    const r = await 读项目详情(me, String(projectId ?? ""));
    if (r.种 !== "有") return { ok: false, error: "这个项目现在看不到，进项目里补" };
    const { p, 能改, 联系人们 } = r.props;
    return 名字打过码({
      ok: true as const, p, 联系人们,
      能就地改: 能改 && !p.pooled && !!p.企业版,
      改不了话: p.改不了话 ? p.改不了话 : p.企业版 ? "只有项目负责人能改，其他人只能看" : "只有项目负责人、老板或主管能改",
    });
  } catch {
    return { ok: false, error: "没读到这个项目，进项目里补" };
  }
}
