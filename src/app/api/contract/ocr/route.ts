import { NextResponse } from "next/server";
import { 建限次 } from "@/lib/card-scan/server/auth";
import { 取识别池, 太忙 } from "@/lib/card-scan/server/pool";
import { 正在切换视图 } from "@/lib/biz-core/view-as";
import { 视图外部话 } from "@/lib/biz-core/view-as-words";
import { 权限组织 } from "@/lib/biz-core/org";
import { 包停了 } from "@/lib/packs-off";
import type { 谁 } from "@/lib/biz-core/permissions";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 合同识别开着 } from "@/lib/project/contract-ocr-switch";
import { 能写合同 } from "@/lib/project/contracts-db";
import { 处理合同识别 } from "@/lib/contract-ocr/handle";
import { 外贸项目 } from "@/lib/project/foreign-line";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 合同自动识别（E-1606）：POST ?projectId=  body = 合同图片 / PDF 原始字节，回总金额、币种、合同号、付款阶段的建议。
 * 只用本机识别（和扫名片同一个线程池）；只回建议、不写库、不记日志。细节见 lib/contract-ocr/handle.ts
 * 开关 = 「合同自动识别」（还要财务板块开着），关着当没有这个接口；谁能用 = 能给这个项目录合同的人。
 */
const 记一次 = 建限次(30);

export async function POST(req: Request) {
  return 处理合同识别(req, {
    开着: () => !包停了("财务") && 合同识别开着(), // 停付费当没有这个接口（要花识别的算力，T-1906）
    认人: async () => {
      const 我 = await getCurrentUser();
      if (!我) return NextResponse.json({ ok: false, error: "登录已失效，请重新登录" }, { status: 401 });
      if (await 正在切换视图()) return NextResponse.json({ ok: false, error: 视图外部话 }, { status: 403 });
      return 我;
    },
    能录: async (人) => {
      const id = new URL(req.url).searchParams.get("projectId") ?? "";
      const p = await prisma.project.findUnique({ where: { id }, select: { id: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } });
      return !!p && 能写合同(人 as 谁 & { name: string }, await 权限组织(), { ...p, 已加入: p.members.map((m) => m.userId) });
    },
    外贸: () => 外贸项目(prisma, new URL(req.url).searchParams.get("projectId") ?? ""),
    记一次,
    认图: (图, signal) => 取识别池().认(图, "PP-OCRv6_tiny", { signal }),
    是太忙: (e) => e instanceof 太忙,
  });
}
