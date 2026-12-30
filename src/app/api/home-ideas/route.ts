import { getCurrentUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import { 视图拒绝响应 } from "@/lib/enterprise/view-as";
import { 读想法料 } from "@/lib/project/ideas-db";
import { 出想法, type 想法, type 想法类 } from "@/lib/project/ideas-rules";
import { 读想法偏好of } from "@/lib/user-pref-db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 首页「N 个新想法」（T-1691）：页面出来之后浏览器再来取，首页本身一条库都不多查。只给本人；切换视图、不是项目模式、出错一律回空。
 * ?kinds=1 只要开关（设置 → 个人资料）。只有没登录回 401
 */
export async function GET(req: Request) {
  const me = await getCurrentUser();
  if (!me) return Response.json({ error: "请先登录" }, { status: 401 });
  const 回 = (体: { 开着: boolean; 想法: 想法[]; 关: 想法类[] }) => Response.json(体, { headers: { "Cache-Control": "no-store" } });
  const 空 = { 开着: false, 想法: [], 关: [] };
  try {
    if (!有规矩("首页和外壳") || (await 视图拒绝响应()) || (await getBusiness()).projectMode !== true) return 回(空);
    const 偏好 = await 读想法偏好of(me.id);
    if (new URL(req.url).searchParams.get("kinds")) return 回({ 开着: true, 想法: [], 关: 偏好.关 });
    const 现在 = new Date();
    const 料 = await 读想法料(me, 现在);
    return 回({ 开着: true, 想法: 料 ? 出想法(料, 偏好, 现在) : [], 关: 偏好.关 });
  } catch (e) {
    console.error("[home-ideas] 没取到", (e as Error | null)?.name ?? "未知错误");
    return 回(空);
  }
}
