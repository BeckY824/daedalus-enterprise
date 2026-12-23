"use server";
import { parseSignDate } from "@/lib/schedule-date";
import { 外贸导入字段 } from "@/lib/import/fields";
import { 写外贸档案 } from "@/lib/customer-extra-db";
import { 按阿里找, 按微信找, 按邮箱找, 同阿里条件, 同微信条件, 同邮箱条件, 邮箱认人表 } from "@/lib/email-dedupe";

/**
 * 导入与撤销。
 *
 * 解析、映射、逐格校验全在 `lib/import/`（纯函数，不碰库），这里只做三件
 * 离不开数据库的事：**按手机号认人**、**把渠道名对成库里的渠道**、**落库并留痕**。
 *
 * 三条定死的规矩，都不是实现细节：
 *
 *   1. **认人只认手机号。** schema 里 `Customer.phone` 的注释就是「查重主键」，
 *      建档那条路本来就拒绝重复手机号。按姓名认人不做——重名就是把客户挂到别人名下，
 *      和归属规则里「绝不猜」是同一条。外贸例外：没有电话 / WhatsApp 的行按邮箱认（2026-10-07，lib/email-dedupe.ts），邮箱也没有的按微信号认（2026-10-19），微信也没有的按阿里国际站 ID 认（2026-10-21）。
 *   2. **重复的不覆盖，只补空。** 库里那格有值就一个字都不动。
 *      理由和「个人资料里改的名字不许被同步覆盖」是同一条：
 *      凡是人录过的东西，都不该被一份表刷掉。
 *      企业版（M-导入-29，11-10）连补空也不做：电话 / WhatsApp / 座机（含联系人和联系方式子表）或客户名称撞上已有客户，
 *      整条跳过、报告写明撞的号或名，查重用 #207 迁移导入那一套（lib/enterprise-import/clean.ts 的 撞已有客户）。
 *      电话那格也守「不到 10 位不比」；跳过就是不导、不改已有客户（不补空、不记同号备注）；
 *      同一份表里先逐行查已有客户，剩下同号的行按 #207 的取法并一条（lib/import/plan.ts 并重复行）。
 *   3. **一份表不改已有客户的归属。** 来源渠道只在**新建**那条路上生效。
 *      归属固化那条规则说「谁的数据没动，谁的归属就不变」，
 *      而补一格备注不该让一个人静默换主。
 */
import { revalidatePath } from "next/cache";
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部, 限定的我, 看得到 } from "@/lib/team-scope";
import { requireUser } from "@/lib/auth";
import { 导入挡话 } from "@/lib/enterprise/import-perm";
import { 只看某人话 } from "@/lib/enterprise/permissions";
import type { 批次 } from "./import-batch";
import { 企业版 } from "@/lib/enterprise/switch";
import { 在售渠道条件, 能落的主渠道入口, 落到渠道 } from "@/lib/enterprise/channel-main";
import { 是历史渠道 } from "@/lib/enterprise/channel-main-core";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { getBusiness } from "@/lib/business";
import { resolveAttribution } from "@/lib/attribution";
import { recordAudit } from "@/lib/audit";
import { 唯一负责人 } from "@/lib/owners"; import { 导入新建被拦话 } from "@/lib/enterprise/receive-create"; import { 预览新建被拦 } from "@/lib/enterprise/receive-create-ui";
import { 字段表, type 字段名 } from "@/lib/import/fields";
import { 摊开, 并重复行, 添行, type 排布 } from "@/lib/import/plan";
import { 认人表, 分机留存起, 同号条件, 这一批同号的 } from "@/lib/phone-dedupe";
import { 查完再写 } from "@/lib/check-then-write";
import { 收块, 取暂存, type 一块 } from "@/lib/import/staging";
import { 名键, 公司名键, 归档号键, 撞已有客户 } from "@/lib/enterprise-import/clean";
import { 读导入查重索引, 读回收站号键, type 导入查重索引 } from "@/lib/enterprise-import/dedup";
import { 带客户编号 } from "@/lib/customer-no";
import { 客户显名 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { hasVisibleText } from "@/lib/form-validation";
import { 全公司查号, 回收站里查号, 记号码 } from "@/lib/enterprise/contact-dedupe";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 去联系人名渠道词, 原名备注 } from "@/lib/enterprise-import/contact-name";
import { 有已确认回款的客户, 有已确认回款话 } from "@/lib/enterprise/confirmed-payment-guard";
import { 客户名拆人名 } from "@/lib/enterprise/contact-name-from-customer";
import { 记主客户挂靠 } from "@/lib/enterprise/contact-main-link";

/** 一次导入最多落多少条。和 parse.ts 的行数上限一致，服务端再收一道 */
const 落库上限 = 10000;

export type 预览 = {
  新建: number;
  补空: number;
  跳过: number;
  /**
   * 库里已有、能认出是谁的几位，和库里同号多条、认不清的几位。补空 / 跳过 由它们按「重复行」的处置算出来——
   * 界面在第 4 步改处置时据此当场重算（import-steps 的 按处置），不用退回去再预览一次（2026-10-02 排查）
   */
  已在库里: number;
  /** 有修改权限且确实能填空/追加备注的已有客户；与当前处置无关。 */
  可补空?: number;
  说不清: number;
  进不了: number;
  /** 表里手机号重复、被合成一条的行数 */
  合掉几行: number;
  /** 有问题的格子，按「列 + 原值」归并——同一个写法改一次，整列一起生效 */
  待复核: { 列: number; 列名: string; 字段: 字段名; 原值: string; 说法: string; 严重: string; 几行: number }[];
  /** 进不了的那些行：行号 + 原因，最多列 20 条 */
  挡下: { 行号: number; 原因: string }[];
  /**
   * 企业版：在用的认不到、号码（没电话的按邮箱 / 微信 / 阿里 ID）撞上回收站里的那几行（P-删-08 续，11-05）。
   * 不新建、不补空，算在 跳过 里；行号最多列 20 条。要用回那位到「新增客户」/ 首页查重里捞回
   */
  回收站里: number;
  回收站行号: number[];
  /** 对不上任何字段的列名。按方案里的处置或并进备注、或丢掉 */
  没对上的列名: string[];
  /**
   * 企业版（M-导入-29，同归档导入 #207）：撞上已有客户的一律跳过、不补空，界面不出「补空」那道题。
   * 撞已有 = 撞的那几行和撞的号 / 名（最多 20 条）；撞号名 = 认人认不到、但 WhatsApp / 座机 / 联系人 / 子表的号或客户名称撞上的几行（已算在 跳过 里）
   */
  只跳过?: true;
  撞已有?: 撞已有[];
  撞号名?: number;
  新建被拦?: { 行: number; 话: string }; // T-0222 余项：导入人接收关着时，要新建的行数和话（都落在自己名下，不会建）；补空 / 跳过照走
  /**
   * 企业版（M-导入-29，同 #207 归档导入的「疑似重名」）：同一份表里要新建的行，名字很像（公司名键：再去括号、标点、「有限公司」这类尾巴）、
   * 号不同——只提醒，照写两条。像行号 = 前面那一行；最多列 20 条
   */
  疑似重名?: { 行号: number; 像行号: number; 原因: string }[];
};

/** 一行撞上已有客户：行号 + 撞的号或名 */
export type 撞已有 = { 行号: number; 原因: string };
const 撞已有上限 = 20;

/** 认人认到的那位（电话那格 / 外贸按邮箱、微信、阿里 ID）：报告里写撞的是哪个 */
function 认到的说法(r: { 值: { phone?: string; email?: string; wechat?: string; alibabaId?: string } }, n: number): string {
  const 号 = r.值.phone ? `号码 ${r.值.phone}` : r.值.email ? `邮箱 ${r.值.email}` : r.值.wechat ? `微信 ${r.值.wechat}` : `阿里 ID ${r.值.alibabaId ?? ""}`;
  return n > 1 ? `${号} 我们这边有 ${n} 位客户都是这个` : `${号} 和我们这边已有的客户撞了`;
}

/** 认人认不到的这一行：电话 / WhatsApp / 座机或客户名称撞不撞已有客户（#207 的 撞已有客户，同一套号键、名键） */
/**
 * 按这一行的电话（没有电话按邮箱 / 微信 / 阿里 ID）认库里是谁。
 * 只认长号 = 企业版（M-导入-29）：电话不到 10 位（+86 / 0086、空格横杠不算）不比，当作认不到——和 #207 的 归档号键 一个门槛
 */
function 认这行<T>(
  r: { 值: { phone?: string; email?: string; wechat?: string; alibabaId?: string } },
  t: Record<"表" | "邮表" | "微表" | "阿表", { 认(v: string): { n: number; 旧?: T; 说法?: string } }>,
  只认长号: boolean,
): { n: number; 旧?: T; 说法?: string } {
  const { phone, email, wechat, alibabaId } = r.值;
  if (phone) return 只认长号 && !归档号键(phone) ? { n: 0 } : t.表.认(phone);
  return email ? t.邮表.认(email) : wechat ? t.微表.认(wechat) : alibabaId ? t.阿表.认(alibabaId) : { n: 0 }; // 只有 WhatsApp 用户名的在 查用户名 里判
}

function 撞号名(索引: 导入查重索引, r: { 值: { name?: string; phone?: string; whatsapp?: string }; 另号?: string[] }): string | null {
  return 撞已有客户(索引, r.值.name ?? "", [r.值.phone, r.值.whatsapp, ...(r.另号 ?? [])]);
}

export type 导入方案 = Omit<排布, "字段表"> & {
  /** 手机号已经在库里的那些行怎么办 */
  重复行: "跳过" | "补空";
  /**
   * 表先分块送到服务端暂存过（暂存导入表）：这里给暂存号，表头、数据、行号都从暂存里取，参数里的那几项不看。
   * 大表整张当参数送会超过 server action 的 1 MB 上限（2026-10-21，见 lib/import/staging.ts）
   */
  暂存?: string;
};

/** 暂存没了（进程重启、放太久）：抽屉看到 重送 会把表重新送一遍再试，人感觉不到 */
const 暂存过期 = { ok: false as const, error: "这份表要重新交给软件一次", 重送: true as const };

/** ImportRow.kind：撞号记的那条备注，before 里存 followUpId，撤销时删掉 */
const 同号备注行 = "same-number";

/** 把暂存号换回整张表。没给暂存号就原样（测试、小表老调用） */
function 补全(方案: 导入方案, userId: string): 导入方案 | null {
  if (!方案.暂存) return 方案;
  const 表 = 取暂存(userId, 方案.暂存);
  if (!表) return null;
  const { 暂存: _号, 行号: _旧行号, ...余 } = 方案;
  return { ...余, 表头: 表.表头, 数据: 表.数据, ...(表.行号 ? { 行号: 表.行号 } : {}) };
}

/**
 * 分块收表（2026-10-21）。第一块（起 = 0）带表头和总条数；每块控制在几百 KB，抽屉那边按大小切。
 * 只收、不碰库；收齐之后 预览导入 / 分段导入 拿暂存号来取
 */
export async function 暂存导入表(号: string, 块: 一块, 头?: { 表头: string[]; 共: number }): Promise<{ ok: true; 收到: number } | { ok: false; error: string }> {
  const me = await requireUser();
  const 挡导入 = await 导入挡话(me);
  if (挡导入) return { ok: false, error: 挡导入 };
  const r = 收块(me.id, 号, 块, 头);
  return r.ok || r.error !== "暂存过期" ? r : { ok: false, error: 暂存过期.error };
}

/** ImportRow.before 里记「补之前的 updatedAt」用的键。带 @ 的不是字段，撤销时不写回去（2026-10-04 J-052） */
const 写前键 = "@写前";

/** 补空时外贸档案那几格在 before 里的键前缀（撤销认它） */
const 档案前缀 = "extra.";

/** 「只补空字段」能碰的那几格。**故意不含推荐链和状态**，理由见文件头第 3 条。备注另有一条「添在后面」，见 执行导入 */
const 补空字段名单 = ["school", "grade", "major", "expectedSignAt", "remark"] as const;


/** 外贸按邮箱认的那些行（进得来、没有电话）的邮箱 */
function 邮箱那一批(行: { 进不了?: string; 值: { phone?: string; email?: string } }[]): string[] {
  return 行.filter((r) => !r.进不了 && !r.值.phone && r.值.email).map((r) => r.值.email!);
}

/** 外贸按微信认的那些行（电话、邮箱都没有，2026-10-19）的微信号 */
function 微信那一批(行: { 进不了?: string; 值: { phone?: string; email?: string; wechat?: string } }[]): string[] {
  return 行.filter((r) => !r.进不了 && !r.值.phone && !r.值.email && r.值.wechat).map((r) => r.值.wechat!);
}

/** 外贸按阿里国际站 ID 认的那些行（电话、邮箱、微信都没有，2026-10-21）的阿里 ID */
function 阿里那一批(行: { 进不了?: string; 值: { phone?: string; email?: string; wechat?: string; alibabaId?: string } }[]): string[] {
  return 行.filter((r) => !r.进不了 && !r.值.phone && !r.值.email && !r.值.wechat && r.值.alibabaId).map((r) => r.值.alibabaId!);
}

/**
 * 查重 = 企业版查重索引（M-导入-29）：给了就照 #207 归档导入的次序——先一行一行和已有客户比（撞了的记在 撞已有 上、不参与合并），
 * 剩下的同号行再按 #207 的取法并成一条（见 lib/import/plan.ts 并重复行）
 */
async function 排好(方案: 导入方案, 查重: 导入查重索引 | null = null, 本批建的: ReadonlySet<string> = new Set()) {
  const b = await getBusiness();
  // 企业版（11-19）：「联系人 / 姓名」列落主要联系人、只认明确的单位名称进全称（P-抬头-13），和抽屉同一份字段表
  const 表 = 字段表(b, 企业版());
  // 来源渠道当场对库里的名单：对不上的预览里就标出来、原文并进备注，和落库是同一个结果
  const 用到渠道 = 方案.映射.includes("channelName");
  const 库里渠道 = 用到渠道 ? await prisma.channel.findMany({ select: { name: true, main: { select: { category: true } } } }) : [];
  // 企业版里只有主渠道（没有子渠道）的也认：按主渠道名对，落库时在它下面建子渠道名留空的那条渠道（落库准备）
  const 认得的渠道 = 用到渠道 ? new Set([...库里渠道.map((c) => c.name), ...(企业版() ? (await 能落的主渠道入口()).keys() : [])]) : undefined;
  // 历史渠道（P-渠道-06）只承载历史客户：新导入的不落到上面，预览里说清（企业版才有主渠道分类）
  const 历史渠道 = 用到渠道 && 企业版() ? new Set(库里渠道.filter((c) => 是历史渠道(c.main?.category)).map((c) => c.name)) : undefined;
  // 企业版客户名称选填（11-19）：没有名称的行照导、落空串（同新建客户、企业导入）
  const rows = 摊开({ ...方案, 字段表: 表, 认得的渠道, 历史渠道, 名称选填: 企业版() });
  if (查重) {
    for (const r of rows) {
      const 撞 = r.进不了 ? null : 撞号名(查重, r);
      if (撞) r.撞已有 = 撞;
    }
    await 查用户名(rows, 本批建的);
  }
  const 叫法 = new Map(表.map((f) => [f.名, f.label]));
  const { 行, 合掉几行 } = 并重复行(rows, 查重 ? { 叫法: (k) => 叫法.get(k) ?? k, 名键 } : undefined);
  if (查重) {
    // 用户名全公司唯一：号不同、用户名相同的两行没合成一条。只做记号：前一行真建成了，后一行才跳过（预览、落库各自判）
    const 有过 = new Set<string>();
    for (const r of 行) {
      const 名 = r.值.waUsername;
      if (!名 || r.进不了 || r.撞已有) continue;
      if (有过.has(名)) r.名同前 = true;
      else 有过.add(名);
    }
  }
  return { b, 表, 行, 合掉几行 };
}

const 名同前话 = (名: string) => `WhatsApp 用户名 ${名} 和表里前面的一行重复，号码不同`;

/** 每行的 WhatsApp 用户名比在用客户和回收站（T-0950）：和手工新增同一处判（contact-dedupe 全公司查号）。本批建的 = 接着导时前几趟自己建的，不算撞 */
async function 查用户名(rows: ReturnType<typeof 摊开>, 本批建的: ReadonlySet<string>) {
  const 查过 = new Map<string, "撞" | "回收站" | null>();
  for (const r of rows) {
    if (r.进不了 || r.撞已有 || !r.值.waUsername) continue;
    const 号 = 验号码("WhatsApp用户名", r.值.waUsername);
    if (!号.ok) continue;
    let 果 = 查过.get(号.键);
    if (果 === undefined) {
      const 在用 = await 看全部(async () => 全公司查号(prisma, 号.类型, 号.值, 号.键));
      果 = 在用.some((id) => !本批建的.has(id)) ? "撞" : 在用.length ? null : (await 看全部(async () => 回收站里查号(prisma, 号.类型, 号.值, 号.键))).length ? "回收站" : null;
      查过.set(号.键, 果);
    }
    if (果 === "撞") r.撞已有 = `WhatsApp 用户名 ${号.值} 和我们这边已有的客户撞了`;
    else if (果) r.名在回收站 = true;
  }
}

/**
 * 查重 = 企业版查重索引（M-导入-29）：给了 = 只认长号，电话那格也按 #207 的口径，不到 10 位的号不拿来认人、不比回收站；
 * 电话那格比回收站也按它：号在在用客户（联系人）上的不算回收站
 */
async function 导入匹配(行: ReturnType<typeof 摊开>, 查重: 导入查重索引 | null = null) {
  const 只认长号 = !!查重;
  // 带分机的号也认老库里只存了主号的那位（第三轮 B4）；库里老写法「138 0000 1111」按号键认（R-067 / R-069，见 lib/phone-dedupe）
  const 这一批 = 行.filter((r) => !r.进不了 && r.值.phone).map((r) => r.值.phone!);
  const 邮命中 = await 按邮箱找(prisma, 邮箱那一批(行));
  const 微命中 = await 按微信找(prisma, 微信那一批(行));
  const 阿命中 = await 按阿里找(prisma, 阿里那一批(行));
  /*
    团队版业务员（lib/team-scope.ts）：同号的人要看全部才认得出——同事的客户也算「已经有了」，不另建一份；
    但同事的客户不替他补空（业务员改不了别人的客户），算跳过
  */
  const 同号的 = { OR: [await 这一批同号的(prisma, 这一批), { id: { in: [...邮命中, ...微命中, ...阿命中].map((x) => x.id) } }] };
  const 命中 = await 看全部(async () => prisma.customer.findMany({
    where: 同号的,
    select: { id: true, phone: true, school: true, grade: true, major: true, expectedSignAt: true, expectedSignOn: true, remark: true, createdAt: true, updatedAt: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } },
  }));
  // 外贸档案（2026-10-05）在旁表里：补空也是「那一格空着才补」，先取一份现值
  const 档案们 = new Map(
    (await 看全部(async () => prisma.customerExtra.findMany({ where: { customerId: { in: 命中.map((c) => c.id) } } }))).map((x) => [x.customerId, x]),
  );
  const 限定我 = await 限定的我(defaultClient);
  const 表 = 认人表(命中, 这一批, await 分机留存起());
  const 按id = new Map(命中.map((c) => [c.id, c]));
  const 邮表 = 邮箱认人表(邮命中.flatMap((x) => (按id.has(x.id) ? [{ 客户: 按id.get(x.id)!, 键: x.键 }] : [])));
  const 微表 = 邮箱认人表(微命中.flatMap((x) => (按id.has(x.id) ? [{ 客户: 按id.get(x.id)!, 键: x.键 }] : [])), "微信号");
  const 阿表 = 邮箱认人表(阿命中.flatMap((x) => (按id.has(x.id) ? [{ 客户: 按id.get(x.id)!, 键: x.键 }] : [])), "阿里 ID");

  /*
    企业版回收站（P-删-08 续，11-05）：上面那几句裸 SQL 查出来的 id 本来就含删了的，Prisma 扩展把它们滤掉了；
    同一个条件再在回收站里查一次（一片一次，不逐行查），认人规则和在用的一样。在用的认到了照旧按在用的走
  */
  const 删了的 = 企业版()
    ? await 看已删(() => 看全部(async () => prisma.customer.findMany({ where: { AND: [同号的, { deletedAt: { not: null } }] }, select: { id: true, phone: true, createdAt: true } })))
    : [];
  const 回收站 = 删了的.length
    ? (() => {
        const 删按id = new Map(删了的.map((c) => [c.id, c]));
        const 挑 = (命: { id: string; 键: string }[]) => 命.flatMap((x) => (删按id.has(x.id) ? [{ 客户: 删按id.get(x.id)!, 键: x.键 }] : []));
        return { 表: 认人表(删了的, 这一批, null), 邮表: 邮箱认人表(挑(邮命中)), 微表: 邮箱认人表(挑(微命中)), 阿表: 邮箱认人表(挑(阿命中)) };
      })()
    : null;
  /*
    企业版电话那格（E-260 审查单 A-2）：客户没有电话，号都在联系人上，上面按客户电话格查不出删了的客户——
    改比回收站号键（dedup.ts 读回收站号键：删了的客户身上的号连联系人、子表、没挪走的客户电话格，加在用客户名下删了的联系人的号），
    和迁移导入试跑同一份。号还在在用客户（联系人）上的按在用的算，不算回收站
  */
  const 回收站号 = 企业版() ? await 读回收站号键() : null;
  /** 在用的认不到的这一行，号码在不在回收站里 */
  const 在回收站 = (r: { 名在回收站?: true; 值: { phone?: string; email?: string; wechat?: string; alibabaId?: string } }): boolean => {
    if (r.名在回收站) return true;
    const { phone } = r.值;
    if (!phone && !r.值.email && !r.值.wechat && !r.值.alibabaId) return false;
    if (phone && 只认长号 && !归档号键(phone)) return false;
    if (phone && 回收站号) {
      const k = 归档号键(phone);
      return !!k && 回收站号.has(k) && !查重?.归档号?.has(k);
    }
    return !!回收站 && (phone ? 回收站.表.认(phone) : r.值.email ? 回收站.邮表.认(r.值.email) : r.值.wechat ? 回收站.微表.认(r.值.wechat) : 回收站.阿表.认(r.值.alibabaId ?? "")).n > 0;
  };

  return { 表, 邮表, 微表, 阿表, 档案们, 限定我, 命中ids: 命中.map((c) => c.id), 在回收站 };
}

function 算补空(r: ReturnType<typeof 摊开>[number], 旧: { school: string | null; grade: string | null; major: string | null; expectedSignAt: Date | null; expectedSignOn: string | null; remark: string | null }, 档案?: Partial<Record<(typeof 外贸导入字段)[number], string | null>>) {
  const 补: Record<string, unknown> = {};
  const before: Record<string, unknown> = {};
  for (const k of 补空字段名单) {
    const 新值 = r.值[k as 字段名];
    if (!新值) continue;
    // 库里那格有值就一个字都不动——文件头第 2 条
    if ((旧 as Record<string, unknown>)[k] != null && (旧 as Record<string, unknown>)[k] !== "") continue;
    补[k] = k === "expectedSignAt" ? parseSignDate(新值)!.at : 新值;
    before[k] = (旧 as Record<string, unknown>)[k] ?? null;
    if (k === "expectedSignAt") {
      补.expectedSignOn = parseSignDate(新值)!.on;
      before.expectedSignOn = 旧.expectedSignOn;
    }
  }
  /*
    库里备注有值：对上「备注」的那一列照旧不动，但表里我们没有的列（「微信号：…」）只有备注这一个去处——
    添在库里备注后面，原来的字一个不动、已经在里面的那行不重复添。原来这条路上整列丢，预览还说补空 0
    （2026-10-04 L-004 / J-051）。撤销照 before 把备注还原成原样
  */
  // 外贸档案：同一个规矩，库里那格空着才补。before 里记成「extra.国家键」，撤销时照它还原
  const 补档案: Partial<Record<(typeof 外贸导入字段)[number], string>> = {};
  for (const k of 外贸导入字段) {
    const 新值 = r.值[k];
    if (!新值 || 档案?.[k]) continue;
    补档案[k] = 新值;
    before[`${档案前缀}${k}`] = null;
  }
  if (!("remark" in 补) && r.并进备注?.length && 旧.remark) {
    const 添后 = 添行(旧.remark, r.并进备注);
    if (添后 !== 旧.remark) {
      补.remark = 添后;
      before.remark = 旧.remark;
    }
  }

  return { 补, 补档案, before };
}

/** 预览反映当前数据库快照；执行前数据或权限变化时，以执行结果为准。 */
export async function 预览导入(原方案: 导入方案): Promise<{ ok: true; 预览: 预览 } | { ok: false; error: string; 重送?: true }> {
  const me = await requireUser();
  const 挡导入 = await 导入挡话(me);
  if (挡导入) return { ok: false, error: 挡导入 };
  const 方案 = 补全(原方案, me.id);
  if (!方案) return 暂存过期;
  const 查重 = 企业版() ? await 读导入查重索引() : null;
  const { 行, 合掉几行 } = await 排好(方案, 查重);
  if (行.length > 落库上限) return { ok: false, error: `一次最多导 ${落库上限} 行，这份表有 ${行.length} 行` };

  const { 表, 邮表, 微表, 阿表, 档案们, 限定我, 在回收站 } = await 导入匹配(行, 查重);
  const 撞了: 撞已有[] = [];
  const 记撞 = (行号: number, 原因: string) => {
    if (撞了.length < 撞已有上限) 撞了.push({ 行号, 原因 });
  };
  let 撞号名几行 = 0;
  /** 这张表里前面会新建的行带的 WhatsApp 用户名 */
  const 要建的名 = new Set<string>();
  const 像名 = new Map<string, { 行号: number; 名: string }>();
  const 疑似重名: NonNullable<预览["疑似重名"]> = [];
  const 记像名 = (r: (typeof 行)[number]) => {
    const 名 = r.值.name ?? "";
    const k = 名 ? 公司名键(名) : "";
    if (!k) return;
    const 像 = 像名.get(k);
    if (!像) 像名.set(k, { 行号: r.行号, 名 });
    else if (疑似重名.length < 撞已有上限) 疑似重名.push({ 行号: r.行号, 像行号: 像.行号, 原因: `和「${像.名}」名字很像、电话不同，照写两条，请人看一眼` });
  };

  let 新建 = 0;
  let 回收站里 = 0;
  const 回收站行号: number[] = [];
  let 撞上 = 0;
  let 可补空 = 0;
  let 说不清 = 0;
  let 进不了 = 0;
  const 挡下: 预览["挡下"] = [];
  for (const r of 行) {
    if (r.进不了) {
      进不了++;
      if (挡下.length < 20) 挡下.push({ 行号: r.行号, 原因: r.进不了 });
      continue;
    }
    const { n, 旧, 说法 } = 认这行(r, { 表, 邮表, 微表, 阿表 }, !!查重);
    if (n > 1) {
      说不清++;
      if (查重) 记撞(r.行号, r.撞已有 ?? 认到的说法(r, n));
      else if (挡下.length < 20) 挡下.push({ 行号: r.行号, 原因: 说法 ?? `库里有 ${n} 位都是这个号码，不知道该算谁的` });
    } else if (n === 1) {
      撞上++;
      if (查重) 记撞(r.行号, r.撞已有 ?? 认到的说法(r, 1));
      else if (旧 && 看得到(旧, 限定我)) {
        const { 补, 补档案 } = 算补空(r, 旧, 档案们.get(旧.id));
        if (Object.keys(补).length || Object.keys(补档案).length) 可补空++;
      }
    } else if (在回收站(r)) {
      回收站里++;
      if (回收站行号.length < 20) 回收站行号.push(r.行号);
    } else if (r.撞已有) {
      // 企业版：认人认不到，但合并之前就撞上已有客户的号或名（#207 的次序，排好 里标的），整条跳过
      撞号名几行++;
      记撞(r.行号, r.撞已有);
    } else if (r.名同前 && 要建的名.has(r.值.waUsername!)) {
      撞号名几行++;
      记撞(r.行号, 名同前话(r.值.waUsername!));
    } else {
      新建++;
      if (r.值.waUsername) 要建的名.add(r.值.waUsername);
      // 同号的行 排好 里已经并成一条，走到这里的同表像名行号都不同
      if (查重) 记像名(r);
    }
  }

  // 有问题的格子按「列 + 原值」归并：一列里同一个写法出现三十行，人只该改一次
  const 归并 = new Map<string, 预览["待复核"][number]>();
  for (const r of 行) {
    for (const q of r.问题) {
      const k = `${q.列}|${q.原值}`;
      const 有 = 归并.get(k);
      if (有) 有.几行++;
      else
        归并.set(k, {
          列: q.列,
          列名: 方案.表头[q.列] ?? `第 ${q.列 + 1} 列`,
          字段: q.字段,
          原值: q.原值,
          说法: q.说法,
          严重: q.严重,
          几行: 1,
        });
    }
  }

  return {
    ok: true,
    预览: {
      新建,
      已在库里: 撞上,
      可补空,
      说不清,
      补空: 方案.重复行 === "补空" ? 可补空 : 0,
      // 库里同号多条的那些一律算跳过：不知道该算谁的，就谁也不动
      跳过: 撞上 - (方案.重复行 === "补空" ? 可补空 : 0) + 说不清 + 回收站里 + 撞号名几行,
      进不了,
      回收站里,
      回收站行号,
      合掉几行,
      // 拦行的排最前：那几格是真的让人进不来的
      待复核: [...归并.values()].sort((a, c) => (a.严重 === c.严重 ? c.几行 - a.几行 : a.严重 === "拦行" ? -1 : 1)),
      挡下,
      // 没表头、数据里有值的列叫「第 N 列」，和 plan.ts 并进备注时写的出处一致（2026-10-04 J-056）
      没对上的列名: 方案.映射.flatMap((字段, 列) => {
        if (字段) return [];
        const h = (方案.表头[列] ?? "").trim();
        return h ? [h] : 方案.数据.some((r) => (r[列] ?? "").trim()) ? [`第 ${列 + 1} 列`] : [];
      }),
      ...(查重 ? { 只跳过: true as const, 撞已有: 撞了, 撞号名: 撞号名几行, 疑似重名 } : {}),
      ...(await 预览新建被拦(me.id, await 唯一负责人(), 新建)),
    },
  };
}

/** 回收站里 = 号码撞上回收站里那位、没新建的几条（已算在 跳过 里） */
export type 导入结果 = { ok: true; batchId: string; 新建: number; 补空: number; 跳过: number; 进不了: number; 回收站里: number; 撞已有?: 撞已有[]; 没进?: 撞已有[] } | { ok: false; error: string };

type 排好的行 = Awaited<ReturnType<typeof 排好>>["行"];
/** 查重：企业版的查重索引（M-导入-29），不是企业版 null */
type 落库现场 = { batchId: string; 重复行: 导入方案["重复行"]; salesOwnerId: string; 渠道: Map<string, string>; 操作人: string; 查重: 导入查重索引 | null; 新建被拦?: string | null };
type 几条 = { 新建: number; 补空: number; 跳过: number; 进不了: number; 回收站里: number; 撞已有: 撞已有[]; /** 没进来的行和原因（T-0950），完成页逐行列 */ 没进: 撞已有[] };

async function 落库准备(行: 排好的行, me: Awaited<ReturnType<typeof requireUser>>) {
  const salesOwnerId = await 唯一负责人() ?? me.id;
  // 渠道名 → id。对不上的在 排好 里已经留空、并进备注、预览里标过了
  const 渠道名单 = [...new Set(行.map((r) => r.值.channelName).filter(Boolean) as string[])];
  const 渠道 = new Map(
    (await prisma.channel.findMany({ where: { name: { in: 渠道名单 }, ...在售渠道条件 }, select: { id: true, name: true } })).map((c) => [c.name, c.id]),
  );
  // 表里写的是只有主渠道（没有子渠道）的主渠道名：这时才落成渠道（同一个主渠道只建一条）；落不成的照对不上留空
  if (企业版() && 渠道名单.some((n) => !渠道.has(n))) {
    for (const [名, 占位] of await 能落的主渠道入口()) {
      if (!渠道名单.includes(名) || 渠道.has(名)) continue;
      const 落 = await 落到渠道(占位, me);
      if (落.ok && 落.id) 渠道.set(名, 落.id);
    }
  }
  return { salesOwnerId, 渠道, 操作人: me.id, 新建被拦: salesOwnerId === me.id ? await 导入新建被拦话(me.id) : null };
}

/**
 * 把这几行写进库，挂在 现场.batchId 这一批上。认人表按这几行现查：前面几段刚建的也认得出来。
 * 接着导（续上断掉的那一段）时，这一批自己已经写过的那几位跳过、不重复计数
 */
async function 落这些行(现场: 落库现场, 行: 排好的行, 续接 = false): Promise<几条> {
  const { 表, 邮表, 微表, 阿表, 档案们, 限定我, 命中ids, 在回收站 } = await 导入匹配(行, 现场.查重);
  const 本批写过 = new Set(
    续接 ? (await prisma.importRow.findMany({ where: { batchId: 现场.batchId, customerId: { in: 命中ids }, kind: { not: 同号备注行 } }, select: { customerId: true } })).map((x) => x.customerId) : [],
  );
  let 新建 = 0;
  let 补空 = 0;
  let 跳过 = 0;
  let 进不了 = 0;
  let 回收站里 = 0;
  const 撞了: 撞已有[] = [], 没进: 撞已有[] = [];
  const 记撞 = (行号: number, 原因: string) => {
    if (撞了.length < 撞已有上限) 撞了.push({ 行号, 原因 });
  };

  for (const r of 行) {
    if (r.进不了) {
      进不了++;
      没进.push({ 行号: r.行号, 原因: r.进不了 });
      continue;
    }
    // 外贸按邮箱 / 微信 / 阿里 ID 认的行 phone 是空串（lib/import/plan.ts 只放进来有其中一样的）
    const phone = r.值.phone ?? "";
    const email = r.值.email ?? "";
    const wechat = r.值.wechat ?? "";
    const alibabaId = r.值.alibabaId ?? "";
    /*
      库里同一个号码有两条：**谁也不动**。

      这套库刻意没给 phone 加唯一约束（家长和学生共用一个号码是真实场景，
      2026-08-29 决策）。于是「按手机号认人」在这一种情况下认不出人来，
      而随手挑一条去补，就是把一份表里的信息写到了另一个人的档案上。
      和归属那条规则同一个道理：重名不猜，同号也不猜。
    */
    const 短号 = !!(phone && 现场.查重 && !归档号键(phone));
    const 认 = 认这行(r, { 表, 邮表, 微表, 阿表 }, !!现场.查重);
    if (认.n > 1) {
      跳过++;
      if (现场.查重) 记撞(r.行号, r.撞已有 ?? 认到的说法(r, 认.n));
      continue;
    }
    const 旧 = 认.旧;
    // 在用的认不到、号码在回收站里（企业版）：不新建、不碰回收站里那位，不写导入记录（撤销这一批与它无关）
    if (!旧 && 在回收站(r)) {
      跳过++;
      回收站里++;
      没进.push({ 行号: r.行号, 原因: "联系方式在回收站里，没有新建" });
      continue;
    }
    // 企业版（M-导入-29）：合并之前就撞上已有客户的号（10 位以上）或客户名称（排好 里标的，#207 的次序）——整条跳过，不写导入记录
    if (r.撞已有 && 现场.查重) {
      跳过++;
      记撞(r.行号, r.撞已有);
      continue;
    }
    // 企业版短号不拿来认已有客户；但接着导时，这一批自己上一趟写过的那位照样认出来，不重复建
    if (短号 && 续接) {
      const 自己 = 表.认(phone).旧;
      if (自己 && 本批写过.has(自己.id)) continue;
    }
    // 接着导（分段导入断了又续上）：上一趟这一批自己已经写过这位，算过了，不再记一次跳过
    if (旧 && 本批写过.has(旧.id)) continue;

    /*
      企业版：认人认到已有客户，整条跳过——不导、不改已有客户，不补空，也不再给它的项目记「同号只记备注」
      （M-导入-29 取代原来的「同号补空」和同号备注；老批次里的 同号备注行 撤销时照旧退）
    */
    if (旧 && 企业版()) {
      跳过++;
      记撞(r.行号, 认到的说法(r, 1));
      continue;
    }

    if (旧 && !看得到(旧 as { salesOwnerId: string | null }, 限定我)) {
      跳过++;
      continue;
    }
    if (旧) {
      if (现场.重复行 !== "补空") {
        跳过++;
        continue;
      }
      const { 补, 补档案, before } = 算补空(r, 旧, 档案们.get(旧.id));
      if (Object.keys(补).length === 0 && Object.keys(补档案).length === 0) {
        跳过++;
        continue;
      }
      if (Object.keys(补档案).length) await 写外贸档案(prisma, 旧.id, 补档案, false);
      const 写后 = Object.keys(补).length
        ? await prisma.customer.update({ where: { id: 旧.id }, data: 补, select: { updatedAt: true } })
        : { updatedAt: 旧.updatedAt };
      /*
        「写前」= 补之前这位的 updatedAt。撤销这一批时拿它认出「补之前是谁写的最后一笔」——
        是另一批导入（先 A 建、再 B 补），撤完 B 就把 A 那条的指纹挪到新的 updatedAt 上，A 还撤得掉（2026-10-04 J-052）。
        塞在 before 里而不是加一列：不用为一个时刻动迁移；撤销只认 补空字段名单 里的键，不会把它当字段写回去
      */
      await prisma.importRow.create({
        data: { batchId: 现场.batchId, customerId: 旧.id, kind: "update", before: JSON.stringify({ ...before, [写前键]: 旧.updatedAt.toISOString() }), writtenAt: 写后.updatedAt },
      });
      补空++;
      continue;
    }

    if (现场.新建被拦) { 进不了++; 没进.push({ 行号: r.行号, 原因: 现场.新建被拦 }); continue; } /* T-0222 余项：关了接收的导入人，新建行（都在自己名下）挡进「进不了」；补空 / 跳过不受影响 */ const channelId = r.值.channelName ? (现场.渠道.get(r.值.channelName) ?? null) : null;
    const attribution = await resolveAttribution({ channelId, referrerCustomerId: null });
    try {
      /*
        建这一位和「号码还没人用」在同一个事务里再认一次（2026-10-04 J-104）：同一份表在两个窗口同时导，
        两边开头那次认人都查不到对方，原来各建一位。只比号键（不认老主号）——对方刚建的就是这个号码；带分机认老主号那套
        在开头的认人表里已经算过了。一行一个小事务，不攥着写锁不放（文件头「不放在一个大事务里」那条照旧）
      */
      const c = await 查完再写(async (tx) => {
        /*
          企业版客户没有电话（E-260）：号都在联系人上，按联系人号码全公司查（contact-dedupe.ts 全公司查号），不比客户电话格。
          接着导时撞到的是这一批自己前几趟建的那位（断在半路、游标没往前走）：算写过了，不再记一次跳过
        */
        const 号 = phone && 企业版() ? 验号码("手机号", phone) : null;
        const 撞的 = 号 ? await 看全部(async () => 全公司查号(tx, "手机号", 号.ok ? 号.值 : phone, 号.ok ? 号.键 : "")) : [];
        if (撞的.length && 续接 && (await tx.importRow.findFirst({ where: { batchId: 现场.batchId, kind: "create", customerId: { in: 撞的 } }, select: { id: true } }))) return "写过" as const;
        // WhatsApp 用户名（T-0950）：同一处全公司查，写之前再认一次
        const 名 = 企业版() && r.值.waUsername ? 验号码("WhatsApp用户名", r.值.waUsername) : null;
        const 名撞 = 名?.ok ? await 看全部(async () => 全公司查号(tx, 名.类型, 名.值, 名.键)) : [];
        if (名撞.length) {
          // 这一行自己上一趟写过的，上面按号码已经认出来了；走到这里还撞、表里前面又有同名的，就是和那一行重复
          if (r.名同前) return "名同前" as const;
          const 自己 = 续接 && (await tx.importRow.findFirst({ where: { batchId: 现场.batchId, kind: "create", customerId: { in: 名撞 } }, select: { id: true } }));
          return 自己 ? ("写过" as const) : null;
        }
        // 企业版不到 10 位的号不比（M-导入-29），短号不拦；只有用户名的上面比过了
        if (!短号 && (phone || email || wechat || alibabaId) && (号 ? 撞的.length > 0 : await 看全部(async () => tx.customer.findFirst({ where: phone ? await 同号条件(tx, phone, null) : email ? await 同邮箱条件(tx, email) : wechat ? await 同微信条件(tx, wechat) : await 同阿里条件(tx, alibabaId), select: { id: true } })))) return null;
        const c = await tx.customer.create({
          data: await 带客户编号(tx, {
            // 只有空白 / 零宽字符的当没填（和 saveCustomer 同一条 hasVisibleText）
            name: hasVisibleText(r.值.name) ? r.值.name.trim() : "",
            // 企业版客户没有电话（E-260）：存空串，号落到下面建的主联系人
            phone: 企业版() ? "" : phone,
            school: r.值.school ?? null,
            grade: r.值.grade ?? null,
            major: r.值.major ?? null,
            ...(r.值.followStatus ? { followStatus: r.值.followStatus } : {}),
            ...(r.值.decisionStatus ? { decisionStatus: r.值.decisionStatus } : {}),
            expectedSignAt: parseSignDate(r.值.expectedSignAt)!.at,
            expectedSignOn: parseSignDate(r.值.expectedSignAt)!.on,
            remark: r.值.remark ?? null,
            salesOwnerId: 现场.salesOwnerId,
            referrerCustomerId: null,
            ...attribution,
            // 企业版客户业务线必填（M-必填-13）：Excel 表里没有这一格，新建的记「暂不分配」（同归档导入没选线时）。只管新建，补空 / 更新不碰业务线
            ...(企业版() ? { bizLine: "暂不分配" } : {}),
          }),
        });
        await 写外贸档案(tx, c.id, Object.fromEntries(外贸导入字段.filter((k) => r.值[k]).map((k) => [k, r.值[k]!])), false);
        /*
          企业版「联系人 / 姓名」列（11-19，P-抬头-13）：落成这位客户的主要联系人，号码一并带上；记进导入记录，撤销时不当「名下挂了东西」。
          客户没有电话（E-260）：没填联系人、有电话的也建一位主联系人带上号，姓名按客户名称拆（拆不出留空）；号照原样存（同以前的客户电话格），验得过的同时记进联系方式子表
        */
        const 有名 = hasVisibleText(r.值.contactName);
        // E-698：联系人名里夹带的渠道词（「张三/微信」）去掉，原文并进这位联系人的备注
        const 清名 = 有名 ? 去联系人名渠道词(r.值.contactName!.trim()) : null;
        const 联系人 = 企业版() && (有名 || phone || 名?.ok)
          ? await tx.contact.create({
              data: 有名
                ? { name: (清名?.名 ?? r.值.contactName!.trim()) as string, ...(清名?.原文 ? { remark: 原名备注(清名.原文) } : {}), phone: phone || null, email: email || null, wechat: wechat || null, isPrimary: true, customerId: c.id, createdById: 现场.操作人 }
                : { name: 客户名拆人名(r.值.name), phone: phone || null, isPrimary: true, customerId: c.id, createdById: 现场.操作人 },
              select: { id: true, updatedAt: true },
            })
          : null;
        if (联系人) await 记主客户挂靠(tx, 联系人.id, c.id); // 主客户挂靠行（T-0445）
        if (联系人 && 号?.ok && 号.键) await 记号码(tx, { 刚建的: c.id }, 联系人.id, { 类型: 号.类型, 值: 号.值, 键: 号.键 });
        if (联系人 && 名?.ok) await 记号码(tx, { 刚建的: c.id }, 联系人.id, { 类型: 名.类型, 值: 名.值, 键: 名.键 });
        await tx.importRow.create({ data: { batchId: 现场.batchId, customerId: c.id, kind: "create", writtenAt: c.updatedAt, ...(联系人 ? { before: JSON.stringify({ [导入联系人键]: 联系人.id, [导入联系人写后键]: 联系人.updatedAt.toISOString() }) } : {}) } });
        return c;
      });
      // 另一个窗口刚建了这个号码：算已在库里、跳过，不另建一份
      if (!c) {
        跳过++;
        if (现场.查重) 记撞(r.行号, "导入这会儿，同一个联系方式刚被别人建过");
        continue;
      }
      if (c === "写过") continue;
      if (c === "名同前") {
        跳过++;
        记撞(r.行号, 名同前话(r.值.waUsername!));
        continue;
      }
      新建++;
      // 同一份表里后面还有同号的行（并重复行已合过，这里是防御），别再建一条
      const 记 = { id: c.id, phone, school: c.school, grade: c.grade, major: c.major, expectedSignAt: c.expectedSignAt, expectedSignOn: c.expectedSignOn, remark: c.remark, createdAt: c.createdAt, updatedAt: c.updatedAt, salesOwnerId: c.salesOwnerId, channelOwnerId: c.channelOwnerId, pool: null };
      if (phone) 表.记下(记);
      else if (email) 邮表.记下(email, 记);
      else if (wechat) 微表.记下(wechat, 记);
      else if (alibabaId) 阿表.记下(alibabaId, 记);
    } catch {
      // 唯一约束、非法枚举之类：这一条不进，别把整批带下水
      进不了++;
      没进.push({ 行号: r.行号, 原因: "写进库时出错，这一行没有存" });
    }
  }

  return { 新建, 补空, 跳过, 进不了, 回收站里, 撞已有: 撞了, 没进 };
}

/** 企业版导入时一起建的主要联系人 id 记在 create 行的 before 里（11-19）。老批次、桌面端没有 */
const 导入联系人键 = "导入联系人";
/** 建好那一刻联系人的 updatedAt：撤销时比它，之后有人改过这位联系人就不当「导入建的、没动过」 */
const 导入联系人写后键 = "导入联系人写后";
function 导入建的联系人(before: string | null): { id: string; 写后: string } | null {
  try {
    const o = JSON.parse(before ?? "{}") as Record<string, unknown>;
    const [id, 写后] = [o[导入联系人键], o[导入联系人写后键]];
    return typeof id === "string" && typeof 写后 === "string" ? { id, 写后 } : null;
  } catch {
    return null;
  }
}

async function 记一笔(me: Awaited<ReturnType<typeof requireUser>>, 客户叫法: string, batchId: string, fileName: string, n: Omit<几条, "回收站里" | "撞已有" | "没进"> & { 回收站里?: number }) {
  await recordAudit({
    user: me,
    action: "import",
    entity: "Customer",
    entityId: batchId,
    summary: `从「${fileName}」导入${客户叫法}：新建 ${n.新建} 条，补空 ${n.补空} 条，跳过 ${n.跳过} 条${n.回收站里 ? `（其中 ${n.回收站里} 条号码在回收站）` : ""}，${n.进不了} 条没进来`,
    detail: { batchId, fileName, ...n },
  });
  revalidatePath("/customers");
  revalidatePath("/dashboard");
}

/**
 * 真正落库。一个批次号，整批可撤销。
 *
 * **不放在一个大事务里。** 一万行一个事务在 SQLite 上会把写锁攥住好几秒，
 * 而桌面端那个库同一个进程里还有别的查询在跑。改成一条一条写、
 * 批次表先建好：中途失败的话，已经写进去的那些仍然挂在这个批次上，
 * 人照样能一键撤销——这比「要么全成要么全不成」更符合实际
 * （全不成的那一版里，失败发生在第 9000 行时人什么都拿不到）。
 *
 * 一趟写完整张表。导入抽屉走的是 分段导入（带进度、断了能接着导）；这个留给测试和小表
 */
export async function 执行导入(原方案: 导入方案, fileName: string): Promise<导入结果> {
  const me = await requireUser();
  const 挡导入 = await 导入挡话(me);
  if (挡导入) return { ok: false, error: 挡导入 };
  const 方案 = 补全(原方案, me.id);
  if (!方案) return 暂存过期;
  const 查重 = 企业版() ? await 读导入查重索引() : null;
  const { b, 行 } = await 排好(方案, 查重);
  if (行.length > 落库上限) return { ok: false, error: `一次最多导 ${落库上限} 行，这份表有 ${行.length} 行` };

  const 准备 = await 落库准备(行, me);
  const batch = await prisma.importBatch.create({
    data: { userId: me.id, userName: me.name, fileName: fileName.slice(0, 200), created: 0, updated: 0, skipped: 0, failed: 0 },
  });
  const { 撞已有: 撞了, 没进, ...n } = await 落这些行({ ...准备, batchId: batch.id, 重复行: 方案.重复行, 查重 }, 行);
  await prisma.importBatch.update({ where: { id: batch.id }, data: { created: n.新建, updated: n.补空, skipped: n.跳过, failed: n.进不了 } });
  await 记一笔(me, b.customer, batch.id, fileName, n);
  return { ok: true, batchId: batch.id, ...n, ...(查重 ? { 撞已有: 撞了 } : {}), ...(查重 && 没进.length ? { 没进 } : {}) };
}

/**
 * 分段导入每一趟干多久就回话：抽屉拿回话更新进度条。一趟里再按 每片 行分着认人、写库。
 * 测试里用环境变量调短，好走到多趟
 */
const 每趟最长 = () => Number(process.env.IMPORT_SEGMENT_MS) || 2000;
const 每片 = 200;

export type 分段结果 =
  /** 回收站里只数这一趟的（批次上不存这个数），抽屉逐趟加起来；其余几项是整批累计 */
  | { ok: true; batchId: string; 新建: number; 补空: number; 跳过: number; 进不了: number; 回收站里: number; 下一个: number | null; 共: number; 撞已有?: 撞已有[]; 没进?: 撞已有[] }
  | { ok: false; error: string; 重送?: true };

/**
 * 一段一段导（2026-10-21 用户放行：一次导上万条、带进度）。
 *
 * 抽屉从 起 = 0 开始调，每趟写约 2 秒就回话（下一个 = 接着从哪条来，null = 写完了），再带着 batchId 和 下一个 调下一趟。
 * 合并同号行、对渠道（排好）每趟都对整张表做，所以分几趟和一趟写完认人的结果一样；认人表每片现查，前面几趟刚建的也认得出。
 *
 * 断了（网断、软件重启、服务出错）：已经写进去的挂在这一批上，能整批撤销；也能带着同一个 batchId 从断的地方接着导，
 * 这一批自己写过的那几位认出来跳过，不会多出一份、也不重复计数。
 * 批次上的新建 / 补空按 ImportRow 现数，跳过 / 进不了每趟累加；写完那一趟记操作日志
 */
export async function 分段导入(原方案: 导入方案, fileName: string, 续: { batchId?: string; 起: number }): Promise<分段结果> {
  const 开始 = Date.now();
  const me = await requireUser();
  const 挡导入 = await 导入挡话(me);
  if (挡导入) return { ok: false, error: 挡导入 };
  const 方案 = 补全(原方案, me.id);
  if (!方案) return 暂存过期;
  // 企业版查重索引每趟读一次；这一批前几趟自己建的不算「已有」（它们由认人表 / 本批写过认出来）。批次归属下面再核，这里只读
  const 本批建的 = new Set(续.batchId ? (await prisma.importRow.findMany({ where: { batchId: 续.batchId, kind: "create" }, select: { customerId: true } })).map((x) => x.customerId) : []);
  const 查重 = 企业版() ? await 读导入查重索引(本批建的) : null;
  const { b, 行 } = await 排好(方案, 查重, 本批建的);
  if (行.length > 落库上限) return { ok: false, error: `一次最多导 ${落库上限} 行，这份表有 ${行.length} 行` };
  const 起 = Math.trunc(Number(续.起));
  if (!Number.isFinite(起) || 起 < 0 || 起 > 行.length) return { ok: false, error: "接着导的位置不对，请重新开始导入" };

  let batchId = 续.batchId;
  if (batchId) {
    const 批 = await prisma.importBatch.findUnique({ where: { id: batchId }, select: { userId: true, revertedAt: true } });
    if (!批 || 批.userId !== me.id) return { ok: false, error: "这一批导入记录已经不在了，请重新开始导入" };
    if (批.revertedAt) return { ok: false, error: "这一批已经撤销了，不能再接着导；要导请重新开始" };
  } else {
    batchId = (await prisma.importBatch.create({
      data: { userId: me.id, userName: me.name, fileName: fileName.slice(0, 200), created: 0, updated: 0, skipped: 0, failed: 0 },
    })).id;
  }

  const 现场 = { ...(await 落库准备(行, me)), batchId, 重复行: 方案.重复行, 查重 };
  let i = 起;
  let 跳过 = 0;
  let 进不了 = 0;
  let 回收站里 = 0;
  const 撞了: 撞已有[] = [], 没进: 撞已有[] = [];
  // 至少写一片再看钟：排好整张表本身就可能超过一趟的时长（大表、慢机器），先看钟就永远走不动
  while (i < 行.length) {
    const 片 = 行.slice(i, i + 每片);
    const n = await 落这些行(现场, 片, Boolean(续.batchId));
    跳过 += n.跳过;
    进不了 += n.进不了;
    回收站里 += n.回收站里;
    撞了.push(...n.撞已有.slice(0, 撞已有上限 - 撞了.length));
    没进.push(...n.没进);
    i += 片.length;
    if (Date.now() - 开始 >= 每趟最长()) break;
  }
  const [新建, 补空] = await Promise.all(["create", "update"].map((kind) => prisma.importRow.count({ where: { batchId, kind } })));
  const 批 = await prisma.importBatch.update({
    where: { id: batchId },
    data: { created: 新建, updated: 补空, skipped: { increment: 跳过 }, failed: { increment: 进不了 } },
    select: { skipped: true, failed: true },
  });
  const 合计 = { 新建, 补空, 跳过: 批.skipped, 进不了: 批.failed };
  const 完了 = i >= 行.length;
  if (完了) await 记一笔(me, b.customer, batchId, fileName, 合计);
  return { ok: true, batchId, ...合计, 回收站里, ...(查重 ? { 撞已有: 撞了 } : {}), ...(查重 && 没进.length ? { 没进 } : {}), 下一个: 完了 ? null : i, 共: 行.length };
}

/**
 * 企业版：谁的导入批次我看得到、撤得了（Y26 10-26：原来只查登录，业务员能列出、撤掉老板导的整批）。
 * 照权限矩阵的客户范围：老板、总管理员全部；其余 看 = 自己 + 实线下属 + 虚线下属那几条线，撤 = 自己 + 实线下属。
 * 不按「按组织看客户」规则开没开：撤销会删客户，规则关着也不该让谁都能撤别人的批次。
 * null = 不限（个人版、团队版照旧：桌面端本机只有自己，团队版同步过来的批次也照旧都列）
 */
async function 批次范围(me: { id: string; role: string }): Promise<{ 看: string[]; 撤: string[] } | null> {
  if (!企业版()) return null;
  const { 读组织 } = await import("@/lib/enterprise/org");
  const { 组织范围of } = await import("@/lib/enterprise/visibility");
  const 范围 = 组织范围of(await 读组织(), me.role, me.id);
  return 范围 && { 看: 范围.读 ?? 范围.写, 撤: 范围.写 };
}

/** 最近几批。设置页「数据」栏列它们，每批一颗撤销 */
export async function 最近批次(take = 10): Promise<批次[]> {
  const me = await requireUser();
  const 范围 = await 批次范围(me), 挡 = (await 导入挡话(me)) === 只看某人话 ? 只看某人话 : undefined;
  const rows = await prisma.importBatch.findMany({
    where: 范围 ? { userId: { in: 范围.看 } } : undefined,
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take,
    include: { _count: { select: { rows: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    userName: r.userName,
    fileName: r.fileName,
    created: r.created,
    updated: r.updated,
    recordedRows: r._count.rows,
    revertedAt: r.revertedAt?.toISOString() ?? null,
    能撤: !范围 || 范围.撤.includes(r.userId),
    ...(挡 ? { 撤挡话: 挡 } : {}),
  }));
}

export type 撤销结果 =
  | { ok: true; 删掉: number; 还原: number; 没动: { name: string; 原因: string }[] }
  | { ok: false; error: string };

function 读批次(batchId: string) {
  return prisma.importBatch.findUnique({ where: { id: batchId }, include: { rows: true } });
}

/**
 * 撤销一整批。
 *
 * **导入之后被人动过的那条不碰**，并且如实说是哪几位、为什么。
 * 这是整个撤销里唯一需要拿主意的地方：一个人导进来之后马上跟了一通电话、
 * 记了一条跟进，这时候「撤销导入」如果把他连人带记录删掉，
 * 那撤销本身就成了第二次事故。判据有两条，任一成立就不动：
 *   - `updatedAt` 晚于这一批导入的时刻（有人改过他的档案）
 *   - 名下已经挂上了东西（跟进记录、商机、签约、联系人、任务、计划）
 *
 * 撤销自己也留痕。
 */
export async function 撤销批次(batchId: string): Promise<撤销结果> {
  const me = await requireUser();
  // 撤销会真删客户：同导入只给能导入导出的（企业版 = 系统管理员）。以前当过总管理、后来改了角色的，自己当年导的那批也撤不了（审核 11-18 权限 P2-5）
  const 挡导入 = await 导入挡话(me);
  if (挡导入) return { ok: false, error: 挡导入 };
  const b = await getBusiness();
  const batch = await 读批次(batchId);
  if (!batch) return { ok: false, error: "这一批导入记录已经不在了" };
  const 范围 = await 批次范围(me);
  // 看不到的批次和不存在一样说，不透露有这一批
  if (范围 && !范围.看.includes(batch.userId)) return { ok: false, error: "这一批导入记录已经不在了" };
  if (范围 && !范围.撤.includes(batch.userId)) return { ok: false, error: "这一批是虚线下属导入的：只能看，不能撤销" };
  if (batch.revertedAt) return { ok: false, error: "这一批已经撤销过了" };
  // 中途失败可能还没更新created/updated；实际写入记录才是能否撤销的依据。
  if (batch.rows.length === 0) return { ok: false, error: "这一批没有写入记录，无需撤销" };
  /*
    先占住这一批再动手（2026-10-04 第 2 期 2a）：原来「撤销」连点两下，两边都过了上面那句检查、
    各撤一遍，后一下删同一位时抛 P2025（界面上没反应），还会留两条撤销痕。
    条件更新只有一边拿得到；中途出错把占位放回去，免得这一批卡在「撤过了」却没撤完
  */
  const 占到 = await prisma.importBatch.updateMany({ where: { id: batchId, revertedAt: null }, data: { revertedAt: new Date() } });
  if (占到.count === 0) return { ok: false, error: "这一批已经撤销过了" };
  try {
    return await 撤这一批(batch, me, b.customer);
  } catch (e) {
    await prisma.importBatch.updateMany({ where: { id: batchId }, data: { revertedAt: null } });
    throw e;
  }
}

async function 撤这一批(
  batch: NonNullable<Awaited<ReturnType<typeof 读批次>>>,
  me: Awaited<ReturnType<typeof requireUser>>,
  客户叫法: string,
): Promise<撤销结果> {
  const batchId = batch.id;
  let 删掉 = 0;
  let 还原 = 0;
  const 没动: { name: string; 原因: string }[] = [];

  /*
    一批 500 行地查、能删的一批一起删（2026-10-06 大库实测：2 万位客户的库里一行一行查、一行一行删，
    撤销 1 万行导入要 1～2 分钟，人以为卡死了）。判断规则一条没变，只是不再每一行单独跑一串查询
  */
  const 选 = {
    id: true,
    name: true,
    // 客户名称选填（11-19）：没名的撤销说明里按简称 / 客户编号叫
    shortName: true,
    customerNo: true,
    pool: { select: { customerId: true } },
    updatedAt: true,
    _count: { select: { followUps: true, contracts: true, contacts: true, tasks: true, plans: true } },
    // 企业版导入时一起建的主要联系人（11-19）：撤销时核对名下联系人是不是恰好就是它、没改过
    contacts: { select: { id: true, updatedAt: true }, take: 2 },
    /*
      被别人当推荐人、或是别人的业绩归属对象：删掉他，下游那几位的推荐人和归属会被外键悄悄置空。
      手工删客户（deleteCustomers）早就拦了这种，撤销导入原来漏了（2026-10-01 排查 A7）
    */
    referrals: { select: { id: true, name: true, shortName: true, customerNo: true, pool: { select: { customerId: true } } }, take: 3 },
    attributedCustomers: { select: { id: true, name: true, shortName: true, customerNo: true, pool: { select: { customerId: true } } }, take: 3 },
  } as const;
  for (let 起 = 0; 起 < batch.rows.length; 起 += 500) {
    const 这批 = batch.rows.slice(起, 起 + 500);
    const 客户们 = new Map((await prisma.customer.findMany({ where: { id: { in: 这批.map((r) => r.customerId) } }, select: 选 })).map((c) => [c.id, c]));
    const 要删: string[] = [];
    for (const row of 这批) {
      const c = 客户们.get(row.customerId) ?? null;
      // 已经被删了：撤销的目的达到了，不算「没动」
      if (!c) continue;

      if (row.kind === 同号备注行) {
        const { followUpId } = JSON.parse(row.before ?? "{}") as { followUpId?: string };
        if (followUpId) await prisma.followUp.deleteMany({ where: { id: followUpId } });
        continue;
      }

      // 导入时一起建的主要联系人（企业版「联系人」列）不算挂件：撤销连客户一起删
      // 名下联系人恰好只有导入建的那一位、而且没人改过，才不算挂件（审查 11-19：只看个数会放过「删了导入那位、另加了一位」）
      const 带的联系人 = row.kind === "create" ? 导入建的联系人(row.before) : null;
      const 只有导入那位 = !!带的联系人 && c._count.contacts === 1 && c.contacts.length === 1 && c.contacts[0].id === 带的联系人.id && c.contacts[0].updatedAt.toISOString() === 带的联系人.写后;
      const 有挂件 = Object.entries(c._count).some(([k, n]) => n > (k === "contacts" && 只有导入那位 ? 1 : 0));
      const 叫这位 = (x: { id: string; name: string | null; shortName: string | null; customerNo: number | null; pool: { customerId: string } | null }) => 公海名打码(客户显名(x), !!x.pool);
      const 下游 = [...new Set([...c.referrals, ...c.attributedCustomers].map((x) => 叫这位(x)))];
      /*
        有 writtenAt 就精确比：写完那一刻的 updatedAt 和现在的不一样，就是之后有人改过。
        老批次没有，照旧按批次时刻 + 2 秒（毫秒级的相等不能当「改过」：建完马上写 ImportRow，只差几毫秒）
      */
      const 被改过 = row.writtenAt
        ? c.updatedAt.getTime() !== row.writtenAt.getTime()
        : c.updatedAt.getTime() - batch.at.getTime() > 2000;

      if (row.kind === "create") {
        if (下游.length) {
          没动.push({ name: 叫这位(c), 原因: `他是${下游.join("、")}的推荐人或业绩归属，删了他们的归属会断` });
          continue;
        }
        if (有挂件) {
          没动.push({ name: 叫这位(c), 原因: "名下已经有跟进记录或商机了" });
          continue;
        }
        if (被改过) {
          没动.push({ name: 叫这位(c), 原因: "导入之后又改过他的档案" });
          continue;
        }
        // 名下项目有已确认的回款（删客户连带删项目）：不删、留下并写明（金额第二刀；关着开关查不到行 = 照旧）
        if ((await 有已确认回款的客户(prisma as never, [c.id])).size) {
          没动.push({ name: 叫这位(c), 原因: 有已确认回款话 });
          continue;
        }
        // 这一批末尾一起删；查完到删之间被手工删了也算撤到了（deleteMany 不抛）
        要删.push(c.id);
        continue;
      }

      // update：把当时补进去的那几格还原成原来的样子（按定义全是空）
      if (被改过) {
        没动.push({ name: 叫这位(c), 原因: "导入之后又改过他的档案" });
        continue;
      }
      let before: Record<string, unknown> = {};
      try {
        before = JSON.parse(row.before ?? "{}") as Record<string, unknown>;
      } catch {
        没动.push({ name: 叫这位(c), 原因: "这条的原值读不出来了" });
        continue;
      }
      const data: Record<string, unknown> = {};
      const 档案还原: Record<string, null> = {};
      for (const [k, v] of Object.entries(before)) {
        // 外贸档案补过的格子（2026-10-05）：补之前按定义是空的，还原成空
        if (k.startsWith(档案前缀) && (外贸导入字段 as readonly string[]).includes(k.slice(档案前缀.length))) {
          档案还原[k.slice(档案前缀.length)] = null;
          continue;
        }
        // 只写回补空能碰的那几格：before 里还记着 写前键 这类不是字段的东西
        if (!(补空字段名单 as readonly string[]).includes(k) && k !== "expectedSignOn") continue;
        data[k] = k === "expectedSignAt" && v ? new Date(v as string) : (v ?? null);
      }
      if ("expectedSignAt" in data && !("expectedSignOn" in data)) data.expectedSignOn = null;
      if (Object.keys(档案还原).length) await 写外贸档案(prisma, c.id, 档案还原, false);
      if (Object.keys(data).length > 0) {
        const 撤后 = await prisma.customer.update({ where: { id: c.id }, data, select: { updatedAt: true } });
        /*
          倒着撤（先 A 建、再 B 补，撤 B 再撤 A）：撤 B 这一写改了 updatedAt，A 那条的 writtenAt 就对不上了，
          撤 A 时甲被当成「导入后改过」留下（2026-10-04 J-052）。
          B 补之前的那一刻若正是另一批（还没撤的）写完的那一刻，说明 A 和 B 之间没人动过他——撤完 B 他回到了 A 写完的样子，
          把那条的指纹挪到现在。A、B 之间有人手改过的，写前对不上任何一批，什么都不挪，照旧算改过
        */
        const 写前 = typeof before[写前键] === "string" ? new Date(before[写前键] as string) : null;
        if (写前 && !isNaN(写前.getTime())) {
          await prisma.importRow.updateMany({
            where: { customerId: c.id, writtenAt: 写前, batchId: { not: batchId }, batch: { is: { revertedAt: null } } },
            data: { writtenAt: 撤后.updatedAt },
          });
        }
      }
      还原++;
    }
    if (要删.length) 删掉 += (await prisma.customer.deleteMany({ where: { id: { in: 要删 } } })).count;
  }

  await recordAudit({
    user: me,
    action: "import-revert",
    entity: "Customer",
    entityId: batchId,
    summary: `撤销「${batch.fileName}」那一批导入：删掉 ${删掉} 位${客户叫法}，还原 ${还原} 条${没动.length ? `，${没动.length} 条因为导入后被动过而保留` : ""}`,
    detail: { batchId, 删掉, 还原, 没动 },
  });
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  return { ok: true, 删掉, 还原, 没动 };
}
