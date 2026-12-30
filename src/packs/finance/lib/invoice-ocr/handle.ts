/**
 * POST /api/invoice/ocr 的处理（发票自动识别，E-1296 第 1 条）。依赖都从外面传进来（路由接真的，用例接替身）。
 *
 * body = 发票文件原始字节（图片 / PDF），最多 5 MB。回 JSON：
 *   200 { ok: true, 来源: "文字层" | "图片识别" | "没认出", 字段: { 发票号码, 发票代码, 金额, 币种, 开票日期, 购方名 }（认不出的是 null）, 提示?, 金额提示?, 忙? }
 *       认不出 / 识别忙 / 文件坏都是 200 + 来源「没认出」：只是不预填，不挡录入
 *   401 没登录　403 不是财务 / 系统管理员、或在切换视图　404 不是企业版 / 开关关着　422 外贸项目　413 太大 / 空　415 不是图片或 PDF　429 太快 / 同时识别的太多
 * 只预填，不写库；发票内容不发任何外部模型、不落盘、不打日志。
 */
import { NextResponse } from "next/server";
import { 识别发票, 没认出话, type 识别依赖 } from "@/packs/finance/lib/invoice-ocr/recognize";
import { 认文件类型 } from "@/lib/file-ocr/file-type";
import { 空字段 } from "@/packs/finance/lib/invoice-ocr/fields";
import { 外贸不识别话 } from "@/lib/project/foreign-line";

export const 最大字节 = 5 * 1024 * 1024;
/** 同时在识别的发票上限：线程池和名片共用（先到先得），发票最多占 2 个位，名片排队不被发票塞满 */
export const 同时识别上限 = 2;

export type 处理依赖 = {
  /** 企业版 + 开关开着（默认关）；false = 404 */
  开着: () => boolean;
  /** 认人：没登录 / 切换视图等直接给响应 */
  认人: () => Promise<{ id: string } | NextResponse>;
  /** 这个人能不能录发票（同填结算：财务名单 + 系统管理员） */
  能录: (人: { id: string }) => Promise<boolean>;
  /** 这一单是不是外贸（请求带了 projectId 才问）：外贸以 PI 为准，不识别 */
  外贸?: (projectId: string) => Promise<boolean>;
  /** 按人限次：能用 true */
  记一次: (id: string) => boolean;
  识别依赖: 识别依赖;
  /** 池子太忙时抛的那个类 */
  是太忙: (e: unknown) => boolean;
};

let 在认 = 0;
/** 只给用例复位 */
export const 重置并发 = () => { 在认 = 0; };

/** 读请求体，超过上限就不读了 */
async function 读体(req: Request): Promise<Uint8Array | null> {
  if (Number(req.headers.get("content-length") ?? 0) > 最大字节 || !req.body) return null;
  const 读 = req.body.getReader();
  const 块们: Uint8Array[] = [];
  let 共 = 0;
  for (;;) {
    const { done, value } = await 读.read();
    if (done) break;
    共 += value.byteLength;
    if (共 > 最大字节) { await 读.cancel().catch(() => undefined); return null; }
    块们.push(value);
  }
  if (!共) return null;
  const 出 = new Uint8Array(共);
  let i = 0;
  for (const b of 块们) { 出.set(b, i); i += b.byteLength; }
  return 出;
}

const 话 = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });

export async function 处理发票识别(req: Request, 依: 处理依赖): Promise<NextResponse> {
  if (!依.开着()) return new NextResponse("Not Found", { status: 404 });
  const 人 = await 依.认人();
  if (人 instanceof NextResponse) return 人;
  if (!(await 依.能录(人))) return 话("发票识别只给财务和系统管理员", 403);
  const 项目 = new URL(req.url).searchParams.get("projectId");
  if (项目 && (await 依.外贸?.(项目))) return 话(外贸不识别话, 422);
  if (!依.记一次(人.id)) return 话("识别得太快了，请稍后再试", 429);
  const 字节 = await 读体(req);
  if (!字节) return 话("文件太大（最多 5 MB）或是空的", 413);
  if (!认文件类型(字节)) return 话("只能识别图片（JPG / PNG / WebP）或 PDF", 415);
  if (在认 >= 同时识别上限) return 话("识别的人多，请稍后再试", 429);
  在认++;
  try {
    const r = await 识别发票(字节, 依.识别依赖, req.signal);
    return NextResponse.json({ ok: true, ...r }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const 忙 = 依.是太忙(e);
    return NextResponse.json({ ok: true, 来源: "没认出", 字段: 空字段(), 提示: 忙 ? "识别的人多，请稍后再试，或手动填写" : 没认出话, ...(忙 ? { 忙: true } : {}) }, { headers: { "Cache-Control": "no-store" } });
  } finally {
    在认--;
  }
}
