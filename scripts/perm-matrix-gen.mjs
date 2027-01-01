#!/usr/bin/env node
/**
 * 权限矩阵生成器（二阶段 v2 杠杆 2「总表即测试」，12-05）。
 *
 * 矩阵 = 每个受权限保护的入口（route.ts 的 HTTP 方法 + "use server" 文件导出的动作）× 十二种身份（五种身份 + 只读管理员、渠道运营、条线总管理 + 四种「管理员兼…」组合身份（账号 ADMIN + 业务角色 admin,…，即兼管理员，不是系统管理员）） 的「现行代码实际判定」。
 * 期望值只取代码的实际结果：由 tests/permissions/matrix.test.ts 的同一套调用（测试库逐身份真调）录出，不凭总表、不凭 expected.json。
 *
 *   node scripts/perm-matrix-gen.mjs           重新生成 tests/permissions/matrix.generated.json（起 vitest，约几分钟），
 *                                              并和 expected.json 比重叠部分、列覆盖缺口
 *   node scripts/perm-matrix-gen.mjs --check   静态检查（不连库、不起 vitest，约 1 秒）：生成文件的源文件指纹和现在的代码对不上就红
 *                                              （改了某个入口文件 / 共享权限判定文件，没重新生成）；推送前钩子经
 *                                              tests/permissions-generated-fresh.test.ts 固定跑
 *   node scripts/perm-matrix-gen.mjs --gaps    只列覆盖缺口（代码里有权限判断、矩阵没登记的入口），不起 vitest
 *
 * 每行带稳定测试 ID：`perm:<键>`；逐格 ID = `perm:<键>@<身份>`（契约测试 tests/permissions/matrix-generated.test.ts 的用例名就是键）。
 * 输出稳定：键按 localeCompare 排序、指纹按路径排序、无时间戳，同一份代码生成两次文件逐字节一致。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { 判断特征, 是动作文件, 是库文件 } from "./perm-matrix-shared.mjs";

const 仓库 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const 源根 = path.join(仓库, "src");
const 生成文件 = path.join(仓库, "tests/permissions/matrix.generated.json");
const 缺口文件 = path.join(仓库, "tests/permissions/matrix.generated.gaps.txt");
const 期望文件 = path.join(仓库, "tests/permissions/expected.json");
const 身份们 = ["未登录", "销售", "市场", "经理", "老板"];
/** 生成文件多出的七列（matrix.test.ts 在 PERM_GEN 下多测）：只读管理员、渠道运营、条线总管理三列整列不比 expected.json；四个「管理员兼…」组合身份只比 expected.json 里「组合身份期望」点名的格子 */
const 扩展身份们 = ["只读管理员", "渠道运营", "条线总管理", "管理员兼销售", "管理员兼销售管理设线", "管理员兼教练", "管理员兼销售只看某人"];

const 走 = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? 走(path.join(d, e.name)) : [path.join(d, e.name)]));
const 相对 = (f) => path.relative(仓库, f).split(path.sep).join("/");
/** 算哈希前去掉注释和空行：只改注释、空白不换指纹（不必重生成）。// 只认前面是空白或行首的（http:// 不动）；字符串里恰好含「 // 」时那一段不进哈希，属可接受的近似 */
const 去注释 = (s) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/[^\n]*/g, "$1")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l !== "")
    .join("\n");
const sha = (f) => crypto.createHash("sha1").update(去注释(fs.readFileSync(f, "utf8"))).digest("hex").slice(0, 16);
const 全部 = () => 走(源根).filter((f) => !f.includes(`${path.sep}generated${path.sep}`) && /\.tsx?$/.test(f));
const 是路由文件 = (f) => path.basename(f) === "route.ts" && f.startsWith(path.join(源根, "app"));

/** 共享的权限判定文件：入口文件本身没变、判定库变了，生成文件也该重生成。= src/lib 下命中 判断特征 的全部文件（B2-8 修复）+ 原来按文件名认的那几份（auth / team-scope / scope-sql 和 lib/enterprise 下 perm / role / visib / scope / guard / rules / permissions 类，判断特征没命中的也留着） */
function 共享判定文件() {
  const 集 = new Set(全部().map(相对).filter((r) => 是库文件(r) && 判断特征.test(fs.readFileSync(path.join(仓库, r), "utf8"))));
  const 名 = /(perm|role|visib|scope|guard|rules|permissions)/i;
  const 包根 = path.join(源根, "packs");
  const 目录们 = [path.join(源根, "lib/enterprise"), path.join(源根, "lib/biz-core"), path.join(源根, "lib/project-core"), path.join(源根, "lib/flows"), ...fs.readdirSync(包根).map((n) => path.join(包根, n, "lib")).filter((d) => fs.existsSync(d))];
  for (const 目录 of 目录们) for (const n of fs.readdirSync(目录)) if (n.endsWith(".ts") && 名.test(n)) 集.add(相对(path.join(目录, n)));
  for (const f of [path.join(源根, "lib/auth.ts"), path.join(源根, "lib/team-scope.ts"), path.join(源根, "lib/biz-core/scope-sql.ts")]) if (fs.existsSync(f)) 集.add(相对(f));
  return [...集].sort();
}

/** 静态取一个文件导出的名字（近似，只用来判「入口键集合变没变」；生成和检查用同一个函数，所以自洽） */
function 导出名(src, 文件 = "") {
  // 静态认不出的导出写法直接报错（宁可红也不漏）：改成具名导出
  const 不认 = [[/export\s+default\b/, "export default"], [/export\s+\*\s+(?:as\s+\w+\s+)?from/, "export * from"], [/export\s+(?:const|let|var)\s*[{\[]/, "解构导出"]];
  for (const [re, 叫] of 不认) if (re.test(src)) throw new Error(`${文件 || "某入口文件"}：用了 ${叫}，权限矩阵静态认不出导出名；请改成具名导出（export function / export const 名字 / export { 名字 }）`);
  const 名 = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?function\s*\*?\s*(\w+)/g)) 名.add(m[1]);
  for (const m of src.matchAll(/export\s+(?:const|let|var)\s+(\w+)/g)) 名.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const x of m[1].split(",")) { const n = x.trim().split(/\s+as\s+/).pop(); if (n) 名.add(n); }
  return [...名].sort();
}
const 方法们 = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

/** 指纹 = 入口键集合（路由文件的 HTTP 方法、动作文件的导出名；不含文件内容）+ 共享权限判定文件的内容哈希。入口文件内部改了权限判断不进指纹：PR 阶段靠 scripts/ci/related-tests.mjs 的固定选中规则（改到 route.ts / "use server" 文件 / src/lib 下带权限判断的文件，两份矩阵测试必跑；推送前钩子同一份判断）+ 契约测试 tests/permissions/matrix-generated.test.ts 动态抓 */
function 指纹() {
  const 入口键 = {};
  for (const f of 全部()) {
    const s = fs.readFileSync(f, "utf8");
    if (是路由文件(f)) 入口键[相对(f)] = 导出名(s, 相对(f)).filter((n) => 方法们.includes(n));
    else if (是动作文件(s)) 入口键[相对(f)] = 导出名(s, 相对(f));
  }
  const 共享 = Object.fromEntries(共享判定文件().map((p) => [p, sha(path.join(仓库, p))]));
  // 合法入参表也进指纹（12-07）：改了入参 / 夹具，同一入口各格的结果会变，--check 要报旧、逼着重新生成
  共享["tests/permissions/matrix-args.ts"] = sha(path.join(仓库, "tests/permissions/matrix-args.ts"));
  return { 入口键: Object.fromEntries(Object.keys(入口键).sort().map((k) => [k, 入口键[k]])), 共享判定: 共享 };
}

/** 缺口：有权限判断、但不是 route.ts / "use server" 入口的文件（页面、布局、库函数），矩阵没逐身份调它们 */
function 缺口() {
  const 页面 = [], 库 = [];
  for (const f of 全部()) {
    const s = fs.readFileSync(f, "utf8");
    if (是路由文件(f) || 是动作文件(s) || !判断特征.test(s)) continue;
    const r = 相对(f);
    if (/\/(page|layout)\.tsx$/.test(r)) 页面.push(r);
    else if (/\/(actions?|.*-actions?)\.ts$/.test(r) || 是库文件(r)) 库.push(r);
  }
  return { 页面: 页面.sort(), 库函数文件: 库.sort() };
}

function 读(f) {
  return JSON.parse(fs.readFileSync(f, "utf8"));
}

function 检查() {
  if (!fs.existsSync(生成文件)) return ["tests/permissions/matrix.generated.json 不存在：跑 node scripts/perm-matrix-gen.mjs 生成"];
  const 错 = [];
  // 合并痕迹（.gitattributes 给生成文件设了 merge=union，两边都改同一行时会把两行都留下，不再出冲突标记）：
  // 冲突标记、同一入口出现两行、JSON 读不开，都当过期，提示重新生成
  const 原文 = fs.readFileSync(生成文件, "utf8");
  if (/^(<{7}|={7}|>{7})( |$)/m.test(原文)) 错.push("[合并痕迹] 生成文件里有冲突标记：取 main 版后重新生成");
  // 4 空格缩进 = 动作下的入口行；6 空格缩进 = 指纹下的入口键 / 共享判定。同一父块（上一级缩进的最近一行）下键重复即报
  {
    const 父 = { 2: "", 4: "" };
    const 见过 = new Map();
    for (const 行 of 原文.split("\n")) {
      const m = /^( {2}| {4}| {6})("(?:[^"\\]|\\.)*"): /.exec(行);
      if (!m) continue;
      const n = m[1].length;
      if (n === 2) { 父[2] = m[2]; 父[4] = ""; continue; }
      if (n === 4) 父[4] = m[2];
      const 域 = n === 4 ? 父[2] : 父[2] + "/" + 父[4];
      const 键 = 域 + "#" + m[2];
      if (见过.has(键)) 错.push(`[合并痕迹] ${m[2]} 在生成文件的 ${域} 块里出现了两行（两边各改一行被 merge=union 都留下）`);
      见过.set(键, 1);
    }
  }
  // 缺口清单（gaps.txt 也设了 merge=union）：必须和 --gaps 的输出逐字一致
  if (!fs.existsSync(缺口文件)) 错.push("[缺口清单] tests/permissions/matrix.generated.gaps.txt 不存在：缺口清单过期或有合并痕迹，请重新生成");
  else if (fs.readFileSync(缺口文件, "utf8") !== 缺口文本()) 错.push("[缺口清单] tests/permissions/matrix.generated.gaps.txt 与现在的 --gaps 输出不一致：缺口清单过期或有合并痕迹，请重新生成");
  let g;
  try { g = JSON.parse(原文); } catch (e) { return [...错, `[合并痕迹] 生成文件不是合法 JSON（${e.message}）：取 main 版后重新生成`]; }
  const 现 = 指纹();
  const 旧键 = g.指纹?.入口键 ?? {};
  for (const p of Object.keys({ ...旧键, ...现.入口键 })) {
    if (!(p in 现.入口键)) 错.push(`[入口键] ${p}：生成文件里有，代码里已经没有`);
    else if (!(p in 旧键)) 错.push(`[入口键] ${p}：代码里新增，生成文件没有`);
    else if (JSON.stringify(旧键[p]) !== JSON.stringify(现.入口键[p])) 错.push(`[入口键] ${p}：导出名变了（生成文件 ${旧键[p].join("、")}；现在 ${现.入口键[p].join("、")}）`);
  }
  const 旧共 = g.指纹?.共享判定 ?? {};
  for (const p of Object.keys({ ...旧共, ...现.共享判定 })) {
    if (!(p in 现.共享判定)) 错.push(`[共享判定] ${p}：生成文件里有，代码里已经没有`);
    else if (!(p in 旧共)) 错.push(`[共享判定] ${p}：代码里新增，生成文件没有`);
    else if (旧共[p] !== 现.共享判定[p]) 错.push(`[共享判定] ${p}：改过，生成文件还是旧的`);
  }
  const 键们 = new Set(Object.keys(读(期望文件).接口));
  for (const k of Object.keys(g.动作)) if (!键们.has(k)) 错.push(`[动作] ${k}：生成文件有，expected.json 没有`);
  for (const k of 键们) if (!(k in g.动作)) 错.push(`[动作] ${k}：expected.json 有，生成文件没有`);
  return 错;
}

function 生成() {
  const 临时目录 = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "perm-gen-"));
  const 临时 = path.join(临时目录, "raw.json");
  const 收尾 = () => fs.rmSync(临时目录, { recursive: true, force: true }); // process.exit 不走 finally：每个出口前都先删
  // 本机直接起会和打包、类型检查撞在一起把内存占满：没经过排队脚本的，自己转去排队（CI 和别的机器没有这个脚本，照旧直接跑）
  const 排队 = path.join(process.env.HOME ?? "", "Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh");
  if (!process.env.CI && !process.env.TEST_SLOT_HELD && fs.existsSync(排队)) {
    process.exit(spawnSync("zsh", [排队, "vitest", "--", process.execPath, ...process.argv.slice(1)], { cwd: 仓库, stdio: "inherit" }).status ?? 1);
  }
  const 跑 = spawnSync("npx", ["vitest", "run", "tests/permissions/matrix.test.ts", "--reporter=dot"], {
    cwd: 仓库,
    env: { ...process.env, PERM_GEN: 临时 },
    stdio: ["ignore", "inherit", "inherit"],
  });
  // 生成时的 vitest 本身必须全绿：红了说明现行判定和 expected.json 对不上或测试坏了，不能拿半截结果写生成文件
  if (跑.status !== 0) {
    console.error(`vitest 退出码 ${跑.status}${跑.signal ? `（信号 ${跑.signal}）` : ""}：不写生成文件，先看上面的输出`);
    收尾();
    process.exit(2);
  }
  if (!fs.existsSync(临时)) {
    console.error("没录到结果：vitest 没跑到 afterAll（见上面的输出）");
    收尾();
    process.exit(2);
  }
  const 原 = 读(临时);
  收尾();
  // 400 格的「注」是手写的（生成文件里 "400注"，有用例的写在 "用例" 里该用例下）：重新生成时保留，格子不再是 400 就丢掉；--check 不比注
  const 旧动作 = fs.existsSync(生成文件) ? (读(生成文件).动作 ?? {}) : {};
  const 全身份 = [...身份们, ...扩展身份们];
  const 一格行 = (r, 旧) => {
    const o = {};
    for (const s of 全身份) o[s] = r.实际[s];
    const 因 = Object.fromEntries(全身份.filter((x) => r.实际[x] === "400" && r.原因?.[x]).map((x) => [x, r.原因[x]]));
    if (Object.keys(因).length) o["400原因"] = 因;
    const 注 = Object.fromEntries(全身份.filter((x) => r.实际[x] === "400" && typeof 旧?.["400注"]?.[x] === "string" && 旧["400注"][x]).map((x) => [x, 旧["400注"][x]]));
    if (Object.keys(注).length) o["400注"] = 注;
    return o;
  };
  const 动作 = {};
  for (const k of Object.keys(原).sort((a, b) => a.localeCompare(b))) {
    const 行 = { 测试ID: `perm:${k}`, 文件: 原[k].文件 };
    if (原[k].用例) 行["用例"] = Object.fromEntries(Object.entries(原[k].用例).map(([n, r]) => [n, 一格行(r, 旧动作[k]?.用例?.[n])]));
    else Object.assign(行, 一格行(原[k], 旧动作[k]));
    动作[k] = 行;
  }
  // 行数必须等于 expected.json 的条目数：少了说明 matrix.test.ts 有入口没录到
  const 期数 = Object.keys(读(期望文件).接口).length;
  if (Object.keys(动作).length !== 期数) {
    console.error(`生成了 ${Object.keys(动作).length} 行，expected.json 有 ${期数} 条：不写生成文件`);
    process.exit(2);
  }
  const 出 = {
    说明: [
      `权限矩阵（生成物，勿手改）：每个入口 × ${身份们.length + 扩展身份们.length} 种身份 在现行代码上的实际判定，由 node scripts/perm-matrix-gen.mjs 起 tests/permissions/matrix.test.ts 的同一套调用录出`,
      "格值：放行 = 过了权限门（真放行）；400 = 过门后参数错或被不连网挡住；401 / 403 / 404 = 被拒；超时 = 5 秒没回（不应出现）",
      "400原因（只记录、不参与判定）：看不到 = 可见性门挡住（报错文案含看不到 / 找不到 / 无权查看）；参数错 = 过门后返回 400 / 422 或带文案的业务报错；挡住 = 测试里不许连网 / 控制面库被挡；Prisma 参数错 = 调库时参数类型不对；其他 = 别的 4xx / 5xx / 不带文案的失败",
      "测试ID：行 perm:<键>，逐格 perm:<键>@<身份>；契约测试 tests/permissions/matrix-generated.test.ts 逐格断言",
      "指纹：入口键集合（各入口文件的方法 / 导出名）+ 共享判定文件的内容哈希（含 tests/permissions/matrix-args.ts 入参表，12-07 起）；入口文件内部权限改动不进指纹，PR 阶段靠 related-tests 的固定选中规则（改到入口文件或 src/lib 下带权限判断的文件，两份矩阵测试必跑）+ 契约测试动态抓；node scripts/perm-matrix-gen.mjs --check 对不上就红，重新生成后把变化的格子逐条过一遍再提交",
      "400注（可选，手写）：某个 400 格的补充说明，格式 \"400注\": { 身份: 文字 }；重新生成时保留（格子不再是 400 就丢），--check 不比注。一个入口多组入参时，各格在 \"用例\": { 用例名: { 身份: 格值 … } } 下（入参写法见 tests/permissions/matrix-args.ts 顶部）",
    ],
    指纹: 指纹(),
    动作,
  };
  const 行 = Object.entries(动作).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  const 键行 = (o) => Object.entries(o).map(([p, ns]) => `      ${JSON.stringify(p)}: ${JSON.stringify(ns)}`).join(",\n");
  const 指 = (o) => Object.entries(o).map(([p, h]) => `      ${JSON.stringify(p)}: ${JSON.stringify(h)}`).join(",\n");
  fs.writeFileSync(
    生成文件,
    `{\n  "说明": ${JSON.stringify(出.说明, null, 2).replace(/\n/g, "\n  ")},\n  "指纹": {\n    "入口键": {\n${键行(出.指纹.入口键)}\n    },\n    "共享判定": {\n${指(出.指纹.共享判定)}\n    }\n  },\n  "动作": {\n${行.join(",\n")}\n  }\n}\n`,
  );
  fs.writeFileSync(缺口文件, 缺口文本());
  console.log(`已写 ${相对(缺口文件)}`);
  console.log(`已写 ${相对(生成文件)}：${Object.keys(动作).length} 个入口 × ${身份们.length + 扩展身份们.length} 种身份 = ${Object.keys(动作).length * (身份们.length + 扩展身份们.length)} 格`);
}

function 比期望() {
  const g = 读(生成文件);
  const e = 读(期望文件).接口;
  const 符合 = (期, 实) => (期 === "允许" ? 实 === "放行" || 实 === "400" : 期 === 实);
  const 不一致 = [];
  let 重叠格 = 0, 弱 = 0;
  for (const [k, row] of Object.entries(g.动作)) {
    if (!e[k]) continue;
    // 有用例的入口：按用例名逐组比；旧写法就是一组
    const 组们 = row.用例 ? Object.entries(row.用例).map(([n, r]) => [`${k}〔${n}〕`, e[k].用例?.[n], r]) : [[k, e[k], row]];
    for (const [名, 期, 实行] of 组们) {
      if (!期) { 不一致.push(`${名}：expected.json 没有这一组`); continue; }
      for (const s of 身份们) {
        重叠格++;
        if (!符合(期[s], 实行[s])) 不一致.push(`${名} @${s}：expected.json=${期[s]}，现行代码=${实行[s]}`);
        else if (期[s] === "允许" && 实行[s] === "400") 弱++;
      }
    }
  }
  const 只在期望 = Object.keys(e).filter((k) => !g.动作[k]);
  const 只在生成 = Object.keys(g.动作).filter((k) => !e[k]);
  console.log(`重叠 ${重叠格} 格；不一致 ${不一致.length} 格；「允许」但实际是过门后参数错（400）${弱} 格（按 expected.json 语义算一致，单列）`);
  console.log(`只在 expected.json ${只在期望.length} 条；只在生成文件 ${只在生成.length} 条`);
  for (const l of 不一致) console.log("  ✗ " + l);
}

function 缺口文本() {
  const g = 缺口();
  const 行 = [];
  const log = (x) => 行.push(x);
  log(`覆盖缺口（有权限判断、但不在矩阵里的文件）：页面 / 布局 ${g.页面.length} 个，库函数 / 动作辅助文件 ${g.库函数文件.length} 个`);
  log("  页面 / 布局：");
  for (const x of g.页面) log("    " + x);
  log("  库函数文件：");
  for (const x of g.库函数文件) log("    " + x);
  return 行.join("\n") + "\n";
}

function 列缺口() {
  process.stdout.write(缺口文本());
}

const 参数 = process.argv.slice(2);
// 不认识的参数（含 --help）只打印用法就退：不带参数那一路会重录矩阵、删建 test.db，打错字不能走到那里（T-0874）
if (参数.some((a) => a !== "--check" && a !== "--gaps")) {
  console.error("用法：node scripts/perm-matrix-gen.mjs [--check | --gaps]\n  不带参数  重新生成权限矩阵（起 vitest，约几分钟）\n  --check   只查生成文件是不是过期\n  --gaps    只列覆盖缺口");
  process.exit(2);
}
if (参数.includes("--check")) {
  const 错 = 检查();
  if (错.length) {
    console.error(`权限矩阵过期（${错.length} 处）：\n` + 错.map((x) => "  " + x).join("\n") + "\n重新生成：node scripts/perm-matrix-gen.mjs（起 vitest，几分钟），再把生成文件里变化的格子逐条过一遍");
    process.exit(1);
  }
  console.log("权限矩阵与代码一致");
} else if (参数.includes("--gaps")) {
  列缺口();
} else {
  生成();
  比期望();
  列缺口();
}
