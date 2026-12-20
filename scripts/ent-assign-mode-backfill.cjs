/* eslint-disable @typescript-eslint/no-require-imports -- 服务器上直接用 node 跑的 CommonJS 脚本（node:sqlite），不依赖应用代码，不进打包 */
/* 客户「分配方式」跟项目走：存量补写（E-1236 回信第一至四点；依据 E-1236）。
 *
 * 算法（Even 定的「算法 2」）：一位客户（没删）名下没删的项目里，只看「分配方式」有值的，取最早建的（createdAt 最小、并列 id 小）当目标值；
 * 项目全空 = 保持原值。两笔并成一批：
 *   甲 = 客户现在是「指定分配」、算出「自动分配」；
 *   乙 = 客户这格是空、算出「自动分配」。
 * 不动的：客户现值是「公海捞取」「个人自持」（锁定，天然不在甲乙条件里）；客户资料上被人手工改过「分配方式」的（操作日志里有以「修改客户」开头、
 *   含「分配方式」的留痕）——即使条件满足也跳过并计数；脚本批量写的留痕（以「[批次」开头）不算人工。
 * 写的只有 Customer.assignWay 一格 + 每位一条操作日志；不顶 updatedAt（同 ent-e1182-pool-source 的补数惯例），不发通知，不动项目。
 * 输出只有计数和客户 id，不打印客户名、号码、员工名。
 *
 * 范围（1214A-W 加，E-1279「补 1,759 位」）：--scope 自动（默认，旧行为，只算目标 = 自动分配）| 补分配（目标取「暂不分配 / 指定分配 / 个人自持 / 自动分配」四种之一）。
 *   补分配：现值空 → 补成目标值（乙）；现值「指定分配」且目标「自动分配」→ 改成自动分配（甲）；其余现值（含已锁的「公海捞取」「个人自持」、暂不分配、自动分配）一律不动；
 *   项目的分配方式不是这四种（如「公海捞取」）或项目全空 = 不动并计数。名单每行第四列写各自的目标值；写入、撤回、核对都要带同一个 --scope。
 * 空跑（默认，只读）：node ent-assign-mode-backfill.cjs <db> [--scope 自动|补分配] [--list-out <完整名单文件，600>]
 *       名单每行：客户 id、组别（甲 / 乙）、原值、新值，制表符分隔；空跑打印文件 sha256。
 * 写：  CONFIRM=yes node … <db> --apply --list <名单文件> --expect N（= 名单行数）--rollback <新文件> --operator <在职用户 id> [--list-sha256 <空跑打印的值>] [--basis E-1236]
 *       事务内重算后：名单外新增的人 → 跳过不写，打印个数并把清单写到「<回滚文件>.extra.tsv」（600）；新增多于 --max-new（默认 50）→ 整笔不写；名单里少了的、原值或新值和名单不同的 → 跳过并逐个列 id 和原因，其余照写。
 *       回滚文件先写 .tmp，提交成功后才改成正式文件名（提交失败删 .tmp）。
 * 分类（只读，只报计数）：node … <db> --classify --list <名单文件>
 * 撤回：CONFIRM=yes node … <db> --undo <回滚文件> --operator <在职用户 id> [--basis E-1236]
 *       只撤本批写的、现值仍是本批写的值、且之后没人再改过「分配方式」的；其余跳过并计数。
 */
const fs = require("node:fs");
const { randomBytes, createHash } = require("node:crypto");

const 自动 = "自动分配";
const 指定 = "指定分配";
const 执行 = "Becky（服务商）";
const 暂不 = "暂不分配";
const 自持 = "个人自持";
const 范围表 = { 自动: [自动], 补分配: [自动, 暂不, 指定, 自持] };
const 名单行 = (组, x) => `${x.id}\t${组}\t${x.旧 ?? ""}\t${x.新}`;

const 毫秒 = (v) => (typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : Date.parse(String(v)));
const 脚本名 = "ent-assign-mode-backfill.cjs";
const 空 = (v) => v == null || String(v).trim() === "";

/**
 * 纯函数：算两笔。
 * 客户们 = [{ id, assignWay }]（没删），项目们 = [{ id, customerId, assignMode, createdAt, importBatch }]（没删），人工 = Set<客户 id>
 * 返回 { 甲: [{id, 旧, 新, 导入}], 乙: [...], 统计 }
 */
function 算(客户们, 项目们, 人工, 范围 = "自动") {
  const 目标集 = 范围表[范围];
  if (!目标集) throw new Error(`不认识的范围「${范围}」`);
  const 按客户 = new Map();
  for (const p of 项目们) {
    if (空(p.assignMode)) continue;
    const 旧 = 按客户.get(p.customerId);
    const t = 毫秒(p.createdAt);
    if (!旧 || t < 旧.t || (t === 旧.t && p.id < 旧.id)) 按客户.set(p.customerId, { id: p.id, t, 值: String(p.assignMode).trim(), 导入: !空(p.importBatch) });
  }
  const 甲 = [], 乙 = [];
  const 统计 = { 客户数: 客户们.length, 项目全空: 0, 已是目标值: 0, 人工锁定跳过: 0, 现值锁定且算出自动: 0, 目标不在范围: 0, 别的现值不动: 0, 指定现值目标非自动不动: 0 };
  for (const c of 客户们) {
    const y = 按客户.get(c.id);
    if (!y) { 统计.项目全空++; continue; }
    if (!目标集.includes(y.值)) { if (范围 !== "自动") 统计.目标不在范围++; continue; }
    const 现 = 空(c.assignWay) ? "" : String(c.assignWay).trim();
    if (现 === y.值) { 统计.已是目标值++; continue; }
    if (现 === "公海捞取" || 现 === 自持) { 统计.现值锁定且算出自动++; continue; }
    if (现 !== "" && 现 !== 指定) { if (范围 !== "自动") 统计.别的现值不动++; continue; } // 暂不分配等别的现值不在这两笔里
    if (现 === 指定 && y.值 !== 自动) { 统计.指定现值目标非自动不动++; continue; }
    if (人工.has(c.id)) { 统计.人工锁定跳过++; continue; }
    (现 === 指定 ? 甲 : 乙).push({ id: c.id, 旧: c.assignWay == null ? null : c.assignWay, 新: y.值, 导入: y.导入 });
  }
  甲.sort((a, b) => (a.id < b.id ? -1 : 1));
  乙.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { 甲, 乙, 统计 };
}

const 前缀 = (批次, 依据) => `[批次 ${批次} · 执行：${执行}· 依据 ${依据}]`;
const 北京 = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-: T]/g, "");

/** 读名单文件：每行 id、组别、原值、新值（制表符分隔）。返回 { 行, sha } 或 { 错 } */
function 读名单(路径, 期望sha = null, 范围 = "自动") {
  if (!路径) return { 错: "要 --list <空跑存的名单文件>" };
  let 文本;
  try { 文本 = fs.readFileSync(路径, "utf8"); } catch (e) { return { 错: `读不了名单文件：${e.message}` }; }
  const sha = createHash("sha256").update(文本).digest("hex");
  if (期望sha != null && 期望sha !== sha) return { 错: `名单文件 sha256 ${sha} ≠ --list-sha256 ${期望sha}，不写` };
  const 行 = [], 见 = new Set();
  for (const l of 文本.split("\n")) {
    if (l === "") continue;
    const [id, 组, 旧 = "", 新 = ""] = l.split("\t");
    if (!id || (组 !== "甲" && 组 !== "乙") || !(范围表[范围] ?? []).includes(新) || 见.has(id)) return { 错: `名单文件格式不对（要 id、甲/乙、原值、新值（本范围只认 ${(范围表[范围] ?? []).join("/")}），id 不重复）` };
    见.add(id);
    行.push({ id, 组, 旧, 新 });
  }
  return { 行, sha };
}

function main(argv, env, 现在 = () => Date.now()) {
  const { DatabaseSync } = require("node:sqlite");
  const 开关 = ["--apply", "--classify"], 带值 = ["--scope", "--list-out", "--list", "--list-sha256", "--expect", "--rollback", "--operator", "--undo", "--basis", "--max-new"];
  let 库 = null;
  const 见过 = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("-")) {
      if (!开关.includes(a) && !带值.includes(a)) { console.error(`不认识的参数「${a}」，不跑（什么都没写）`); return 2; }
      if (见过.has(a)) { console.error(`参数「${a}」给了两遍，不跑`); return 2; }
      见过.add(a);
      if (带值.includes(a)) { const v = argv[i + 1]; if (v == null || v.startsWith("--")) { console.error(`参数「${a}」后面缺值，不跑`); return 2; } i++; }
    } else if (库 == null) 库 = a;
    else { console.error(`多出来的参数「${a}」，不跑`); return 2; }
  }
  if (!库) { console.error("用法：<crm.db> [--list-out <名单> | --apply --list <名单> --expect N --rollback <新文件> --operator <id> | --undo <回滚文件> --operator <id> | --classify --list <名单>]"); return 2; }
  const 值 = (k) => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
  const 写 = argv.includes("--apply"), 回 = 值("--undo"), 分类 = argv.includes("--classify");
  if ((写 ? 1 : 0) + (回 ? 1 : 0) + (分类 ? 1 : 0) > 1) { console.error("--apply、--undo、--classify 只能给一个"); return 2; }
  if ((写 || 回) && env.CONFIRM !== "yes") { console.error("要 CONFIRM=yes"); return 2; }
  const 范围 = 值("--scope") ?? "自动";
  if (!范围表[范围]) { console.error(`--scope 只认 ${Object.keys(范围表).join(" / ")}，不跑`); return 2; }
  const 依据 = 值("--basis") ?? "E-1236";
  if (!/^E-\d{3,}$/.test(依据)) { console.error("--basis 要写成 E-编号"); return 2; }

  const d = new DatabaseSync(库, { readOnly: !(写 || 回) });
  d.exec("PRAGMA busy_timeout=15000");
  const 验操作人 = () => {
    const op = 值("--operator");
    const u = op && d.prepare("select id, name from User where id=? and active=1").get(op);
    if (!u) throw new Error("--operator 要是一个在职用户 id");
    return u;
  };
  const 现算 = () => {
    const 客户们 = d.prepare("select id, assignWay from Customer where deletedAt is null").all();
    const 项目们 = d.prepare("select id, customerId, assignMode, createdAt, importBatch from Project where deletedAt is null").all();
    const 人工 = new Set(d.prepare("select distinct entityId from AuditLog where entity='Customer' and action='update' and entityId is not null and summary like '修改客户%' and summary like '%分配方式%'").all().map((r) => r.entityId));
    return 算(客户们, 项目们, 人工, 范围);
  };
  // 事务：f 里抛错 = 整体回滚；提交成功后才跑「提交后」，提交失败（含 COMMIT 本身报错）跑「失败后」
  const 事务 = (f, 提交后 = () => {}, 失败后 = () => {}) => {
    d.exec("BEGIN IMMEDIATE");
    try { f(); d.exec("COMMIT"); } catch (e) { try { d.exec("ROLLBACK"); } catch { /* 已回滚 */ } try { 失败后(); } catch { /* 清理尽力而为 */ } console.error("没写（整体回滚）：" + e.message); return 1; }
    try { 提交后(); } catch (e) { console.error("已提交但收尾失败：" + e.message); return 1; }
    return 0;
  };
  const 客户引 = (id) => {
    const c = d.prepare("select name, shortName, customerNo from Customer where id=?").get(id) ?? {};
    const 名 = String(c.name ?? "").trim() || String(c.shortName ?? "").trim() || (c.customerNo != null ? `NO.${String(c.customerNo).padStart(5, "0")}` : `…${id.slice(-6)}`);
    return `「${名}」`;
  };
  // 留痕明细：对象写法，带「执行」「对应行」等键，和 E-1182 那支同名，共用核对查得到
  const 记日志 = (T, op, 批次, 客户, 句, 明细) => {
    const c = d.prepare("select customerNo from Customer where id=?").get(客户) ?? {};
    const 详 = { 脚本: 脚本名, 客户编号: c.customerNo == null ? null : Number(c.customerNo), 表: "Customer", 键列: "id", 操作: "update", 批次, 执行, 依据, ...明细, 对应行: { Customer: 客户 } };
    d.prepare("insert into AuditLog(id,at,userId,userName,action,entity,entityId,summary,detail) values(?,?,?,?,?,?,?,?,?)")
      .run("c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24), T, op.id, op.name, "update", "Customer", 客户, `${前缀(批次, 依据)} ${句}`, JSON.stringify(详));
  };

  if (回) {
    const r = JSON.parse(fs.readFileSync(回, "utf8"));
    return 事务(() => {
      const op = 验操作人();
      const T = 现在();
      const 撤批 = `${r.批次}-undo`;
      let 撤 = 0, 跳现值 = 0, 跳后改 = 0;
      for (const x of r.rows) {
        const 现 = d.prepare("select assignWay from Customer where id=? and deletedAt is null").get(x.id);
        if (!现 || (现.assignWay ?? "") !== x.新) { 跳现值++; continue; }
        const 后改 = d.prepare("select 1 from AuditLog where entity='Customer' and entityId=? and at>? and summary like '%分配方式%'").get(x.id, r.at);
        if (后改) { 跳后改++; continue; }
        const c = d.prepare("update Customer set assignWay=? where id=? and assignWay=?").run(x.旧, x.id, x.新);
        if (Number(c.changes) !== 1) { 跳现值++; continue; }
        记日志(T, op, 撤批, x.id, `撤回：修改客户${客户引(x.id)}：分配方式（撤回批次 ${r.批次}）`, { 字段: "分配方式", 原值: x.新, 新值: x.旧 == null || x.旧 === "" ? "（空）" : x.旧 });
        撤++;
      }
      const 回读 = d.prepare("select count(*) c from AuditLog where at=? and json_valid(detail) and json_extract(detail,'$.批次')=?").get(T, 撤批).c;
      if (Number(回读) !== 撤) throw new Error(`回读：撤回日志 ${回读} ≠ ${撤}`);
      console.log(`已撤回 ${撤} 位；现值已不是本批写的 ${跳现值} 位、之后有人改过分配方式的 ${跳后改} 位，这些没动`);
    });
  }

  const o = 现算();
  const 总 = o.甲.length + o.乙.length;
  const 导入 = (a) => a.filter((x) => x.导入).length;
  const 按新值 = (a) => 范围表[范围].map((v) => `${v} ${a.filter((x) => x.新 === v).length}`).join("、");
  const 摘要 = () => [
    `没删客户 ${o.统计.客户数} 位`,
    `甲（指定分配→自动分配）${o.甲.length} 位：导入 ${导入(o.甲)}、早建 ${o.甲.length - 导入(o.甲)}`,
    `乙（空→${范围 === "自动" ? "自动分配" : "各自的目标值"}）${o.乙.length} 位：导入 ${导入(o.乙)}、早建 ${o.乙.length - 导入(o.乙)}`,
    ...(范围 === "自动" ? [] : [`甲按新值：${按新值(o.甲)}`, `乙按新值：${按新值(o.乙)}`, `按新值合计：${按新值([...o.甲, ...o.乙])}`, `项目分配方式不在四种之内、不动 ${o.统计.目标不在范围} 位；现值是暂不分配等别的值、不动 ${o.统计.别的现值不动} 位；现值指定分配而目标不是自动、不动 ${o.统计.指定现值目标非自动不动} 位`]),
    `合计 ${总} 位`,
    `命中人工锁定而跳过 ${o.统计.人工锁定跳过} 位；现值已是锁定类（公海捞取 / 个人自持）且算出自动、不动 ${o.统计.现值锁定且算出自动} 位`,
    `已是目标值（自动分配）${o.统计.已是目标值} 位；项目全空、保持原值 ${o.统计.项目全空} 位`,
  ].join("\n");

  if (分类) {
    const 名单 = 读名单(值("--list"), null, 范围);
    if (名单.错) { console.error(名单.错); return 2; }
    const ids = JSON.stringify(名单.行.map((x) => x.id));
    const 一数 = (sql) => Number(d.prepare(sql).get(ids).c);
    const 在公海 = 一数("select count(*) c from CustomerPool where customerId in (select value from json_each(?))");
    const 停用 = 一数("select count(*) c from Customer c join User u on u.id=c.salesOwnerId where c.id in (select value from json_each(?)) and u.active=0");
    const 停用且不在公海 = 一数("select count(*) c from Customer c join User u on u.id=c.salesOwnerId where c.id in (select value from json_each(?)) and u.active=0 and c.id not in (select customerId from CustomerPool)");
    const 空项目 = 一数("select count(*) c from Project where deletedAt is null and customerId in (select value from json_each(?)) and (assignMode is null or trim(assignMode)='')");
    const 空客户 = 一数("select count(distinct customerId) c from Project where deletedAt is null and customerId in (select value from json_each(?)) and (assignMode is null or trim(assignMode)='')");
    console.log([
      `名单 ${名单.行.length} 位（甲 ${名单.行.filter((x) => x.组 === "甲").length}、乙 ${名单.行.filter((x) => x.组 === "乙").length}）`,
      `现在在公海 ${在公海} 位`,
      `负责人已停用 ${停用} 位（其中不在公海 ${停用且不在公海} 位）`,
      `名下另有分配方式为空的项目 ${空项目} 个（涉及 ${空客户} 位客户）`,
    ].join("\n"));
    return 0;
  }

  if (!写) {
    console.log(摘要());
    const 清单 = 值("--list-out");
    if (清单) {
      try { fs.unlinkSync(清单); } catch { /* 没有旧文件 */ }
      const 文本 = [...o.甲.map((x) => 名单行("甲", x)), ...o.乙.map((x) => 名单行("乙", x))].join("\n") + (总 ? "\n" : "");
      fs.writeFileSync(清单, 文本, { mode: 0o600 });
      fs.chmodSync(清单, 0o600);
      console.log(`完整名单已写（600）：${清单}，共 ${总} 行`);
      console.log(`名单文件 sha256 ${createHash("sha256").update(文本).digest("hex")}`);
    }
    console.log(`空跑结束，没写。写入时带：--expect ${总}`);
    return 0;
  }

  const N = Number(值("--expect")), F = 值("--rollback");
  const 上限文本 = 值("--max-new");
  if (上限文本 != null && !/^\d+$/.test(上限文本)) { console.error("--max-new 须是非负整数，不写"); return 2; }
  const 上限 = 上限文本 == null ? 50 : Number(上限文本);
  if (!/^\d+$/.test(String(值("--expect"))) || !Number.isInteger(N) || !F || fs.existsSync(F) || fs.existsSync(F + ".tmp")) { console.error("要 --expect <数> 和一个不存在的 --rollback 文件（也不能有上次留下的 .tmp，有就先人工核）"); return 2; }
  const 名单 = 读名单(值("--list"), 值("--list-sha256"), 范围);
  if (名单.错) { console.error(名单.错); return 2; }
  if (名单.行.length !== N) { console.error(`--expect ${N} ≠ 名单行数 ${名单.行.length}，不写`); return 2; }
  console.log(`名单 sha256 ${名单.sha}，${N} 位`);
  const 临时 = F + ".tmp";
  let 建了临时 = false, 话 = [], 新增 = [];
  const 新增文件 = F + ".extra.tsv";
  return 事务(() => {
    const op = 验操作人(); // 先验操作人，再落回滚文件（漏写 --operator 不留文件）
    const 本 = 现算(); // 事务内重算：BEGIN IMMEDIATE 后别人写不进来，空跑到现在变了的这里就对不上
    const 现 = new Map([...本.甲.map((x) => [x.id, { ...x, 组: "甲" }]), ...本.乙.map((x) => [x.id, { ...x, 组: "乙" }])]);
    const 单 = new Set(名单.行.map((x) => x.id));
    新增 = [...现.values()].filter((x) => !单.has(x.id));
    if (新增.length > 上限) throw new Error(`名单外新增 ${新增.length} 位，超过上限 ${上限}（--max-new），整笔不写`);
    const 待写 = [], 跳 = [];
    for (const 行 of 名单.行) {
      const x = 现.get(行.id);
      if (!x) {
        const c = d.prepare("select deletedAt, assignWay from Customer where id=?").get(行.id);
        const 因 = !c ? "客户不存在（已合并或删除）" : c.deletedAt != null ? "客户已删除或被合并" : (c.assignWay ?? "") !== 行.旧 ? `原值被改（名单「${行.旧 || "空"}」、现「${c.assignWay || "空"}」）` : "现在不再满足条件（项目分配方式、人工留痕或锁定值变了）";
        跳.push([行.id, 因]);
      } else if ((x.旧 ?? "") !== 行.旧) 跳.push([行.id, `原值和名单不同（名单「${行.旧 || "空"}」、现「${x.旧 || "空"}」）`]);
      else if (x.新 !== 行.新 || x.组 !== 行.组) 跳.push([行.id, `组别或新值和名单不同（名单 ${行.组}→${行.新}、现 ${x.组}→${x.新}）`]);
      else 待写.push(x);
    }
    const T = 现在();
    const 批次 = `assignmode-${北京(T)}-${randomBytes(3).toString("hex")}`;
    const 写了 = [];
    let 并发跳过 = 0;
    for (const x of 待写) {
      // 逐行比对旧值再写：旧值不是读到的那个（被并发改过）就跳过并计数
      const c = d.prepare("update Customer set assignWay=? where id=? and deletedAt is null and coalesce(assignWay,'')=?").run(x.新, x.id, x.旧 ?? "");
      if (Number(c.changes) !== 1) { 并发跳过++; continue; }
      记日志(T, op, 批次, x.id, `修改客户${客户引(x.id)}：分配方式 ${x.旧 == null || x.旧 === "" ? "（空）" : x.旧} → ${x.新}`, { 字段: "分配方式", 原值: x.旧 == null || x.旧 === "" ? "（空）" : x.旧, 新值: x.新, 说明: "客户分配方式跟项目走（取名下最早有值的项目）" });
      写了.push({ id: x.id, 旧: x.旧, 新: x.新 });
    }
    // 回读核对：写了几位 = 现值是新值的位数 = 本批日志条数
    const 现值数 = 写了.filter((x) => Number(d.prepare("select count(*) c from Customer where id=? and assignWay=?").get(x.id, x.新).c) === 1).length;
    const 日志数 = d.prepare("select count(*) c from AuditLog where at=? and json_valid(detail) and json_extract(detail,'$.批次')=? and summary like ?").get(T, 批次, `${前缀(批次, 依据)}%`).c;
    if (Number(现值数) !== 写了.length || Number(日志数) !== 写了.length) throw new Error(`回读不一致：写了 ${写了.length}、现值 ${现值数}、日志 ${日志数}`);
    fs.writeFileSync(临时, JSON.stringify({ 批次, 依据, at: T, rows: 写了 }), { mode: 0o600, flag: "wx" });
    建了临时 = true;
    fs.chmodSync(临时, 0o600);
    话 = [`已写 ${写了.length} 位（甲 ${本.甲.length}、乙 ${本.乙.length}），并发改过而跳过 ${并发跳过} 位，名单里跳过 ${跳.length} 位，批次 ${批次}`, ...(跳.length ? [`跳过的名单行 ${跳.length} 位：`, ...跳.map(([id, 因]) => `  ${id}\t${因}`)] : []), ...(新增.length ? [`名单外新增 ${新增.length} 位，已跳过（没写）；清单（600）${新增文件}`] : []), `回滚文件 ${F}`];
  }, () => {
    fs.renameSync(临时, F); // 提交成功后才落正式文件名
    if (新增.length) { fs.writeFileSync(新增文件, 新增.map((x) => 名单行(x.组, x)).join("\n") + "\n", { mode: 0o600 }); fs.chmodSync(新增文件, 0o600); }
    for (const l of 话) console.log(l);
  }, () => { if (建了临时) { try { fs.unlinkSync(临时); } catch { /* 已没了 */ } } });
}

module.exports = { 算, main };
if (require.main === module) process.exit(main(process.argv.slice(2), process.env));
