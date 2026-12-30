/**
 * 扫名片几个服务器接口共用的：认人（企业版）、按账号限次。
 * 认字（app/api/mobile/scan）和 AI 整理（app/api/mobile/scan/ai）各有各的次数表。
 */
import { NextResponse } from "next/server";
import { 有规矩 } from "@/lib/house-rules";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 视图外部话 } from "@/lib/enterprise/view-as-words";
import { getCurrentUser } from "@/lib/auth";

/**
 * 企业版（私有部署，2026-10-26 定名片识别放服务器）：没有手机伴侣和团队中转，认网页登录的人，按人限次。
 * 别的自部署就当没有这个接口，手机自己认、自己拆
 */
export async function 认扫名片的人(_req: Request): Promise<{ accountId: string; 名字?: string } | NextResponse> {
  if (!有规矩("部署")) return new NextResponse("Not Found", { status: 404 });
  const 我 = await getCurrentUser();
  if (!我) return NextResponse.json({ error: "登录已失效，请重新登录" }, { status: 401 });
  // 切换视图（只读预览）不把名片送去认字、整理。浏览器收到 403 退回本机规则，退出视图是整页重载，不会一直停用
  if (await 正在切换视图()) return NextResponse.json({ error: 视图外部话 }, { status: 403 });
  // 名字给留痕用（企业版 accountId 就是用户 id，ai_use 记在他名下，批次 20d）
  return { accountId: 我.id, 名字: 我.name };
}

/** 按账号限次（10 分钟 N 遍）。表放内存：只有一个容器，重启清空无所谓 */
export function 建限次(限次: number, 限时毫秒 = 10 * 60_000) {
  const 用过 = new Map<string, number[]>();
  /** 这个账号还能不能用（能就记一次） */
  return function 记一次(accountId: string, now = Date.now()): boolean {
    const 次们 = (用过.get(accountId) ?? []).filter((t) => now - t < 限时毫秒);
    if (次们.length >= 限次) { 用过.set(accountId, 次们); return false; }
    次们.push(now);
    用过.set(accountId, 次们);
    if (用过.size > 10_000) for (const [k, v] of 用过) if (!v.some((t) => now - t < 限时毫秒)) 用过.delete(k);
    return true;
  };
}
