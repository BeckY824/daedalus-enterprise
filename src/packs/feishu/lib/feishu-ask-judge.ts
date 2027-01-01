/**
 * T-1394：飞书里发来的纯提问（明显在问系统的：「今天要做什么」「某某最近怎样」（某某得是系统里看得到的）「有哪些客户没跟」「本月回款多少」）不当沟通记：
 * 入站行落「已忽略」（discarded，现有状态），不进待挑、不写跟进，回一句请到系统里问 X³。
 * 拿不准的一律当沟通：客户原话常是问句（「能不能便宜点？」「什么时候发货？」），问号结尾不算数。
 */
import { 读客户 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 回执, type 回执发送 } from "@/packs/feishu/lib/feishu-receipt";

const prisma = 包库("飞书");

export const 提问回话 = "这里只记沟通，查数请到系统里问 X³";
/** 只认整句就是在问系统的几种说法。「安排」「开票 / 成交」客户也常这么问，句子里带「我」「我们」才算 */
const 期 = "(本|这个?|上个?)(月|周|星期|季度)";
const 问法 = [
  /^今天(我)?(要|该|需要)?(做|干)(什么|啥|哪些事)$/,
  /^今天(我)?有(什么|哪些|啥)(待办|要做的事?)$/,
  /^(今天我们?|我们?今天)有(什么|哪些|啥)安排$/,
  /^(我)?(有)?(哪些|哪几个|几个|多少个?)客户(还)?(没有?|未|需要|要|该)(跟进?|联系|回访)(了)?$/,
  /^(我)?(本|这个?|上个?)(月|周|星期|季度)(的)?(回款|业绩|签单)(了|是|有)?(多少钱?)$/,
  new RegExp(`^(我们?${期}|${期}我们?)(的)?(成交额?|开票|签单)(了|是|有)?(多少钱?)$`),
];
/** 「某某最近怎样 / 怎么样了 / 什么情况」：某某不能是人称，后面带了别的内容就不算；是不是提问还要看它对不对得上客户 / 联系人 */
const 近况 = /^([^\s，,、:：。！!；;?？你您我他她它咱]{2,30}?)((最近|现在)是?(怎么样|怎样|如何|什么情况|啥情况)(了)?|是?(怎么样了|什么情况|啥情况))$/;

/** 客户全称里的通用词和省名：「某某」全由这些拼成时不按部分匹配认（「设备现在怎么样了」是客户原话） */
const 通用词 = /(这个|那个|这家|那家|这边|那边|这批|那批|这台|那台|有限公司|有限|股份|责任|公司|集团|科技|设备|机器|机械|电子|电气|贸易|实业|工业|机电|制造|智能|自动化|技术|项目|客户|工厂|厂|北京|天津|上海|重庆|河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|台湾|内蒙古|广西|西藏|宁夏|新疆|香港|澳门|中国|省|市|区|县|的)/g;
const 净 = (文: string) => 文.trim().replace(/^(帮我)?(查|看)(一下|下)/, "").replace(/[?？呀啊呢]+$/, "");

/** 某某要是发送人看得到的客户名 / 简称的一部分（几位都算；全是通用词的要整个对上），或联系人整名；对不上当沟通，和没有这位一个样。只在句式命中时查一次 */
export async function 是提问(文: string): Promise<boolean> {
  const t = 净(文);
  if (问法.some((r) => r.test(t))) return true;
  const 某 = 近况.exec(t)?.[1];
  if (!某) return false;
  const 名 = 某.replace(通用词, "") ? { contains: 某 } : { equals: 某 };
  return !!(await 读客户("飞书").customer.findFirst({ where: { deletedAt: null, OR: [{ name: 名 }, { shortName: 名 }, { contacts: { some: { deletedAt: null, name: 某 } } }] }, select: { id: true } }));
}

/** 是提问就落「已忽略」并回话；返回 true 时调用方不再往下走 */
export async function 挡提问(id: string, openId: string, 文: string, 发?: 回执发送): Promise<boolean> {
  if (!(await 是提问(文))) return false;
  await prisma.inboundCommunicationIngest.updateMany({ where: { id, status: "processing" }, data: { status: "discarded" } });
  await 回执(id, openId, 提问回话, { 链接路径: "/dashboard", 发 });
  return true;
}

export const 两位客户话 = "这条提到两位客户，请分开发";
/** 半截名字也会对上两位（人其实只说了一位），所以把对上的列出来，两种情况都说怎么办 */
export const 对上几位话 = (名们: string[]) =>
  `这条对得上${名们.length === 2 ? "两" : ` ${名们.length} `}位客户：${名们.slice(0, 5).map((x) => `「${x}」`).join("")}${名们.length > 5 ? "等" : ""}。只记一位请写全客户名再发；都要记请分开发`;

/** 一条里说到两位客户：不记、请分开发。同一位的简称 / 全名 / 联系人认出来是同一个编号，不算 */
export async function 挡两位客户(id: string, openId: string, 卡们: { kind: string; customerId?: unknown }[], 发?: 回执发送): Promise<boolean> {
  const 客 = new Set(卡们.filter((c) => c.kind === "add_followup" || c.kind === "add_plan").map((c) => c.customerId).filter((x): x is string => typeof x === "string" && !!x));
  if (客.size < 2) return false;
  await prisma.inboundCommunicationIngest.updateMany({ where: { id, status: "processing" }, data: { status: "discarded" } });
  const ids = [...客];
  // 按发送人自己的可见范围查（调用方已经以本人身份跑）；有一位看不到就不列名
  const 名们 = (await 分段查(ids, (段) => 读客户("飞书").customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { name: true } }))).map((x) => x.name).sort();
  await 回执(id, openId, 名们.length === ids.length ? 对上几位话(名们) : 两位客户话, { 发 });
  return true;
}
