/**
 * 本机识图接口的共用外壳（到账截图认金额在用，合同识别也走这里）：开关 → 认人 → 权限 → 限次 → 限大小 → 只认图片 → 线程池识别。
 * 图只在本进程内存里走：不发任何外部模型、不落盘、不打日志。认不出 / 忙 / 图坏了都交给调用方按「没认出」处理（行们 = null）。
 */
import { NextResponse } from "next/server";
import { 认文件类型 } from "@/lib/invoice-ocr/recognize";
import { 成行, 框转块 } from "@/lib/invoice-ocr/fields";

export const 识图最大字节 = 5 * 1024 * 1024;
const 同时上限 = 2;
let 在认 = 0;

export type 识图依赖 = {
  开着: () => boolean;
  认人: () => Promise<{ id: string } | NextResponse>;
  能用: (人: { id: string }) => Promise<boolean>;
  记一次: (id: string) => boolean;
  认图: (图: Uint8Array, 信号?: AbortSignal) => Promise<{ poly?: unknown; text?: unknown }[]>;
};

const 话 = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });

async function 读体(req: Request): Promise<Uint8Array | null> {
  if (Number(req.headers.get("content-length") ?? 0) > 识图最大字节 || !req.body) return null;
  const 读 = req.body.getReader();
  const 块们: Uint8Array[] = [];
  let 共 = 0;
  for (;;) {
    const { done, value } = await 读.read();
    if (done) break;
    共 += value.byteLength;
    if (共 > 识图最大字节) { await 读.cancel().catch(() => undefined); return null; }
    块们.push(value);
  }
  return 共 ? new Uint8Array(Buffer.concat(块们)) : null;
}

export async function 处理本机识图(req: Request, 依: 识图依赖, 认完: (人: { id: string }, 字节: Uint8Array, 行们: string[] | null) => Promise<object>): Promise<NextResponse> {
  if (!依.开着()) return new NextResponse("Not Found", { status: 404 });
  const 人 = await 依.认人();
  if (人 instanceof NextResponse) return 人;
  if (!(await 依.能用(人))) return 话("没有权限", 403);
  if (!依.记一次(人.id)) return 话("识别得太快了，请稍后再试", 429);
  const 字节 = await 读体(req);
  if (!字节) return 话("文件太大（最多 5 MB）或是空的", 413);
  const 类型 = 认文件类型(字节);
  if (!类型 || 类型 === "pdf") return 话("只能识别图片（JPG / PNG / WebP）", 415);
  if (在认 >= 同时上限) return 话("识别的人多，请稍后再试", 429);
  在认++;
  let 行们: string[] | null = null;
  try {
    行们 = 成行(框转块(await 依.认图(字节, req.signal)));
  } catch {
    /* 忙 / 图坏了：按没认出 */
  } finally {
    在认--;
  }
  return NextResponse.json({ ok: true, ...(await 认完(人, 字节, 行们)) }, { headers: { "Cache-Control": "no-store" } });
}
