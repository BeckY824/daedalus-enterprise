/**
 * 企业版授权文件签发（只在我方本机用，不随客户程序发）。
 *
 *   node scripts/license-issue.mjs --customer <客户代号> --mode <按授权|试验田> --out <输出路径>
 *       [--add key1,key2]        按授权：在「二阶段前已有」全部之上追加的新增项
 *       [--features k1,k2,...]   按授权：整份清单手写（少了「二阶段前已有」的 key 会报警，需 --allow-drop）
 *       [--seats <正整数>]       席位，不写 = 不限（试验田不能带）
 *       [--days <天数>]          到期 = 签发时刻 + 天数（相对天数，不写日历日期），不写 = 不到期；到期只用于显示，不会自动失效（试验田不能带）
 *       [--credits <数>]         每月点数额度，不写 = 不限（试验田不能带）
 *       [--record-only]          点数只记账不拦截（试验田默认就是）
 *       [--private <私钥路径>]   默认 ~/CRM/.license-private-prod.pem
 *       [--allow-drop]           确认要关掉清单里漏列的旧功能
 *       [--public-key <公钥 PEM 路径>]  仅供测试：自检用这把公钥，默认用 license.ts 内置的正式公钥
 *
 * 客户代号用代号，不写真名。签完立即用运行时同一套验签（license.ts 的 验授权文本）自检，打印模式、启用几项、席位、到期。
 * 退出码：0 成功；1 签发或自检失败；2 用法不对 / 漏列旧 key 未加 --allow-drop
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const 根 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 私钥默认路径 = path.join(os.homedir(), "CRM", ".license-private-prod.pem");
const 布尔参数 = new Set(["allow-drop", "record-only"]);

export function 解析参数(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith("--")) throw new 用法错(`多余参数：${k}`);
    const 名 = k.slice(2);
    if (布尔参数.has(名)) o[名] = true;
    else {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new 用法错(`--${名} 缺少值`);
      o[名] = v;
    }
  }
  return o;
}

export class 用法错 extends Error {}

const 逗号 = (s) => String(s).split(",").map((x) => x.trim()).filter(Boolean);
const 正整数 = (名, v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw new 用法错(`--${名} 要是正整数`);
  return n;
};
const 非负整数 = (名, v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0) throw new 用法错(`--${名} 要是非负整数`);
  return n;
};

/**
 * 签发一份授权文件（纯函数 + 读私钥）。选项：{ 客户, 模式, 新增, 清单, 席位, 天数, 点数月额, 只记账, 私钥路径, 允许漏列, 公钥pem, 现在 }
 * 现在：毫秒时钟，调用方注入（CLI 传 Date.now()）。返回 { 文本, 状态, 漏列 }。
 */
export async function 签发文件(选项) {
  const 数据 = await import(pathToFileURL(path.join(根, "src/lib/capability-data.ts")).href);
  const 库 = await import(pathToFileURL(path.join(根, "src/lib/license.ts")).href);
  const { 全部key, 二阶段前已有 } = 数据;
  const { 签发授权, 验授权文本, 内置公钥 } = 库;

  const 客户 = (选项.客户 ?? "").trim();
  if (!客户) throw new 用法错("缺少 --customer 客户代号");
  if (选项.模式 !== "按授权" && 选项.模式 !== "试验田") throw new 用法错("--mode 只能是 按授权 或 试验田");
  if (选项.现在 === undefined) throw new Error("缺少注入的时钟");
  const 试验田 = 选项.模式 === "试验田";

  let 启用;
  let 漏列 = [];
  if (试验田) {
    if (选项.清单 || 选项.新增?.length) throw new 用法错("试验田是全开，不能再指定 --features / --add");
    if (选项.席位 !== undefined || 选项.天数 !== undefined || 选项.点数月额 !== undefined) throw new 用法错("试验田是不限席位、不到期、只记账，不能带 --seats / --days / --credits");
    启用 = ["*"];
  } else {
    const 合法 = new Set(全部key);
    const 校 = (l) => {
      const 坏 = l.filter((k) => !合法.has(k));
      if (坏.length) throw new 用法错(`不认识的功能 key：${坏.join("、")}`);
    };
    if (选项.清单) {
      校(选项.清单);
      启用 = [...new Set(选项.清单)];
    } else {
      校(选项.新增 ?? []);
      启用 = [...new Set([...二阶段前已有, ...(选项.新增 ?? [])])];
    }
    漏列 = 二阶段前已有.filter((k) => !启用.includes(k));
    if (漏列.length && !选项.允许漏列) {
      throw new 用法错(`按授权模式下清单漏了「二阶段前已有」的功能：${漏列.join("、")}。漏列会把客户现有功能关掉；确认要关请加 --allow-drop`);
    }
  }

  const 私钥路径 = 选项.私钥路径 ?? 私钥默认路径;
  if (!fs.existsSync(私钥路径)) throw new Error(`私钥文件不存在：${私钥路径}`);
  const 私钥 = fs.readFileSync(私钥路径, "utf8");

  const 授权 = {
    版本: 1,
    客户,
    席位: 试验田 ? null : (选项.席位 ?? null),
    到期: 试验田 || 选项.天数 == null ? null : new Date(选项.现在 + 选项.天数 * 86_400_000).toISOString(),
    点数月额: 选项.点数月额 ?? null,
    点数只记账: 试验田 ? true : !!选项.只记账,
    启用功能: 启用,
    签发时间: new Date(选项.现在).toISOString(),
    ...(试验田 ? { 试验田: true } : {}),
  };
  const 文本 = 签发授权(授权, 私钥);
  const 状态 = 验授权文本(文本, 选项.公钥pem ?? 内置公钥);
  return { 文本, 状态, 漏列 };
}

async function main() {
  let o;
  try {
    o = 解析参数(process.argv.slice(2));
    for (const k of Object.keys(o)) {
      if (!["customer", "mode", "add", "features", "seats", "days", "credits", "record-only", "private", "allow-drop", "public-key", "out"].includes(k)) throw new 用法错(`不认识的参数 --${k}`);
    }
    if (!o.out) throw new 用法错("缺少 --out 输出路径");
    if (o.add && o.features) throw new 用法错("--add 和 --features 二选一");
    const r = await 签发文件({
      客户: o.customer,
      模式: o.mode,
      新增: o.add ? 逗号(o.add) : undefined,
      清单: o.features ? 逗号(o.features) : undefined,
      席位: o.seats !== undefined ? 正整数("seats", o.seats) : undefined,
      天数: o.days !== undefined ? 非负整数("days", o.days) : undefined,
      点数月额: o.credits !== undefined ? 非负整数("credits", o.credits) : undefined,
      只记账: !!o["record-only"],
      私钥路径: o.private ? path.resolve(o.private) : undefined,
      允许漏列: !!o["allow-drop"],
      公钥pem: o["public-key"] ? fs.readFileSync(o["public-key"], "utf8") : undefined,
      现在: Date.now(),
    });
    if (r.漏列.length) console.warn(`警告：已按 --allow-drop 关掉旧功能：${r.漏列.join("、")}`);
    if (r.状态.状态 !== "有效") {
      console.error(`自检失败（${r.状态.状态}）：${r.状态.原因}。文件未写出。`);
      process.exit(1);
    }
    const 出 = path.resolve(o.out);
    if (fs.existsSync(出)) throw new Error(`输出文件已存在，不覆盖：${出}（换一个 --out 路径）`);
    fs.writeFileSync(出, r.文本, { flag: "wx" });
    const a = r.状态.授权;
    console.log(`已签发并自检通过：${出}`);
    if (o["public-key"]) console.log("【注意】自检未用正式公钥，此文件不可发给客户");
    console.log(`模式：${a.试验田 === true ? "试验田" : "按授权"}｜启用功能：${a.启用功能.includes("*") ? "全开(*)" : `${a.启用功能.length} 项`}｜席位：${a.席位 ?? "不限"}｜到期：${a.到期 ?? "不到期"}`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(e instanceof 用法错 ? 2 : 1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
