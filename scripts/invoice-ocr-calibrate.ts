/**
 * 发票识别样票校准（T-1030）：直接调识别函数，不经接口、不写库、不联网。只读样票。
 *
 *   先跑一次 node scripts/build-ocr.mjs（生成本机识别线程）
 *   npx tsx scripts/invoice-ocr-calibrate.ts <样票目录> [正确值.json]
 *
 * 正确值.json 由人看票抄写，和样票放同一处、不进仓库：{ "文件名": { "发票号码": "…", "开票日期": "YYYY-MM-DD", "金额": 0, "币种": "CNY" } }
 * 输出只有「第几张（文件名排序）、哪一格、对 / 空 / 错」、大写核对、耗时和合计；不打印票面内容和文件名。
 * 识别功能不认税额和票种，正确值里写了也不比。
 */
import fs from "node:fs";
import path from "node:path";
import { 识别发票, type 识别依赖 } from "@/packs/finance/lib/invoice-ocr/recognize";
import { 认文件类型 } from "../src/lib/file-ocr/file-type";
import { 没读到大写话 } from "@/packs/finance/lib/invoice-ocr/fields";

const 格们 = ["发票号码", "开票日期", "金额", "币种"] as const;

function 读正确值(文件: string): Record<string, Record<string, unknown>> {
  try {
    const x: unknown = JSON.parse(fs.readFileSync(文件, "utf8"));
    if (x && typeof x === "object") return x as Record<string, Record<string, unknown>>;
  } catch { /* 解析报错会带出原文片段，换成下面固定的话 */ }
  throw new Error("正确值文件读不了（要是 JSON：{ 文件名: { 格: 值 } }）");
}

export async function 校准(目录: string, 正确文件: string | undefined, 依赖: 识别依赖): Promise<string[]> {
  const 正确 = 正确文件 ? 读正确值(正确文件) : {};
  // macOS 存的文件名和手打的可能是两种 Unicode 写法
  const 查 = new Map(Object.entries(正确).map(([k, v]) => [k.normalize("NFC"), v]));
  const 名们 = fs.readdirSync(目录).filter((n) => /\.(pdf|jpe?g|png|webp)$/i.test(n)).sort();
  const 出: string[] = [];
  const 数 = { 对: 0, 错: 0, 空: 0, 未核: 0 };
  for (const [i, 名] of 名们.entries()) {
    const 张 = `第 ${i + 1} 张`;
    const 字节 = new Uint8Array(fs.readFileSync(path.join(目录, 名)));
    const 起 = Date.now();
    const r = await 识别发票(字节, 依赖);
    出.push(`${张}（${认文件类型(字节) ?? "认不出类型"}，${r.来源}，${((Date.now() - 起) / 1000).toFixed(1)} 秒）`);
    for (const 格 of 格们) {
      const 值 = r.字段[格];
      const 该 = 查.get(名.normalize("NFC"))?.[格];
      const 有正确 = 该 !== undefined && 该 !== null && 该 !== "";
      if (值 === null) { 数.空++; 出.push(`${张} ${格}：空`); continue; }
      if (!有正确) { 数.未核++; 出.push(`${张} ${格}：有值（未核）`); continue; }
      const 同 = 格 === "金额" ? Math.round(Number(值) * 100) === Math.round(Number(该) * 100) : String(值) === String(该).trim();
      数[同 ? "对" : "错"]++;
      出.push(`${张} ${格}：${同 ? "对" : "错"}`);
    }
    // 只有人民币票的大写能自己核小写
    if (r.字段.币种 === "CNY") 出.push(`${张} 大写核对：${!r.金额提示 ? (r.字段.金额 === null ? "没核" : "一致") : r.金额提示 === 没读到大写话 ? "没读到大写" : "对不上"}`);
  }
  出.push(`合计：对 ${数.对}，错 ${数.错}，空 ${数.空}，有值未核 ${数.未核}（共 ${名们.length} 张）`);
  return 出;
}

async function main() {
  const [目录, 正确文件] = process.argv.slice(2);
  if (!目录) throw new Error("用法：npx tsx scripts/invoice-ocr-calibrate.ts <样票目录> [正确值.json]");
  const { 取识别池 } = await import("../src/lib/card-scan/server/pool");
  const 出 = await 校准(目录, 正确文件, { 认图: (图, signal) => 取识别池().认(图, "PP-OCRv6_tiny", { signal }) });
  console.log(出.join("\n"));
  process.exit(0); // 识别线程闲 10 分钟才关，不等它
}

if (process.argv[1]?.endsWith("invoice-ocr-calibrate.ts")) {
  main().catch((e: unknown) => {
    // 只出错误名和自己写的话，不带路径和文件内容
    console.error(e instanceof Error && /^(用法|正确值文件)/.test(e.message) ? e.message : `校准没跑成（${e instanceof Error ? e.name : "未知错误"}）`);
    process.exit(1);
  });
}
