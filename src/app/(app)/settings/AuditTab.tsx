"use client";

import { 更多动作叫法 } from "./audit-words";
import { useCallback, useState } from "react";
import { Table, Tag, Typography, Button, Pagination, type TableProps } from "antd";
import DataListCards, { 全列手机卡 } from "@/components/DataListCards";
import type { 列 } from "@/components/DataList";
import { useNarrow } from "@/lib/roster";
import { dayjs } from "@/lib/utils";
import { 明细文字 } from "@/lib/audit-detail";
import { useBusiness } from "@/lib/business-client";
import { AI明细行们 } from "./audit-ai-detail";
import AuditProfileUndo from "./AuditProfileUndo";
import AuditCustomerFilter from "./AuditCustomerFilter";
import AuditFeeMore from "./AuditFeeMore";
import { 结算底价名 } from "@/lib/project-core/settle-names";

/** 设置 · 操作日志：每一次改动的记录，只增不改不删。最近 200 条由 SettingsBody 取好传进来 */

export type AuditRow = {
  id: string;
  at: string;
  userName: string;
  action: string;
  entity: string;
  summary: string;
  detail: string | null;
};

/** 动作与对象的中文叫法，日志里直接显示英文没人看得懂 */
const ACTION_LABEL: Record<string, string> = {
  ...更多动作叫法,
  create: "新建", update: "修改", delete: "删除", assign: "转派",
  convert: "转化", deactivate: "停用", reactivate: "恢复", password: "改密码", device_revoke: "退出机器", ai_use: "AI", ai_call: "AI 调用明细", ai_apply: "确认 AI 建议", ai_helpful: "AI 建议反馈", ai_undo: "撤销 AI 建议", ai_reply_copy: "复制建议回复", credit_leak: "AI 点数漏记", credit_member_cap: "成员月上限",
  pool: "放回公海", "admin-release": "管理员退回公海", "release-cap-approve": "批准退回公海申请", "release-cap-reject": "驳回退回公海申请", claim: "领取", import: "导入", merge: "合并",
  restore: "从回收站恢复", purge: "彻底删除", sync: "同步", export: "导出", handover: "离职交接",
  // 教练主题（11-17）
  reply: "回复", close: "关闭", "pool-close": "进公海自动关闭", "coach-nod": "认可", "coach-nod-undo": "撤回认可", "coach-edit": "改一句",
  // 主动放弃（豁免）（11-20，32H）
  giveup: "豁免",
  // 超时自动转满 3 次后提醒直属上级的去重留痕（12-03）
  "overdue-cap-notified": "超时转满已提醒",
  "overdue-no-taker": "超时没人接已提醒",
  // 出口 C 没建、待补建记录没写成（11-23，P-公海-15：整份记录在明细里，补建照它）
  unbuilt_failed: "待补建没写成",
  // 合并客户第一批（11-25）：合并客户 / 合成联系人记 merge，撤回记 merge-undo；项目换客户在项目、两位客户上各一条
  "merge-undo": "撤回合并", "project-move-customer": "项目换客户", "project-move-customer-undo": "撤销换客户",
  // 项目「已开票」勾选（12-15 第三批，packs/finance/lib/invoiced.ts 已开票动作们）
  invoice: "标已开票", "invoice-undo": "取消已开票标记", "invoice-amount": "改可开票金额", "invoice-create": "录发票", "invoice-update": "改发票", "recon-money": "照核对表改合同金额 / 居间费", "recon-payment": "照核对表改回款", "recon-import": "导入核对表", "recon-undo": "撤回核对表导入", "invoice-void": "作废发票", "invoice-wish": "改开票状态", "invoice-ask": "提开票申请", "invoice-ask-withdraw": "撤回开票申请", "invoice-ask-return": "退回开票申请", "refund-confirm": "确认退款", "refund-void": "作废退款单", "refund-restore": "恢复作废的退款单", "refund-revoke": "撤销退款确认", "fee-field-value": "改费用字段金额",
  // 财务管理·结算（金额第一刀，lib/project-core/settle-words.ts 结算动作们）
  "settle-fill": "填结算", "settle-confirm": "确认结算", "settle-revoke": "撤销结算确认", "settle-exit": "退出订单退回结算确认", "settle-invoiced": "改已开票金额", "settle-base": `补${结算底价名}`, "settle-revoke-commission": "撤销结算退回已更正提成", "commission-formula": "改提成公式", "commission-autofix": "配比例补固定提成", "settle-migrate": "结算-历史迁移", "settle-migrate-revert": "结算-历史迁移撤回",
  // 项目「提成已线下结清」标记（E-564，packs/finance/lib/commission-offline.ts）
  "commission-offline": "标提成已线下结清", "commission-offline-undo": "撤销提成已线下结清",
  "share-confirm-ask": "申请项目待确认", "share-confirm-approve": "同意项目成立", "share-confirm-reject": "拒绝项目", "share-confirm-expire": "项目确认超时作废",
  "commission-pending-offline": "待判定 → 提成线下结清", "commission-pending-system": "待判定 → 提成系统算",
  // 项目「金额待核」切换（E-658 二，lib/project/amount-pending.ts）
  "amount-pending": "标金额待核", "amount-pending-off": "取消金额待核",
  // 合并客户第二批 2b（11-26）：跨负责人合并申请，两家客户上各一条（lib/enterprise/merge-request.ts）
  "merge-request": "发合并申请", "merge-approve": "同意合并", "merge-reject": "拒绝合并", "merge-request-withdraw": "撤回合并申请",
  "merge-request-void": "合并申请失效", "merge-request-done": "合并申请通过",
  // 疑似重复清单（12-15 第三批 C）：标 / 撤「不是同一个人」，两家客户上各一条（lib/enterprise/dupe-groups.ts）
  "not-dupe": "标不是同一个人", "not-dupe-undo": "撤销不是同一个人",
  // 项目改阶段 / 节点时清掉已固定的实际提成（commission-db.ts 直接写 auditLog，不走 recordAudit）
  "clear-commission": "清提成",
  // 应用场景包的总留痕（P2-L3k，settings/scene-pack-actions.ts；对象仍是 Setting、entityId scenePack）
  "scene-pack": "应用场景包", "scene-pack-undo": "撤回场景包",
  // 公海捞取记法（1215A-07，lib/enterprise/pool-way.ts）：客户 / 项目的分配方式因公海领走、分走（及撤销）而变，原值在摘要里
  "pool-way": "分配方式变更（公海）",
};
/** 同一个动作按对象另起叫法：项目合并（第二批 2a，project-merge.ts 在两个项目上各记一条 merge / merge-undo）和客户合并分开 */
const ACTION_LABEL_BY_ENTITY: Record<string, Record<string, string>> = {
  Project: { merge: "合并项目", "merge-undo": "撤回合并项目", "merge-undo-notice": "通知原负责人" },
};
/** 企业版叫「退回公海」（T-0947），别的版本照原字 */
const 企业动作叫法 = (action: string, entity: string) => (action === "pool" ? "退回公海" : 通用动作叫法(action, entity));
const 通用动作叫法 = (action: string, entity: string) => ACTION_LABEL_BY_ENTITY[entity]?.[action] ?? ACTION_LABEL[action] ?? action;
const ENTITY_LABEL: Record<string, string> = {
  EntProjectNote: "项目进程",
  InboundCommunicationIngest: "飞书消息",
  EntRequiredBlock: "必填拦截记录", EntRepeatTodo: "重复咨询待办", EntRepeatCreateGate: "二次新建审批", EntRepeatEntry: "重复咨询录入记录",
  Customer: "学员", Contract: "签约", Lead: "线索", User: "成员", Channel: "渠道", Setting: "系统设置", Ai: "AI 功能", Device: "机器",
  Opportunity: "商机", Contact: "联系人", FollowUp: "沟通记录", Task: "待办", FollowPlan: "跟进计划",
  // 订单 / 供应商表 2026-10-29 删了，老日志里还有这两类对象，叫法留着
  TradeOrder: "订单", Supplier: "供应商",
  // 企业版（2026-10-26 验收 #17：对象一栏露出英文 Project）
  Project: "项目", ProjectMember: "项目组成员", ProjectRole: "项目角色", ProjectExceptionCategory: "异常分类", Attachment: "附件", followup: "沟通记录",
  EntImportBatch: "企业版导入", EntDept: "部门", EntCompanyDays: "公司放假补班日", EntImportantDays: "重要日子提醒", EntSnapshot: "数据快照", EntMember: "成员", EntPostHandover: "岗位接任", EntLeadQuota: "分配上限", EntLeadAssign: "线索分配", EntBlocker: "卡点",
  EntCommission: "提成", EntLeadVerify: "线索验证",
  // 2026-11-03 D6-2：这几类原来直接露英文表名；新加 recordAudit 记得补（tests/audit-labels 守着）
  EntBlockerReason: "阻碍原因", EntProjectPayment: "回款", EntDictItem: "字典", EntOrgSync: "通讯录同步", EntConn: "连接设置",
  EntChannelMain: "主渠道", EntDupeHit: "重复客户处理", EntCoachTopic: "教练主题", EntCoachRecording: "点评录音", EntScript: "话术", EntScriptScene: "话术场景", EntPlaybook: "打法", EntRecordingStar: "录音加精", EntSkillScore: "能力打分",
  // 合并台账导出（12-02，lib/enterprise/merge-ledger.ts）
  EntCustomerMerge: "合并台账", ReconSheet: "财务核对表", EntChannelCredit: "渠道归属名单", EntChannelCreditOk: "协助奖确认",
};
const 是补画像 = (r: AuditRow) => r.action === "ai_apply" && !!r.detail && r.detail.includes('"画像"');

const ACTION_COLOR: Record<string, string> = {
  create: "success", update: "processing", delete: "error",
  assign: "cyan", convert: "default", deactivate: "warning", reactivate: "default", password: "default", ai_use: "purple", ai_apply: "green", ai_helpful: "default", ai_undo: "default",
  pool: "default", claim: "cyan", "pool-way": "cyan", merge: "geekblue", restore: "green", purge: "error", export: "magenta",
  "merge-undo": "default", "project-move-customer": "geekblue", "project-move-customer-undo": "default",
  invoice: "default", "invoice-undo": "default", "invoice-amount": "orange", "fee-field-value": "orange",
  "settle-fill": "default", "settle-confirm": "green", "settle-revoke": "warning", "settle-exit": "default", "settle-invoiced": "default", "settle-base": "default", "settle-revoke-commission": "warning", "commission-formula": "default", "commission-autofix": "default", "settle-migrate": "default", "settle-migrate-revert": "warning",
  "share-confirm-ask": "default", "share-confirm-approve": "green", "share-confirm-reject": "error", "share-confirm-expire": "default",
  "commission-offline": "default", "commission-offline-undo": "default", "commission-pending-offline": "default", "commission-pending-system": "green",
  "amount-pending": "default", "amount-pending-off": "default",
  "merge-request": "geekblue", "merge-approve": "green", "merge-reject": "warning", "merge-request-withdraw": "default", "merge-request-void": "default", "merge-request-done": "geekblue",
};

/** 导出 = 设置 →「导出记录」：同一张表只放导出那几条，抬头换成导出的说法（11-03） */
export default function AuditTab({ logs, 更早 = null, 导出 = false, 范围, 查客户 = false }: { logs: AuditRow[]; /** 费用字段改动还有更早的：最老一条已显示的 at / id（给了才出「加载更早的」） */ 更早?: { at: string; id: string } | null; 导出?: boolean; /** 企业版操作日志页：出「客户编号」筛选（批量操作按客户查） */ 查客户?: boolean; /** 销售管理只看自己 + 下属（E-490 第 3 条），说明里写明 */ 范围?: "自己和下属" }) {
  const b = useBusiness(), 动作叫法 = 查客户 ? 企业动作叫法 : 通用动作叫法; // 查客户 = 企业版
  const [更多, set更多] = useState<AuditRow[]>([]);
  // 去重只看现在显示着的：设置页刷新后被挤出最近 200 条的，要能从「加载更早的」加回来（T-0881）
  const 追加 = useCallback((行们: AuditRow[]): number => {
    const 有 = new Set([...logs, ...更多].map((r) => r.id));
    const 新 = 行们.filter((r) => !有.has(r.id) && !!有.add(r.id));
    if (新.length) set更多((c) => [...c, ...新.filter((r) => !c.some((x) => x.id === r.id))]);
    return 新.length;
  }, [logs, 更多]);
  // 全部行合并后按时间新到旧排一次（同刻 id 大的在前）
  const 全部行 = [...logs, ...更多.filter((r) => !logs.some((l) => l.id === r.id))].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  /** 补画像那条展开后取到的实际可撤态 → 底部「状态」行（audit-ai-detail.ts 状态句） */
  const [撤态, set撤态] = useState<Record<string, string>>({});
  const 报状态 = useCallback((id: string, 句: string) => set撤态((c) => (c[id] === 句 ? c : { ...c, [id]: 句 })), []);
  // 明细和列：电脑表格、手机卡共用一份
  const 展开 = {
                  // 明细平时折起来，要追细节时再展开
                  // 内容列一行省略号只露前半句，所以每条都能展开：首行是完整摘要（可折行），其下才是「键：值」明细（11-29 E-541）
                  rowExpandable: (r) => !!(r.summary || r.detail),
                  expandedRowRender: (r) => (
                    <div className="audit-detail">
                      {是补画像(r) && <AuditProfileUndo id={r.id} 报状态={报状态} />}
                      <div className="audit-detail-sum">{r.summary}</div>
                      {AI明细行们(r, 撤态[r.id]) ? <div>{AI明细行们(r, 撤态[r.id])!.join("\n")}</div> : 明细文字(r.detail)}
                    </div>
                  ),
  } satisfies TableProps<AuditRow>["expandable"];
  const 列们: NonNullable<TableProps<AuditRow>["columns"]> = [
                  {
                    title: "时间",
                    dataIndex: "at",
                    // 一行 YYYY-MM-DD HH:mm（11-29 客户要求），悬停到秒。宽度：最宽的 Linux 字体（DejaVu Sans 14px）实测 127 + 单元格内边距 16 + 余量 9 = 152
                    width: 152,
                    render: (v: string) => (
                      <span className="audit-at" title={dayjs(v).format("YYYY-MM-DD HH:mm:ss")}>
                        {dayjs(v).format("YYYY-MM-DD HH:mm")}
                      </span>
                    ),
                  },
                  {
                    title: "操作人",
                    dataIndex: "userName",
                    width: 96,
                    // 只留名字、不放头像圆圈：头像取名字最后一字，「管理员」「系统」这类不是人名的会显示成「员」「统」（11-29 E-540）
                    render: (v: string) => <span className="audit-who" title={v}>{v}</span>,
                  },
                  {
                    title: "动作",
                    dataIndex: "action",
                    // 最长的标签「撤销不是同一个人」8 字：8×14 + 标签内边距 14 + 单元格内边距 16 = 142，取 144
                    width: 144,
                    // 只放动作标签，不再另起一行放对象类型（11-29 E-541：悬在下面像残留）；对象类型留在悬停提示里
                    render: (v: string, r: AuditRow) => (
                      <span className="audit-act" title={r.entity === "Customer" ? b.customer : ENTITY_LABEL[r.entity] ?? r.entity}>
                        <Tag color={ACTION_COLOR[v] ?? "default"} style={{ margin: 0 }}>
                          {动作叫法(v, r.entity)}
                        </Tag>
                      </span>
                    ),
                  },
                  // 一行、放不下省略号，悬停看全（11-04 用户：「一行显示不下的用... 但是悬浮要做好」）
                  { title: "内容", dataIndex: "summary", ellipsis: true, render: (v: string) => <span title={v}>{v}</span> },
  ];
  const 窄 = useNarrow("(max-width: 767px)");
  const [开着, set开着] = useState<string[]>([]);
  const [页, set页] = useState(1);
  const 本页 = 全部行.slice((页 - 1) * 20, 页 * 20);
  // 手机：一条一张卡（列表页同一套手机卡），每列都在、不横着切；明细点「详情」展开
  const 卡列 = [
    ...列们,
    { title: "", key: "act", render: (_: unknown, r: AuditRow) => 展开.rowExpandable(r) ? <Button data-set-id="audit.row.detail" type="link" size="small" className="lt-hit" aria-expanded={开着.includes(r.id)} onClick={() => set开着((c) => (c.includes(r.id) ? c.filter((x) => x !== r.id) : [...c, r.id]))}>{开着.includes(r.id) ? "收起" : "详情"}</Button> : null },
  ] as unknown as 列<AuditRow>[];
  const 出卡 = 窄 && 全部行.length > 0;
  return (
    <>
              <Typography.Paragraph type="secondary" style={{ marginBottom: 14 }}>
                {导出 ? "谁、什么时候导出了哪张表、多少行。" : `${b.customer}等业务数据的修改会记录在这里。`}
                {导出 ? "每导出一次记一条，展开看当时的筛选条件。只有系统管理员看得到，此处显示最近 200 条。" : 范围 ? "只显示你和你的下属的操作，只能看、不能导出；记录只增不改不删。此处显示最近 200 条。" : "记录只增不改不删，成员被停用或删除后其历史操作仍然保留。此处显示最近 200 条。"}
              </Typography.Paragraph>
              {查客户 && !导出 && <AuditCustomerFilter 动作叫法={企业动作叫法} />}
              {出卡 ? (
                <div className="audit-cards" data-set-id={导出 ? "exports.table" : "audit.table"}>
                  <DataListCards<AuditRow> 行={本页} 卡={全列手机卡(卡列, { 名: "at", 节点: "action", 操作: "act" })} 列={卡列} 亮={[]} 去={() => {}} 展开={{ expandedRowKeys: 开着, expandedRowRender: 展开.expandedRowRender }} />
                  <Pagination current={页} total={全部行.length} pageSize={20} showSizeChanger={false} hideOnSinglePage onChange={set页} />
                </div>
              ) : <Table<AuditRow> data-set-id={导出 ? "exports.table" : "audit.table"}
                rowKey="id"
                size="middle"
                dataSource={全部行}
                // 留个底：手机上（scroll x=560）内容那列还有 168 宽（560-152-96-144），再扣展开列约 48 后约 120，放不下就在框里横滚；1024 的设置页正文约 670，不滚
                scroll={{ x: 560 }}
                pagination={{ pageSize: 20, showSizeChanger: false }}
                locale={{ emptyText: 导出 ? "还没有人导出过" : "还没有任何操作记录" }}
                expandable={展开}
                // 时间一行、动作和对象并一格（10-27）：设置弹窗里不用左右拖，内容那列多留宽度
                columns={列们}
              />}
      {更早 && !导出 && <AuditFeeMore key={更早?.id} 起点={更早} 追加={追加} />}
    </>
  );
}
