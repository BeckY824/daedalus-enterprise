"use server";

import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 读授权 } from "@/lib/license";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 生成战前速览, type 战前速览入参, type 战前速览回执 } from "@/lib/agent/prebrief";

/**
 * 战前速览入口（P2-L1m 阶段 1，不接界面）。
 * 能力判断：先用 企业版() 占位，合并后改 能力('prebrief')，归新增（L3 的能力注册表 src/lib/capability.ts 到了再换）。
 * c2 现状下 企业版() 是真，所以再加一道授权门：授权有效且 启用功能 含 * 或 prebrief 才放行（c2 没有授权文件 = 拒，不调模型、不碰账本）。
 * 换成 能力() 之后这道由注册表接管，删掉下面的 授权放行。没有任何页面 / 路由引用它。
 * 权限和计量都在 lib 里：看不到的客户 / 项目拒；计量模式扣点、非计量不碰账本。
 */
function 授权放行(): boolean {
  const s = 读授权();
  return s.状态 === "有效" && (s.授权.启用功能.includes("*") || s.授权.启用功能.includes("prebrief"));
}

export async function generatePrebrief(input: 战前速览入参): Promise<战前速览回执> {
  const user = await requireUser();
  if (!企业版() || !授权放行()) return { ok: false, error: "该功能暂未开放" };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 生成战前速览(input, user.id);
}
