/* eslint-disable @typescript-eslint/no-require-imports -- 服务器上直接用 node 跑的 CommonJS 脚本（node:sqlite），不依赖应用代码，不进打包 */
/* 客户名字里夹着的手机号清掉（E-1279 第 4 条回话；依据 E-1279）。
 *
 * 范围：没删的客户，名字是「文字中间夹着 11 位手机号」（含空格、横杠、+86 写法）；整串都是号码 / 空格 / 横杠 / + 的不动。号的认法和数过 64 家那次同一条正则。
 * 每个号：客户名下联系人（没删的联系人、挂靠到这位客户的联系人、联系方式子表）里已有 → 只从名字删；没有 → 按 --missing 二选一（必须显式给，不给不跑）：
 *   contact = 加进这位客户主联系人的联系方式（主联系人电话格空着就顺手补上），先查全公司，号撞到别的客户 / 这位客户没有联系人 → 整位不动、单列；
 *   remark  = 追加到客户备注末尾（一行「电话：号」，已有同一行不重复加）。
 * 删号后收拾多余空格、空括号、首尾标点；剩下不足 2 个字的不动、单列。简称里有同样的号一并处理（简称剩不足 2 个字则简称不动、只计数）。
 * 紧贴在号前后的「联系电话 / 联系方式 / 手机号 / 微信号 / 电话 / 手机 / 微信 / 联系」空标签（中间只隔空格、冒号、横杠）跟号一起收掉；夹在别的文字里的不动，空跑数出来、名单第 6 列标「留标签」给人看。
 * 查重比应用的口径：别的客户（含回收站里的）的联系方式子表（任何种类）、联系人电话 / 微信 / 邮箱（含回收站里的联系人）、客户档案微信 / WhatsApp / 邮箱 / 阿里国际站ID、客户电话格；这位客户自己回收站里的联系人带这个号也算撞。
 * --with-projects（默认不带）：名下项目的名字里带着同一个号的，用同样的规则去号（去号后不足 2 字的不动）、写历史、能撤回；写时要同时给 --expect-projects <空跑报的项目数>（实际要改的比它多就整笔不写）。空跑不论带不带都报有多少个项目、联系人姓名、备注里带着同一个号。
 * 写的只有 名称 / 简称 / 备注（remark 方式）/ 联系方式子表（contact 方式）/ 项目名（--with-projects）+ 每位一条历史变更（号码在历史里打码成前 3 后 4）；不顶 updatedAt、不发通知。
 * 输出只有计数和客户 id，不打印名字、号码。名单文件和回滚文件含真名 / 号码，只放 600 权限的私有文件。
 *
 * 空跑（默认，只读）：node ent-name-phone-clean.cjs <db> --missing contact|remark [--include-wechat-like] [--list-out <名单，600>]
 *       疑似微信号（要删的号前面紧贴字母）且「字母 + 号」整串在客户名下没存过：默认不写、单列（组 疑微信）；--include-wechat-like 才照写（空跑和写要给一样）。
 *       名单每行：客户 id、组（删 / 补 / 撞 / 无联系人 / 短 / 疑微信）、新名（JSON 串）、新简称（JSON 串或空）、要补的号（逗号分隔）、提示（同名 / 留标签 / 杂符 / 收标签 / 疑似微信号，给人看，写入不读）。空跑打印文件 sha256。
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
const 标签 = "联系电话|联系方式|手机号|微信号|电话|手机|微信|联系";
const 分隔 = "[\\s　:：\\-—_/]*";
const 留标签正则 = /微信|手机|电话|联系/;
const 杂符正则 = /^[^\p{L}\p{N}(（[【]|[^\p{L}\p{N})）\]】]$/u;

const 数字 = (s) => String(s ?? "").replace(/\D/g, "");
const 整串 = (s) => /^[\s\d+\-]+$/.test(s);
const 取号 = (s) => [...new Set([...String(s ?? "").matchAll(new RegExp(号正则源, "g"))].map((m) => 数字(m[1]).slice(-11)))];
const 掩 = (号) => `${号.slice(0, 3)}****${号.slice(-4)}`;
const 空 = (v) => v == null || String(v).trim() === "";
const 字数 = (s) => [...String(s).matchAll(/[\p{L}\p{N}]/gu)].length;
const 北京 = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace(/[-: T]/g, "");
const 前缀 = (批次, 依据) => `[批次 ${批次} · 执行：${执行}· 依据 ${依据}]`;
const 备注行 = (号) => `电话：${号}`;

/** 去掉 要删的号集 里的号（只删这些号的匹配；紧贴着的空标签一起收），再收拾空格、空括号、首尾标点 */
function 去号(原, 要删) {
  const 删 = new Set(要删), 串 = String(原), 段 = [];
  for (const m of 串.matchAll(new RegExp(号正则源, "g"))) {
    if (!删.has(数字(m[1]).slice(-11))) continue;
    let a = m.index, b = m.index + m[0].length;
    const 左 = 串.slice(0, a).match(new RegExp(`(?:${标签})${分隔}$`));
    if (左) a -= 左[0].length;
    const 右 = 串.slice(b).match(new RegExp(`^${分隔}(?:${标签})(?![\\p{L}\\p{N}])`, "u"));
    if (右) b += 右[0].length;
    段.push([a, b]);
  }
  段.sort((x, y) => x[0] - y[0]);
  let t = "", 到 = 0;
  for (const [a, b] of 段) { if (b <= 到) continue; t += 串.slice(到, Math.max(a, 到)); 到 = b; }
  t += 串.slice(到);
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

/** 疑似微信号：要删的号前面紧贴着字母（中间没有空格、冒号）。返回这些「字母 + 号」整串（去掉空格横杠、小写，用来比库里存没存过） */
function 疑似微信串们(原, 要删) {
  const 串 = String(原), 删 = new Set(要删), 出 = [];
  for (const m of 串.matchAll(new RegExp(号正则源, "g"))) {
    if (!删.has(数字(m[1]).slice(-11))) continue;
    const 左 = 串.slice(0, m.index).match(/[A-Za-z]+$/);
    if (左) 出.push((左[0] + m[0]).toLowerCase().replace(/[^a-z0-9]/g, ""));
  }
  return 出;
}
/** 收过标签：要删的号前后紧贴的「微信 / 手机 / 电话 / 联系」空标签被一起收掉了（同 去号 的认法） */
function 收了标签(原, 要删) {
  const 串 = String(原), 删 = new Set(要删);
  for (const m of 串.matchAll(new RegExp(号正则源, "g"))) {
    if (!删.has(数字(m[1]).slice(-11))) continue;
    if (new RegExp(`(?:${标签})${分隔}$`).test(串.slice(0, m.index)) || new RegExp(`^${分隔}(?:${标签})(?![\\p{L}\\p{N}])`, "u").test(串.slice(m.index + m[0].length))) return true;
  }
  return false;
}

const 添备注 = (旧, 号) => ((旧 ?? "").split("\n").some((l) => l.trim() === 备注行(号)) ? 旧 : 旧 ? `${旧}\n${备注行(号)}` : 备注行(号));

function main(argv, env, 现在 = () => Date.now()) {
  const { DatabaseSync } = require("node:sqlite");
  const 开关 = ["--apply", "--with-projects", "--include-wechat-like"], 带值 = ["--missing", "--list-out", "--list", "--list-sha256", "--expect", "--expect-projects", "--rollback", "--operator", "--undo", "--basis"];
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
  const 写 = argv.includes("--apply"), 回 = 值("--undo"), 带项目 = argv.includes("--with-projects"), 含疑微信 = argv.includes("--include-wechat-like");
  if (回 && 带项目) { console.error("--undo 不用 --with-projects（回滚文件里记着项目）"); return 2; }
  if (回 && 含疑微信) { console.error("--undo 不用 --include-wechat-like"); return 2; }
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
  const 有对象表 = !!d.prepare("select 1 from sqlite_master where type='table' and name='AuditLogTarget'").get();
  const 记日志 = (T, op, 批次, 客户, 句, 明细, 项 = null) => {
    const c = d.prepare("select customerNo from Customer where id=?").get(客户) ?? {};
    const 详 = { 脚本: 脚本名, 客户编号: c.customerNo == null ? null : Number(c.customerNo), 表: 项 ? "Project" : "Customer", 键列: "id", 操作: "update", 批次, 执行, 依据, ...明细, 对应行: 项 ? { Project: 项, Customer: 客户 } : { Customer: 客户 } };
    const id = "c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24);
    d.prepare("insert into AuditLog(id,at,userId,userName,action,entity,entityId,summary,detail) values(?,?,?,?,?,?,?,?,?)")
      .run(id, T, op.id, op.name, "update", 项 ? "Project" : "Customer", 项 ?? 客户, `${前缀(批次, 依据)} ${句}`, JSON.stringify(详));
    if (项 && 有对象表) d.prepare("insert or ignore into AuditLogTarget(auditLogId,entity,entityId) values(?,?,?)").run(id, "Customer", 客户); // 按客户查历史查得到
  };
  const 新id = (T) => "c" + (T.toString(36) + randomBytes(10).toString("hex")).slice(0, 24);

  /* ───────── 撤回 ───────── */
  if (回) {
    const r = JSON.parse(fs.readFileSync(回, "utf8"));
    return 事务(() => {
      const op = 验操作人();
      const T = 现在();
      const 撤批 = `${r.批次}-undo`;
      let 撤 = 0, 跳现值 = 0, 跳后改 = 0, 子表没删 = 0, 撤项目 = 0, 跳项目 = 0;
      for (const x of r.rows) {
        const 现 = d.prepare("select name, shortName, remark from Customer where id=? and deletedAt is null").get(x.id);
        if (!现 || 现.name !== x.新名 || (现.shortName ?? "") !== (x.新简称 ?? "") || (现.remark ?? "") !== (x.新备注 ?? "")) { 跳现值++; continue; }
        const 后改 = d.prepare("select 1 from AuditLog where entity='Customer' and entityId=? and at>? and (summary like '%名称%' or summary like '%简称%' or summary like '%备注%')").get(x.id, r.at);
        if (后改) { 跳后改++; continue; }
        d.prepare("update Customer set name=?, shortName=?, remark=? where id=?").run(x.旧名, x.旧简称 ?? null, x.旧备注 ?? null, x.id);
        // 联系方式行：值、类型、规整键、所属联系人都没变才删；变过 / 已不在的留着、计数
        for (const m of x.加的子表 ?? []) {
          const 删了 = typeof m === "string" ? 0 : Number(d.prepare("delete from ContactMethod where id=? and customerId=? and kind=? and value=? and numberKey=? and coalesce(contactId,'')=?").run(m.id, x.id, m.kind, m.value, m.numberKey, m.contactId ?? "").changes);
          if (删了 !== 1) 子表没删++;
        }
        if (x.补电话格) d.prepare("update Contact set phone=? where id=? and phone=?").run(x.补电话格.原 ?? null, x.补电话格.contactId, x.补电话格.号);
        记日志(T, op, 撤批, x.id, `撤回：修改客户「${x.旧名.replace(new RegExp(号正则源, "g"), (m, g) => 掩(数字(g).slice(-11)))}」：名称、简称、备注还原（撤回批次 ${r.批次}）`, { 字段: "名称", 撤回批次: r.批次 });
        撤++;
      }
      for (const p of r.项目 ?? []) {
        const 现 = d.prepare("select name from Project where id=? and deletedAt is null").get(p.id);
        const 后改 = d.prepare("select 1 from AuditLog where entity='Project' and entityId=? and at>? and summary like '%名称%'").get(p.id, r.at);
        if (!现 || 现.name !== p.新名 || 后改) { 跳项目++; continue; }
        d.prepare("update Project set name=? where id=?").run(p.旧名, p.id);
        记日志(T, op, 撤批, p.客户, `撤回：修改项目名称还原（撤回批次 ${r.批次}）`, { 字段: "项目名称", 撤回批次: r.批次 }, p.id);
        撤项目++;
      }
      const 回读 = d.prepare("select count(*) c from AuditLog where at=? and json_valid(detail) and json_extract(detail,'$.批次')=?").get(T, 撤批).c;
      if (Number(回读) !== 撤 + 撤项目) throw new Error(`回读：撤回日志 ${回读} ≠ ${撤 + 撤项目}`);
      console.log(`已撤回 ${撤} 位；现值已不是本批写的 ${跳现值} 位、之后有人改过名称 / 简称 / 备注的 ${跳后改} 位，这些没动`);
      console.log(`联系方式行没删（值 / 类型 / 联系人变过或已不在）${子表没删} 条；项目名已还原 ${撤项目} 个，现值不是本批的或之后改过 ${跳项目} 个没动`);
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
    /* 疑似微信号的整串（字母 + 号）在这位客户名下存过没有：联系人微信、联系方式子表（任何种类）、档案微信（比较时去掉空格横杠、不分大小写） */
    const 整串存过 = (客户, 联系, 串) => {
      const 规 = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (联系.some((c) => 规(c.wechat) === 串 || 规(c.phone) === 串)) return true;
      const ids = JSON.stringify(联系.map((c) => c.id));
      if (d.prepare("select value from ContactMethod where (customerId=? and contactId is null) or customerId=? or contactId in (select value from json_each(?))").all(客户, 客户, ids).some((m) => 规(m.value) === 串)) return true;
      const e = d.prepare("select wechat from CustomerExtra where customerId=?").get(客户);
      return !!e && 规(e.wechat) === 串;
    };
    const 键SQL = (列) => `replace(replace(replace(replace(replace(replace(${列},' ',''),'-',''),'+',''),'(',''),')',''),'.','')`;
    /* 和应用查重同口径（contact-dedupe.ts 全公司查号 + 跨类查）：别的客户（含回收站里的客户 / 联系人）任何一处带这个号都算撞 */
    const 撞别家 = (客户, 号) => {
      const ks = [号, "86" + 号], ph = "?,?";
      if (d.prepare(`select 1 from ContactMethod m where m.customerId<>? and (m.numberKey in (${ph}) or ${键SQL("m.value")} in (${ph})) limit 1`).get(客户, ...ks, ...ks)) return true;
      if (d.prepare(`select 1 from Contact t where (${键SQL("t.phone")} in (${ph}) or ${键SQL("t.wechat")} in (${ph}) or lower(trim(t.email))=?) and ((t.customerId<>? and t.id not in (select contactId from ContactCustomer where customerId=?)) or (t.customerId=? and t.deletedAt is not null)) limit 1`).get(...ks, ...ks, 号, 客户, 客户, 客户)) return true;
      if (d.prepare(`select 1 from CustomerExtra e where e.customerId<>? and (${键SQL("e.wechat")} in (${ph}) or ${键SQL("e.whatsapp")} in (${ph}) or lower(trim(e.email))=? or lower(trim(e.alibabaId))=?) limit 1`).get(客户, ...ks, ...ks, 号, 号)) return true;
      return !!d.prepare(`select 1 from Customer c where c.id<>? and ${键SQL("c.phone")} in (${ph}) limit 1`).get(客户, ...ks);
    };
    const 行 = [];
    const 统计 = { 范围: 范围.length, 号数: 0, 已有号: 0, 要补号: 0, 简称一并: 0, 简称不动: 0, 同步来的: 0, 项目带号: 0, 项目客户: 0, 项目可改: 0, 项目太短: 0, 联系人名带号: 0, 备注带号: 0, 同名: 0, 留标签: 0, 杂符: 0, 收标签: 0, 疑微信: 0, 疑微信不写: 0 };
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
      // 疑似微信号（号前紧贴字母）：整串没存过的默认不写、单列（去号后只剩几个字母，页面上找不回来）；--include-wechat-like 才照写
      const 疑 = 疑似微信串们(c.name, 号们), 疑未存 = 疑.some((t) => !整串存过(c.id, 联系, t));
      if (疑未存 && !含疑微信 && (组 === "删" || 组 === "补")) { 组 = "疑微信"; 统计.疑微信不写++; }
      if (同步.has(c.id) && (组 === "删" || 组 === "补")) 统计.同步来的++;
      行.push({ id: c.id, 组, 旧名: c.name, 新名, 旧简称: c.shortName ?? null, 新简称, 旧备注: c.remark ?? null, 没有, 已有, 联系, 号们, 项目: [], 提示: [], 疑似微信: 疑.length > 0 });
    }
    // 要写的人：项目名 / 联系人姓名 / 备注里同一个号（只数，项目由 --with-projects 才改）；去号后和别人同名；留标签；首尾杂符
    const 在用名 = new Map();
    for (const c of 在) { const k = String(c.name).trim(); (在用名.get(k) ?? 在用名.set(k, []).get(k)).push(c.id); }
    const 新名数 = new Map();
    for (const x of 行) if (x.组 === "删" || x.组 === "补") 新名数.set(x.新名.trim(), (新名数.get(x.新名.trim()) ?? 0) + 1);
    for (const x of 行) {
      if (x.疑似微信) { x.提示.push("疑似微信号"); 统计.疑微信++; }
      if (x.组 === "疑微信") { if (收了标签(x.旧名, x.号们)) { x.提示.push("收标签"); 统计.收标签++; } continue; }
      if (x.组 !== "删" && x.组 !== "补") continue;
      x.项目 = d.prepare("select id, name from Project where customerId=? and deletedAt is null").all(x.id).filter((p) => 取号(p.name).some((n) => x.号们.includes(n))).map((p) => ({ id: p.id, 客户: x.id, 旧名: p.name, 新名: 去号(p.name, x.号们) }));
      if (x.项目.length) { 统计.项目带号 += x.项目.length; 统计.项目客户++; for (const p of x.项目) { if (字数(p.新名) < 2) { p.短 = true; 统计.项目太短++; } else 统计.项目可改++; } }
      if (d.prepare("select name from Contact where customerId=? and deletedAt is null").all(x.id).some((t) => 取号(t.name).some((n) => x.号们.includes(n)))) 统计.联系人名带号++;
      if (取号(x.旧备注).some((n) => x.号们.includes(n))) 统计.备注带号++;
      if ((在用名.get(x.新名.trim()) ?? []).some((i) => i !== x.id) || 新名数.get(x.新名.trim()) > 1) { x.提示.push("同名"); 统计.同名++; }
      if (收了标签(x.旧名, x.号们)) { x.提示.push("收标签"); 统计.收标签++; }
      if (留标签正则.test(x.新名)) { x.提示.push("留标签"); 统计.留标签++; }
      if (杂符正则.test(x.新名)) { x.提示.push("杂符"); 统计.杂符++; }
    }
    行.sort((a, b) => (a.id < b.id ? -1 : 1));
    return { 行, 统计 };
  };
  const 名单行 = (x) => [x.id, x.组, JSON.stringify(x.新名), x.新简称 == null ? "" : JSON.stringify(x.新简称), x.没有.join(","), x.提示.join(",")].join("\t");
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
      if (!id || !["删", "补", "撞", "无联系人", "短", "疑微信"].includes(组) || typeof 新名 !== "string" || 见.has(id)) return { 错: "名单文件格式不对（id、组、新名，id 不重复）" };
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
      `E 不动、单列（号前紧贴字母、像微信号，整串没存过；写了页面上就剩几个字母。要写加 --include-wechat-like）：${数("疑微信")} 位；名单第 6 列带「疑似微信号」的共 ${o.统计.疑微信} 位（含整串已存、照常写的）`,
      `简称里有同样的号、一并处理 ${o.统计.简称一并} 位；简称去号后不足 2 个字、简称不动 ${o.统计.简称不动} 位；要写的里原系统同步来的客户 ${o.统计.同步来的} 位（改名 / 备注后下次同步可能记冲突）`,
      `写前要告诉 Even（只数不改；不论带不带 --with-projects 都报）：要写的里，名下项目名还带着同一个号的 ${o.统计.项目带号} 个项目（${o.统计.项目客户} 位客户）；联系人姓名里带同一个号的 ${o.统计.联系人名带号} 位；备注里带同一个号的 ${o.统计.备注带号} 位`,
      `去号后和别的客户（或本批别的人）同名 ${o.统计.同名} 位；名字里还留着「微信 / 手机 / 电话 / 联系」字样（夹在别的文字里、没自动收）${o.统计.留标签} 位；去号后首尾剩杂符 ${o.统计.杂符} 位；紧贴的标签收掉了的（收标签）${o.统计.收标签} 位 —— 名单第 6 列标着，写前人看一眼`,
      ...(带项目 ? [`--with-projects：要改的项目名 ${o.统计.项目可改} 个（去号后不足 2 字、不动 ${o.统计.项目太短} 个）；写时带 --with-projects --expect-projects ${o.统计.项目可改}`] : []),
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
  const 期项目 = 值("--expect-projects");
  if (带项目 && !/^\d+$/.test(String(期项目))) { console.error("--with-projects 要同时给 --expect-projects <空跑报的项目数>，不写"); return 2; }
  if (!带项目 && 期项目 != null) { console.error("--expect-projects 只和 --with-projects 一起用，不写"); return 2; }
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
    const 写了 = [], 项目写了 = [];
    let 并发跳过 = 0, 项目并发跳过 = 0, 项目太短 = 0;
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
          加的子表.push({ id: 子id, kind: "phone", value: n, numberKey: n, contactId: 主.id });
          if (空(主.phone) && !补电话格) { d.prepare("update Contact set phone=? where id=?").run(n, 主.id); 补电话格 = { contactId: 主.id, 号: n, 原: 主.phone ?? null }; 主.phone = n; }
        }
      }
      const 掩旧名 = x.旧名.replace(new RegExp(号正则源, "g"), (m, g) => 掩(数字(g).slice(-11)));
      const 做了 = [`名称去掉手机号（${取号(x.旧名).map(掩).join("、")}）`, ...(x.新简称 != null ? ["简称同步去号"] : []), ...(x.组 === "补" ? [缺 === "contact" ? `联系方式新增手机号（${x.没有.map(掩).join("、")}）` : `备注追加电话（${x.没有.map(掩).join("、")}）`] : [])];
      记日志(T, op, 批次, x.id, `修改客户「${x.新名}」：${做了.join("；")}`, { 字段: "名称", 原值: 掩旧名, 新值: x.新名, 处理: x.组 === "补" ? 缺 : "号已在名下", 说明: "名字里的手机号清掉（E-1279）" });
      if (带项目) {
        for (const p of x.项目) {
          if (p.短) { 项目太短++; continue; }
          if (Number(d.prepare("update Project set name=? where id=? and name=? and deletedAt is null").run(p.新名, p.id, p.旧名).changes) !== 1) { 项目并发跳过++; continue; }
          记日志(T, op, 批次, x.id, `修改项目名称：去掉手机号（${取号(p.旧名).map(掩).join("、")}）`, { 字段: "项目名称", 原值: p.旧名.replace(new RegExp(号正则源, "g"), (m, g) => 掩(数字(g).slice(-11))), 新值: p.新名, 说明: "项目名里的手机号清掉（E-1279）" }, p.id);
          项目写了.push({ id: p.id, 客户: x.id, 旧名: p.旧名, 新名: p.新名 });
        }
      }
      写了.push({ id: x.id, 旧名: x.旧名, 新名: x.新名, 旧简称: x.旧简称, 新简称: x.新简称 ?? x.旧简称, 旧备注: x.旧备注, 新备注, 加的子表, 补电话格 });
    }
    const 日志数 = d.prepare("select count(*) c from AuditLog where at=? and json_valid(detail) and json_extract(detail,'$.批次')=? and summary like ?").get(T, 批次, `${前缀(批次, 依据)}%`).c;
    let 现值数 = 0;
    for (const w of 写了) if (d.prepare("select 1 from Customer where id=? and name=? and coalesce(remark,'')=?").get(w.id, w.新名, w.新备注 ?? "")) 现值数++;
    let 项目现值数 = 0;
    for (const p of 项目写了) if (d.prepare("select 1 from Project where id=? and name=?").get(p.id, p.新名)) 项目现值数++;
    if (带项目 && 项目写了.length > Number(期项目)) throw new Error(`要改的项目名 ${项目写了.length} 个，比空跑报的 --expect-projects ${期项目} 多，整笔不写`);
    if (Number(日志数) !== 写了.length + 项目写了.length || 现值数 !== 写了.length || 项目现值数 !== 项目写了.length) throw new Error(`回读不一致：写了 ${写了.length}（项目 ${项目写了.length}）、现值 ${现值数}（项目 ${项目现值数}）、日志 ${日志数}`);
    fs.writeFileSync(临时, JSON.stringify({ 批次, 依据, at: T, 方式: 缺, rows: 写了, 项目: 项目写了 }), { mode: 0o600, flag: "wx" });
    建了临时 = true;
    fs.chmodSync(临时, 0o600);
    话 = [`已写 ${写了.length} 位（只删名字 ${写了.filter((w) => !w.加的子表.length && w.新备注 === w.旧备注).length}、另补号 ${写了.length - 写了.filter((w) => !w.加的子表.length && w.新备注 === w.旧备注).length}），并发改过而跳过 ${并发跳过} 位，名单里跳过 ${跳.length} 位，批次 ${批次}`, `项目名已改 ${项目写了.length} 个（去号后不足 2 字不动 ${项目太短} 个，并发跳过 ${项目并发跳过} 个；${带项目 ? "带 --with-projects" : "没带 --with-projects"}）`, ...(跳.length ? [`跳过的名单行 ${跳.length} 位：`, ...跳.map(([id, 因]) => `  ${id}\t${因}`)] : []), ...(新增.length ? [`名单外新增 ${新增.length} 位，已跳过（没写）；清单（600）${F}.extra.tsv`] : []), `回滚文件 ${F}`];
  }, () => {
    fs.renameSync(临时, F);
    if (新增.length) { fs.writeFileSync(F + ".extra.tsv", 新增.map(名单行).join("\n") + "\n", { mode: 0o600 }); fs.chmodSync(F + ".extra.tsv", 0o600); }
    for (const l of 话) console.log(l);
  }, () => { if (建了临时) { try { fs.unlinkSync(临时); } catch { /* 已没了 */ } } });
}

module.exports = { 去号, 取号, 疑似微信串们, 收了标签, main };
if (require.main === module) process.exit(main(process.argv.slice(2), process.env));
