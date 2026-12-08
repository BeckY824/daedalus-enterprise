/**
 * ent-credit.test.ts 的「真并发」子进程：自己一个 PrismaClient、连同一个测试库，
 * 反复 冻结 → 结算 / 退回，把结果（和出过的错）用 JSON 打到 stdout。由 child_process.fork 起，不是测试文件。
 * 参数：process.argv[2] = 第几号子进程，[3] = 轮数
 */
import { 冻结, 结算, 退回 } from "@/lib/enterprise/credit";

async function main() {
  const 号 = Number(process.argv[2]);
  const 轮数 = Number(process.argv[3]);
  const 结果 = { 号, 已冻结: 0, 余额不足: 0, 已结算: 0, 已退回: 0, 错: [] as string[] };
  for (let i = 0; i < 轮数; i++) {
    try {
      const f = await 冻结({ 入口: "child", 用户: `c${号}`, 点数: 10 });
      if (f.状态 === "余额不足") {
        结果.余额不足++;
        continue;
      }
      结果.已冻结++;
      if (i % 3 === 0) {
        await 退回(f.冻结id, "测试");
        结果.已退回++;
      } else {
        await 结算(f.冻结id, (i * 7) % 15); // 0..14，有少于也有超过冻结额的
        结果.已结算++;
      }
    } catch (e) {
      结果.错.push(`${(e as Error).name}:${(e as Error).message}`);
    }
  }
  process.stdout.write(`RESULT ${JSON.stringify(结果)}\n`);
  process.exit(0);
}
void main();
