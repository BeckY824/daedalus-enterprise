/**
 * T-0864：不在公海、有沟通没挂项目的客户，每家补建 1 个普通培育项目，把这些沟通挂上去。一次性数据脚本。
 * 带 --公海 = T-0668：客户公海里的那批（E-1517 预览的 171 家），项目放进线索公海、不设负责人。
 * ent-x147-record-only-backfill.ts 是 11-28 那批的旧脚本（仅记录用来源），不再用来写。
 *
 * 名单（--名单 <csv>，不进仓库）：必有列「客户编号」「要挂的沟通条数」；另有「补建后项目名」「业务线」「现负责人」「最早沟通月份」「最晚沟通月份」「补建后阶段」的也逐格核。
 *   没挂项目的沟通 = 没删、不是待办 / 提醒、FollowUpProject / EntFollowUpMeta / EntFollowUpMark 都没行、客户没删、客户不在客户公海。
 *   库里实数和名单对不上（条数、上面几格、负责人停用、客户进了公海 / 被删、名单外还有别的客户）就停，什么都不写。
 *   名单外确实有、这次不写的，用 --名单外 <家数>/<条数> 报准数才放行。
 * 每家：项目 线索 · 潜客培育，来源空（普通项目），负责人 = 客户负责人，创建人 = 客户创建人（没有或账号不在的记邮箱 admin 的「管理员」），
 *   名字 = 客户显名，createdAt = 要挂的最早一条沟通的时间，importBatch = 本批批次号（x147- 开头：新建数不算它，system-created.ts）。
 *   起点节点变更的时间 = 写入时刻：超时回收从最晚的留痕起算，就是从补建那天起算。
 *   名下有订单 / 交付结清项目的，界面自动显示「后售培育」（after-sale.ts 判后售），库里存的都是潜客培育。
 *   客户、沟通、旧的仅记录用项目一格不改。
 * --公海 和上面不同的只有这几处，其余（来源空、createdAt、起点时间、创建人、批次号、名单核对、撤回）一样：
 *   名单只认在客户公海里、名下一个项目都没有的客户；「补建后放哪」「客户资料里的状态」两列有就核，不看客户负责人；
 *   项目负责人空串、pooledAt = 客户进公海的时间（早于项目建立时间的用写入时刻），再记一行 pool-release（原因 = 客户进公海的原因）。
 *   原负责人 = 客户的 Customer.poolPrevOwnerId：项目的 poolPrevOwnerId 和 pool-release 的 fromOwnerId 都写它，他单独领这个项目照样被拦；客户那列空的（导入入池）两处都空。
 *   在公海里不计回收，有人领取时从领取起算。
 * 重跑：只认本脚本建的项目（操作日志里记着的批次）。整份名单都建过了 = 不写、退出码 0；只有一部分建过 = 停。
 * 撤回（--undo）：项目任一格和写入时不同、项目上多了别的行（沟通、节点变更、组员……）、有别人的操作日志、沟通被改挂，整批不撤，列出客户编号。
 *
 *   空跑：npx tsx scripts/ent-x147-nurture-backfill.ts <crm.db> --名单 <csv> --basis <E-编号> --操作人 <userId> [--公海] [--名单外 <家>/<条>] [--log <文件>]
 *   写：  CONFIRM=yes 同上 --apply --备份 <刚做的整库备份>（写和撤回、带不带 --公海 都要）
 *   备份当场现做：sqlite3 <crm.db> "VACUUM INTO '<新备份.db>'"（没有 sqlite3 就用 node:sqlite 的 exec 跑同一句），做完马上写
 *         脚本验：和库不是同一份文件（硬链接、软链接也不行）；做好的时刻（文件修改时间）在本次运行前 30 分钟内；打得开、完整；操作人账号在；
 *         最新操作日志不晚于库里最新那条、早不过 24 小时；User、Customer、Project、ProjectNodeLog、FollowUp、FollowUpProject 的行数和库里一致。差一样就不写，重做一份
 *   撤回：[CONFIRM=yes] npx tsx scripts/ent-x147-nurture-backfill.ts <crm.db> --undo <批次号> --basis <E-编号> --操作人 <userId> [--apply]
 *   --时刻 <毫秒>：注入「现在」，测试和副本演练用；正式写不带。
 * 服务器上没有 tsx：npx esbuild scripts/ent-x147-nurture-backfill.ts --bundle --platform=node --format=cjs --target=node22 --outfile=<目录>/x147-nurture.cjs
 * 日志、出错提示只写客户编号、id、字段名，不写客户名、员工名。退出码：0 成，1 停 / 回滚，2 参数或备份不对（库没写）。
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { 仅记录用补建批次前缀, 仅记录用阶段 as 培育阶段, 仅记录用节点 as 培育节点 } from "@/lib/project-core/system-created";
import { 客户显名 } from "@/lib/enterprise/customer-title";
import { 默认合同状态 } from "@/lib/project-core/proj-fields";
import * as 前缀件 from "./ent-batch-audit-prefix";

const 脚本 = "ent-x147-nurture-backfill.ts";
const 批次式 = /^x147-(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)-[0-9a-f]{6}$/;

/* ---------- 参数 ---------- */
const argv = process.argv.slice(2);
const 带值 = ["--名单", "--名单外", "--undo", "--basis", "--操作人", "--log", "--时刻", "--备份"];
前缀件.核参数(argv, ["--apply", "--公海"], 带值);
const 取 = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const 退 = (m: string): never => { console.error(`${m}，不跑（什么都没写）`); process.exit(2); };
const 库 = argv.find((a, i) => !a.startsWith("-") && !带值.includes(argv[i - 1])) ?? 退("缺库路径");
const 要写 = argv.includes("--apply");
const 公海 = argv.includes("--公海");
const 撤参 = 取("--undo");
const 名单参 = 取("--名单");
const 名单外参 = 取("--名单外");
const 日志文件 = 取("--log");
if ((撤参 == null) === (名单参 == null)) 退("--名单 <csv> 和 --undo <批次号> 要且只能给一个");
if (撤参 != null && !批次式.test(撤参)) 退("--undo 要填写入时打出来的批次号（x147-<14 位时间>-<6 位>）");
if (撤参 != null && (名单外参 != null || 公海)) 退("--undo 不带 --名单外、--公海");
const 件名 = 撤参 != null ? "培育项目补建" : 公海 ? "T-0668 公海培育项目补建" : "T-0864 培育项目补建";
if (名单外参 != null && !/^\d+\/\d+$/.test(名单外参)) 退("--名单外 要写成 <家数>/<条数>");
if (取("--时刻") != null && !/^\d{13}$/.test(取("--时刻")!)) 退("--时刻 要写 13 位毫秒数");
if (要写 && process.env.CONFIRM !== "yes") 退("写库要带 CONFIRM=yes");
const 备份 = 取("--备份") ?? "";
if (要写 && !备份) 退("写库要带 --备份 <刚做的整库备份>");
const 依据号 = 前缀件.取依据(argv);
const 操作人id = 前缀件.取操作人(argv);
const 现在 = Number(取("--时刻") ?? Date.now());

type 值 = string | number | null;
type 行 = Record<string, 值>;
const 打开 = DatabaseSync as unknown as new (路径: string, 选项: { readOnly: boolean }) => DatabaseSync;
/** 备份要和库里行数一致的表 */
const 关键表 = ["User", "Customer", "Project", "ProjectNodeLog", "FollowUp", "FollowUpProject"];
if (要写) {
  let 错 = "";
  try {
    // 比设备号和文件号：硬链接、软链接都指回同一份文件
    const 备件 = statSync(备份, { bigint: true }), 库件 = statSync(库, { bigint: true });
    const 做好 = Number(备件.mtimeMs);
    if (备件.dev === 库件.dev && 备件.ino === 库件.ino) 错 = "--备份 就是库本身（同一份文件，或它的硬链接、软链接）";
    else if (做好 > 现在 || 现在 - 做好 > 30 * 60e3) 错 = "--备份 不是本次运行前 30 分钟内做好的，请当场现做一份";
    else {
      const 备 = new 打开(备份, { readOnly: true });
      const 本 = new 打开(库, { readOnly: true });
      try {
        const 行数 = (d: DatabaseSync, 表: string) => Number((d.prepare(`SELECT count(*) n FROM "${表}"`).get() as { n: number }).n);
        // 晚于「现在」的不算：演练时注入的时刻可能早于库里的日志
        const 最新日志 = (d: DatabaseSync) => (d.prepare("SELECT max(at) t FROM AuditLog WHERE at <= ?").get(现在) as { t: number | null }).t;
        const 备新 = 最新日志(备), 库新 = 最新日志(本);
        if (!行数(备, "Customer") || Object.values(备.prepare("PRAGMA quick_check(1)").get() as object)[0] !== "ok") 错 = "--备份 那个文件里没有客户或者不完整";
        else if (!备.prepare("SELECT 1 FROM User WHERE id = ?").get(操作人id)) 错 = "--备份 里没有 --操作人 那个账号，不是同一套库";
        else if (库新 == null ? 备新 != null : 备新 == null || 备新 > 库新 || 库新 - 备新 > 24 * 3600e3) 错 = "--备份 的最新操作日志不在库里最新那条之前 24 小时内，不是这套库刚做的备份";
        else {
          const 不齐 = 关键表.filter((表) => 行数(备, 表) !== 行数(本, 表));
          if (不齐.length) 错 = `--备份 的 ${不齐.join("、")} 行数和库里不一致，请当场重做一份`;
        }
      } finally { 备.close(); 本.close(); }
    }
  } catch { 错 = "--备份 或库打不开、读不了"; }
  if (错) 退(错);
}
const db = new 打开(库, { readOnly: !要写 });
db.exec("PRAGMA busy_timeout = 15000; PRAGMA foreign_keys = ON");
const 一 = (sql: string, ...p: 值[]) => db.prepare(sql).get(...p) as 行 | undefined;
const 全 = (sql: string, ...p: 值[]) => db.prepare(sql).all(...p) as 行[];

const 北京 = (ms: number) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
const 编号 = (n: 值 | undefined) => `NO.${String(n ?? "").padStart(5, "0")}`;
const 日志行们: string[] = [];
const 记 = (s: string) => { console.log(s); 日志行们.push(s); };
function 落盘() {
  if (!日志文件) return;
  mkdirSync(dirname(日志文件), { recursive: true });
  appendFileSync(日志文件, 日志行们.join("\n") + "\n");
}
let 序 = 0;
const 新id = () => "c" + (现在.toString(36) + (序++).toString(36).padStart(4, "0") + randomBytes(10).toString("hex")).slice(0, 24);
const 批次 = `${仅记录用补建批次前缀}${北京(现在).replace(/[-: ]/g, "")}-${randomBytes(3).toString("hex")}`;
let OP: { id: string; name: string };

function 写日志(批: string, 动作: "create" | "delete", 表: string, 键: string, 话: string, 附: Record<string, unknown>) {
  db.prepare("INSERT INTO AuditLog (id, at, userId, userName, action, entity, entityId, summary, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(新id(), 现在, OP.id, OP.name, 动作, 表, 键, 前缀件.加前缀(批, 依据号, `[${件名}] ${话}`),
      JSON.stringify(前缀件.加键({ 脚本, 表, 键, ...附 }, 批, 依据号, { [表]: 键 })));
}
function 核日志(批: string, 应: number) {
  const 核 = 前缀件.核本批(db, 批, 依据号, 现在);
  if (核.条数 !== 应 || 核.错) throw new Error(`操作日志 ${核.条数} 条（应 ${应}），前缀 / 键不对 ${核.错} 条`);
}
const 键列of = (表: string) => (表 === "FollowUpProject" ? "followUpId" : "id");

/* ---------- 名单 ---------- */
function 拆CSV(文: string): string[][] {
  const 出: string[][] = [[""]];
  let 引 = false;
  for (let i = 0; i < 文.length; i++) {
    const c = 文[i], 末 = 出[出.length - 1];
    if (引) {
      if (c !== '"') 末[末.length - 1] += c;
      else if (文[i + 1] === '"') { 末[末.length - 1] += '"'; i++; } else 引 = false;
    } else if (c === '"') 引 = true;
    else if (c === ",") 末.push("");
    else if (c === "\n") 出.push([""]);
    else if (c !== "\r") 末[末.length - 1] += c;
  }
  if (引) throw new Error("名单 CSV 引号没配对");
  return 出.filter((r) => r.some((x) => x.trim()));
}
type 名单行 = { 号: number; 条数: number; 格: Record<string, string> };
function 读名单(p: string): 名单行[] {
  const [头, ...们] = 拆CSV(readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
  for (const k of ["客户编号", "要挂的沟通条数"]) if (!头?.includes(k)) throw new Error(`名单缺列「${k}」`);
  const 见 = new Set<number>();
  const 出 = 们.map((v, i) => {
    const 格 = Object.fromEntries(头.map((k, j) => [k.trim(), (v[j] ?? "").trim()]));
    const 号 = /^(?:NO\.)?(\d+)$/.exec(格.客户编号)?.[1], 数 = /^[1-9]\d*$/.exec(格.要挂的沟通条数)?.[0];
    if (!号 || !数) throw new Error(`名单第 ${i + 2} 行的客户编号或条数不对`);
    if (见.has(Number(号))) throw new Error(`名单里 ${编号(Number(号))} 出现两次`);
    见.add(Number(号));
    return { 号: Number(号), 条数: Number(数), 格 };
  });
  if (!出.length) throw new Error("名单是空的");
  return 出;
}

/* ---------- 计划 ---------- */
const 没挂的 = `FROM FollowUp f JOIN Customer c ON c.id = f.customerId
  WHERE f.deletedAt IS NULL AND c.deletedAt IS NULL AND f.type NOT IN ('TASK', 'REMIND')
    AND ${公海 ? "" : "NOT "}EXISTS (SELECT 1 FROM CustomerPool x WHERE x.customerId = c.id)
    AND NOT EXISTS (SELECT 1 FROM FollowUpProject x WHERE x.followUpId = f.id)
    AND NOT EXISTS (SELECT 1 FROM EntFollowUpMeta x WHERE x.followUpId = f.id)
    AND NOT EXISTS (SELECT 1 FROM EntFollowUpMark x WHERE x.followUpId = f.id)`;
type 一家 = { c: 行; 沟通: 行[]; 创建人: string; 兜底: boolean; 后售: boolean; 进海: 行 | undefined };
type 计划果 = { 做: 一家[]; 已完成: number };

function 计划(名单: 名单行[]): 计划果 {
  const 错: string[] = [];
  const 按客户 = new Map<string, 行[]>();
  for (const f of 全(`SELECT f.id, f.customerId, f.occurredAt ${没挂的} ORDER BY f.occurredAt, f.id`)) {
    const k = String(f.customerId);
    按客户.set(k, [...(按客户.get(k) ?? []), f]);
  }
  const 做: 一家[] = [];
  let 已完成 = 0;
  for (const n of 名单) {
    const 客们 = 全("SELECT id, customerNo, name, shortName, salesOwnerId, channelId, bizLine, custStatus, lastFollowAt, updatedAt, poolPrevOwnerId FROM Customer WHERE customerNo = ? AND deletedAt IS NULL", n.号);
    if (客们.length !== 1) { 错.push(`${编号(n.号)} 在库里有 ${客们.length} 位`); continue; }
    const c = 客们[0], cid = String(c.id);
    const 沟通 = 按客户.get(cid) ?? [];
    按客户.delete(cid);
    // 只认本脚本建的（操作日志里有这个项目的写入）；旧的仅记录用项目、别的脚本的 x147- 批次都不认
    const 建过 = 全(`SELECT p.id, (SELECT count(*) FROM FollowUpProject x WHERE x.projectId = p.id) n FROM Project p WHERE p.customerId = ? AND p.importBatch LIKE ?
      AND EXISTS (SELECT 1 FROM AuditLog a WHERE a.entity = 'Project' AND a.entityId = p.id AND a.action = 'create' AND json_valid(a.detail) AND json_extract(a.detail, '$.脚本') = ?)`,
      cid, `${仅记录用补建批次前缀}%`, 脚本);
    if (建过.length === 1 && !沟通.length && Number(建过[0].n) >= n.条数) { 已完成 += 1; continue; }
    if (建过.length) { 错.push(`${编号(n.号)} 本脚本已建过项目，现在又有 ${沟通.length} 条没挂`); continue; }
    const 进海 = 一("SELECT reason, at FROM CustomerPool WHERE customerId = ?", cid);
    if (!!进海 !== 公海) { 错.push(`${编号(n.号)} 现在${进海 ? "" : "不"}在客户公海`); continue; }
    if (公海 && 一("SELECT 1 x FROM Project WHERE customerId = ? AND deletedAt IS NULL LIMIT 1", cid)) 错.push(`${编号(n.号)} 名下已经有项目`);
    if (沟通.length !== n.条数) 错.push(`${编号(n.号)} 没挂项目的沟通 ${沟通.length} 条，名单 ${n.条数} 条`);
    if (!沟通.length) continue;
    const 主 = 一("SELECT name, active FROM User WHERE id = ?", c.salesOwnerId);
    if (!公海 && (!主 || !Number(主.active))) 错.push(`${编号(n.号)} 的负责人账号不在或已停用`);
    // 同 after-sale.ts 后售依据的项目：订单阶段在途，或交付结清（旧名成功交付）
    const 后售 = !!一("SELECT 1 x FROM Project WHERE customerId = ? AND deletedAt IS NULL AND ((phase = '订单' AND result IS NULL) OR result IN ('交付结清', '成功交付')) LIMIT 1", cid);
    const 月 = (f: 行) => 北京(Number(f.occurredAt)).slice(0, 7);
    const 实: Record<string, string> = {
      补建后项目名: 客户显名(c as unknown as Parameters<typeof 客户显名>[0]), 业务线: String(c.bizLine ?? "（空）"),
      ...(公海 ? { 补建后放哪: "线索公海，不设负责人", 客户资料里的状态: String(c.custStatus || "（空）") } : { 现负责人: String(主?.name ?? "") }),
      最早沟通月份: 月(沟通[0]), 最晚沟通月份: 月(沟通[沟通.length - 1]), 补建后阶段: 后售 ? "线索 · 后售培育" : "线索 · 潜客培育",
    };
    for (const [k, v] of Object.entries(实)) if (k in n.格 && n.格[k] !== v.trim()) 错.push(`${编号(n.号)} 的「${k}」和名单不一样`);
    const 创 = 一("SELECT u.id FROM CustomerCreator k JOIN User u ON u.id = k.userId WHERE k.customerId = ?", cid);
    const 管 = 创 ? undefined : 一("SELECT id FROM User WHERE email = 'admin'");
    if (!创 && !管) 错.push(`${编号(n.号)} 没有客户创建人，库里也没有邮箱 admin 的管理员账号`);
    做.push({ c, 沟通, 创建人: String((创 ?? 管)?.id ?? ""), 兜底: !创, 后售, 进海 });
  }
  const 外 = `${按客户.size}/${[...按客户.values()].reduce((s, x) => s + x.length, 0)}`;
  if (外 !== (名单外参 ?? "0/0")) 错.push(`名单外还有 ${外}（家 / 条）没挂项目的沟通，--名单外 报的是 ${名单外参 ?? "0/0"}`);
  if (已完成 && 做.length) 错.push(`名单里 ${已完成} 家已建过、${做.length} 家没建，不接着写`);
  if (错.length) { 错.forEach((m) => 记(`对不上：${m}`)); throw new Error(`${错.length} 处和名单对不上，一行没写`); }
  return { 做, 已完成 };
}

/* ---------- 写 ---------- */
function 写入(做: 一家[]) {
  // 不该动的：客户行、公海行、沟通行、原有项目，写前写后各取一份比
  const 旁 = () => JSON.stringify(做.map(({ c }) => [
    全("SELECT * FROM Customer WHERE id = ?", c.id), 全("SELECT * FROM CustomerPool WHERE customerId = ?", c.id),
    全("SELECT * FROM FollowUp WHERE customerId = ? ORDER BY id", c.id), 全("SELECT * FROM Project WHERE customerId = ? AND importBatch IS NOT ? ORDER BY id", c.id, 批次),
  ]));
  const 外键坏 = () => ["Project", "ProjectNodeLog", "FollowUpProject"].map((t) => 全(`PRAGMA foreign_key_check("${t}")`).length).join("/");
  const 前 = 旁(), 前坏 = 外键坏();
  let 行数 = 0;
  const 插 = (表: string, o: 行, 话: string, 附: Record<string, unknown>) => {
    const k = Object.keys(o);
    db.prepare(`INSERT INTO "${表}" (${k.map((x) => `"${x}"`).join(",")}) VALUES (${k.map(() => "?").join(",")})`).run(...k.map((x) => o[x]));
    const 键 = String(o[键列of(表)]);
    const 新 = 一(`SELECT * FROM "${表}" WHERE "${键列of(表)}" = ?`, 键);
    if (!新 || k.some((x) => 新[x] !== o[x])) throw new Error(`回读：${表} ${键} 和写入的值不一致`);
    写日志(批次, "create", 表, 键, 话, { 操作: "insert", 新, ...附 });
    行数 += 1;
  };
  for (const { c, 沟通, 创建人, 进海 } of 做) {
    const 进海时 = 进海 ? (Number(进海.at) >= Number(沟通[0].occurredAt) ? 进海.at : 现在) : null;
    const pid = 新id(), 号 = 编号(c.customerNo);
    // 领项目按项目这一列拦原负责人；客户没记的保持空，填了会误拦
    const 原主 = 进海 ? c.poolPrevOwnerId || null : null;
    const 联 = 一("SELECT id FROM Contact WHERE customerId = ? AND isPrimary = 1 ORDER BY id LIMIT 1", c.id);
    const { name: _名, shortName: _简, ...客户旧 } = c;
    插("Project", {
      id: pid, name: 客户显名(c as unknown as Parameters<typeof 客户显名>[0]), customerId: c.id, contactId: 联?.id ?? null, ownerId: 进海 ? "" : c.salesOwnerId, creatorId: 创建人,
      phase: 培育阶段, node: 培育节点, pooledAt: 进海时, poolPrevOwnerId: 原主, amount: 0, currency: "CNY", contractStatus: 默认合同状态, channelId: c.channelId, bizLine: c.bizLine,
      source: null, importBatch: 批次, createdAt: 沟通[0].occurredAt, updatedAt: 现在,
    }, `${号} 建培育项目`, { 客户编号: c.customerNo, 旧: null, 客户旧 });
    // at = 写入时刻：超时回收起点取最晚的留痕，从今天起算
    插("ProjectNodeLog", { id: 新id(), projectId: pid, userId: OP.id, at: 现在, kind: "node", toPhase: 培育阶段, toNode: 培育节点 },
      `${号} 项目起点：→ ${培育阶段} · ${培育节点}`, { 客户编号: c.customerNo, 旧: null });
    if (进海) {
      插("ProjectNodeLog", {
        id: 新id(), projectId: pid, userId: OP.id, at: 进海时, kind: "pool-release", reason: 进海.reason || null, fromOwnerId: 原主, toOwnerId: null,
        fromPhase: 培育阶段, fromNode: 培育节点, toPhase: 培育阶段, toNode: 培育节点,
      }, `${号} 项目随客户在线索公海`, { 客户编号: c.customerNo, 旧: null });
    }
    for (const f of 沟通) {
      插("FollowUpProject", { followUpId: f.id, projectId: pid, node: 培育节点, withProjectCreate: 0 }, `${号} 沟通 ${f.id} 挂到培育项目`,
        { 客户编号: c.customerNo, 旧: { 项目: null, customerId: f.customerId, occurredAt: f.occurredAt } });
    }
  }
  if (旁() !== 前) throw new Error("回读：客户、公海、沟通或原有项目变了");
  // 正式库里本来就有几行历史孤行：只看这次有没有多出来的
  if (外键坏() !== 前坏) throw new Error("外键检查不过：写完比写前多了对不上的行");
  核日志(批次, 行数);
  return 行数;
}

/* ---------- 撤回 ---------- */
function 撤(批: string) {
  const [, 年, 月, 日, 时, 分, 秒] = 批次式.exec(批)!.map(Number);
  // 批次号里就是写入时刻（北京），按 AuditLog_at_idx 从那一秒找起
  const 起 = Date.UTC(年, 月 - 1, 日, 时 - 8, 分, 秒);
  const 找 = (键: string) => 全(`SELECT id, detail FROM AuditLog WHERE at >= ? AND json_valid(detail) AND json_extract(detail, '$.脚本') = ? AND json_extract(detail, '$.${键}') = ?`, 起, 脚本, 批);
  if (找("撤的批次").length) { 记(`批次 ${批} 已撤回过，不再撤`); return; }
  type 插过 = { 日志id: 值; 表: string; 键: string; 新: 行; 客户编号: number };
  const 这批 = 找("批次").map((r) => ({ ...(JSON.parse(String(r.detail)) as Omit<插过, "日志id">), 日志id: r.id }));
  if (!这批.length) throw new Error(`操作日志里没有批次 ${批} 的写入`);

  const 不对 = new Map<number, string[]>();
  const 报 = (x: 插过, m: string) => 不对.set(x.客户编号, [...(不对.get(x.客户编号) ?? []), m]);
  const 本批键 = new Set(这批.map((x) => `${x.表}:${x.键}`));
  const 批日志 = new Set(这批.map((x) => String(x.日志id)));
  const 指项目的列 = 全(`SELECT m.name t, c.name k FROM sqlite_master m, pragma_table_info(m.name) c
    WHERE m.type = 'table' AND m.sql NOT LIKE 'CREATE VIRTUAL%' AND lower(c.name) LIKE '%projectid'`);
  for (const x of 这批) {
    const 现 = 一(`SELECT * FROM "${x.表}" WHERE "${键列of(x.表)}" = ?`, x.键);
    if (!现) { 报(x, `${x.表} ${x.键} 不在了`); continue; }
    const 变 = Object.keys(现).filter((k) => 现[k] !== (x.新[k] ?? null));
    if (变.length) 报(x, `${x.表} ${x.键} 写后被改过：${变.join("、")}`);
    if (x.表 !== "Project") continue;
    for (const { t, k } of 指项目的列) {
      const 多 = 全(`SELECT * FROM "${t}" WHERE "${k}" = ?`, x.键).filter((r) => !本批键.has(`${t}:${r[键列of(String(t))]}`)).length;
      if (多) 报(x, `项目上多了 ${t} ${多} 行`);
    }
    const 别的 = 全("SELECT id FROM AuditLog WHERE entity = 'Project' AND entityId = ?", x.键).filter((r) => !批日志.has(String(r.id))).length;
    if (别的) 报(x, `项目有别的操作日志 ${别的} 条`);
  }
  if (不对.size) {
    for (const [号, 们] of 不对) 们.forEach((m) => 记(`动过：${编号(号)} ${m}`));
    throw new Error(`${不对.size} 家的项目写后有人动过，整批不撤：${[...不对.keys()].map(编号).join("、")}`);
  }
  const 数 = (表: string) => 这批.filter((x) => x.表 === 表).length;
  const 话 = `删项目 ${数("Project")} 个、节点变更 ${数("ProjectNodeLog")} 行，沟通还原成没挂项目 ${数("FollowUpProject")} 条`;
  if (!要写) { 记(`空跑：将${话}，一行没写`); return; }
  const 撤号 = `${批}-undo-${randomBytes(2).toString("hex")}`;
  for (const 表 of ["FollowUpProject", "ProjectNodeLog", "Project"]) {
    for (const x of 这批.filter((y) => y.表 === 表)) {
      if (Number((db.prepare(`DELETE FROM "${表}" WHERE "${键列of(表)}" = ?`).run(x.键) as { changes: number | bigint }).changes) !== 1) throw new Error(`${表} ${x.键} 删除不是 1 行`);
      写日志(撤号, "delete", 表, x.键, `撤回 ${批}：${编号(x.客户编号)} 删 ${表} ${x.键}`, { 操作: "delete", 撤的批次: 批, 撤的日志: x.日志id, 旧: x.新, 客户编号: x.客户编号 });
    }
  }
  核日志(撤号, 这批.length);
  记(`已撤：${话}；撤回批次号 ${撤号}`);
}

/* ---------- 主流程 ---------- */
function 跑() {
  const u = 一("SELECT id, name FROM User WHERE id = ?", 操作人id);
  if (!u) throw new Error("找不到 --操作人 填的账号");
  OP = { id: String(u.id), name: String(u.name) };
  if (撤参 != null) { 撤(撤参); return; }
  const 名单 = 读名单(名单参!);
  const { 做, 已完成 } = 计划(名单);
  if (!做.length) { 记(`名单 ${名单.length} 家都已建过（已完成 ${已完成} 家），一行没写`); return; }
  const 条 = 做.reduce((s, x) => s + x.沟通.length, 0);
  for (const x of 做) {
    记(`${编号(x.c.customerNo)}\t建 1 个，挂 ${x.沟通.length} 条\t${x.后售 ? "后售培育" : "潜客培育"}\t建立时间 ${北京(Number(x.沟通[0].occurredAt))}\t创建人 ${x.兜底 ? "管理员" : "客户创建人"}`);
  }
  记(`${要写 ? "" : "将"}建项目 ${做.length} 个、挂沟通 ${条} 条；${公海 ? "放线索公海、不设负责人" : `负责人 ${new Set(做.map((x) => x.c.salesOwnerId)).size} 位`}；后售培育 ${做.filter((x) => x.后售).length} 个；创建人记管理员 ${做.filter((x) => x.兜底).length} 个${公海 ? `；有原负责人 ${做.filter((x) => x.c.poolPrevOwnerId).length} 个` : ""}`);
  if (!要写) { 记("空跑结束，一行没写"); return; }
  const n = 写入(做);
  记(`已写 ${n} 行，操作日志 ${n} 条。撤回：--undo ${批次}`);
}

记(`# ${件名} · ${撤参 != null ? `撤回 ${撤参}` : "补建"} · ${要写 ? "写" : "空跑（只读）"} · 北京 ${北京(现在)} · 依据 ${依据号}`);
let 码 = 0;
try {
  // 核对和写在同一笔事务里：空跑之后库变了，写的时候重数会停
  db.exec(要写 ? "BEGIN IMMEDIATE" : "BEGIN");
  跑();
  db.exec(要写 ? "COMMIT" : "ROLLBACK");
} catch (e) {
  try { db.exec("ROLLBACK"); } catch { /* 没开成或已回滚 */ }
  记(`停：${(e as Error).message}${要写 ? "（已回滚，库不变）" : ""}`);
  码 = 1;
}
db.close();
落盘();
process.exit(码);
