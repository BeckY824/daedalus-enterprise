"use client";

import { useViewAs } from "@/components/ViewAsContext";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Modal, Select, Space, Tag, Tooltip } from "antd";
import { WhyOff, SchemeBar } from "@/components/SchemeC";
import { 金额重填话 } from "@/lib/disabled-why";
import RejectReasonRow from "@/components/RejectReasonRow";
import ApproveNote from "@/components/ApproveNote";
import InlineConfirm from "@/components/InlineConfirm";
import DatePicker from "@/components/BusinessDatePicker";
import { 币种选项, 金额, 默认币种 } from "@/lib/currency";
import { 合同格有合同话, 生效份数 } from "@/lib/project/contract-card";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { 预计金额名, 预计金额置灰原因 } from "@/lib/project-core/settle-names";
import { dayjs, 成员选项, 独自一人, type 可选成员 } from "@/lib/utils";
import { 备注上限 } from "@/lib/project/wizard";
import { 项目名上限 } from "@/lib/project-core/wizard";
import ChannelPicker, { type 可选渠道 } from "@/components/ChannelPicker";
import AddressInput, { 空地址 } from "@/components/AddressInput";
import { 企业客户级别, 企业级别说明, type 客户地址 } from "@/lib/biz-core/customer-v2";
import { 详细地址上限, 详细地址提示, 成交需求上限, type 项目成交钱 } from "@/lib/project/profile-rules";
import { 痛点标注上限, 备货状态们, 物流单号上限, 种子下拉, 状态名, type 状态下拉行 } from "@/lib/biz-core/proj-fields";
import { 合同状态们 } from "@/lib/project-core/proj-fields";
import { 空值符 } from "@/lib/empty-value";
import { 线下拉选项, 建议业务线, 所在地提示, type 项目线 } from "@/lib/biz-core/assign-line";
import { useLineLock } from "@/components/use-line-lock";
import { 再邀默认角色 } from "@/lib/project-core/team-ui";
import { 不填项, 去不填, 未选占位 } from "@/lib/biz-core/dict-kinds";
import { 加项目组员, 换项目组员角色, 移出项目组员, 申请入项目组, 批项目入组申请, 撤回项目入组申请 } from "@/actions/project-member-actions"; import { 编辑项目 } from "@/actions/project-edit-actions";
import SaveButton from "@/components/SaveButton";
import { 改过的键, 没带底, 页面现值, type 看到值 } from "@/lib/project-core/edit-seen";
import type { 撞了 } from "@/lib/project/edit-seen-db";
import { 有字 } from "@/lib/form-draft";
import { 跑给按钮, type 跑法 } from "@/components/project/detail-note";
import { useFormDraft } from "@/components/FormDraft";
import StockWhere, { 备货下拉 } from "./StockWhere";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 计数题 } from "@/components/project/ProjectFold";

export type 组员 = { id: string; userId: string; name: string; roleId: string | null; inviteStatus: string };
export type 角色 = { id: string; name: string; active: boolean };
export type 联系人 = { id: string; name: string; position: string | null };

/** 停用的角色不让新选；已经用着它的组员照样显示名字 */
function 角色选项(角色们: 角色[], 现在?: string | null) {
  return 角色们.filter((r) => r.active || r.id === 现在).map((r) => ({ value: r.id, label: r.active ? r.name : `${r.name}（已停用）` }));
}

const 邀请说法: Record<string, string> = { INVITED: "已邀请", DECLINED: "没接受" };
const 灰字: React.CSSProperties = { color: "var(--text-muted)" };
const 满宽: React.CSSProperties = { width: "100%" };

/**
 * 编辑项目：名称、负责人、金额 + 币种、备注、主联系人。规矩和建档向导第四步一样（服务端 规整项目）。
 * 企业版另有项目级别（S / A / B / C，显示成星）、项目标签（字典 projTag，和级别各自填，F-项目-14）、所在地四格 + 详细地址（P11 定稿 -2 版）：和客户地址同一套组件和校验（AddressInput / 规整地址）；
 * 需求描述（原成交需求）、合同金额、定金金额（迁移 097）：两个金额和上面「金额」一样，左边币种下拉、右边数字连成一格（Space.Compact）；
 * 痛点标注（多行）、合同状态（七项单选）（迁移 101）：哪一项没传（不是企业版 / 字段权限藏了）就不摆、不交；
 * 备货状态、物流状态、物流单号（迁移 154，客户 11-19）：订单阶段才传、才摆（同交付卡），没改的不交；
 * 业务线（11-02）：三选一；改了所在地、按所在地看像另一条线时在所在地下面提示 +「改成 X」，点了才换，不悄悄改；改线不重新自动分配
 */
export function ProjectEditModal({
  open, onClose, 跑, p, 候选, 联系人们, 渠道们, 改负责人 = true, 结算,
}: {
  open: boolean;
  onClose: () => void;
  跑: 跑法;
  /** expectedDealAt：企业版才传（YYYY-MM-DD 或 null）；不传 = 不摆这格、不交 */
  p: {
    /** 多合同开着且有合同行时合同金额一格只读（金额第二刀 H） */
    合同卡?: { 合同们: readonly unknown[] };
    id: string; name: string; ownerId: string; amount: number; currency: string; remark: string | null; contactId: string | null; 主联系人看不到?: true; expectedDealAt?: string | null; channelId?: string | null;
    /** 企业版才传；不传 = 不摆、不交 */
    level?: string | null;
    /** 企业版才传：现值 + 字典选项；不传 = 不摆、不交；没改不交 */
    项目标签?: { 值: string | null; 选项: string[] };
    /** 企业版才传（老项目没填是 null）；不传 = 不摆、不交；没改不交 */
    bizLine?: string | null;
    /** 企业版、看得到客户资料才传（公海里同事客户的项目不给）；不传或 null = 不摆、不交 */
    所在地?: (客户地址 & { location: string | null }) | null;
    /** 企业版才传；不传 = 不摆、不交 */
    成交钱?: 项目成交钱;
    /** 去勾选能力开关开着才传（金额第二刀 F）：居间费 / 其他费用摆不摆；不传 = 都摆。不摆的只是不显示，值照原样带回、不动库 */
    费用显?: { 居间费: boolean; 其他费用: boolean };
    /** 企业版才传；里面哪个键没有 = 那一项不摆、不交 */
    项目新字段?: { painPoints?: string | null; contractStatus?: string | null; 合同选项?: 状态下拉行[] };
    /** 企业版、订单阶段才传（迁移 154，同交付卡）：备货状态、物流状态（现值 + 字典选项）、物流单号；不传 = 不摆、不交；没改的那格不交 */
    备货物流?: { 备货状态: string | null; 备货选项?: 状态下拉行[]; 备货去哪?: string; 备货只看?: { 话?: string }; 备货只能补?: boolean; 物流状态: { 值: string | null; 选项: string[] }; 物流单号: string | null };
  };
  候选: 可选成员[];
  联系人们: 联系人[];
  /** 企业版项目来源可选的渠道；不传 = 不摆「项目来源」、不交 channelId */
  渠道们?: 可选渠道[];
  /** false = 不摆「负责人」这格（企业版换负责人走详情页的「转给…」，带 6 秒撤销） */
  改负责人?: boolean;
  /** 「财务管理」开着才传（金额第一刀·界面）：金额这一格改叫「预计成交金额」；订单阶段置灰（以结算金额为准）。不传 = 一个字不动 */
  结算?: { 订单: boolean };
}) {
  // 父组件每次打开时才挂上，初值就是最新的
  // 打开时看到的（lib/project-core/edit-seen.ts）：打开后页面数据刷新了也不跟；底改 = 撞过车选了、或草稿带回的那几格
  const [开时] = useState(p);
  const [底改, set底改] = useState<看到值>({});
  const [撞, set撞] = useState<撞了 | null>(null);
  const [d, setD] = useState({ name: p.name, ownerId: p.ownerId, amount: p.amount, currency: p.currency, remark: p.remark ?? "", contactId: p.contactId, expectedDealAt: p.expectedDealAt, channelId: 渠道们 ? (p.channelId ?? null) : undefined });
  const 来源锁着 = Boolean(p.channelId);
  const [级别, set级别] = useState(p.level ?? null);
  const [标签, set标签] = useState<string | null>(p.项目标签?.值 ?? null);
  const [地址, set地址] = useState<客户地址>(p.所在地 ? { addrCountry: p.所在地.addrCountry, addrProvince: p.所在地.addrProvince, addrCity: p.所在地.addrCity, addrDistrict: p.所在地.addrDistrict } : 空地址);
  const [详细, set详细] = useState(p.所在地?.location ?? "");
  const [线, set线] = useState<string | null>(p.bizLine ?? null);
  const 线锁 = useLineLock(p.bizLine !== undefined); // 1212A-70：改成别线的选项置灰
  // 所在地动过才提示（打开时就不一致的老项目不打扰）；提示只给建议，点「改成 X」才换
  const 地址动了 = !!p.所在地 && (["addrCountry", "addrProvince", "addrCity", "addrDistrict"] as const).some((k) => (地址[k] ?? null) !== (p.所在地?.[k] ?? null));
  const 建议 = p.bizLine !== undefined && 地址动了 ? 建议业务线(地址) : null;
  const 线提示 = 所在地提示(建议, 线);
  // 金额空着时币种下拉先摆人民币；金额没填交上去币种服务端会存空（项目成交钱改成）
  const [开时钱] = useState(() => (p.成交钱 ? { ...p.成交钱, dealDemand: p.成交钱.dealDemand ?? "", contractCurrency: p.成交钱.contractCurrency ?? 默认币种, depositCurrency: p.成交钱.depositCurrency ?? 默认币种 } : null));
  const [钱, set钱] = useState(开时钱);
  const 新 = p.项目新字段;
  const [痛点, set痛点] = useState(新?.painPoints ?? "");
  const [合同, set合同] = useState<string | null>(新?.contractStatus ?? null);
  const 货 = p.备货物流;
  const [备货, set备货] = useState<string | null>(货?.备货状态 ?? null);
  const [物流, set物流] = useState<string | null>(货?.物流状态.值 ?? null);
  const [单号, set单号] = useState(货?.物流单号 ?? "");
  const 改 = (x: Partial<typeof d>) => setD((o) => ({ ...o, ...x }));
  const 改钱 = (x: Partial<NonNullable<typeof 钱>>) => set钱((o) => (o ? { ...o, ...x } : o));
  const 有合同行 = !!p.合同卡?.合同们.length;
  // 框里现在的样子（摆出来的才有键）；只交和打开时不一样的格
  const 现交: 看到值 = {
    ...d,
    amount: d.amount ?? 0,
    ...(p.level !== undefined ? { level: 级别 } : {}),
    ...(p.项目标签 ? { projTag: 标签 } : {}),
    ...(p.bizLine !== undefined ? { 业务线: 线 } : {}),
    ...(p.所在地 ? { ...地址, location: 详细.trim() || null } : {}),
    // 多合同开着、项目有合同行：合同金额 / 币种只读（页面上那一格是合计，不是项目上那一格），不交，服务端也拦（金额第二刀 H）
    ...(钱 ? { ...(有合同行 ? (({ contractAmount: _金额, contractCurrency: _币, ...其余钱 }) => 其余钱)(钱) : 钱), dealDemand: 钱.dealDemand.trim() || null } : {}),
    ...(新 && "painPoints" in 新 ? { painPoints: 痛点.trim() || null } : {}),
    ...(新?.contractStatus !== undefined ? { contractStatus: 合同 } : {}),
    ...(货 ? { stockStatus: 备货, logisticsStatus: 物流, trackingNo: 单号.trim() || null } : {}),
  };
  const 开时值 = 页面现值({ ...开时, contactId: 开时.contactId });
  const 原值: 看到值 = { ...开时值, ...底改 };
  // 币种下拉空着时摆默认币种：比「改没改」按框里的样子比，交上去的「看到的」仍是库里的原值
  const 改了 = 改过的键({ ...原值, contractCurrency: 原值.contractCurrency ?? 默认币种, depositCurrency: 原值.depositCurrency ?? 默认币种 }, 现交);
  const 挑 = (从: 看到值, 键们: string[]) => Object.fromEntries(键们.map((k) => [k, 从[k] ?? null]));
  const 底 = 挑(原值, 改了);
  const 交 = () => ({
    ...Object.fromEntries(改了.map((k) => [k, 现交[k]])),
    // 主联系人看不到的：页面上没有原值可比，这格不带「看到的」
    看到的: 挑(原值, 改了.filter((k) => !(k === "contactId" && p.主联系人看不到))),
  });
  const 保存 = async () => {
    const r = await 编辑项目(p.id, 交());
    set撞((!r.ok && (r as { 撞?: 撞了 }).撞) || null);
    return r;
  };
  /** 「用现在的」：那几格换成库里现在的值 */
  const 填回 = (值: 看到值) => {
    const 进 = <T,>(k: string, set: (v: T) => void) => { if (k in 值) set(值[k] as T); };
    改(Object.fromEntries(["name", "ownerId", "amount", "currency", "remark", "contactId", "expectedDealAt", "channelId"].filter((k) => k in 值).map((k) => [k, k === "name" || k === "remark" ? (值[k] ?? "") : 值[k]])) as Partial<typeof d>);
    进("level", set级别); 进("projTag", set标签); 进("业务线", set线); 进("contractStatus", set合同); 进("stockStatus", set备货); 进("logisticsStatus", set物流);
    if ("location" in 值) set详细((值.location as string | null) ?? "");
    if ("painPoints" in 值) set痛点((值.painPoints as string | null) ?? "");
    if ("trackingNo" in 值) set单号((值.trackingNo as string | null) ?? "");
    set地址((o) => ({ ...o, ...Object.fromEntries(Object.keys(o).filter((k) => k in 值).map((k) => [k, 值[k]])) }));
    set钱((o) => o && ({ ...o, ...Object.fromEntries(Object.keys(o).filter((k) => k in 值).map((k) => [k, k === "dealDemand" ? (值[k] ?? "") : k === "contractCurrency" || k === "depositCurrency" ? (值[k] ?? 默认币种) : 值[k]])) }));
  };
  const 选定 = (键们: string[], 用现在的: boolean) => {
    if (!撞) return;
    const 现在 = 挑(撞.现, 键们);
    if (用现在的) 填回(现在);
    set底改((o) => ({ ...o, ...现在 }));
    const 余 = 撞.格.filter((g) => g.键们[0] !== 键们[0]);
    set撞(余.length ? { ...撞, 格: 余 } : null);
  };
  /*
    改了没交的留草稿（11-17，components/FormDraft.tsx）：只存改过的那几格，刷新、发版后重开「编辑项目」带回来；
    存上了、点了取消就删。d 摊平了比：改了名称不会把整份 d 的旧值都存进去
  */
  const 稿 = useFormDraft({
    键: open ? `编辑项目:${p.id}` : null,
    // 清空 = 回到打开时：钱那几格整组放回（带回 只放本人改过的），底和撞车提示一起清
    on清空: () => {
      set钱(p.成交钱 ? { ...开时钱! } : null);
      set底改({});
      set撞(null);
    },
    // 认不出的金额（NaN）不进草稿：JSON 会写成 null，带回再保存就把金额清成 0 / 空（审查 11-20）。换回打开时的值 = 这一格没改
    值: {
      ...d,
      amount: 金额认不出(d.amount) ? p.amount : d.amount,
      级别, 标签, 地址, 详细, 线,
      钱: 钱 && p.成交钱 ? {
        ...钱,
        depositAmount: 金额认不出(钱.depositAmount) ? p.成交钱.depositAmount : 钱.depositAmount,
        contractAmount: 金额认不出(钱.contractAmount) ? p.成交钱.contractAmount : 钱.contractAmount,
        brokerFee: 金额认不出(钱.brokerFee) ? p.成交钱.brokerFee : 钱.brokerFee,
        otherFee: 金额认不出(钱.otherFee) ? p.成交钱.otherFee : 钱.otherFee,
      } : 钱,
      痛点, 合同, 备货, 物流, 单号,
      // 金额和币种本人改过其中一样，就总是一对存：哪一半碰巧和库里现值一样，按格比会漏掉，下次带回就拼错
      预计钱: 改了.includes("amount") ? { amount: 金额认不出(d.amount) ? p.amount : d.amount, currency: d.currency } : null,
      底,
    },
    // 只改了底（跟着改过的格走的）不算打过字
    // 金额那一对里总带着币种这串字：币种和本人看到的不一样才算打过字（只改金额照旧不留）
    算填过: ({ 底: _底, 预计钱: 对, ...改过 }) => 有字(改过) || (!!对 && 对.currency !== 原值.currency),
    带回: (v) => {
      const { 级别: 级, 标签: 签, 地址: 址, 详细: 细, 线: 线2, 钱: 钱2, 痛点: 痛, 合同: 合, 备货: 货2, 物流: 流, 单号: 号, 底: 旧底, 预计钱: 对, ...其余 } = v;
      if (对) Object.assign(其余, 对);
      // 草稿写的时候看到的是什么，带回后还按它比：中间别人改过的，保存时照样拦得住。
      // 没带底的格（旧版本草稿、选过「用现在的」的）拿不准打开时是什么：记 没带底，和库里不一样就当撞车问
      const 名换 = { 级别: ["level"], 标签: ["projTag"], 线: ["业务线"], 地址: ["addrCountry", "addrProvince", "addrCity", "addrDistrict"], 详细: ["location"], 痛点: ["painPoints"], 合同: ["contractStatus"], 备货: ["stockStatus"], 物流: ["logisticsStatus"], 单号: ["trackingNo"], 预计钱: ["amount", "currency"] } as Record<string, string[]>;
      const 带回键 = Object.keys(v).flatMap((k) => (k === "底" || (k === "预计钱" && !对) ? [] : k === "钱" ? Object.keys((钱2 as object | null) ?? {}).filter((x) => !旧底 || x in 旧底) : (名换[k] ?? [k])));
      set底改({ ...Object.fromEntries(带回键.map((k) => [k, 没带底])), ...旧底 });
      // 金额只带回有限数（这一格不会是空：清掉交 0）；别的不带回，留打开时的值
      if ("amount" in 其余 && !(typeof 其余.amount === "number" && Number.isFinite(其余.amount))) delete 其余.amount;
      // 旧草稿没存成对，只记了一半：另一半带回本人当时看到的，不和别人刚换的拼在一起（带回后按一对补存）
      if ("amount" in 其余 && !("currency" in 其余) && typeof 旧底?.currency === "string" && 旧底.currency !== 没带底) 其余.currency = 旧底.currency;
      if ("currency" in 其余 && !("amount" in 其余) && typeof 旧底?.amount === "number") 其余.amount = 旧底.amount;
      if ("备货" in v && !货?.备货只看) set备货(货2 ?? null);
      if ("物流" in v) set物流(流 ?? null);
      if (typeof 号 === "string") set单号(号);
      if ("级别" in v) set级别(级 ?? null);
      if ("标签" in v) set标签(签 ?? null);
      if (址 && typeof 址 === "object") set地址(址);
      if (typeof 细 === "string") set详细(细);
      if ("线" in v) set线(线2 ?? null);
      // 定金、合同金额：有限数或 null（清掉）才带回，别的留现值
      const 可带 = (x: unknown) => x === null || (typeof x === "number" && Number.isFinite(x));
      // 钱这一组草稿里是整份存的：只带回本人改过的那几格（记在 底 里），别的跟现在的
      if (钱2 && typeof 钱2 === "object") set钱((o) => {
        const 带 = Object.fromEntries(Object.entries(钱2).filter(([k, x]) => (!旧底 || k in 旧底) && (!/Amount$|Fee$/.test(k) || 可带(x))));
        return { ...(o ?? 钱2), ...带 };
      });
      if (typeof 痛 === "string") set痛点(痛);
      if ("合同" in v) set合同(合 ?? null);
      if (Object.keys(其余).length) 改(其余 as Partial<typeof d>);
    },
  });
  const 不要了 = () => {
    稿.丢掉();
    onClose();
  };
  // 金额框敲了认不出的字（AmountInput 交 NaN）：框上标红说为什么，保存挡住
  const 钱认不出 = 金额认不出(d.amount) || 金额认不出(钱?.depositAmount) || 金额认不出(钱?.contractAmount) || 金额认不出(钱?.brokerFee) || 金额认不出(钱?.otherFee);
  const 行 = (label: string, el: React.ReactNode) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ marginBottom: 4, color: "var(--text-muted)" }}>{label}</div>
      {el}
    </div>
  );
  return (
    <Modal
      open={open}
      title="编辑项目"
      onCancel={不要了}
      // 保存反馈在按钮里（原型 g.save）：转圈 → 「已保存」✓ 后关框；没存上原因浮在按钮上方、框不关，不弹顶部提示
      footer={(
        <Space>
          <Button onClick={不要了}>取消</Button>
          <WhyOff why={!d.name.trim() ? "先填项目名称，才能保存" : 钱认不出 && 金额重填话} placement="topRight"><SaveButton disabled={!d.name.trim() || 钱认不出} 做={() => 跑给按钮(跑, 保存)} 成了={() => { 稿.存好了(); onClose(); }}>保存</SaveButton></WhyOff>
        </Space>
      )}
    >
      {稿.提示}
      {撞 && (
        <div ref={(el) => el?.scrollIntoView?.({ block: "nearest" })} className="sc-bar-multi"><SchemeBar kind="warn" label="" role="alert" testid="proj-edit-clash">
          下面这几格别人改过，还没保存。逐格选好，再点保存
          {撞.格.map((g) => (
            <div key={g.键们[0]}>
              {g.名}：{g.谁 ? `${g.谁}改过` : "别人改过"}，现在是「{g.话}」
              <Button type="link" size="small" onClick={() => 选定(g.键们, false)}>用我的</Button>
              <Button type="link" size="small" onClick={() => 选定(g.键们, true)}>用现在的</Button>
            </div>
          ))}
        </SchemeBar></div>
      )}
      {行("项目名称", <Input value={d.name} maxLength={项目名上限} showCount onChange={(e) => 改({ name: e.target.value })} />)}
      {p.level !== undefined && 行("项目级别", (
        <Select
          style={{ width: "100%" }}
          aria-label="项目级别"
          allowClear
          placeholder={未选占位}
          value={级别 ?? undefined}
          options={[不填项, ...企业客户级别.map((x) => ({ value: x, label: 企业级别说明[x] }))]}
          onChange={(v?: string) => set级别(去不填(v))}
        />
      ))}
      {p.项目标签 && 行("项目标签", (
        <Select
          style={满宽}
          aria-label="项目标签"
          allowClear
          placeholder={未选占位}
          value={标签 ?? undefined}
          options={[不填项, ...p.项目标签.选项.map((x) => ({ value: x, label: x }))]}
          onChange={(v?: string) => set标签(去不填(v))}
        />
      ))}
      {p.bizLine !== undefined && 行("业务线", (
        <Select<项目线>
          style={{ width: "100%" }}
          aria-label="业务线"
          placeholder="选内贸 / 外贸 / 暂不分配"
          value={(线 ?? undefined) as 项目线 | undefined}
          options={线下拉选项(线锁, p.bizLine)}
          onChange={(v) => set线(v)}
        />
      ))}
      {改负责人 && !独自一人(候选, d.ownerId) && 行("负责人", (
        <Select style={{ width: "100%" }} value={d.ownerId} options={成员选项(候选)} onChange={(v) => 改({ ownerId: v })} />
      ))}
      {行("主联系人", (
        <Select
          style={{ width: "100%" }}
          allowClear
          aria-label="主联系人"
          placeholder={p.主联系人看不到 ? "已设主联系人（你看不到）" : 未选占位}
          value={d.contactId ?? undefined}
          options={[不填项, ...联系人们.map((c) => ({ value: c.id, label: c.position ? `${c.name} · ${c.position}` : c.name }))]}
          onChange={(v?: string) => 改({ contactId: 去不填(v) })}
        />
      ))}
      {行(预计金额名(!!结算), (
        <>
          <Space.Compact style={{ width: "100%" }}>
            <Select style={{ width: 140 }} value={d.currency} options={币种选项()} onChange={(v) => 改({ currency: v })} showSearch optionFilterProp="label" disabled={!!结算?.订单} />
            <AmountInput className="cr-full" aria-label="金额" min={0} currency={d.currency} value={d.amount} onChange={(v) => 改({ amount: v ?? 0 })} disabled={!!结算?.订单} />
          </Space.Compact>
          {结算?.订单 && <div className="muted" data-testid="edit-amount-locked-note">{预计金额置灰原因}</div>}
        </>
      ))}
      {钱 && 行("定金金额", (
        <Space.Compact style={{ width: "100%" }}>
          <Select style={{ width: 140 }} aria-label="定金金额币种" value={钱.depositCurrency} options={币种选项()} onChange={(v) => 改钱({ depositCurrency: v })} showSearch optionFilterProp="label" />
          <AmountInput className="cr-full" aria-label="定金金额" min={0} placeholder="待填写定金金额" currency={钱.depositCurrency} value={钱.depositAmount} onChange={(v) => 改钱({ depositAmount: v })} />
        </Space.Compact>
      ))}
      {钱 && 有合同行 && 行("合同金额", <span className="pc-cell"><span className="num">{金额(钱.contractAmount ?? 0, 钱.contractCurrency)}</span> <span className="pc-k">{合同格有合同话(生效份数(p.合同卡!.合同们))}</span></span>)}
      {钱 && !有合同行 && 行("合同金额", (
        <Space.Compact style={{ width: "100%" }}>
          <Select style={{ width: 140 }} aria-label="合同金额币种" value={钱.contractCurrency} options={币种选项()} onChange={(v) => 改钱({ contractCurrency: v })} showSearch optionFilterProp="label" />
          <AmountInput className="cr-full" aria-label="合同金额" min={0} placeholder="待填写合同金额" currency={钱.contractCurrency} value={钱.contractAmount} onChange={(v) => 改钱({ contractAmount: v })} />
        </Space.Compact>
      ))}
      {钱 && (p.费用显?.居间费 ?? true) && 行("居间费（与合同金额同币种）", <AmountInput className="cr-full" aria-label="居间费" min={0} placeholder="没有可不填" currency={钱.contractCurrency} value={钱.brokerFee} onChange={(v) => 改钱({ brokerFee: v })} />)}
      {钱 && (p.费用显?.其他费用 ?? true) && 行("其他费用（与合同金额同币种）", <AmountInput className="cr-full" aria-label="其他费用" min={0} placeholder="没有可不填" currency={钱.contractCurrency} value={钱.otherFee} onChange={(v) => 改钱({ otherFee: v })} />)}
      {新?.contractStatus !== undefined && 行("合同状态", <Select style={{ width: "100%" }} aria-label="合同状态" allowClear placeholder={未选占位} value={合同 ?? undefined} options={[不填项, ...(新.合同选项 ?? 种子下拉(合同状态们))]} onChange={(v?: string) => set合同(去不填(v))} />)}
      {货 && 行("备货状态", 货.备货只看 ? <span>{状态名(货.备货选项, 货.备货状态) ?? 空值符}</span> : <Select style={满宽} aria-label="备货状态" placeholder={未选占位} value={备货 ?? undefined} {...备货下拉(货.备货选项 ?? 种子下拉(备货状态们), 货.备货只能补)} onChange={(v?: string) => set备货(去不填(v))} />)}
      <StockWhere 话={货?.备货只看 ? 货.备货只看.话 : 货?.备货去哪} />
      {货 && 行("物流状态", <Select style={满宽} aria-label="物流状态" allowClear placeholder={未选占位} value={物流 ?? undefined} options={[不填项, ...货.物流状态.选项.map((v) => ({ value: v, label: v }))]} onChange={(v?: string) => set物流(去不填(v))} />)}
      {货 && 行("物流单号", <Input aria-label="物流单号" maxLength={物流单号上限} placeholder="几个单号用逗号隔开" value={单号} onChange={(e) => set单号(e.target.value)} />)}
      {钱 && 行("需求描述", <Input.TextArea aria-label="需求描述" rows={2} maxLength={成交需求上限} placeholder="客户想买什么、要多少" value={钱.dealDemand} onChange={(e) => 改钱({ dealDemand: e.target.value })} />)}
      {新 && "painPoints" in 新 && 行("痛点标注", <Input.TextArea aria-label="痛点标注" rows={3} maxLength={痛点标注上限} placeholder="客户现在卡在哪、最着急解决什么" value={痛点} onChange={(e) => set痛点(e.target.value)} />)}
      {p.expectedDealAt !== undefined && 行("预计成交日期", (
        <DatePicker
          style={{ width: "100%" }}
          value={d.expectedDealAt ? dayjs(d.expectedDealAt) : null}
          onChange={(v) => 改({ expectedDealAt: v ? v.format("YYYY-MM-DD") : null })}
          placeholder="选一天"
        />
      ))}
      {/* 项目来源（P-删-03，同客户来源）：项目自己的来源有值就锁住只读；空着的可以补一次。服务端 改项目 同样拒换、拒清空 */}
      {渠道们 && 行("项目来源", (
        <>
          <ChannelPicker
            channels={渠道们}
            value={d.channelId ?? null}
            onChange={(v) => 改({ channelId: v })}
            disabled={来源锁着}
            allowClear={!来源锁着}
            placeholder="不填 = 渠道统计跟客户来源走；补了就不能改"
            style={{ width: "100%" }}
            aria-label="项目来源"
          />
          {来源锁着 && <div style={{ marginTop: 4, color: "var(--text-muted)" }}>项目来源记的是这一单从哪个渠道来，建好之后不能改</div>}
        </>
      ))}
      {p.所在地 && 行("所在地", (
        <>
          <AddressInput value={地址} onChange={set地址} />
          {建议 && 线提示 && !线提示.同 && (
            <div data-testid="edit-bizline-hint" style={{ marginTop: 4, color: "var(--text-muted)", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{线提示.话}</span>
              <Button size="small" onClick={() => set线(建议)}>改成{建议}</Button>
            </div>
          )}
        </>
      ))}
      {p.所在地 && 行("详细地址", <Input aria-label="详细地址" placeholder={详细地址提示} maxLength={详细地址上限} value={详细} onChange={(e) => set详细(e.target.value)} />)}
      {行("备注", <Input.TextArea rows={3} maxLength={备注上限} showCount value={d.remark} onChange={(e) => 改({ remark: e.target.value })} />)}
    </Modal>
  );
}

/**
 * 项目组：谁在组里、各自什么角色。能管项目的人加人、换角色、移出；团队版拉进来就算进组。
 * 企业版（10-26）= 发邀请，对方在项目列表上点同意才进组；没接受的可以再邀一次；组长 = 项目负责人
 */
export function ProjectTeamCard({
  projectId, 组员们, 角色们, 在职, 能改, 能加 = 能改, 忙, 企业版 = false, 组长, 能申请 = false, 申请中 = false, 被邀请 = false, 待批,
}: {
  projectId: string;
  组员们: 组员[];
  角色们: 角色[];
  在职: 可选成员[];
  能改: boolean;
  /** 能往组里拉人（默认 = 能改；企业版项目组员也能拉，V3.5.1） */
  能加?: boolean;
  忙: boolean;
  /** 旧接口留着（11-15 起项目组改就地反馈，不再经页面的 跑 弹提示） */
  跑?: 跑法;
  企业版?: boolean;
  组长?: string;
  /** 销售教练可点「申请入组」；申请中 = 已交、等负责人批（12-03） */
  能申请?: boolean;
  申请中?: boolean;
  /** 负责人已邀请我：不给申请按钮，提示去同意（项目列表顶上或通知里） */
  被邀请?: boolean;
  /** 等批的入组申请（只有能改组员的人拿得到）：名单上方一行一条，同意 / 拒绝 */
  待批?: { id: string; name: string; createdAt: string }[];
}) {
  const 视图中 = useViewAs();
  const router = useRouter();
  const [加谁, set加谁] = useState<string | undefined>();
  const [加角色, set加角色] = useState<string | undefined>();
  /**
   * 就地反馈（dt.team，不弹顶部提示）：刚邀请 / 刚加的人先在名单里摆一行（企业版带「已邀请」），刷新回来换成真的；
   * 没成的原因写在那一行（或加人那一排）下面
   */
  const [刚加, set刚加] = useState<{ userId: string; name: string }[]>([]);
  const [话, set话] = useState<{ 行: string; 话: string } | null>(null);
  const [我忙, set我忙] = useState(false);
  const 在忙 = 忙 || 我忙;
  const [写理由, set写理由] = useState<string | null>(null);
  // 通过时附的一句，按申请记（T-1853）
  const [附, set附] = useState<Record<string, string>>({});
  const 同意入组 = (id: string) => { const 句 = 附[id]?.trim(); return 句 ? 批项目入组申请(id, true, undefined, 句) : 批项目入组申请(id, true); };
  const 做 = async (行: string, f: () => Promise<{ ok: boolean; error?: string }>): Promise<{ ok: boolean; error?: string }> => {
    set我忙(true);
    set话(null);
    try {
      const r = await f();
      if (!r.ok) set话({ 行, 话: r.error ?? "没改成，请稍后再试" });
      else router.refresh();
      return r;
    } catch (出错) {
      set话({ 行, 话: 动作出错话(出错, "没改成，请稍后再试") });
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    } finally {
      set我忙(false);
    }
  };
  const 真组员 = new Set(组员们.map((m) => m.userId));
  const 还没回来 = 刚加.filter((x) => !真组员.has(x.userId));
  const 在组 = new Set([...组员们.filter((m) => !(企业版 && m.inviteStatus === "DECLINED")).map((m) => m.userId), ...还没回来.map((x) => x.userId)]);
  const 可加 = 在职.filter((u) => !在组.has(u.id));

  return (
    // 设计语言 D5 · M11-a：折叠的卡都写条数。口径和「提成（N）」一样 = 人数、含组长（#403 审查）：
    // 在组的人（拒了邀请的不算，邀请中的算）+ 组长一位
    <Card title={计数题("项目组", 在组.size + (企业版 && 组长 ? 1 : 0))}>
      {/*
        11-23 排版：组长和组员同一种行（.proj-info-row 的行高、左右留白），名字从卡里字段名那一列的左边起（和「客户资料」字段名齐）；
        名字 + 状态标签（组长 / 已邀请 / 没接受）在左，操作（角色、移出）靠右；一行放不下时操作整组落到名字下一行，名字不被挤截。
        没选角色的下拉写「选角色」，不出空框；改不了的不摆下拉，有角色就写角色名
      */}
      {企业版 && 组长 && (
        <div className="proj-info-row pd-team-row pd-team-lead">
          <span className="pd-team-who"><span className="pd-team-name" title={组长}>{组长}</span><Tag>项目负责人</Tag></span>
        </div>
      )}
      {/* 入组申请（12-03）：教练申请进组，负责人在这里批；7 天没批自动作废 */}
      {!!待批?.length && 待批.map((x) => (
        <div key={`apply-${x.id}`} className="pd-team-row-wrap">
          <div className="proj-info-row pd-team-row">
            <span className="pd-team-who"><Tooltip title={x.name}><span className="pd-team-name">{x.name}</span></Tooltip><Tag>申请入组</Tag></span>
            {!视图中 && <ApproveNote 值={附[x.id] ?? ""} 改={(v) => set附((m) => ({ ...m, [x.id]: v }))} 忙={在忙} />}
            <span className="pd-team-ops">
              {!视图中 && <><Button size="small" disabled={在忙} onClick={() => set写理由(x.id)}>拒绝</Button>
              <Button size="small" type="primary" disabled={在忙} onClick={() => void 做(`apply-${x.id}`, () => 同意入组(x.id))}>同意</Button></>}
            </span>
          </div>
          {写理由 === x.id && !视图中 && <RejectReasonRow 忙={在忙} 交={(t) => void 做(`apply-${x.id}`, () => 批项目入组申请(x.id, false, t))} 取消={() => set写理由(null)} />}
          {话?.行 === `apply-${x.id}` && <div role="alert" className="cd-task-err">{话.话}</div>}
        </div>
      ))}
      {组员们.length === 0 && !还没回来.length && !待批?.length && <div style={{ color: "var(--text-muted)", marginBottom: 8 }}>还没有拉人进项目组</div>}
      {组员们.map((m) => {
        const 角色名 = m.roleId ? 角色们.find((r) => r.id === m.roleId)?.name : undefined;
        return (
          <div key={m.id} className="pd-team-row-wrap">
            <div className="proj-info-row pd-team-row">
              <span className="pd-team-who">
                <span className="pd-team-name" title={m.name}>{m.name}</span>
                {邀请说法[m.inviteStatus] && <Tag>{邀请说法[m.inviteStatus]}</Tag>}
              </span>
              {能改 ? (
                <span className="pd-team-ops">
                  <Select
                    className="pd-team-role"
                    size="small"
                    allowClear
                    placeholder="选角色"
                    aria-label={`${m.name}的角色`}
                    disabled={在忙}
                    value={m.roleId ?? undefined}
                    options={角色选项(角色们, m.roleId)}
                    onChange={(v) => void 做(m.id, () => 换项目组员角色(m.id, v ?? null))}
                  />
                  <InlineConfirm 问={`把${m.name}移出项目组`} 是="移出" 做={() => 做(m.id, () => 移出项目组员(m.id))}>
                    <Button size="small" type="text" danger disabled={在忙}>移出</Button>
                  </InlineConfirm>
                </span>
              ) : (
                角色名 && <span className="pd-team-ops pd-team-role-t" title={角色名}>{角色名}</span>
              )}
            </div>
            {话?.行 === m.id && <div role="alert" className="cd-task-err">{话.话}</div>}
          </div>
        );
      })}
      {/* 刚邀请 / 刚加的：刷新回来前先摆上（企业版写「已邀请」） */}
      {还没回来.map((x) => (
        <div key={`new-${x.userId}`} className="proj-info-row pd-team-row is-new">
          <span className="pd-team-who"><span className="pd-team-name" title={x.name}>{x.name}</span><Tag role="status">{企业版 ? "已邀请" : "已加进来"}</Tag></span>
        </div>
      ))}
      {/* 邀请区两行（11-23）：第一行选人占满宽，占位「选择同事」整句露出；第二行角色下拉 + 邀请 */}
      {能加 && (
        <div className="pd-team-add">
          <Select
            className="pd-team-add-who"
            placeholder={可加.length ? "选择同事" : "在职成员都在组里了"}
            aria-label="要加进项目组的成员"
            disabled={!可加.length || 在忙}
            showSearch
            optionFilterProp="label"
            // 键盘：打字筛、↑↓ 挑、Enter 选中；选中后 Tab 到「角色」「邀请」再 Enter
            notFoundContent="没有这个名字的在职成员"
            value={加谁}
            options={成员选项(可加)}
            onChange={(v) => {
              set加谁(v);
              // 拒绝过的人再邀：角色默认带上次邀请时选的（B5-4）
              const 上次 = 企业版 ? 再邀默认角色(组员们, 角色们, v) : undefined;
              if (上次) set加角色(上次);
            }}
          />
          <div className="pd-team-add-row">
            <Select className="pd-team-add-role" allowClear placeholder="角色" aria-label="新组员的角色" disabled={在忙} value={加角色} options={角色选项(角色们)} onChange={set加角色} />
            <WhyOff why={!在忙 && !加谁 && (可加.length ? "先选要加进来的同事" : "在职成员都在组里了")}><Button
              disabled={!加谁 || 在忙}
              onClick={async () => {
                if (!加谁) return;
                const 谁 = 在职.find((u) => u.id === 加谁);
                const r = await 做("加", () => 加项目组员(projectId, 加谁, 加角色 ?? null));
                if (r.ok) {
                  if (谁) set刚加((x) => [...x.filter((y) => y.userId !== 谁.id), { userId: 谁.id, name: 谁.name }]);
                  set加谁(undefined);
                  set加角色(undefined);
                }
              }}
            >
              {企业版 ? "邀请" : "加进来"}
            </Button></WhyOff>
          </div>
        </div>
      )}
      {话?.行 === "加" && <div role="alert" className="cd-task-err">{话.话}</div>}
      {被邀请 && (
        <div className="pd-team-add"><span style={灰字}>你已收到这个项目的入组邀请，在项目列表顶上或通知里点「同意」就进组</span></div>
      )}
      {/* 销售教练（含叠在别的角色上的）：看得到、不在组的项目上申请入组，负责人收到通知后批（12-03） */}
      {能申请 && (
        <div className="pd-team-add">
          {申请中 ? (
            <>
              <span style={灰字}>已申请，等项目负责人批准（7 天没处理会自动作废）</span>
              <InlineConfirm 问="撤回后负责人不用再处理，要进组得重新申请" 是="撤回申请" 中性 做={() => 做("申请", () => 撤回项目入组申请(projectId))}>
                <Button size="small" disabled={在忙}>撤回申请</Button>
              </InlineConfirm>
            </>
          ) : (
            <Button disabled={在忙} onClick={() => void 做("申请", () => 申请入项目组(projectId))}>申请入组</Button>
          )}
          {话?.行 === "申请" && <div role="alert" className="cd-task-err">{话.话}</div>}
        </div>
      )}
    </Card>
  );
}
