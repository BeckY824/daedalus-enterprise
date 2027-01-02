import { NextResponse } from "next/server";
import { 读项目 } from "@/lib/pack-read";
import { 建限次 } from "@/lib/card-scan/server/auth";
import { 取识别池 } from "@/lib/card-scan/server/pool";
import { 正在切换视图 } from "@/lib/biz-core/view-as";
import { 视图外部话 } from "@/lib/biz-core/view-as-words";
import { 权限组织 } from "@/lib/biz-core/org";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 包停了 } from "@/lib/packs-off";
import { getCurrentUser } from "@/lib/auth";
import { 包库 } from "@/lib/pack-db";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 到账截图开着 } from "@/lib/project/receipt-ocr-switch";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 能传回款凭证, 财务能管回款 } from "@/packs/finance/lib/proof-db";
import { 处理本机识图 } from "@/lib/local-ocr/handle";
import { 认收款 } from "@/packs/finance/lib/local-ocr/receipt";

const prisma = 包库("财务");

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 到账截图认金额（T-1182）：POST ?projectId=  body = 图片原始字节。回 { ok, 认到, 提示? }。只给建议：本机识别、不写库、不记结果、不通知、不外发。
 * 停付财务：底层已拦：开着() 里问了停没停，停了当没有这个接口；本来也不写库
 * GET ?projectId= = 记回款处要不要摆入口（同一套开关和权限，不识别）。
 * 开关 = 「到账截图识别」（还要财务板块开着；原图要能存成凭证，所以凭证也要开着），关着当没有这个接口；谁能用 = 能记这一单回款且能传回款凭证。
 */
const 记一次 = 建限次(30);
const 开着 = () => !包停了("财务") && 到账截图开着() && 凭证开着();

async function 认人() {
  const 我 = await getCurrentUser();
  if (!我) return NextResponse.json({ ok: false, error: "登录已失效，请重新登录" }, { status: 401 });
  if (await 正在切换视图()) return NextResponse.json({ ok: false, error: 视图外部话 }, { status: 403 });
  return 我;
}

async function 能用(me: 谁 & { id: string; role: string }, projectId: string): Promise<boolean> {
  const p = await 读项目("财务").project.findUnique({ where: { id: projectId }, include: { members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } });
  if (!p) return false;
  const org = await 权限组织();
  if (!能传回款凭证(me, org, { ...p, 已加入: p.members.map((m) => m.userId) })) return false;
  return 能管项目(me, p, org) || (await 财务能管回款(prisma, me, org, p.id));
}

const 项目of = (req: Request) => new URL(req.url).searchParams.get("projectId") ?? "";

export async function GET(req: Request) {
  if (!开着()) return new NextResponse("Not Found", { status: 404 });
  const 人 = await 认人();
  if (人 instanceof NextResponse) return 人;
  if (!(await 能用(人 as 谁 & { id: string; role: string }, 项目of(req)))) return NextResponse.json({ ok: false, error: "没有权限" }, { status: 403 });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  return 处理本机识图(req, {
    开着,
    认人,
    能用: (人) => 能用(人 as 谁 & { id: string; role: string }, 项目of(req)),
    记一次,
    认图: (图, signal) => 取识别池().认(图, "PP-OCRv6_tiny", { signal }),
  }, async (_人, _字节, 行们) => {
    const 认到 = 行们?.length ? 认收款(行们) : null;
    const 有 = !!认到 && (认到.金额们.length > 0 || 认到.日期们.length > 0);
    return { 认到, ...(有 ? {} : { 提示: "没认出，请手填" }) };
  });
}
