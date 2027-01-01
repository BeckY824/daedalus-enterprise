"use client";

import { useViewAs } from "@/components/ViewAsContext";
import { useState, type ReactNode } from "react";
import { WhyOff } from "@/components/SchemeC";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Input, Modal, Space, Table, Typography } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import EmptyBlock from "@/components/EmptyBlock";
import ApproveNote from "@/components/ApproveNote";
import type { ColumnsType } from "antd/es/table";
import { PageHead } from "@/components/ui";
import PageBack from "@/components/PageBack";
import { dayjs } from "@/lib/utils";
import { 退回原因带判断 } from "@/lib/enterprise/return-judge-core";
import { 批准放回, 驳回放回 } from "../../customers/pool-actions";
import { 批准结果话 } from "./result-text";

/** 「批准选中 / 驳回选中」灰着的原因（T-0456） */
const 没勾话 = "先勾选要批的申请";

type 行 = { id: string; userId: string; 申请人: string; kind: "customer" | "project"; targetId: string; 名称: string; reason: string | null; 线索判断?: string | null; 代退?: boolean; createdAt: string; day: string };
type 记录行 = { day: string; userId: string; 姓名: string; 条数: number; 客户: number; 项目: number };
const 省略 = { ellipsis: true } as const;

/** 放回公海审批：一张表，勾几条整批批 / 驳回，也可以逐条点。名称、人名可能很长：固定列宽 + 省略号，窄屏不横向溢出 */
export default function ReleaseApprovalView({ 行们, 上限, 记录 = null, 划转 = null }: { 行们: 行[]; 上限: number; 记录?: 记录行[] | null; 划转?: ReactNode }) {
  const 视图中 = useViewAs();
  const router = useRouter();
  const [选, set选] = useState<string[]>([]);
  const [忙, set忙] = useState(false);
  const [话, set话] = useState<{ 型: "success" | "error" | "warning"; 字: string } | null>(null);
  const [驳, set驳] = useState<string[] | null>(null);
  const [理由, set理由] = useState("");
  const [附言, set附言] = useState<Record<string, string>>({}); // 键：行 id；"批" = 批准选中共用的那一句
  const 稿 = useFormDraft({ 键: 驳 ? `驳回放回:${[...驳].sort().join(",")}` : null, 开: !!驳, 值: { 理由 }, 带回: (v) => { if (v.理由 !== undefined) set理由(v.理由); } });

  /** 这几条里有上级代退的：线索在原负责人名下，不在申请人名下（T-0965） */
  const 有代退 = (ids: string[]) => 行们.some((r) => r.代退 && ids.includes(r.id));
  const 归 = 行们.some((r) => r.代退) ? "原负责人" : "他";

  const 批 = async (ids: string[], 键: string) => {
    if (!ids.length || 忙) return;
    set忙(true);
    const r = await 批准放回(ids, 附言[键]).catch(() => ({ ok: false as const, error: "没办成，网络可能断了，再点一次" }));
    set忙(false);
    if (!r.ok) return set话({ 型: "error", 字: r.error });
    set话({ 型: r.没成.length ? "warning" : "success", 字: 批准结果话(r.批了, r.没成) });
    set附言({});
    set选([]);
    router.refresh();
  };
  const 驳回 = async () => {
    if (!驳 || 忙) return;
    set忙(true);
    const r = await 驳回放回(驳, 理由).catch(() => ({ ok: false as const, error: "没办成，网络可能断了，再点一次" }));
    set忙(false);
    if (!r.ok) return set话({ 型: "error", 字: r.error });
    set话({ 型: "success", 字: 有代退(驳) ? "已驳回，线索仍在原负责人名下，已通知申请人和原负责人" : "已驳回，线索仍在申请人名下，已通知他" });
    稿.存好了();
    set驳(null);
    set理由("");
    set选([]);
    router.refresh();
  };

  const 列: ColumnsType<行> = [
    { title: "申请人", dataIndex: "申请人", ...省略 },
    { title: "类型", dataIndex: "kind", render: (k: string) => (k === "customer" ? "客户" : "项目") },
    // 列宽在 18-nav-mobile.css（宽屏固定列宽、窄屏自适应，不写行内宽度，样式才盖得住）；窄屏（≤767）藏掉类型 / 退回原因 / 申请时间三列，三样并进名称格第二行（原因放最后，太长只截它）（.ls-release-sub，宽屏不显示），见 18-nav-mobile.css
    { title: "名称", dataIndex: "名称", ...省略, onCell: (r) => ({ title: r.名称 }), render: (v: string, r) => (<><span>{v}</span><span className="ls-release-sub">{`${r.kind === "customer" ? "客户" : "项目"} · ${dayjs(r.createdAt).format("MM-DD HH:mm")} · ${退回原因带判断(r.reason, r.线索判断 ?? null) ?? "—"}`}</span></>) },
    { title: "退回原因", dataIndex: "reason", ...省略, render: (v: string | null, r) => 退回原因带判断(v, r.线索判断 ?? null) ?? "—" },
    { title: "申请时间", dataIndex: "createdAt", render: (v: string) => dayjs(v).format("YYYY-MM-DD HH:mm") },
    {
      title: "", key: "op", render: (_, r) => (
        <Space size={4} wrap>
          <Button size="small" disabled={忙} onClick={() => set驳([r.id])}>驳回</Button>
          <Button size="small" type="primary" disabled={忙} onClick={() => void 批([r.id], r.id)}>批准</Button>
          <div style={{ display: "flex", width: "100%" }}><ApproveNote 值={附言[r.id] ?? ""} 改={(v) => set附言((x) => ({ ...x, [r.id]: v }))} 忙={忙} /></div>
        </Space>
      ),
    },
  ];

  return (
    <div className="ls-release-approval wmod-page wmod-ctl">
      <PageHead 返回={<PageBack href="/pool" 文字="返回公海" testid="release-approval-back" />} title="退回公海审批" />
      {划转}
      <div className="wmod-stack">
      <Typography.Paragraph type="secondary">{上限 > 0 ? `同事单日退回公海超过 ${上限} 条，超出的要你审批后才进公海；批准前线索仍在${归}名下。批准后按${归 === "他" ? "他" : "申请人"}的名义放进公海，驳回则线索留在${归}名下。` : `退回公海不限条数；这里只留下限额时期挂起的旧申请，批准后按申请人的名义放进公海，驳回则线索留在${归}名下。`}</Typography.Paragraph>
      {话 && <Alert type={话.型} showIcon closable onClose={() => set话(null)} message={话.字} />}
      <Card size="small" className="wmod">
        {行们.length === 0 ? <EmptyBlock title="没有等你审批的退回" hint={划转 ? undefined : "申请可能已转给 TA 现在的上级，或已经处理过"} /> : (
          <>
            {!视图中 && <Space className="ls-release-ops">
              <WhyOff why={!选.length && 没勾话}><Button disabled={!选.length || 忙} onClick={() => set驳(选)}>驳回选中</Button></WhyOff>
              <WhyOff why={!选.length && 没勾话}><Button type="primary" disabled={!选.length || 忙} onClick={() => void 批(选, "批")}>批准选中（{选.length}）</Button></WhyOff>
            </Space>}
            {!视图中 && !!选.length && <div className="ls-release-ops" style={{ display: "flex" }}><ApproveNote 值={附言["批"] ?? ""} 改={(v) => set附言((x) => ({ ...x, 批: v }))} 忙={忙} /></div>}
            <Table<行> className="ls-release-main" rowKey="id" size="small" pagination={false} tableLayout="fixed" columns={视图中 ? 列.filter((c) => c.key !== "op") : 列} dataSource={行们} rowSelection={视图中 ? undefined : { selectedRowKeys: 选, onChange: (k) => set选(k as string[]) }} />
          </>
        )}
      </Card>
      {记录 && (
        <Card id="return-log" size="small" title="退回记录（近 30 天含今天，每人每天退回公海的条数，含待审批的旧单）" className="wmod">
          <Table<记录行> className="ls-release-log" rowKey={(r) => `${r.day}|${r.userId}`} size="small" pagination={{ pageSize: 20, hideOnSinglePage: true }} tableLayout="fixed" locale={{ emptyText: "近 30 天没有退回记录" }} dataSource={记录}
            columns={[
              { title: "日期", dataIndex: "day" },
              { title: "负责人", dataIndex: "姓名", ...省略 },
              { title: "退回条数", dataIndex: "条数" },
              { title: "其中客户", dataIndex: "客户" },
              { title: "其中项目", dataIndex: "项目" },
            ]} />
        </Card>
      )}
      </div>
      <Modal open={!!驳} title={`驳回 ${驳?.length ?? 0} 条退回公海申请`} okText="驳回" okButtonProps={{ loading: 忙, disabled: !理由.trim() }} onCancel={() => { 稿.丢掉(); set驳(null); set理由(""); }} onOk={() => void 驳回()}>
        <div className="ls-release-ops">{驳 && 有代退(驳) ? "线索会留在原负责人名下，你写的理由会发给申请人和原负责人。" : "线索会留在申请人名下，你写的理由会发给他。"}</div>
        {稿.提示}
        <Input.TextArea rows={3} maxLength={200} showCount value={理由} onChange={(e) => set理由(e.target.value)} placeholder="写一句驳回理由（必填）" aria-label="驳回理由" />
      </Modal>
    </div>
  );
}
