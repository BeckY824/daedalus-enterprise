/**
 * 守门（有效沟通二期 A1，P-沟通-16）：新建沟通的入口都要调 记重复标记（它结尾自带 记无效标记），
 * 不然统计会把无效当有效数，查重领取 / 重复咨询 24 小时内粘同一句也会拨钟。
 * 例外只有一类（E-564 起建档向导 ×2、线索转项目、查重领取也都标，不再有「只记重复」），写明理由：
 *   - 系统留痕 / 导入 / 演示数据：同号再次录入的系统记录、导入、演示灌数，不是人写的沟通；
 * 不连库、不 import 业务代码。
 */
import { describe, it, expect } from "vitest";
import { 源文件们, 找写处, type 写处 } from "./helpers/source-scan";

const 写处们 = 找写处(源文件们(), /\.followUp\.(create|createMany|upsert)\(/g);

type 类 = "两样都记" | "豁免";
const 清单: { 文件: string; 函数: string; 类: 类; 为什么: string }[] = [
  { 文件: "app/(app)/customers/[id]/actions.ts", 函数: "saveFollowUp", 类: "两样都记", 为什么: "客户页记沟通（含改内容重判）" },
  { 文件: "lib/project/db.ts", 函数: "记项目沟通", 类: "两样都记", 为什么: "项目详情记沟通" },
  { 文件: "app/(app)/customers/[id]/project-actions.ts", 函数: "给客户建项目", 类: "两样都记", 为什么: "建项目带出的首条沟通，不属于 E-562 待定的 4 个入口" },
  { 文件: "lib/project/wizard.ts", 函数: "向导接着建", 类: "两样都记", 为什么: "E-564 定 5 个入口都标" },
  { 文件: "lib/project/wizard.ts", 函数: "只建客户接着建", 类: "两样都记", 为什么: "E-564 定 5 个入口都标" },
  { 文件: "lib/project/from-lead.ts", 函数: "线索建项目", 类: "两样都记", 为什么: "E-564 定 5 个入口都标" },
  { 文件: "lib/enterprise/dedupe-claim.ts", 函数: "查重领取记沟通", 类: "两样都记", 为什么: "E-564 定 5 个入口都标" },
  { 文件: "lib/enterprise-import/apply.ts", 函数: "建", 类: "豁免", 为什么: "导入：历史数据，不按二期判" },
  { 文件: "lib/enterprise-import/revert.ts", 函数: "建回", 类: "豁免", 为什么: "导入撤回后恢复：历史数据" },
  { 文件: "lib/enterprise/repeat-inquiry-v1.ts", 函数: "活跃支重复咨询", 类: "豁免", 为什么: "重复咨询系统留痕（标题带同号再次录入前缀），不是沟通" },
  { 文件: "lib/enterprise/repeat-inquiry-v1-run.ts", 函数: "记沉睡材料", 类: "豁免", 为什么: "重复咨询沉睡支系统留痕（标题带同号再次录入前缀），不是沟通" },
  { 文件: "lib/enterprise/same-number-collab.ts", 函数: "同号再次录入", 类: "豁免", 为什么: "同号再次录入的系统留痕，不是沟通" },
  { 文件: "lib/enterprise/same-number-collab.ts", 函数: "同号只记备注", 类: "豁免", 为什么: "同号留痕，不是沟通" },
  { 文件: "app/(app)/customers/repeat-inquiry-actions.ts", 函数: "沉睡换人", 类: "豁免", 为什么: "E-706 出口 C 遇沉睡客户：沟通记成同号再次录入系统留痕，不是沟通" },
  { 文件: "lib/shared-ws/dataset.ts", 函数: "灌演示数据", 类: "豁免", 为什么: "演示数据" },
  { 文件: "lib/enterprise/tri-state-hold.ts", 函数: "继续持有", 类: "豁免", 为什么: "E-726 上级代选「我还在跟」时同填的沟通：写之前已按有效沟通判过（无意义拦、占位词 / 敷衍词不放行），只在即将回收第一天出现一条" },
];
const 在清单 = (w: 写处) => 清单.find((x) => x.文件 === w.文件 && x.函数 === w.函数);

describe("新建沟通的入口都调记重复标记（二期 A1）", () => {
  it("扫得到：写处够多", () => {
    expect(写处们.length).toBeGreaterThanOrEqual(10);
  });

  it("每一处新建沟通都在清单里", () => {
    expect(写处们.filter((w) => !在清单(w)).map((w) => `${w.位置}（${w.函数}）`)).toEqual([]);
  });

  it("两样都记的：所在函数里调了 记重复标记 且没带「只记重复」", () => {
    const 坏: string[] = [];
    for (const w of 写处们) {
      const x = 在清单(w);
      if (x?.类 !== "两样都记") continue;
      if (!/记重复(?:标记)?\??\.?\(/.test(w.函数体)) 坏.push(`${w.位置}（${w.函数}）没调 记重复标记`);
      if (/只记重复/.test(w.函数体)) 坏.push(`${w.位置}（${w.函数}）带了「只记重复」，不该`);
    }
    expect(坏).toEqual([]);
  });

  it("清单每条都还用得上（代码改了就删掉）", () => {
    for (const x of 清单) expect([x.文件, x.函数, 写处们.some((w) => w.文件 === x.文件 && w.函数 === x.函数)]).toEqual([x.文件, x.函数, true]);
  });
});
