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
import { runStream, type StreamJob } from "@/lib/agent/ai-stream";
import { useBusiness } from "@/lib/business-client";
import { useMe } from "@/lib/me-client";
import { useViewAs } from "@/components/ViewAsContext";
import type { 卡点默认 } from "@/lib/project-core/blocker-rules";
import { PublishBlockerModal } from "@/components/project/BlockerPanel";
import { 卡点登记料Action } from "@/actions/blocker-actions";
import type { 卡点线索 } from "./stuck-ai";

type 答 = { stuck: 卡点线索[] };
const 不能记话: Record<NonNullable<卡点线索["不能记"]>, string> = {
  没项目: "先建项目",
  无可记: "没有你能记的项目",
  不归我: "项目不归你跟，只有项目负责人或系统管理员能记卡点",
  公海: "项目在公海里，先领取再记卡点",
  没沟通: "项目里还没有沟通，先记一条",
  停用: "你的角色现在不能记卡点",
};
const 别处话 = "原话来自别的沟通，会挂在该项目最近一条";
type 可记 = 卡点线索["可记"][number];
/** 找到的卡点里已经记过的那几条 -> 记到了哪个项目，换成一句话，免得同一条记两次。和找到的结果用同一个键、一样留在页面内存里：离开再回来还在，重找一遍就清 */
const 记过表 = new Map<string, Record<string, string>>();
type 开着的 = { 钮: string; 线索: 卡点线索; 项: 可记; 默认: 卡点默认; 原因们: string[] };

export default function StuckSection({ customerId, 叫, fingerprint, 能记 }: { customerId: string; 叫: string; fingerprint: string; /** 只读账号、切换别人视角 = false：能看，不摆「记到项目」 */ 能记: boolean }) {
  const b = useBusiness();
  const { message } = App.useApp();
  const AI已用完 = useAiOutOfCredits();
  // 结果只在内存里：换账号、切换视图换一个键，上一个身份找到的不带过来
  const 我 = useMe();
  const 视图中 = useViewAs();
  const key = `stuck:${我?.id ?? ""}:${视图中 ? "看" : "本"}:${customerId}:${fingerprint}`;
  const job = useJob<StreamJob<答>>(key);
  const 记过 = 记过表.get(key) ?? {};
  const [开, set开] = useState<开着的 | null>(null);
  const [取中, set取中] = useState<string | null>(null);
  const [, 重画] = useState(0);
  if (!b.projectMode) return null;

  const loading = job?.status === "loading";
  const 错 = job?.status === "error" ? job.error ?? "调用失败" : null;
  const 打断了 = 错 === "已取消";
  const 们 = job?.status === "done" ? job.value?.answer?.stuck : undefined;
  const 找 = () => {
    if (AI已用完) return;
    记过表.delete(key);
    runStream<答>(key, { mode: "stuck", customerId }, undefined, { 名: `${叫} 的找卡点`, 去: `/customers/${customerId}` });
  };
  const 记 = async (线索: 卡点线索, 项: 可记, 钮: string) => {
    set取中(钮);
    try {
      const r = await 卡点登记料Action();
      if (!r.ok) return void message.error(r.error);
      if (!r.默认) return void message.error("你现在记不了卡点");
      set开({ 钮, 线索, 项, 默认: r.默认, 原因们: r.原因们 });
    } catch {
      message.error("没打开，请检查网络后重试");
    } finally {
      set取中(null);
    }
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
      {们?.map((x, i) => {
        const 钮 = `${i}:${x.话}`;
        const 单 = x.可记.length === 1 ? x.可记[0] : null;
        return (
          <div key={i} className="rec-ai-draft u-mt2">
            <div className="rec-ai-draft-t">麦麦概括：{x.话}</div>
            <div>{x.日期}「{x.原话}」</div>
            {能记 && (
              记过[钮] ? (
                <div>已记到「{记过[钮]}」</div>
              ) : x.不能记 ? (
                <div>{不能记话[x.不能记]}</div>
              ) : !单 ? (
                <Dropdown trigger={["click"]} menu={{ items: x.可记.map((p) => ({ key: p.项目id, label: !p.别处 ? `${p.项目名}（原话在这）` : p.项目名 })), onClick: ({ key: id }) => void 记(x, x.可记.find((p) => p.项目id === id)!, 钮) }}>
                  <Button size="small" type="link" loading={取中 === 钮}>记到项目</Button>
                </Dropdown>
              ) : (
                <>
                  <Button size="small" type="link" loading={取中 === 钮} onClick={() => void 记(x, 单, 钮)}>记到「{单.项目名}」</Button>
                  {单.别处 && <div>{别处话}</div>}
                </>
              )
            )}
          </div>
        );
      })}

      {开 && (
        <PublishBlockerModal
          key={`${开.项.沟通id}:${开.线索.话}`}
          followUpId={开.项.沟通id}
          默认={开.默认}
          原因们={开.原因们}
          沟通们={[开.项.沟通]}
          说明={`记到「${开.项.项目名}」${开.项.别处 ? `。${别处话}` : ""}`}
          预填={{ 键: 开.线索.话, type: 开.线索.类型, impact: 开.线索.影响, reasons: 开.线索.原因, resourceRequest: 开.线索.资源 }}
          on存好={() => { 记过表.set(key, { ...记过表.get(key), [开.钮]: 开.项.项目名 }); 重画((n) => n + 1); }}
          onClose={() => set开(null)}
        />
      )}
    </div>
  );
}
