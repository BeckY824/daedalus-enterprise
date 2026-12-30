import { 飞书事件最大字节 } from "@/packs/feishu/lib/feishu-events";

/** 流式读 body，边读边计数，超限中止；返回 null 表示超限 */
export async function 限量读(req: Request): Promise<string | null> {
  const 声明 = Number(req.headers.get("content-length"));
  if (Number.isFinite(声明) && 声明 > 飞书事件最大字节) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const 块们: Uint8Array[] = [];
  let 总 = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    总 += value.byteLength;
    if (总 > 飞书事件最大字节) {
      await reader.cancel().catch(() => {});
      return null;
    }
    块们.push(value);
  }
  return Buffer.concat(块们).toString("utf8");
}
