import { 附件上限字节 } from "@/lib/attachment-rules";

/** 读请求体，超过上限就不读了：回 超了 = 读到的字节数（至少超了这么多） */
export async function 读体(req: Request): Promise<Uint8Array | { 超了: number } | null> {
  if (!req.body) return null;
  const 读 = req.body.getReader();
  const 块们: Uint8Array[] = [];
  let 共 = 0;
  for (;;) {
    const { done, value } = await 读.read();
    if (done) break;
    共 += value.byteLength;
    if (共 > 附件上限字节) { await 读.cancel().catch(() => undefined); return { 超了: 共 }; }
    块们.push(value);
  }
  if (!共) return null;
  const 体 = new Uint8Array(共);
  let i = 0;
  for (const b of 块们) { 体.set(b, i); i += b.byteLength; }
  return 体;
}
