/**
 * 企业版导入 · 冲突处理：同步时两边都改了（或我们这边删了）记下的待定冲突，由人定「采用原系统」还是「保留我们」。
 *
 * 一次定的算一批（EntImportBatch kind = resolve），每一笔写的照样记 EntImportRow，所以能整批撤回、撤回后再恢复：
 *   - 采用原系统：冲突的那几格照原系统改；本地已删的照原系统那份建回来（对照行指向新建的这条）
 *   - 保留我们：格子不动，对照行记下原系统这次的值——下次同步原系统没再改就不会再问；本地已删的只改状态
 * 记下之后原系统这条又变了、或我们这边删了 / 建回来了，这一笔不定，标成「已过时」：下次同步会按新的情况重新比对。
 * 定的时候同一来源有一批正在写入 / 撤回 / 恢复，先不动（对照行会对不上）。
 */
import { revalidatePath } from "next/cache";
import { prisma } from "../prisma";
import { recordAudit, type Actor } from "../audit";
import { 查完再写 } from "../check-then-write";
import { 看全部 } from "../team-scope";
import { 去掉锁定的分配方式, 开现场, 落值, 建, 改, 说明跟进随项目, 记没写的格, 读现值, 引用键, 无主客户进公海, 换人带走键, 号码待补, 补号码待补的, 待补行, 库里样, 冲突说明键, 金额没写标记, 是金额没写标记, type 现场, type 改的批 } from "./apply";
import { 负责人被异议拦, 换负责人碰上移交 } from "./owner-blocks";
import { 对照被项目合并改指, 对照已随合并话 } from "../enterprise/project-merge-guard";
import { 有规矩 } from "@/lib/house-rules";
import { 不接收的负责人们, 导入落暂停话 } from "../enterprise/receive-pause";
import { 写不进, 没处挂, 规, type 值表 } from "./values";
import { 别的在写, 重算最近跟进, type 定的一笔 } from "./revert";
import { 来源名, 实体名, type 来源, type 实体, type 映射, type 待写 } from "./types";
import { 企业版只用项目 } from "../enterprise/project-only";
import { 补待补的 } from "./nurture-rows";
import { 导入不换项目客户话, 是项目, 订单金额锁住, 跳过位置格 } from "./project-target";
import { 导入订单金额已锁话 } from "../project/settle-words";
import { 导入移交没了结话 } from "../enterprise/transfer-recheck";
import { 跳过合同格 } from "./contract-cell-skip";
import { 导入分配方式已锁话 } from "../enterprise/assign-lock";
import { 分段查 } from "../sql-chunk";
import { 冲突打码, 没定打码 } from "./conflict-mask";
import { 记当时负责人 } from "./channel-owner";
import { 号占用, 占着的, 被占, 占上, 客户的号们, 号被占没加话, 补占着的名, 建回撞号话, 记另号, 拦联系人号, 拦客户号, 清号 } from "./wa-taken";

export const 一次最多 = 200;

export type 冲突选择 = 定的一笔["选"];
export type 没定明细 = { 冲突Id: string; 实体?: 实体; 外部ID?: string; 名称?: string; 原因: string };
export type 定冲突结果 = {
  /** 这次定的那一批（能整批撤回）；一笔都没定时为空 */
  批次Id: string | null;
  定了: number;
  /** 记下之后又变了，标成已过时的 */
  过时: number;
  没定: 没定明细[];
};

const J = (v: unknown) => JSON.stringify(v);
function 解<T>(s: string | null | undefined, 缺: T): T {
  if (!s) return 缺;
  try {
    return JSON.parse(s) as T;
  } catch {
    return 缺;
  }
}

type 冲突字段 = Record<string, { 原系统: 值表[string]; 我们: 值表[string]; 上次: 值表[string] }>;

/** 冲突 fields 拆成字段和说明（说明放在 冲突说明键 那一格，apply.ts 记冲突写的） */
function 拆说明(fields: string): { 字段: 冲突字段; 说明?: string } {
  const { [冲突说明键]: 说明, ...字段 } = 解<Record<string, unknown>>(fields, {});
  return { 字段: 字段 as 冲突字段, ...(typeof 说明 === "string" && 说明 ? { 说明 } : {}) };
}

const 名称 = (w: 待写 | null) => String(w?.值.name || w?.值.title || w?.外部ID || "");

/** 记下之后又变了：不定，等下次同步重新比对 */
function 过时了(c: { localDeleted: boolean; targetId: string }, ref: { fingerprint: string; targetId: string } | null, w: 待写, 还在: boolean): string | null {
  if (!ref || (ref.fingerprint !== w.指纹 && !是金额没写标记(ref.fingerprint, w.指纹)) || ref.targetId !== c.targetId) return "记下之后原系统这条又变了";
  if (!c.localDeleted && !还在) return "我们这边这条已经删了";
  if (c.localDeleted && 还在) return "我们这边这条又建回来了";
  return null;
}

/**
 * 记下冲突的那位客户之后被合并进了别的客户（合并客户把对照行改指留下那家，冲突还指着被并那家）：不改冲突，换一句说明。
 * 照旧标已过时，下次同步按对照行现在指的（留下那家）重新比对；还没点过的冲突在撤回合并后对照行指回来，照常能定（服务端审查第二单 b 建议 4）
 */
export const 已并入话 = "记下之后这位客户已并入另一位客户，下次同步会按并入后的客户重新比对";
/** 同 customer-merge.ts 的 客户单（不引那个文件：它引着项目 / 三态一大串） */
const 客户合并单 = "客户";
async function 已并入(tx: Pick<typeof prisma, "entCustomerMerge">, customerId: string): Promise<boolean> {
  return !!(await tx.entCustomerMerge.findFirst({ where: { kind: 客户合并单, fromId: customerId, status: "已合并" }, select: { id: true } }));
}

/**
 * 定一组冲突（同一来源，一次最多 一次最多 笔），一个事务写完。
 * 已经定过的、找不到的、写不进的（所属客户不在了）不定，原因记在 没定 里
 */
export async function 定冲突(冲突Ids: string[], 选: 冲突选择, 用户: Actor): Promise<定冲突结果> {
  if (选 !== "采用原系统" && 选 !== "保留我们") throw new Error("只能选「采用原系统」或「保留我们」");
  const ids = [...new Set(冲突Ids)];
  if (!ids.length) throw new Error("没选冲突");
  if (ids.length > 一次最多) throw new Error(`一次最多定 ${一次最多} 笔，请分几次`);

  const 们 = await prisma.entConflict.findMany({ where: { id: { in: ids } }, select: { source: true, batchId: true } });
  if (!们.length) throw new Error("找不到这些冲突");
  const 源们 = new Set(们.map((c) => c.source));
  if (源们.size > 1) throw new Error("一次只能定同一来源的冲突");
  const 源 = [...源们][0] as 来源;
  if (await 别的在写(源, "")) throw new Error("同一来源还有一批正在写入或撤回，等它完了再处理冲突");

  // 负责人对不上时退回的默认负责人：照记下冲突的那一批当时的映射
  const 批们 = await prisma.entImportBatch.findMany({ where: { id: { in: 们.map((c) => c.batchId).filter((x): x is string => !!x) } }, select: { id: true, mapping: true } });
  const 映射们 = new Map(批们.map((b) => [b.id, 解<映射 | null>(b.mapping, null)]));
  const 底 = await 开现场("", 源, { 默认负责人Id: "" } as 映射, 用户);
  // 本地已删、采用原系统时建回来的商机行：企业版只用项目时建成项目（同写入时 开现场 的 项目），不能建回老的商机表
  底.项目 = await 企业版只用项目();

  const r = await 查完再写((tx) =>
    看全部(async () => {
      const 批 = await tx.entImportBatch.create({ data: { source: 源, kind: "resolve", status: "applying", userId: 用户.id } });
      const 结果: 定冲突结果 = { 批次Id: 批.id, 定了: 0, 过时: 0, 没定: [] };
      const 计划: 定的一笔[] = [];
      const 碰过 = new Set<string>();
      let 改了 = 0;
      let 建了 = 0;
      // 号码全公司唯一（P-全局-09）：这一组客户、联系人冲突的号一次查完被谁占着（wa-taken.ts），不一笔一查
      const 号表 = 选 === "采用原系统" && 有规矩("导入")
        ? await 号占用(tx, (await 分段查(ids, (段) => tx.entConflict.findMany({ where: { id: { in: 段 }, status: "待定", entity: { in: ["customer", "contact"] } }, select: { incoming: true, fields: true } })))
          .flatMap((c) => { const w = 解<待写 | null>(c.incoming, null); const 格 = 拆说明(c.fields).字段; const 改号 = (["phone", "email", "wechat"] as const).flatMap((k) => (格[k]?.原系统 ? [清号(k, 格[k].原系统)] : [])); return w ? [{ ...w, 没变: undefined, 另号: [...(w.另号 ?? []), ...改号] }] : []; }), 待补行)
        : undefined;
      const 名表: Parameters<typeof 补占着的名>[1] = new Map();
      if (号表) await 补占着的名(tx, 名表, [...号表.values()].flatMap((s) => [...s]));

      for (const id of ids) {
        const c = await tx.entConflict.findUnique({ where: { id } });
        if (!c) {
          结果.没定.push({ 冲突Id: id, 原因: "找不到这笔冲突" });
          continue;
        }
        const w = 解<待写 | null>(c.incoming, null);
        const e = c.entity as 实体;
        const 明细 = (原因: string): 没定明细 => ({ 冲突Id: id, 实体: e, 外部ID: c.externalId, 名称: 名称(w), 原因 });
        if (c.status !== "待定") {
          结果.没定.push(明细(`已经是「${c.status}」了`));
          continue;
        }
        if (!w) {
          结果.没定.push(明细("原系统那份读不出来了"));
          continue;
        }
        const ref = await tx.entExternalRef.findUnique({ where: 引用键(源, e, c.externalId) });
        const 现值 = await 读现值(tx, e, c.targetId);
        let 过时 = 过时了(c, ref, w, !!现值);
        if (过时 && ref && ref.targetId !== c.targetId && e === "customer" && (await 已并入(tx, c.targetId))) 过时 = 已并入话;
        // 项目合并改指过的老商机对照（apply.ts 对照）：记冲突时对照行没动，这里总是过时；说明照记冲突那句，不说「原系统又变了」
        if (过时 && ref && e === "opportunity") {
          const 并 = await 对照被项目合并改指(tx, ref.id);
          if (并) 过时 = 对照已随合并话(并.留下名);
        }
        if (过时 || !ref) {
          await tx.entConflict.updateMany({ where: { id, status: "待定" }, data: { status: "已过时" } });
          结果.过时++;
          结果.没定.push(明细(过时 ?? "记下之后原系统这条又变了"));
          continue;
        }
        const 现: 现场 = { ...底, 批次Id: 批.id, m: (c.batchId && 映射们.get(c.batchId)) || 底.m };
        // 企业版只用项目：改成项目之前那批记下的商机（阶段是商机那一套），本地删了也不照原系统建回老商机表
        if (c.localDeleted && e === "opportunity" && 现.项目 && !现.m.项目 && 选 === "采用原系统") {
          结果.没定.push(明细("这是改成项目之前的商机，企业版不再建回商机"));
          continue;
        }
        const 上次 = 解<值表>(ref.written, {});
        const 字段 = 拆说明(c.fields).字段;

        // 先算好原系统那份要落成什么样，算不出来（所属客户不在了）就不定
        let v: 值表 | null = null;
        try {
          v = await 落值(tx, 现, w, 上次, 现值);
          if ((e === "contact" || e === "customer") && v?.wechat) v.wechat = 清号("wechat", v.wechat); // 清洗上线前记下的冲突是原文
        } catch (err) {
          if (!(err instanceof 写不进)) throw err;
          if (选 === "采用原系统") {
            结果.没定.push(明细(err.message));
            continue;
          }
        }

        // 12-22 审查 M5：采用原系统会给「待裁定异议」的客户 / 项目换负责人的，这一笔先不定（裁定后再来）
        if (选 === "采用原系统" && v && !c.localDeleted) {
          // 只比这条冲突里真有的格：只改名称 / 备注的冲突，不因为 v 里带着整份原系统值（含负责人）被拦
          const 冲突格 = Object.fromEntries(Object.entries(v).filter(([k]) => k in 字段));
          const 拦 = await 负责人被异议拦(tx, e, c.targetId, 冲突格, 现值);
          if (拦) {
            结果.没定.push(明细("采用原系统会改负责人；这条有转让异议待裁定，裁定后再定"));
            continue;
          }
        }
        // 建回已删的客户：主号、WhatsApp 多出的号有一个被别家占着就不建，冲突留着待定
        const 号们 = c.localDeleted && e === "customer" ? 客户的号们({ ...w, 值: { ...w.值, phone: v?.phone ?? null, wechat: null } }) : [];
        const 撞号 = 号们.find((号) => 被占(号表, 号));
        if (撞号) {
          const 谁 = 占着的(号表, 撞号);
          await 补占着的名(tx, 名表, 谁);
          结果.没定.push(明细(建回撞号话(撞号, 谁.map((x) => 名表.get(x)))));
          continue;
        }
        // 占住这一笔：两个窗口同时定，晚到的那边算已经定过
        const n = await tx.entConflict.updateMany({
          where: { id, status: "待定" },
          data: { status: 选, resolvedById: 用户.id, resolvedAt: new Date(), resolveBatchId: 批.id },
        });
        if (n.count !== 1) {
          结果.没定.push(明细("已经有人定过了"));
          continue;
        }
        计划.push({ 冲突Id: id, 选, 批次Id: c.batchId, 指纹: w.指纹 });
        结果.定了++;

        if (c.localDeleted) {
          if (选 === "保留我们") continue; // 删了就是删了：不建、对照行不动，原系统再改时还会问
          const 创建人 = w.创建人 && 现.可任.has(w.创建人) ? w.创建人 : undefined;
          // 联系人的号被别家占着：人照建回，那格留空、写明，指纹记标记（同再导入）
          const 去掉格 = (格: string) => { v![格] = null; };
          const 说 = (话: string) => 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 话);
          const 号没写 = e === "contact" ? await 拦联系人号({ 号占用: 号表 }, v!, String(v!.customerId), 去掉格, 说) : e === "customer" && (await 拦客户号({ 号占用: 号表, 刚占: [] }, v!, "", 去掉格, 说));
          const 新id = await 建(tx, e, v!, 现.现在, 现.项目, 现.业务线, 现.操作人, w.原始, 创建人, 现.批次Id);
          if (e === "customer") {
            await 无主客户进公海(tx, 现, 新id, v!);
            // 企业版客户没有电话（E-260）：原系统的号记成待补，这一笔全部定完再落到主联系人
            await 号码待补(tx, 批.id, 新id, v!.phone, true, 创建人);
            for (const 号 of w.另号 ?? []) await 号码待补(tx, 批.id, 新id, 号, true, 创建人);
            占上(号表, [...号们, String(v!.wechat ?? "")], 新id);
          }
          await tx.entExternalRef.update({ where: { id: ref.id }, data: { targetId: 新id, written: J(e === "customer" ? 记另号(v!, w.另号) : v), batchId: 批.id, ...(号没写 ? { fingerprint: 金额没写标记(w.指纹) } : {}) } });
          await tx.entImportRow.create({ data: { batchId: 批.id, entity: e, externalId: c.externalId, targetId: 新id, kind: "create", before: J(await 记当时负责人(tx, v!.channelId)), written: J(库里样(e, v!)), refBefore: J(ref) } });
          await 说明跟进随项目(tx, 现, w, v!);
          if (e === "followup" && v!.customerId) 碰过.add(String(v!.customerId));
          建了++;
          continue;
        }

        // 原系统这次的值：重新算出来的（负责人离职这类照今天的情况退）；算不出来就用记冲突时的那份
        const 原系统 = (k: string) => (v && k in v ? 规(v[k]) : 规((e === "contact" || e === "customer") && k === "wechat" && 字段[k].原系统 ? 清号(k, 字段[k].原系统) : 字段[k].原系统));
        const 新上次: 值表 = { ...上次 };
        const 改动: 值表 = {};
        const before: 值表 = {};
        let 金额没写 = false;
        for (const k of Object.keys(字段)) {
          // 改号采用原系统、号却被别家占着：不加，「上次已写」留旧值（同再导入）
          const 改号 = 选 === "采用原系统" && e === "customer" && k === "phone" ? String(原系统(k) ?? "") : "";
          if (改号 && 被占(号表, 改号, c.targetId)) {
            await 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 号被占没加话(改号));
            金额没写 = true;
            continue;
          }
          新上次[k] = 原系统(k);
          占上(号表, [改号], c.targetId);
          // 企业版客户没有电话（E-260）：老冲突里的客户电话采用原系统 = 号记成待补落到主联系人，客户主表不写
          if (e === "customer" && k === "phone" && 有规矩("导入")) {
            if (选 === "采用原系统") await 号码待补(tx, 批.id, c.targetId, 原系统(k));
            continue;
          }
          if (选 === "采用原系统" && 原系统(k) !== 规(现值![k])) {
            改动[k] = 原系统(k);
            before[k] = 现值![k];
          }
        }
        // 联系人改成的号被别家占着：那格不动、写明，「上次已写」留旧值（同再导入）
        if (选 === "采用原系统" && e === "contact" && (await 拦联系人号({ 号占用: 号表 }, 改动, String(现值!.customerId), (格) => { delete 改动[格]; delete before[格]; 新上次[格] = 上次[格] ?? null; }, (话) => 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 话)))) 金额没写 = true;
        if (选 === "采用原系统" && e === "customer" && (await 拦客户号({ 号占用: 号表 }, 改动, c.targetId, (格) => { delete 改动[格]; delete before[格]; 新上次[格] = 上次[格] ?? null; }, (话) => 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 话)))) 金额没写 = true;
        // 「财务管理」开着、项目在订单阶段：预计成交金额只读，采用原系统也不写这一格（真正拦在 project-target.ts 改项目）；
        // 说明进「没写进去的」，「上次已写」留旧值（关开关后同值再导 / 再定还能写进去）
        if (选 === "采用原系统" && e === "opportunity" && "amount" in 改动 && (await 订单金额锁住(tx, c.targetId))) {
          delete 改动.amount;
          delete before.amount;
          if ("amount" in 上次) 新上次.amount = 上次.amount;
          else delete 新上次.amount;
          await 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 导入订单金额已锁话);
          金额没写 = true;
        }
        // T-0767：采用原系统也不改已有项目的所属客户（同再导入）
        if (选 === "采用原系统" && e === "opportunity" && "customerId" in 改动 && (await 是项目(tx, c.targetId))) {
          delete 改动.customerId;
          delete before.customerId;
          if ("customerId" in 上次) 新上次.customerId = 上次.customerId;
          else delete 新上次.customerId;
          await 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 导入不换项目客户话);
          金额没写 = true;
        }
        // 1215A-06d：新负责人此刻不接收（暂停 / 回收满 / 本人关了）= 同 apply.ts 再导入：负责人不写、其余格照写、记进「没写进去的」，「上次已写」留旧值、指纹记标记（那人恢复后同一份表再导能写进去）
        if (选 === "采用原系统" && (e === "customer" || e === "lead" || e === "opportunity")) {
          const 键 = e === "customer" ? "salesOwnerId" : "ownerId";
          const 种 = 键 in 改动 ? (await 不接收的负责人们([String(改动[键] ?? "")])).get(String(改动[键] ?? "")) : undefined;
          if (种) {
            delete 改动[键];
            delete before[键];
            if (键 in 上次) 新上次[键] = 上次[键];
            else delete 新上次[键];
            await 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, `负责人没改：${导入落暂停话(种)}，这一行的负责人仍是原来的`);
            金额没写 = true;
          }
        }
        // T-0926：现负责人的移交还没了结：负责人不写、其余格照写（同再导入）
        const 移交键 = 选 === "采用原系统" ? await 换负责人碰上移交(tx, e, c.targetId, 改动, 现值) : null;
        if (移交键) {
          delete 改动[移交键];
          delete before[移交键];
          if (移交键 in 上次) 新上次[移交键] = 上次[移交键];
          else delete 新上次[移交键];
          await 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 导入移交没了结话);
          金额没写 = true;
        }
        // 「多合同」开着、项目已有合同行：采用原系统也不写合同金额 / 币种（金额第二刀 H）
        if (选 === "采用原系统" && e === "opportunity" && (await 跳过合同格(tx, c.targetId, { 改动, 冲: {}, before, 上次, 新上次 }, (话) => 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 话)))) 金额没写 = true;
        // 以前进过订单、签约日期空着：采用原系统也不改进订单（T-0219）；复核 / 终判判死的不改回（T-0962，和再导入同一句说明）
        if (选 === "采用原系统" && e === "opportunity" && (await 跳过位置格(tx, c.targetId, { 改动, 冲: {}, before, 上次, 新上次 }, (话) => 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 话)))) 金额没写 = true;
        // 客户分配方式锁定：采用原系统也不写这一格（和再导入同一句说明）
        if (选 === "采用原系统" && (await 去掉锁定的分配方式(tx, e, c.targetId, 改动, before, {}, 现值!, 上次, 新上次))) await 记没写的格(tx, 批.id, { 实体: e, 外部ID: c.externalId }, 导入分配方式已锁话);
        if (Object.keys(改动).length) {
          const 这批: 改的批 = { 批次Id: 批.id, 补培育: !!现.补培育, 操作人: 现.操作人 };
          try {
            await 改(tx, e, c.targetId, 改动, 现值!, 现.现在, 这批);
          } catch (err) {
            // 沟通要换过去的客户在公海、没项目可挂：这一笔退回待定，别的照定（沟通这一笔在 改 里拦下时还什么都没写）
            if (!(err instanceof 没处挂)) throw err;
            await tx.entConflict.update({ where: { id }, data: { status: "待定", resolvedById: null, resolvedAt: null, resolveBatchId: null } });
            计划.pop();
            结果.定了--;
            结果.没定.push(明细(err.message));
            continue;
          }
          // 换了客户负责人带走了哪些：记进这一行的 before，撤回按它原样带回
          Object.assign(before, await 记当时负责人(tx, 改动.channelId));
          if (这批.换人带走) before[换人带走键] = J(这批.换人带走);
          // 采用原系统换了客户、项目跟着改挂的也记账（T-0668），撤回改得回来
          if (e === "followup" && "projectId" in 改动) { before.projectId ??= 现值!.projectId ?? null; 新上次.projectId = 改动.projectId; }
          改了++;
          if (e === "followup") {
            碰过.add(String(现值!.customerId));
            if (改动.customerId) 碰过.add(String(改动.customerId));
          }
        }
        await tx.entExternalRef.update({ where: { id: ref.id }, data: { written: J(新上次), batchId: 批.id, ...(金额没写 ? { fingerprint: 金额没写标记(w!.指纹) } : {}) } });
        await tx.entImportRow.create({
          data: { batchId: 批.id, entity: e, externalId: c.externalId, targetId: c.targetId, kind: "update", before: J(before), written: J(改动), refBefore: J(ref) },
        });
      }

      if (!结果.定了) {
        await tx.entImportBatch.delete({ where: { id: 批.id } });
        return { ...结果, 批次Id: null };
      }
      await 重算最近跟进(tx, 碰过);
      // 采用原系统让无主客户出了公海的：这一笔全部定完、同一个事务末尾再补潜客培育（nurture-rows.ts）
      await 补待补的(tx, 批.id, 用户.id);
      // 客户电话落主联系人（E-260）：这一笔全部定完、同一个事务末尾落（新建的主联系人、补的号记进这一批，整批撤回一起退）
      await 补号码待补的(tx, 批.id, undefined, 用户.id);
      await tx.entImportBatch.update({
        where: { id: 批.id },
        data: { status: "done", finishedAt: new Date(), plan: J(计划), total: 结果.定了, cursor: 结果.定了, created: 建了, updated: 改了, skipped: 结果.定了 - 建了 - 改了 },
      });
      return 结果;
    }),
  );
  r.没定 = await 没定打码(r.没定);
  if (r.批次Id) {
    await recordAudit({
      user: 用户,
      action: "ent-resolve",
      entity: "EntImportBatch",
      entityId: r.批次Id,
      summary: `处理从${来源名[源] ?? 源}同步来的冲突：${r.定了} 笔${选}${r.过时 ? `，${r.过时} 笔已过时` : ""}${r.没定.length - r.过时 > 0 ? `，${r.没定.length - r.过时} 笔没定` : ""}`,
      detail: { batchId: r.批次Id, source: 源, 选, 定了: r.定了, 过时: r.过时, 没定: r.没定.slice(0, 50) },
    });
    for (const p of ["/customers", "/leads", "/projects", "/dashboard"]) revalidatePath(p);
  }
  return r;
}

/* ───────────────────────── 给页面看 ───────────────────────── */

export type 冲突条目 = {
  id: string;
  来源: 来源;
  实体: 实体;
  实体名: string;
  外部ID: string;
  名称: string;
  本地已删: boolean;
  /** 字段 → 原系统 / 我们 / 上次 */
  字段: 冲突字段;
  /** 记冲突时写的一句说明（如老商机已随项目合并并入别的项目）；没有不给 */
  说明?: string;
  状态: string;
  记下时间: Date;
};

/** 冲突列表：默认待定的，新的在前 */
export async function 列冲突(opts: { 状态?: string; 来源?: 来源; 跳过?: number; 取?: number } = {}): Promise<{ 总数: number; 条目: 冲突条目[] }> {
  const where = { status: opts.状态 ?? "待定", ...(opts.来源 ? { source: opts.来源 } : {}) };
  const [总数, 们] = await Promise.all([
    prisma.entConflict.count({ where }),
    prisma.entConflict.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: opts.跳过 ?? 0, take: Math.min(opts.取 ?? 50, 一次最多) }),
  ]);
  return {
    总数,
    条目: await 冲突打码(们, 们.map((c) => ({
      id: c.id,
      来源: c.source as 来源,
      实体: c.entity as 实体,
      实体名: 实体名[c.entity as 实体] ?? c.entity,
      外部ID: c.externalId,
      名称: 名称(解<待写 | null>(c.incoming, null)),
      本地已删: c.localDeleted,
      ...拆说明(c.fields),
      状态: c.status,
      记下时间: c.createdAt,
    }))),
  };
}
