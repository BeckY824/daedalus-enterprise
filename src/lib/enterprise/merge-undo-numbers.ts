/**
 * 撤回合并客户 / 撤回合成联系人：号码按「原来的样子」还原（T-1469）。
 * 合并、合成时给每位牵涉到的联系人拍一份（三格原值 + 名下每个号），撤回时按号码本身算、整组重建，不靠行 id
 * （联系人表单每次保存都把号码行删了重建，id 会变）。撤回合并、撤回合成都只走这里的 写回号码。
 * 明细里存的号码只在撤回时读，页面和合并台账都不读这几项。
 */
import { 分段写, 分段查 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";
import { 是默认号, 默认号种类 } from "./default-number";
import { 同号, 号记给谁, 已经有, 档案号格, 格成行, 算行, type 号留 } from "./merge-keep-numbers";
import { 单已合并, 单已撤回, 客户单, 联系人单 } from "@/lib/biz-core/merge-kinds";

type Tx = Prisma.TransactionClient;
const 三格名 = ["phone", "email", "wechat"] as const;
type 三格 = Record<(typeof 三格名)[number], string | null>;
type 认号 = { kind: string; value: string };
/** 建立时间空 = 从老三格算出来的，库里没有行 */
type 号 = 认号 & { numberKey: string; formatStatus: string; region: string | null; createdAt: string | null };
type 现号 = 号 & { id?: string };
/** 主号 = 电话格指着的那行（座机进不了电话格，光看格会认错） */
export type 原样 = { id: string; 三格: 三格; 行: (号 & { 主号?: true })[] };
/** 合成单明细里记的；挪来 = 去重之后真挪到「留」名下的 */
export type 合成原样 = { 留: 原样; 并: 原样; 挪来: 认号[] };
/** 合并单明细里记的；无主 = 没挂在这几位名下的号码行（照行 id 改回客户） */
export type 合并原样 = { 人: 原样[]; 无主: string[] };
export type 号没回 = { 类: "号码"; id: string; 原因: string };

const 座机 = "landline";
const 电话 = (k: string) => k === 默认号种类 || k === 座机;
const 同 = (a: 认号, b: 认号) => (a.kind === b.kind || (电话(a.kind) && 电话(b.kind))) && (同号(a.kind, a.value, b.value) || 同号(b.kind, b.value, a.value));
const 有 = (们: readonly 认号[], x: 认号) => 们.some((y) => 同(y, x));
const 减 = <T extends 认号>(们: readonly T[], 去: readonly 认号[]) => 们.filter((x) => !有(去, x));
const 种叫法: Record<string, string> = { phone: "手机号", landline: "座机", whatsapp: "WhatsApp", email: "邮箱", wechat: "微信" };
const 改过 = (人: { id: string; name: string | null }, x: 认号): 号没回 => ({ 类: "号码", id: 人.id, 原因: `「${人.name ?? ""}」的${种叫法[x.kind] ?? "号码"}之后改过或删掉了，保留现在的样子，请看一眼` });
/** 合成后的那位已移出或删除，号跟着走了 */
const 没还 = (人: { id: string; name: string | null }, x: 认号): 号没回 => ({ 类: "号码", id: 人.id, 原因: `「${人.name ?? ""}」的${种叫法[x.kind] ?? "号码"}没有还回来：合成后的那位已移出或删除。请到「未归属」联系人里找，找不到就重新填上` });

const 格的号 = (格们: 三格): 号[] => 三格名.flatMap((k) => (格们[k]?.trim() ? [{ ...格成行(k, 格们[k]!), createdAt: null }] : []));
/** 有号码行认行，没有行认老三格 */
const 号们 = <T extends 号>(x: { 三格: 三格; 行: T[] }): (T | 号)[] => (x.行.length ? x.行 : 格的号(x.三格));

async function 读一位(tx: Tx, id: string) {
  const c = await tx.contact.findUnique({
    where: { id },
    select: { id: true, name: true, customerId: true, deletedAt: true, phone: true, email: true, wechat: true, contactMethods: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  });
  if (!c) return null;
  const 行: 现号[] = c.contactMethods.map((m) => ({ id: m.id, kind: m.kind, value: m.value, numberKey: m.numberKey, formatStatus: m.formatStatus, region: m.region, createdAt: m.createdAt.toISOString() }));
  return { id: c.id, name: c.name, customerId: c.customerId, 已删: !!c.deletedAt, 三格: { phone: c.phone, email: c.email, wechat: c.wechat } as 三格, 行 };
}
type 一位 = NonNullable<Awaited<ReturnType<typeof 读一位>>>;

/** 合并 / 合成动手之前拍（补行、挪号、清格之前） */
export async function 拍原样(tx: Tx, ids: readonly string[]): Promise<原样[]> {
  const 出: 原样[] = [];
  for (const id of new Set(ids)) {
    const x = await 读一位(tx, id);
    if (!x) continue;
    // 电话格空着、名下只有座机时，第一个座机就是主号
    const 主 = (x.行.find((r) => 是默认号(x.三格.phone, r)) ?? (x.三格.phone?.trim() ? undefined : x.行.find((r) => 电话(r.kind))))?.id;
    出.push({ id, 三格: x.三格, 行: x.行.map((r) => ({ kind: r.kind, value: r.value, numberKey: r.numberKey, formatStatus: r.formatStatus, region: r.region, createdAt: r.createdAt, ...(r.id === 主 ? { 主号: true as const } : {}) })) });
  }
  return 出;
}

/**
 * 别的合并单 / 合成单给这位带来过哪些号。撤走 = 本单之后撤回的那些带来的：本单的原样里可能有，不能补回、也不算人删的；
 * 还在 = 还没撤的那些也带着的：本单撤回先不从他名下去掉，等那一单撤回再去（不算并进 = 他要离开的那家，并进那家的单不算）
 */
async function 别的单带来的(tx: Tx, 人id: string, 本单: { id: string; at: Date }, 不算并进?: string): Promise<{ 撤走: 认号[]; 还在: 认号[] }> {
  const 单们 = await tx.entCustomerMerge.findMany({
    where: { id: { not: 本单.id }, OR: [{ kind: 联系人单, intoId: 人id }, { kind: 客户单, detail: { contains: 人id } }] },
    select: { kind: true, intoId: true, status: true, undoneAt: true, detail: true },
  });
  const 撤走: 认号[] = [];
  const 还在: 认号[] = [];
  for (const m of 单们) {
    const 明 = JSON.parse(m.detail) as { 号原样?: 合成原样 | 合并原样; 号留?: 号留[] };
    if (!明.号原样) continue; // 老单没记
    const [带, 原] = "留" in 明.号原样
      ? [号们(明.号原样.并), 号们(明.号原样.留)]
      : [(明.号留 ?? []).filter((x) => x.contactId === 人id && x.kind), 明.号原样.人.filter((x) => x.id === 人id).flatMap((x) => 号们(x))];
    if (m.status === 单已合并) { if (m.kind !== 客户单 || m.intoId !== 不算并进) 还在.push(...带); }
    else if (m.status === 单已撤回 && m.undoneAt && m.undoneAt >= 本单.at) 撤走.push(...减(带 as 认号[], 原));
  }
  return { 撤走, 还在 };
}

const 减原样 = (x: 原样, 去: readonly 认号[]): 原样 => {
  const 行 = 减(x.行, 去);
  // 行全减没了也别退回去认三格：三格里同一个号一起清掉
  const 三 = { ...x.三格 };
  for (const y of 格的号(三)) if (有(去, y)) for (const k of 三格名) if (三[k] && 同({ ...格成行(k, 三[k]!) }, y)) 三[k] = null;
  return { ...x, 三格: 三, 行 };
};

/** 他现在手上的号：原来只写在电话格里、后来加了号码行的那个还在格里，也算他的（不然撤回会把它当删了、让新号顶掉） */
function 现有(人: 一位, 原: 原样): (现号 | 号)[] {
  const 原号 = 号们(原);
  return 人.行.length ? [...人.行, ...格的号(人.三格).filter((x) => !有(人.行, x) && 有(原号, x))] : 格的号(人.三格);
}

type 要写 = { 人: 一位; 原: 原样; /** 撤回后他该有的号 */ 号: (现号 | 号)[] };

/** 唯一写库的地方：几位一起算完、整组重建。号码对得上的行沿用现在的 id，建立时间用原来的 */
async function 写回号码(tx: Tx, 们: 要写[], 旧id: readonly (认号 & { id: string })[] = []): Promise<void> {
  const 可用: (认号 & { id: string })[] = 们.flatMap((x) => x.人.行.map((r) => ({ kind: r.kind, value: r.value, id: r.id! })));
  const 时刻 = new Map(可用.map((r) => [r.id, 们.flatMap((x) => x.人.行).find((y) => y.id === r.id)!.createdAt]));
  for (const r of 旧id) if (!可用.some((x) => x.id === r.id) && !(await tx.contactMethod.findUnique({ where: { id: r.id }, select: { id: true } }))) 可用.push(r);
  const 用过 = new Set<string>();
  const 取id = (x: 认号 & { id?: string }) => {
    const r = 可用.find((y) => !用过.has(y.id) && y.id === x.id) ?? 可用.find((y) => !用过.has(y.id) && 同(y, x));
    if (r) 用过.add(r.id);
    return r?.id;
  };
  const 写: { 人: 一位; 三格: 三格; 行: (号 & { id?: string })[] }[] = [];
  for (const { 人, 原, 号 } of 们) {
    const 原号 = 号们(原);
    const 一样 = 原号.every((x) => 有(号, x)) && 号.every((x) => 有(原号, x));
    if (一样) { 写.push({ 人, 三格: 原.三格, 行: 原.行.map((x) => ({ ...x, id: 取id(x) })) }); continue; }
    const 留着 = 原号.filter((x) => 有(号, x));
    const 行 = [...留着, ...减(号, 原号)].map((x) => {
      const id = 取id(x);
      return { ...x, id, createdAt: x.createdAt ?? (id ? 时刻.get(id) ?? null : null) };
    });
    写.push({ 人, 三格: 算三格(人, 原, 原号, 行), 行 });
  }
  // 原来就是这样的不动
  const 要动 = 写.filter(({ 人, 三格, 行 }) => 行.length !== 人.行.length || 三格名.some((k) => 三格[k] !== 人.三格[k])
    || 行.some((x) => { const y = 人.行.find((r) => r.id === x.id); return !y || y.kind !== x.kind || y.value !== x.value; }));
  await 分段写(要动.map((x) => x.人.id), (段) => tx.contactMethod.deleteMany({ where: { contactId: { in: 段 } } }));
  for (const { 人, 三格, 行 } of 写) {
    if (!要动.some((x) => x.人.id === 人.id)) { await tx.contactMethod.updateMany({ where: { contactId: 人.id }, data: { customerId: 人.customerId } }); continue; }
    // 没有建立时间的（老三格来的）排在最前：保存时同类第一个进三格
    const 有时间 = 行.flatMap((x) => (x.createdAt ? [new Date(x.createdAt).getTime()] : []));
    const 最早 = 有时间.length ? new Date(Math.min(...有时间) - 1) : undefined;
    for (const x of 行) {
      await tx.contactMethod.create({ data: { ...(x.id ? { id: x.id } : {}), kind: x.kind, value: x.value, numberKey: x.numberKey, formatStatus: x.formatStatus, region: x.region, createdAt: x.createdAt ? new Date(x.createdAt) : 最早, contactId: 人.id, customerId: 人.customerId } });
    }
    await tx.contact.update({ where: { id: 人.id }, data: 三格 });
  }
}

/** 和原来不完全一样时的三格：先用原来那个，不在了用现在的，再不在取同类第一个；座机不进电话格 */
function 算三格(人: 一位, 原: 原样, 原号: readonly 认号[], 行: readonly 号[]): 三格 {
  const 出 = {} as 三格;
  for (const k of 三格名) {
    const 类 = 行.filter((x) => x.kind === k);
    const 在 = (v: string | null) => !!v?.trim() && 类.some((x) => (k === "phone" ? 是默认号(v, x) || x.value === v : 同号(k, v, x.value)));
    const 原值 = 原.三格[k];
    // 原来的主号是座机、现在还在：电话格照原来空着，不让后加的手机顶成主号
    if (k === "phone" && !原值?.trim() && 原.行.some((x) => x.主号 && x.kind === 座机 && 有(行, x))) { 出[k] = 原值; continue; }
    const 现值 = 人.三格[k];
    // 原来格里有、号码行里本来就没有的号：现在没被换成别的就照旧
    const 只在格里 = !!原值?.trim() && !有(原号, 格成行(k, 原值));
    出[k] = 在(原值) || (只在格里 && !在(现值)) ? 原值 : 在(现值) ? 现值 : ((类.find((x) => x.formatStatus === "ok") ?? 类[0])?.value ?? null);
  }
  return 出;
}

/** 已彻底删除的人：他名下的号还挂在客户上，把带来的那几个删掉 */
async function 删没主的(tx: Tx, customerId: string, 带来: readonly 认号[]): Promise<void> {
  if (!带来.length) return;
  const 行 = await 分段查([...new Set(带来.map((x) => x.kind))], (段) => tx.contactMethod.findMany({ where: { customerId, contactId: null, kind: { in: 段 } }, select: { id: true, kind: true, value: true } }));
  await 分段写(行.filter((x) => 有(带来, x)).map((x) => x.id), (段) => tx.contactMethod.deleteMany({ where: { id: { in: 段 } } }));
}

/**
 * 撤回合成：「并」原来的号给回他，「留」去掉并来的。两位原来同一个号的两边都有；合成后人新加的留在「留」名下；改了、删了的不补，写明是哪位。
 * 「留」已转到别的客户、又合成到别人身上的不动他，「并」照原样给回。
 * 只看号还在不在手上：在就还给「并」，不管别家有没有同一个号；不在的不补。放不回 = 不在手上、又归了别的客户的那几格（只影响怎么说明）
 */
export async function 还原合成号码(tx: Tx, 单: { id: string; at: Date; intoId: string; fromId: string }, 记: 合成原样, 旧行: readonly (认号 & { id: string })[], 占着: (格: keyof 三格, 号: string) => Promise<boolean>): Promise<{ 没回: 号没回[]; 放不回: (keyof 三格)[] }> {
  const 没回: 号没回[] = [];
  const 放不回: (keyof 三格)[] = [];
  const [留, 并] = [await 读一位(tx, 单.intoId), await 读一位(tx, 单.fromId)];
  if (!并) return { 没回, 放不回 };
  const 又合成 = !!留?.已删 && (await tx.entCustomerMerge.count({ where: { kind: 联系人单, fromId: 单.intoId, status: 单已合并 } })) > 0;
  const 能动 = !!留 && 留.customerId === 并.customerId && !又合成;
  const 并原 = 减原样(记.并, (await 别的单带来的(tx, 并.id, 单)).撤走);
  const 留原号 = 号们(记.留);
  const 并全 = 号们(记.并);
  const 池: (现号 | 号)[] = 能动 ? 现有(留, 记.留) : [];
  // 「留」已彻底删除：他名下的号还挂在客户上
  const 手上: readonly 认号[] = 留 ? 池 : await tx.contactMethod.findMany({ where: { customerId: 并.customerId, contactId: null }, select: { kind: true, value: true } });
  // 没挪过去、「留」原来也没有的（认不出号、合成时当重号删了的）：人碰不到它，照样给回
  const 在手上 = (x: 认号) => (!!留 && !能动) || 有(手上, x) || (!有(记.挪来, x) && !有(留原号, x));
  const 占了: 认号[] = [];
  for (const k of 三格名) {
    const v = 并原.三格[k];
    if (!v?.trim() || 在手上(格成行(k, v)) || !(await 占着(k, v))) continue;
    并原.三格[k] = null;
    放不回.push(k);
    占了.push(格成行(k, v));
  }
  const 给 = 号们(并原).filter((x) => {
    const 回 = 在手上(x);
    if (!回 && !有(占了, x)) 没回.push(留 ? 改过(并, x) : 没还(并, x));
    return 回;
  });
  const 写: 要写[] = [];
  if (留 && 能动) {
    const 别 = await 别的单带来的(tx, 留.id, 单);
    const 留原 = 减原样(记.留, 别.撤走);
    const 该有 = 号们(留原);
    for (const x of 该有) if (!有(池, x)) 没回.push(改过(留, x));
    写.push({ 人: 留, 原: 留原, 号: 池.filter((x) => 有(该有, x) || !有(并全, x) || 有(别.还在, x)) });
  } else if (留 && 并全.length) {
    没回.push({ 类: "号码", id: 留.id, 原因: `「${留.name ?? ""}」${又合成 ? "又合成到了别的联系人" : "已经转到别的客户"}，他名下的号码没动` });
  } else if (!留) await 删没主的(tx, 并.customerId, 并全);
  写.push({ 人: 并, 原: 并原, 号: [...给, ...减(并.行, 给)] });
  await 写回号码(tx, 写, 旧行);
  return { 没回, 放不回 };
}

type 档格 = Partial<Record<(typeof 档案号格)[number], string | null>>;
const 读档格 = async (tx: Tx, ids: string[]) => new Map<string, 档格>((await 分段查(ids, (段) => tx.customerExtra.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, whatsapp: true, wechat: true, email: true, alibabaId: true } }))).map(({ customerId, ...格 }) => [customerId, 格]));
const 档的号 = (格们: 档格 | undefined) => 档案号格.flatMap((格) => { const 原值 = 格们?.[格]; return 原值?.trim() ? [{ 格, 原值, 行: 算行(格, 原值) }] : []; });

/** 没记 = 被并那家档案上还留着的号：并的时候和留下那家档案上的一字不差，没另记 */
type 别单 = { id: string; at: Date; 明: { 号原样: 合并原样; 号留?: 号留[] }; 没记: 号留[] };
/** 并进留下那家、还没撤的别的合并单 */
async function 读别单(tx: Tx, 单: { id: string }, A: string): Promise<别单[]> {
  const 们 = await tx.entCustomerMerge.findMany({ where: { id: { not: 单.id }, kind: 客户单, intoId: A, status: 单已合并 }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { id: true, at: true, fromId: true, detail: true } });
  const 档们 = await 读档格(tx, 们.map((m) => m.fromId));
  return 们.flatMap((m) => {
    const 明 = JSON.parse(m.detail) as 别单["明"];
    if (!明.号原样) return []; // 老单没记
    const 没记 = 档的号(档们.get(m.fromId)).filter((x) => !明.号留?.some((y) => y.格 === x.格)).map((x) => ({ 格: x.格, 原值: x.原值, kind: x.行.kind, value: x.行.value, contactId: "" }));
    return [{ id: m.id, at: m.at, 明, 没记 }];
  });
}

/**
 * 别的合并单带来的号，这一单撤完留下那家没有了（两家同一个号；或那一家没有联系人、号当时记在这一单的人名下）：
 * 改记到那一单选的那位名下，他不在留下那家就记给留下那家还在的联系人；一位都没有的先挂在客户上。
 * 留下那家档案上还有这个号的不用记。那一单跟着记成「新建了行」，撤它时再去掉。返回挂在客户上的有几个
 */
async function 接给别的单(tx: Tx, 别们: readonly 别单[], A: string, 走号: readonly 认号[], 档上还有: readonly 认号[]): Promise<number> {
  let 没人 = 0;
  for (const m of 别们) {
    let 改了 = false;
    for (const 它 of [...(m.明.号留 ?? []), ...m.没记]) {
      if (!有(走号, 它)) continue;
      const 原人 = 它.contactId ? await 读一位(tx, 它.contactId) : null;
      const 在 = 原人 && !原人.已删 && 原人.customerId === A ? 原人 : null;
      // 他还在、名下的号是人删的：不补
      if (在 && (它.新 || 有(号们(在), 它))) continue;
      const 行 = 算行(它.格, 它.原值);
      if (有(档上还有, 行) || (await 已经有(tx, [A], 行))) {
        if (它.新) { delete 它.新; 改了 = true; }
        continue;
      }
      const 选 = 在 ? null : await 号记给谁(tx, A, A);
      const 人 = 在 ?? (选 && (await 读一位(tx, 选.id)));
      if (人) {
        if (!m.明.号原样.人.some((x) => x.id === 人.id)) m.明.号原样.人.push(...(await 拍原样(tx, [人.id])));
        await 写回号码(tx, [{ 人, 原: { id: 人.id, 三格: 人.三格, 行: 人.行 }, 号: [...号们(人), { ...行, createdAt: m.at.toISOString() }] }]);
      } else {
        await tx.contactMethod.create({ data: { ...行, customerId: A, contactId: null, createdAt: m.at } });
        没人++;
      }
      它.contactId = 人?.id ?? "";
      它.新 = true;
      if (m.没记.includes(它)) m.明.号留 = [...(m.明.号留 ?? []), 它];
      改了 = true;
    }
    if (改了) {
      const 单 = await tx.entCustomerMerge.findUniqueOrThrow({ where: { id: m.id }, select: { detail: true } });
      await tx.entCustomerMerge.update({ where: { id: m.id }, data: { detail: JSON.stringify({ ...JSON.parse(单.detail), ...m.明 }) } });
    }
  }
  return 没人;
}

/** 撤回合并客户：联系人都挪回去之后调。另记的号去掉，牵涉到的每位回原样；行的客户跟着人走。补档 = 留下那家空着、由这一单补上的档案号，撤完要清掉 */
export async function 还原合并号码(tx: Tx, 单: { id: string; at: Date }, A: string, B: string, 记: 合并原样, 另记: readonly 号留[], 补档: Record<string, string> = {}): Promise<号没回[]> {
  const 没回: 号没回[] = [];
  const 别们 = await 读别单(tx, 单, A);
  // 挂在客户上的（留下那家当时一位联系人都没有）
  const 走号: 认号[] = 另记.filter((x) => x.新 && !x.contactId);
  await 删没主的(tx, A, 走号);
  for (const 原 of 记.人) {
    const 他的 = 另记.filter((x) => x.contactId === 原.id && x.kind);
    const 新的 = 他的.filter((x) => x.新);
    const 人 = await 读一位(tx, 原.id);
    if (!人) { await 删没主的(tx, A, 新的); continue; }
    const 现 = 现有(人, 原);
    if (人.customerId !== A && 人.customerId !== B) {
      for (const x of 新的) 没回.push(有(现, x) ? { 类: "号码", id: 人.id, 原因: "联系人已经转到别的客户，号码留在他那里" } : 改过(人, x));
      continue;
    }
    if (人.已删 && (await tx.entCustomerMerge.count({ where: { kind: 联系人单, fromId: 人.id, status: 单已合并 } }))) {
      // 合并之前就合成掉的，原样本来就没有号，不用说
      if (号们(原).length || 新的.length) 没回.push({ 类: "号码", id: 人.id, 原因: `「${人.name ?? ""}」合成到了别的联系人，号码留在那位名下` });
      continue;
    }
    // 回被并那家去的：别家并进留下那家时记在他名下的号不跟着走
    const 走了 = 人.customerId === B;
    const 别 = await 别的单带来的(tx, 人.id, 单, 走了 ? A : undefined);
    const 不带走 = 走了 ? 别们.flatMap((m) => (m.明.号留 ?? []).filter((x) => x.contactId === 人.id && x.新)) : [];
    const 减后 = 减原样(原, 别.撤走);
    const 该有 = 号们(减后);
    for (const x of [...减(该有, 新的), ...新的]) if (!有(现, x)) 没回.push(改过(人, x));
    const 去 = 减([...新的, ...不带走, ...他的.filter((x) => 有(别.撤走, x))], [...该有, ...别.还在]);
    await 写回号码(tx, [{ 人, 原: 减后, 号: 减(现, 去) }]);
    走号.push(...(走了 ? 现 : 减(现, 减(现, 去))));
  }
  const 档上 = 档的号((await 读档格(tx, [A])).get(A));
  const 要清 = (x: { 格: string; 原值: string }) => 补档[x.格] === x.原值; // 改过的不清（同 customer-merge 清档）
  走号.push(...档上.filter(要清).map((x) => x.行));
  const 没人 = await 接给别的单(tx, 别们, A, 走号, 档上.filter((x) => !要清(x)).map((x) => x.行));
  if (没人) 没回.push({ 类: "号码", id: A, 原因: `留下那家现在没有联系人，别家并进来的 ${没人} 个号码先挂在客户上，请补一位联系人` });
  return 没回;
}
