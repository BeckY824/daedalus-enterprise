/**
 * POST /api/contract/ocr 的处理（合同自动识别）。依赖从外面传进来。
 * 顺序：开关 → 认人 → 权限 → 限次 → 并发占位 → 限大小 → 认文件类型 → 排队 → 识别。
 * body = 合同文件原始字节（图片 / PDF）。200 { ok, 来源, 页数, 认了页数, 总金额, 币种, 合同号, 阶段, 提示?, 忙? }
 * 只回建议、不写库；合同内容只在本进程内存里走：不发任何外部模型、不落盘、不打日志。
 *
 * PDF 解析借发票那套（invoice-ocr/pdf.ts）：最多认前 20 页；有文字层的页直接取字，没有的（扫描页）逐页取图逐页认。
 * 解析线程每个进程只有 1 个（发票也要用），所以每取一页图开一次、取完就关，识图时不占着。
 * 内存：一份合同手里同时只留一页的图。时间：整份有总时限，到点把已认到的页给出来。认不到的页要在 提示 里说出来。
 */
import { NextResponse } from "next/server";
import { 认文件类型 } from "@/lib/invoice-ocr/recognize";
import { 外贸不识别话 } from "@/lib/project/foreign-line";
import { 成行, 框转块, type 文字块 } from "@/lib/invoice-ocr/fields";
import { 开PDF, 发票文件错, 解析限时毫秒, 内存线字节 } from "@/lib/invoice-ocr/pdf";
import { 认合同, 空认到, type 合同认到, type 合同页 } from "./fields";

/** 只合同放到 10 MB（发票、到账截图仍是 5 MB）。别再往上调：带切换视图票的请求 proxy 只缓冲 10 MB（view-as-gate.ts） */
export const 合同最大字节 = 10 * 1024 * 1024;
export const 合同最多页 = 20;
/** 一份合同从开始解析到交结果的总时限 */
export const 合同总时限毫秒 = 90_000;
/** 解析线程被别人占着时隔多久再试 */
const 再试间隔毫秒 = 200;
/** 头一次开 PDF 时解析线程被占着，最多等这么久，还占着回「忙」 */
const 头次等毫秒 = 3_000;
/**
 * 同一个进程一次只认一份合同，再来一份排队，第三份回忙（按进程算，不是全服务；解析线程 pdf.ts 也是每进程 1 个）。
 * 合同自己数，和发票、到账截图分开。在场 = 正在认的 + 排队的（读文件前就占位，免得被拒的请求也先读进 10 MB）
 */
const 在场上限 = 2;
let 在场 = 0;
let 队尾: Promise<void> = Promise.resolve();

/** 排到自己再往下走；请求撤了就不等了。回的函数用完必须调，下一份才能开始 */
async function 轮到我(信号?: AbortSignal): Promise<() => void> {
  const 前 = 队尾;
  let 放!: () => void;
  const 我的 = new Promise<void>((r) => { 放 = r; });
  队尾 = 前.then(() => 我的);
  await new Promise<void>((r) => {
    if (信号?.aborted) return r();
    信号?.addEventListener("abort", () => r(), { once: true });
    void 前.then(r);
  });
  return 放;
}

export type 合同依赖 = {
  开着: () => boolean;
  认人: () => Promise<{ id: string } | NextResponse>;
  能录: (人: { id: string }) => Promise<boolean>;
  /** 这一单是不是外贸：外贸以 PI 为准，不识别 */
  外贸?: () => Promise<boolean>;
  记一次: (id: string) => boolean;
  认图: (图: Uint8Array, 信号?: AbortSignal) => Promise<{ poly?: unknown; text?: unknown }[]>;
  是太忙: (e: unknown) => boolean;
  /** 只给用例改小 */
  总时限毫秒?: number;
};

/** 排过队 = 前面还有一份在认，这份等过了 */
export type 合同识别结果 = 合同认到 & { 来源: "文字层" | "图片识别" | "没认出"; 页数: number; 认了页数: number; 提示?: string; 忙?: true; 排过队?: true };

const 没认出话 = "没能自动识别，请手动填写";
const 忙话 = "识别的人多，请稍后再试，或手动填写";

const 话 = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });

const 太大话 = `文件太大（最多 ${合同最大字节 / 1024 / 1024} MB），请分几份传，或压缩后再传`;

async function 读体(req: Request): Promise<Uint8Array | "太大" | "空"> {
  if (Number(req.headers.get("content-length") ?? 0) > 合同最大字节) return "太大";
  if (!req.body) return "空";
  const 读 = req.body.getReader();
  const 块们: Uint8Array[] = [];
  let 共 = 0;
  for (;;) {
    const { done, value } = await 读.read();
    if (done) break;
    共 += value.byteLength;
    if (共 > 合同最大字节) { await 读.cancel().catch(() => undefined); return "太大"; }
    块们.push(value);
  }
  return 共 ? new Uint8Array(Buffer.concat(块们)) : "空";
}

const 没认到 = (页数: number, 提示 = 没认出话, 忙 = false): 合同识别结果 => ({ ...空认到(), 来源: "没认出", 页数, 认了页数: 0, 提示, ...(忙 ? { 忙: true as const } : {}) });

function 出结果(页们: 合同页[], 来源: "文字层" | "图片识别", 页数: number, 提示?: string): 合同识别结果 {
  const 认到 = 认合同(页们);
  const 有 = 认到.总金额.候选.length > 0 || 认到.合同号.值 !== null || 认到.阶段.length > 0;
  提示 = [认到.总金额.说明, 提示].filter(Boolean).join("；") || undefined;
  return { ...认到, 来源: 有 ? 来源 : "没认出", 页数, 认了页数: 页们.length, ...(提示 || !有 ? { 提示: [有 ? "" : 没认出话, 提示].filter(Boolean).join("；") } : {}) };
}

/** PDF 文字层的块按页分开：pdf-worker 给的 y = (页 - 1) * 100000 - 页内纵坐标 */
function 分页(块们: 文字块[]): 合同页[] {
  const 页块 = new Map<number, 文字块[]>();
  for (const b of 块们) {
    const 页 = Math.round(b.y / 100_000) + 1;
    (页块.get(页) ?? 页块.set(页, []).get(页)!).push(b);
  }
  return [...页块].sort((a, b) => a[0] - b[0]).map(([页, 们]) => ({ 页, 行们: 成行(们) }));
}

class 到点了 extends Error {}
type 文件 = Awaited<ReturnType<typeof 开PDF>>;

/** 开合同 PDF：解析线程忙就隔一会再试，试满 最多等 还忙就抛「忙」 */
async function 开合同(字节: Uint8Array, 剩: () => number, 最多等 = Infinity): Promise<文件> {
  const 起 = performance.now();
  for (;;) {
    if (剩() <= 0) throw new 到点了();
    try {
      return await 开PDF(字节, Math.min(解析限时毫秒, 剩()), 内存线字节, 合同最多页);
    } catch (e) {
      if (!(e instanceof 发票文件错) || e.码 !== "忙" || performance.now() - 起 >= 最多等) throw e;
    }
    await new Promise((r) => setTimeout(r, 再试间隔毫秒));
  }
}

/** 认一张图，超过剩下的时间就不等了（还在排队的一并撤掉） */
async function 限时认图(图: Uint8Array, 依: 合同依赖, 剩毫秒: number, 信号?: AbortSignal): Promise<string[]> {
  if (剩毫秒 <= 0) throw new 到点了();
  const 撤 = new AbortController();
  let 表: ReturnType<typeof setTimeout> | undefined;
  const 到点 = new Promise<never>((_, no) => { 表 = setTimeout(() => { no(new 到点了()); 撤.abort(); }, 剩毫秒); });
  try {
    const 框 = await Promise.race([依.认图(图, 信号 ? AbortSignal.any([信号, 撤.signal]) : 撤.signal), 到点]);
    return 成行(框转块(框));
  } finally {
    clearTimeout(表);
  }
}

async function 识别合同(字节: Uint8Array, 是PDF: boolean, 依: 合同依赖, 信号?: AbortSignal): Promise<合同识别结果> {
  const 止点 = performance.now() + (依.总时限毫秒 ?? 合同总时限毫秒);
  const 剩 = () => Math.ceil(止点 - performance.now());
  if (!是PDF) return 出结果([{ 页: 1, 行们: await 限时认图(字节, 依, 剩(), 信号) }], "图片识别", 1);

  let 开着的: 文件 | null = null;
  let 页数 = 0;
  let 页们: 合同页[] = [];
  try {
    开着的 = await 开合同(字节, 剩, 头次等毫秒);
    页数 = 开着的.页数;
    try { 页们 = 分页(await 开着的.取字()); } catch { /* 取字失败：逐页当扫描件认 */ }
  } catch (e) {
    开着的?.关();
    if (e instanceof 到点了) return 没认到(0);
    if (!(e instanceof 发票文件错)) throw e;
    return e.码 === "忙" ? 没认到(0, 忙话, true) : 没认到(0);
  }

  // 一页只有零星几个字（扫描页上的水印、页码）当这页没有文字层
  const 末页 = Math.min(页数, 合同最多页);
  const 字够 = new Set(页们.filter((p) => p.行们.join("").length >= 10).map((p) => p.页));
  const 缺 = Array.from({ length: 末页 }, (_, i) => i + 1).filter((p) => !字够.has(p));
  const 出 = new Map(页们.map((p) => [p.页, p]));
  const 没认: number[] = [];
  let 图认了 = 0;
  let 停: "时间" | "忙" | null = null;
  try {
    for (const [序, 页] of 缺.entries()) {
      if (信号?.aborted) break;
      try {
        开着的 ??= await 开合同(字节, 剩);
        let 图: Uint8Array | null = null;
        // 图取到手就关线程：识图要等很久，别占着解析的位置
        try { 图 = await 开着的.取图(页); } finally { 开着的.关(); 开着的 = null; }
        if (!图) { 没认.push(页); continue; }
        出.set(页, { 页, 行们: await 限时认图(图, 依, 剩(), 信号) });
        图认了++;
      } catch (e) {
        if (e instanceof 到点了) 停 = "时间";
        else if (依.是太忙(e)) 停 = "忙";
        // 这一页解不开 / 图坏了：接着认下一页
        if (!停) { 没认.push(页); continue; }
        没认.push(...缺.slice(序));
        break;
      }
    }
  } finally {
    开着的?.关();
  }

  const 认了 = [...出.values()].sort((a, b) => a.页 - b.页);
  const 说 = [
    页数 > 合同最多页 ? `只认了前 ${合同最多页} 页（共 ${页数} 页），后面的请自己看` : "",
    停 === "时间" ? "时间不够，没认完" : 停 === "忙" ? "识别的人多，没认完" : "",
    没认.length ? `第 ${没认.join("、")} 页没认出来，请自己看一眼` : "",
  ].filter(Boolean).join("；") || undefined;
  if (!认了.length) return 停 === "忙" ? 没认到(页数, 忙话, true) : 没认到(页数, [没认出话, 说].filter(Boolean).join("；"));
  return { ...出结果(认了, 图认了 ? "图片识别" : "文字层", 页数, 说), ...(停 === "忙" ? { 忙: true as const } : {}) };
}

export async function 处理合同识别(req: Request, 依: 合同依赖): Promise<NextResponse> {
  if (!依.开着()) return new NextResponse("Not Found", { status: 404 });
  const 人 = await 依.认人();
  if (人 instanceof NextResponse) return 人;
  if (!(await 依.能录(人))) return 话("能给这个项目录合同的人才能用合同识别", 403);
  if (await 依.外贸?.()) return 话(外贸不识别话, 422);
  if (!依.记一次(人.id)) return 话("识别得太快了，请稍后再试", 429);
  if (在场 >= 在场上限) return 话("前面还有一份在认，还有人在排队，请稍后再试", 429);
  在场++;
  try {
    const 字节 = await 读体(req);
    if (字节 === "太大") return 话(太大话, 413);
    if (字节 === "空") return 话("文件是空的", 413);
    const 类型 = 认文件类型(字节);
    if (!类型) return 话("只能识别图片（JPG / PNG / WebP）或 PDF", 415);
    const 排过队 = 在场 > 1;
    const 放 = await 轮到我(req.signal);
    let 结果: 合同识别结果;
    try {
      结果 = req.signal.aborted ? 没认到(0) : await 识别合同(字节, 类型 === "pdf", 依, req.signal);
    } catch (e) {
      结果 = 依.是太忙(e) ? 没认到(0, 忙话, true) : 没认到(0);
    } finally {
      放();
    }
    return NextResponse.json({ ok: true, ...结果, ...(排过队 ? { 排过队: true as const } : {}) }, { headers: { "Cache-Control": "no-store" } });
  } finally {
    在场--;
  }
}
