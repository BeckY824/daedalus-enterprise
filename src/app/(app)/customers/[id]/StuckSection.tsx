"use client";

/** 抽屉和右栏里的「找卡点」（T-1151）：列出最多 3 条卡在哪，点「记到项目」带着预填开现有登记框，人自己保存 */
import { useState } from "react";
import { App, Button, Dropdown } from "antd";
import { SearchOutlined } from "@/components/icons";
import AiStatus from "@/components/AiStatus";
import AiCost, { useAiOutOfCredits } from "@/components/AiCost";
import { WhyOff } from "@/components/SchemeC";
import { AI用完话 } from "@/lib/disabled-why";
import { AI流错误码 } from "@/lib/ai-stream-codes";
import { useJob } from "@/lib/ai-jobs";
import { runStream, type StreamJob } from "@/lib/ai-stream";
import { useBusiness } from "@/lib/business-client";
import type { 卡点默认 } from "@/lib/project/blocker-rules";
import { PublishBlockerModal } from "../../projects/BlockerPanel";
import { 卡点登记料Action } from "../../projects/blocker-actions";
import type { 卡点线索 } from "./stuck-ai";

type 答 = { stuck: 卡点线索[] };
type 开着的 = { 线索: 卡点线索; 沟通id: string; 默认: 卡点默认; 原因们: string[] };

export default function StuckSection({ customerId, 叫, fingerprint, 能记 }: { customerId: string; 叫: string; fingerprint: string; /** 只读账号、切换别人视角 = false：能看，不摆「记到项目」 */ 能记: boolean }) {
  const b = useBusiness();
  const { message } = App.useApp();
  const AI已用完 = useAiOutOfCredits();
  const key = `stuck:${customerId}:${fingerprint}`;
  const job = useJob<StreamJob<答>>(key);
  const [开, set开] = useState<开着的 | null>(null);
  if (!b.projectMode) return null;

  const loading = job?.status === "loading";
  const 错 = job?.status === "error" ? job.error ?? "调用失败" : null;
  const 打断了 = 错 === "已取消";
  const 们 = job?.status === "done" ? job.value?.answer?.stuck : undefined;
  const 找 = () => {
    if (AI已用完) return;
    runStream<答>(key, { mode: "stuck", customerId }, undefined, { 名: `${叫} 的找卡点`, 去: `/customers/${customerId}` });
  };
  const 记 = async (线索: 卡点线索, 沟通id: string) => {
    const r = await 卡点登记料Action();
    if (!r.ok) return void message.error(r.error);
    set开({ 线索, 沟通id, 默认: r.默认, 原因们: r.原因们 });
  };
  const steps = (job?.value?.steps ?? []).map((s) =>
    错 && s.status === "running" ? { ...s, status: 打断了 ? ("done" as const) : ("error" as const), detail: 打断了 ? "被打断" : s.detail } : s,
  );

  return (
    <div className="u-mt2">
      <WhyOff why={AI已用完 && AI用完话}>
        <Button size="small" icon={<SearchOutlined />} onClick={找} loading={loading} disabled={loading || AI已用完}>
          找卡点
          <AiCost />
        </Button>
      </WhyOff>

      {(loading || 错) && (
        <AiStatus
          steps={steps}
          态={loading ? "running" : 打断了 ? "interrupted" : "error"}
          起={job?.startedAt}
          ms={job?.status === "error" && job.endedAt ? job.endedAt - job.startedAt : undefined}
          客户={b.customer}
          原因={错 ?? undefined}
          超时={job?.status === "error" && job.code === AI流错误码.超时}
          onRetry={AI已用完 ? undefined : 找}
          compact
        />
      )}

      {们 && !们.length && <div className="u-mt2">最近的沟通里没看到明显的卡点</div>}
      {们?.map((x, i) => (
        <div key={i} className="rec-ai-draft u-mt2">
          <div className="rec-ai-draft-t">{x.话}</div>
          <div>{x.日期}「{x.原话}」</div>
          {能记 && (
            x.不能记 ? (
              <div>{x.不能记 === "没项目" ? "先建项目" : "项目里还没有沟通，先记一条"}</div>
            ) : x.可记.length > 1 ? (
              <Dropdown trigger={["click"]} menu={{ items: x.可记.map((p) => ({ key: p.项目id, label: p.项目名 })), onClick: ({ key: id }) => void 记(x, x.可记.find((p) => p.项目id === id)!.沟通id) }}>
                <Button size="small" type="link">记到项目</Button>
              </Dropdown>
            ) : (
              <Button size="small" type="link" onClick={() => void 记(x, x.可记[0].沟通id)}>记到项目</Button>
            )
          )}
        </div>
      ))}

      {开 && (
        <PublishBlockerModal
          key={`${开.沟通id}:${开.线索.话}`}
          followUpId={开.沟通id}
          默认={开.默认}
          原因们={开.原因们}
          预填={{ 键: 开.线索.话, type: 开.线索.类型, impact: 开.线索.影响, reasons: 开.线索.原因, resourceRequest: 开.线索.资源 }}
          onClose={() => set开(null)}
        />
      )}
    </div>
  );
}
