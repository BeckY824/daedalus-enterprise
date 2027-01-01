import { NextResponse } from "next/server";
import { 建限次 } from "@/lib/card-scan/server/auth";
import { 取识别池, 太忙 } from "@/lib/card-scan/server/pool";
import { 正在切换视图 } from "@/lib/biz-core/view-as";
import { 视图外部话 } from "@/lib/biz-core/view-as-words";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能填结算, type 谁 } from "@/lib/biz-core/permissions";
import { 包停了 } from "@/lib/packs-off";
import { getCurrentUser } from "@/lib/auth";
import { 发票识别开着 } from "@/lib/project-core/invoice-ocr-switch";
import { 处理发票识别 } from "@/packs/finance/lib/invoice-ocr/handle";
import { 外贸项目 } from "@/lib/project/foreign-line";
import { 包库 } from "@/lib/pack-db";

const prisma = 包库("财务");

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 发票自动识别（E-1296 第 1 条）：财务上传发票图片 / PDF，回预填字段（号码、代码、价税合计、币种、开票日期、购方名）。
 * 只用本机识别（和扫名片同一个线程池，lib/card-scan/server/pool.ts），不接任何外部模型；只预填、不写库。
 * 开关 = 「发票自动识别」（发票识别开着 = 财务管理开着 + 自己的开关显式开，默认关，关着当没有这个接口）；谁能用 = 能填结算（财务名单 + 系统管理员）。细节见 packs/finance/lib/invoice-ocr/handle.ts
 */
const 记一次 = 建限次(30);

export async function POST(req: Request) {
  return 处理发票识别(req, {
    开着: () => !包停了("财务") && 发票识别开着(),
    认人: async () => {
      const 我 = await getCurrentUser();
      if (!我) return NextResponse.json({ ok: false, error: "登录已失效，请重新登录" }, { status: 401 });
      if (await 正在切换视图()) return NextResponse.json({ ok: false, error: 视图外部话 }, { status: 403 });
      return 我;
    },
    能录: async (人) => 能填结算(人 as 谁, await 权限组织()),
    外贸: (projectId) => 外贸项目(prisma, projectId),
    记一次,
    识别依赖: { 认图: (图, signal) => 取识别池().认(图, "PP-OCRv6_tiny", { signal }) },
    是太忙: (e) => e instanceof 太忙,
  });
}
