/**
 * 把企业版开通脚本（scripts/ent-provision.ts，含授权校验 @/lib/license 等全部依赖）打成单个 cjs，随部署包带上。
 * 客户服务器的部署包是 .next/standalone，没有 src、scripts、tsx，所以开通不能 `npx tsx`，要 `node ent-provision.cjs`。
 * 做法同 prisma/seed.ts → seed.js（ent-deploy.sh 里的 esbuild 一行）：@/ 别名由 esbuild 解析；prisma 客户端留在外面，
 * 运行时 require ./src/generated/prisma，即包里 standalone 自带的那份（带 linux 引擎），所以 cjs 必须放在 app 目录下（和 seed.js 同处）。
 *
 * 用法（代码副本根目录）：node scripts/build-ent-provision.mjs --out <目录>   → <目录>/ent-provision.cjs
 * 包内运行（先导入实例环境文件；口令走环境变量）：cd <目录>/app && node ent-provision.cjs --org <公司代号> --admin <用户名> [--license <授权文件>]
 */
import { build } from "esbuild";
import path from "node:path";

const 根 = path.resolve(import.meta.dirname, "..");
const i = process.argv.indexOf("--out");
if (i < 0 || !process.argv[i + 1]) {
  console.error("用法：node scripts/build-ent-provision.mjs --out <目录>");
  process.exit(2);
}
const 出 = path.resolve(process.argv[i + 1]);

await build({
  absWorkingDir: 根,
  entryPoints: ["scripts/ent-provision.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  alias: { "@": "./src" },
  external: ["./src/generated/prisma", "@/generated/prisma"],
  // 源码用 import.meta.url 判断「是不是直接被运行」；cjs 里没有它，换成本文件的 file: 地址
  define: { "import.meta.url": "__importMetaUrl" },
  banner: { js: 'const __importMetaUrl=require("url").pathToFileURL(__filename).href;' },
  logLevel: "warning",
  outfile: path.join(出, "ent-provision.cjs"),
});
console.log(path.join(出, "ent-provision.cjs"));
