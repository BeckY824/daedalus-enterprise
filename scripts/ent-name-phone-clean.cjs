/* eslint-disable @typescript-eslint/no-require-imports -- 服务器上直接用 node 跑的 CommonJS 脚本（node:sqlite），不依赖应用代码，不进打包 */
/* 客户名字里夹着的手机号清掉（E-1279 第 4 条回话；依据 E-1279）。
 *
 * 范围：没删的客户，名字是「文字中间夹着 11 位手机号」（含空格、横杠、+86 写法）；整串都是号码 / 空格 / 横杠 / + 的不动。号的认法和数过 64 家那次同一条正则。
 * 每个号：客户名下联系人（没删的联系人、挂靠到这位客户的联系人、联系方式子表）里已有 → 只从名字删；没有 → 按 --missing 二选一（必须显式给，不给不跑）：
 *   contact = 加进这位客户主联系人的联系方式（主联系人电话格空着就顺手补上），先查全公司，号撞到别的客户 / 这位客户没有联系人 → 整位不动、单列；
 *   remark  = 追加到客户备注末尾（一行「电话：号」，已有同一行不重复加）。
 * 删号后收拾多余空格、空括号、首尾标点；剩下不足 2 个字的不动、单列。简称里有同样的号一并处理（简称剩不足 2 个字则简称不动、只计数）。
 * 写的只有 名称 / 简称 / 备注（remark 方式）/ 联系方式子表（contact 方式）+ 每位一条历史变更（号码在历史里打码成前 3 后 4）；不顶 updatedAt、不发通知。
 * 输出只有计数和客户 id，不打印名字、号码。名单文件和回滚文件含真名 / 号码，只放 600 权限的私有文件。
 *
 * 空跑（默认，只读）：node ent-name-phone-clean.cjs <db> --missing contact|remark [--list-out <名单，600>]
 *       名单每行：客户 id、组（删 / 补 / 撞 / 无联系人 / 短）、新名（JSON 串）、新简称（JSON 串或空）、要补的号（逗号分隔）。空跑打印文件 sha256。
 * 写：  CONFIRM=yes node … <db> --missing … --apply --list <名单> --expect N（= 名单里 删 + 补 的行数）--rollback <新文件> --operator <在职用户 id> [--list-sha256 <值>] [--basis E-1279]
 *       事务内重算：名单外新增的人跳过并计数；名单里的人重算后组或新名和名单不同、或已被改过 → 跳过并列 id 和原因，其余照写。回滚文件先写 .tmp，提交成功后才改名。
 * 撤回：CONFIRM=yes node … <db> --undo <回滚文件> --operator <id> [--basis E-1279]
 *       只撤本批写的、名称 / 简称 / 备注现值仍是本批写的值、且之后没人再改过名称 / 简称 / 备注的；其余整位跳过并计数。
 */
const fs = require("node:fs");
const { randomBytes, createHash } = require("node:crypto");

const 执行 = "Becky（服务商）";
const 脚本名 = "ent-name-phone-clean.cjs";
const 号正则源 = String.raw`(?<!\d)(?:\+?86[ -]?)?(1[3-9]\d(?:[ -]?\d){8})(?!\d)`;
const 子表种类 = ["phone", "landline", "whatsapp", "wechat"];

const 数字 = (s) => String(s ?? "").replace(/\D/g, "");
const 整串 = (s) => /^[\s\d+\-]+$/.test(s);
const 取号 = (s) => [...new Set([...String(s ?? "").matchAll(new RegExp(号正则源, "g"))].map((m) => 数字(m[1]).slice(-11)))];
const 掩 = (号) => `${号.slice(0, 3)}****${号.slice(-4)}`;
const 空 = (v) => v == null || String(v).trim() === "";
const 字数 = (s) => [...String(s).matchAll(/[\p{L}\p{N}]/gu)].length;
const 北京 = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-: T]/g, "");
const 前缀 = (批次, 依据) => `[批次 ${批次} · 执行：${执行}· 依据 ${依据}]`;
const 备注行 = (号) => `电话：${号}`;

/** 去掉 要删的号集 里的号（只删这些号的匹配），再收拾空格、空括号、首尾标点 */
function 去号(原, 要删) {
  const 删 = new Set(要删);
  let t = String(原).replace(new RegExp(号正则源, "g"), (m, g) => (删.has(数字(g).slice(-11)) ? "" : m));
  const 左 = "(（\\[【", 右 = ")）\\]】";
  for (let i = 0; i < 6; i++) {
    const 前 = t;
    t = t.replace(/[\s　]+/g, " ")
      .replace(new RegExp(`([${左}])\\s+`, "g"), "$1").replace(new RegExp(`\\s+([${右}])`, "g"), "$1")
      .replace(new RegExp(`[${左}]\\s*[${右}]`, "g"), "");
    if (t === 前) break;
  }
  const 标点 = "\\s,，.。、;；:：\\-—–_/|\\\\·~";
  return t.replace(new RegExp(`^[${标点}]+`), "").replace(new RegExp(`[${标点}]+$`), "");
}

const 添备注 = (旧, 号) => ((旧 ?? "").split("\n").some((l) => l.trim() === 备注行(号)) ? 旧 : 旧 ? `${旧}\n${备注行(号)}` : 备注行(号));

function main(argv, env, 现在 = () => Date.now()) {
  const { DatabaseSync } = require("node:sqlite");
  const 开关 = ["--apply"], 带值 = ["--missing", "--list-out", "--list", "--list-sha256", "--expect", "--rollback", "--operator", "--undo", "--basis"];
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
  if (!库) { console.error("用法：<crm.db> --missing contact|remark [--list-out <名单> | --apply --list <名单> --expect N --rollback <新文件> --operator <id>] | <crm.db> --undo <回滚文件> --operator <id>"); return 2; }
  const 值 = (k) => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
  const 写 = argv.includes("--apply"), 回 = 值("--undo");
  if (写 && 回) { console.error("--apply、--undo 只能给一个"); return 2; }
  if ((写 || 回) && env.CONFIRM !== "yes") { console.error("要 CONFIRM=yes"); return 2; }
  const 依据 = 值("--basis") ?? "E-1279";
  if (!/^E-\d{3,}$/.test(依据)) { console.error("--basis 要写成 E-编号"); return 2; }
  const 缺 = 值("--missing");
  if (!回 && 缺 !== "contact" && 缺 !== "remark") { console.error("要显式给 --missing contact 或 --missing remark（号不在客户名下时怎么处理，等 Even 选），不跑"); return 2; }

  const d = new DatabaseSync(库, { readOnly: !(写 || 回) });
  d.exec("PRAGMA busy_timeout=15000");
  const 验操作人 = () => {
    const op = 值("--operator");
    const u = op && d.prepare("select id, name from User where id=? and active=1").get(op);
    if (!u) throw new Error("--operator 要是一个在职用户 id");
    return u;
  };
  const 事务 = (f, 提交后 = () => {}, 失败后 = () => {}) => {
    d.exec("BEGIN IMMEDIATE");
    try { f(); d.exec("COMMIT"); } catch (e) { try { d.exec("ROLLBACK"); } catch { /* 已回滚 */ } try { 失败后(); } catch { /* 清理尽力而为 */ } console.error("没写（整体回滚）：" + e.message); return 1; }
    try { 提交后(); } catch (e) { console.error("已提交但收尾失败：" + e.message); return 1; }
    return 0;
  };
  const 记日志 = (T, op, 批次, 客户, 句, 明细) => {
    const c = d.prepare("select customerNo from Customer where id=?").get(客户) ?? {};
    const 详 = { 脚本: 脚本名, 客户编号: c.customerNo == null ? null : Number(c.customerNo), 表: "Customer", 键列: "id", 操作: "update", 批次, 执行, 依据, ...明细, 对应行: { Customer: 客户 } };
    d.prepare("insert into AuditLog(id,at,userId,userName,action,entity,entityId,summary,detail) values(?,?,?,?,?,?,?,?,?)")
      .run("c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24), T, op.id, op.name, "update", "Customer", 客户, `${前缀(批次, 依据)} ${句}`, JSON.stringify(详));
  };
  const 新id = (T) => "c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24);

  /* ───────── 撤回 ───────── */
  if (回) {
    const r = JSON.parse(fs.readFileSync(回, "utf8"));
    return 事务(() => {
      const op = 验操作人();
      const T = 现在();
      const 撤批 = `${r.批次}-undo`;
      let 撤 = 0, 跳现值 = 0, 跳后改 = 0;
      for (const x of r.rows) {
        const 现 = d.prepare("select name, shortName, remark from Customer where id=? and deletedAt is null").get(x.id);
        if (!现 || 现.name !== x.新名 || (现.shortName ?? "") !== (x.新简称 ?? "") || (现.remark ?? "") !== (x.新备注 ?? "")) { 跳现值++; continue; }
        const 后改 = d.prepare("select 1 from AuditLog where entity='Customer' and entityId=? and at>? and (summary like '%名称%' or summary like '%简称%' or summary like '%备注%')").get(x.id, r.at);
        if (后改) { 跳后改++; continue; }
        d.prepare("update Customer set name=?, shortName=?, remark=? where id=?").run(x.旧名, x.旧简称 ?? null, x.旧备注 ?? null, x.id);
        for (const m of x.加的子表 ?? []) d.prepare("delete from ContactMethod where id=?").run(m);
        if (x.补电话格) d.prepare("update Contact set phone=? where id=? and phone=?").run(x.补电话格.原 ?? null, x.补电话格.contactId, x.补电话格.号);
        记日志(T, op, 撤批, x.id, `撤回：修改客户「${x.旧名.replace(new RegExp(号正则源, "g"), (m, g) => 掩(数字(g).slice(-11)))}」：名称、简称、备注还原（撤回批次 ${r.批次}）`, { 字段: "名称", 撤回批次: r.批次 });
        撤++;
      }
      const 回读 = d.prepare("select count(*) c from AuditLog where at=? and json_valid(detail) and json_extract(detail,'$.批次')=?").get(T, 撤批).c;
      if (Number(回读) !== 撤) throw new Error(`回读：撤回日志 ${回读} ≠ ${撤}`);
      console.log(`已撤回 ${撤} 位；现值已不是本批写的 ${跳现值} 位、之后有人改过名称 / 简称 / 备注的 ${跳后改} 位，这些没动`);
    });
  }

  /* ───────── 现算 ───────── */
  const 现算 = () => {
    const 在 = d.prepare("select id, name, shortName, remark, customerNo from Customer where deletedAt is null").all();
    const 范围 = 在.filter((c) => !空(c.name) && !整串(c.name) && 取号(c.name).length > 0);
    const 联系们 = (客户) => d.prepare("select id, phone, wechat, isPrimary, createdAt from Contact where deletedAt is null and (customerId=? or id in (select contactId from ContactCustomer where customerId=?)) order by isPrimary desc, createdAt asc, id asc").all(客户, 客户);
    const 名下号 = (客户, 联系) => {
      const s = new Set();
      const 加 = (v) => { const x = 数字(v); if (x.length >= 11) s.add(x.slice(-11)); };
      for (const c of 联系) { 加(c.phone); 加(c.wechat); }
      const ids = JSON.stringify(联系.map((c) => c.id));
      const 子 = d.prepare(`select value from ContactMethod where kind in (${子表种类.map(() => "?").join(",")}) and ((customerId=? and (contactId is null or contactId in (select value from json_each(?)))) or contactId in (select value from json_each(?)))`).all(...子表种类, 客户, ids, ids);
      for (const m of 子) 加(m.value);
      return s;
    };
    const 键SQL = (列) => `replace(replace(replace(replace(replace(replace(${列},' ',''),'-',''),'+',''),'(',''),')',''),'.','')`;
    const 撞别家 = (客户, 号) => {
      const a = d.prepare(`select 1 from ContactMethod m join Customer c on c.id=m.customerId where m.kind in (${子表种类.map(() => "?").join(",")}) and m.numberKey=? and m.customerId<>? and c.deletedAt is null and (m.contactId is null or m.contactId in (select id from Contact where deletedAt is null)) limit 1`).get(...子表种类, 号, 客户);
      if (a) return true;
      const b = d.prepare(`select 1 from Contact t join Customer c on c.id=t.customerId where t.deletedAt is null and c.deletedAt is null and t.customerId<>? and ${键SQL("t.phone")} in (?, ?) and t.id not in (select contactId from ContactCustomer where customerId=?) limit 1`).get(客户, 号, "86" + 号, 客户);
      if (b) return true;
      return !!d.prepare(`select 1 from Customer c where c.deletedAt is null and c.id<>? and ${键SQL("c.phone")} in (?, ?) limit 1`).get(客户, 号, "86" + 号);
    };
    const 行 = [];
    const 统计 = { 范围: 范围.length, 号数: 0, 已有号: 0, 要补号: 0, 简称一并: 0, 简称不动: 0, 同步来的: 0 };
    const 同步 = new Set(d.prepare("select targetId from EntExternalRef where entity='customer'").all().map((r) => r.targetId));
    for (const c of 范围) {
      const 号们 = 取号(c.name);
      统计.号数 += 号们.length;
      const 联系 = 联系们(c.id);
      const 有 = 名下号(c.id, 联系);
      const 已有 = 号们.filter((n) => 有.has(n)), 没有 = 号们.filter((n) => !有.has(n));
      统计.已有号 += 已有.length; 统计.要补号 += 没有.length;
      const 新名 = 去号(c.name, 号们);
      let 新简称 = null;
      if (!空(c.shortName) && 取号(c.shortName).some((n) => 号们.includes(n))) {
        const t = 去号(c.shortName, 号们);
        if (字数(t) < 2) 统计.简称不动++; else { 新简称 = t; 统计.简称一并++; }
      }
      let 组;
      if (字数(新名) < 2) 组 = "短";
      else if (没有.length === 0) 组 = "删";
      else if (缺 === "remark") 组 = "补";
      else if (联系.length === 0) 组 = "无联系人";
      else if (没有.some((n) => 撞别家(c.id, n))) 组 = "撞";
      else 组 = "补";
      if (同步.has(c.id) && (组 === "删" || 组 === "补")) 统计.同步来的++;
      行.push({ id: c.id, 组, 旧名: c.name, 新名, 旧简称: c.shortName ?? null, 新简称, 旧备注: c.remark ?? null, 没有, 已有, 联系 });
    }
    行.sort((a, b) => (a.id < b.id ? -1 : 1));
    return { 行, 统计 };
  };
  const 名单行 = (x) => [x.id, x.组, JSON.stringify(x.新名), x.新简称 == null ? "" : JSON.stringify(x.新简称), x.没有.join(",")].join("\t");
  const 读名单 = (路径, 期望sha = null) => {
    if (!路径) return { 错: "要 --list <空跑存的名单文件>" };
    let 文本;
    try { 文本 = fs.readFileSync(路径, "utf8"); } catch (e) { return { 错: `读不了名单文件：${e.message}` }; }
    const sha = createHash("sha256").update(文本).digest("hex");
    if (期望sha != null && 期望sha !== sha) return { 错: `名单文件 sha256 ${sha} ≠ --list-sha256 ${期望sha}，不写` };
    const 行 = [], 见 = new Set();
    for (const l of 文本.split("\n")) {
      if (l === "") continue;
      const [id, 组, 新名j, 新简j = ""] = l.split("\t");
      let 新名, 新简称 = null;
      try { 新名 = JSON.parse(新名j); if (新简j) 新简称 = JSON.parse(新简j); } catch { return { 错: "名单文件格式不对（新名要是 JSON 串）" }; }
      if (!id || !["删", "补", "撞", "无联系人", "短"].includes(组) || typeof 新名 !== "string" || 见.has(id)) return { 错: "名单文件格式不对（id、组、新名，id 不重复）" };
      见.add(id);
      行.push({ id, 组, 新名, 新简称 });
    }
    return { 行, sha };
  };

  const o = 现算();
  const 数 = (g) => o.行.filter((x) => x.组 === g).length;
  const 能写 = 数("删") + 数("补");

  if (!写) {
    console.log([
      `没删客户里，名字中间夹着手机号的 ${o.统计.范围} 位（共 ${o.统计.号数} 个号：名下已有 ${o.统计.已有号}、名下没有 ${o.统计.要补号}）；方式 --missing ${缺}`,
      `A 号都已在名下、只从名字删：${数("删")} 位`,
      `B 有号不在名下、${缺 === "contact" ? "加进主联系人的联系方式" : "追加到备注末尾"}并从名字删：${数("补")} 位`,
      `C 不动、单列（${缺 === "contact" ? "号撞到别的客户 " + 数("撞") + " 位；这位客户没有联系人 " + 数("无联系人") + " 位" : "remark 方式没有这一类：0 位"}）：${数("撞") + 数("无联系人")} 位`,
      `D 不动、单列（去掉号后名字不足 2 个字）：${数("短")} 位`,
      `简称里有同样的号、一并处理 ${o.统计.简称一并} 位；简称去号后不足 2 个字、简称不动 ${o.统计.简称不动} 位；要写的里原系统同步来的客户 ${o.统计.同步来的} 位（改名 / 备注后下次同步可能记冲突）`,
      `合计要写 ${能写} 位`,
    ].join("\n"));
    const 清单 = 值("--list-out");
    if (清单) {
      try { fs.unlinkSync(清单); } catch { /* 没有旧文件 */ }
      const 文本 = o.行.map(名单行).join("\n") + (o.行.length ? "\n" : "");
      fs.writeFileSync(清单, 文本, { mode: 0o600 });
      fs.chmodSync(清单, 0o600);
      console.log(`完整名单已写（600）：${清单}，共 ${o.行.length} 行（含 C、D 两类单列的人，不写）`);
      console.log(`名单文件 sha256 ${createHash("sha256").update(文本).digest("hex")}`);
    }
    console.log(`空跑结束，没写。写入时带：--expect ${能写}`);
    return 0;
  }

  /* ───────── 写 ───────── */
  const N = Number(值("--expect")), F = 值("--rollback");
  if (!/^\d+$/.test(String(值("--expect"))) || !Number.isInteger(N) || !F || fs.existsSync(F) || fs.existsSync(F + ".tmp")) { console.error("要 --expect <数> 和一个不存在的 --rollback 文件（也不能有上次留下的 .tmp，有就先人工核）"); return 2; }
  const 名单 = 读名单(值("--list"), 值("--list-sha256"));
  if (名单.错) { console.error(名单.错); return 2; }
  const 单写 = 名单.行.filter((x) => x.组 === "删" || x.组 === "补");
  if (单写.length !== N) { console.error(`--expect ${N} ≠ 名单里要写的行数 ${单写.length}，不写`); return 2; }
  console.log(`名单 sha256 ${名单.sha}，要写 ${N} 位`);
  const 临时 = F + ".tmp";
  let 建了临时 = false, 话 = [], 新增 = [];
  return 事务(() => {
    const op = 验操作人();
    const 本 = 现算();
    const 现 = new Map(本.行.map((x) => [x.id, x]));
    const 单 = new Set(名单.行.map((x) => x.id));
    新增 = 本.行.filter((x) => !单.has(x.id) && (x.组 === "删" || x.组 === "补"));
    const 待写 = [], 跳 = [];
    for (const 行 of 单写) {
      const x = 现.get(行.id);
      if (!x) 跳.push([行.id, "现在不在范围里（已删、已改名或名字里没有号了）"]);
      else if (x.组 !== 行.组 || x.新名 !== 行.新名 || (x.新简称 ?? null) !== (行.新简称 ?? null)) 跳.push([行.id, `组或新名和名单不同（名单 ${行.组}、现 ${x.组}）`]);
      else 待写.push(x);
    }
    const T = 现在();
    const 批次 = `namephone-${北京(T)}-${randomBytes(3).toString("hex")}`;
    const 写了 = [];
    let 并发跳过 = 0;
    for (const x of 待写) {
      const 新备注 = 缺 === "remark" && x.组 === "补" ? x.没有.reduce((acc, n) => 添备注(acc, n), x.旧备注) : x.旧备注;
      const c = d.prepare("update Customer set name=?, shortName=?, remark=? where id=? and deletedAt is null and name=? and coalesce(shortName,'')=? and coalesce(remark,'')=?")
        .run(x.新名, x.新简称 ?? x.旧简称, 新备注, x.id, x.旧名, x.旧简称 ?? "", x.旧备注 ?? "");
      if (Number(c.changes) !== 1) { 并发跳过++; continue; }
      const 加的子表 = [];
      let 补电话格 = null;
      if (缺 === "contact" && x.组 === "补") {
        const 主 = x.联系[0];
        for (const n of x.没有) {
          const 子id = 新id(T);
          d.prepare("insert into ContactMethod(id,customerId,contactId,kind,value,numberKey,formatStatus,region,createdAt) values(?,?,?,?,?,?,?,?,?)").run(子id, x.id, 主.id, "phone", n, n, "ok", null, T);
          加的子表.push(子id);
          if (空(主.phone) && !补电话格) { d.prepare("update Contact set phone=? where id=?").run(n, 主.id); 补电话格 = { contactId: 主.id, 号: n, 原: 主.phone ?? null }; 主.phone = n; }
        }
      }
      const 掩旧名 = x.旧名.replace(new RegExp(号正则源, "g"), (m, g) => 掩(数字(g).slice(-11)));
      const 做了 = [`名称去掉手机号（${取号(x.旧名).map(掩).join("、")}）`, ...(x.新简称 != null ? ["简称同步去号"] : []), ...(x.组 === "补" ? [缺 === "contact" ? `联系方式新增手机号（${x.没有.map(掩).join("、")}）` : `备注追加电话（${x.没有.map(掩).join("、")}）`] : [])];
      记日志(T, op, 批次, x.id, `修改客户「${x.新名}」：${做了.join("；")}`, { 字段: "名称", 原值: 掩旧名, 新值: x.新名, 处理: x.组 === "补" ? 缺 : "号已在名下", 说明: "名字里的手机号清掉（E-1279）" });
      写了.push({ id: x.id, 旧名: x.旧名, 新名: x.新名, 旧简称: x.旧简称, 新简称: x.新简称 ?? x.旧简称, 旧备注: x.旧备注, 新备注, 加的子表, 补电话格 });
    }
    const 日志数 = d.prepare("select count(*) c from AuditLog where at=? and json_valid(detail) and json_extract(detail,'$.批次')=? and summary like ?").get(T, 批次, `${前缀(批次, 依据)}%`).c;
    let 现值数 = 0;
    for (const w of 写了) if (d.prepare("select 1 from Customer where id=? and name=? and coalesce(remark,'')=?").get(w.id, w.新名, w.新备注 ?? "")) 现值数++;
    if (Number(日志数) !== 写了.length || 现值数 !== 写了.length) throw new Error(`回读不一致：写了 ${写了.length}、现值 ${现值数}、日志 ${日志数}`);
    fs.writeFileSync(临时, JSON.stringify({ 批次, 依据, at: T, 方式: 缺, rows: 写了 }), { mode: 0o600, flag: "wx" });
    建了临时 = true;
    fs.chmodSync(临时, 0o600);
    话 = [`已写 ${写了.length} 位（只删名字 ${写了.filter((w) => !w.加的子表.length && w.新备注 === w.旧备注).length}、另补号 ${写了.length - 写了.filter((w) => !w.加的子表.length && w.新备注 === w.旧备注).length}），并发改过而跳过 ${并发跳过} 位，名单里跳过 ${跳.length} 位，批次 ${批次}`, ...(跳.length ? [`跳过的名单行 ${跳.length} 位：`, ...跳.map(([id, 因]) => `  ${id}\t${因}`)] : []), ...(新增.length ? [`名单外新增 ${新增.length} 位，已跳过（没写）；清单（600）${F}.extra.tsv`] : []), `回滚文件 ${F}`];
  }, () => {
    fs.renameSync(临时, F);
    if (新增.length) { fs.writeFileSync(F + ".extra.tsv", 新增.map(名单行).join("\n") + "\n", { mode: 0o600 }); fs.chmodSync(F + ".extra.tsv", 0o600); }
    for (const l of 话) console.log(l);
  }, () => { if (建了临时) { try { fs.unlinkSync(临时); } catch { /* 已没了 */ } } });
}

module.exports = { 去号, 取号, main };
if (require.main === module) process.exit(main(process.argv.slice(2), process.env));
