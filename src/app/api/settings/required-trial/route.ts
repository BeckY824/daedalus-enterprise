import { getCurrentUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";
import { 挡改设置 } from "@/lib/enterprise/edit-perm";
import { 合上改动 } from "@/lib/project-core/org-rules";
import { 读组织规则 } from "@/lib/project-core/org-rules-store";
import { 试算必填, type 试算答 } from "@/lib/project/required-trial";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 改必填清单前试算（C-05）：{ 必填 } → 试算答。只读：谁能改必填清单谁能算，只数算的人自己看得到的项目。
 * 不走 Server Action（T-1551）：浏览器里 Server Action 一个一个排队，试算要扫几千个项目，保存会排在它后面等几十秒
 */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return Response.json({ ok: false, error: "请先登录" }, { status: 401 });
  const 回 = (r: 试算答, status = 200) => Response.json(r, { status, headers: { "Cache-Control": "no-store" } });
  try {
    if (!有规矩("权限")) return 回({ ok: false, error: "组织规则是企业版的功能" }, 403);
    const 挡 = await 挡改设置(me, "必填字段");
    if (挡) return 回({ ok: false, error: `进程必填字段${挡}` }, 403);
    const 必填 = ((await req.json().catch(() => null)) as { 必填?: Record<string, string[] | null> } | null)?.必填;
    if (!必填 || typeof 必填 !== "object") return 回({ ok: false, error: "试算没算出来，请稍后再试" }, 400);
    const 旧 = await 读组织规则();
    const 新 = 合上改动(旧, { 节点推进: { 必填 } });
    if ("error" in 新) return 回({ ok: false, error: 新.error });
    return 回({ ok: true, 结果: await 试算必填(旧, 新) });
  } catch {
    return 回({ ok: false, error: "试算没算出来，请稍后再试" });
  }
}
