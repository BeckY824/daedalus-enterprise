/**
 * T-0532 只针对指定跟进编号的 AI 复核重判（凑字 / 敷衍 / 整词重复）。已在途的凑字行不自动批量送 AI，要重判就逐条点名。
 * 默认空跑：只回每条规则判成什么、会不会送 AI，不调 AI、不写库。真跑：CONFIRM=yes 加 --apply。
 * 只回编号和结论，不打印正文。正式库写入由总控先报再写；库连接走环境里的 DATABASE_URL（不在这里读或打印）。
 * 用法：npx tsx scripts/ent-ai-rejudge.ts <跟进id> [<跟进id>...]            空跑
 *       CONFIRM=yes npx tsx scripts/ent-ai-rejudge.ts --apply <跟进id> ...   真跑（强制重判，已有结论也重来）
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { AI复核并重判 } from "@/lib/enterprise/ai-judge-run";

const 参 = process.argv.slice(2);
const 真跑 = 参.includes("--apply");
const ids = 参.filter((x) => !x.startsWith("--"));
if (!ids.length || (真跑 && process.env.CONFIRM !== "yes")) {
  console.error("用法：npx tsx scripts/ent-ai-rejudge.ts [--apply（要 CONFIRM=yes）] <跟进id>...");
  process.exit(2);
}
async function main() {
  for (const id of ids) {
    const r = await AI复核并重判(id, { 强制: true, 空跑: !真跑 });
    console.log(`${id}\t${r.结果}\t规则原因=${r.原因 ?? "无"}\t${r.结论 ?? ""}`);
  }
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
