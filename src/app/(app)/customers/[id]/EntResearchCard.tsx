"use client";

/**
 * 企业版客户详情左栏的「客户背调」卡（2026-11-12）。左栏窄（约 240–300），三种样子：
 *
 *   没背调过   一句说明 +「开始背调」：点了直接跑（点按钮本身就是确认，同记录页按钮 10-16 用户），不经对话、不先开弹框
 *   进行中     第几步 / 共 6 步、这一步在做什么 + 等待计时（AiWait）；任务挂在 ai-jobs 上（research:<客户>），切走再回来还在。
 *              别人（或我另一个标签页）在跑：写谁在跑，不给再发起（服务端同样按客户锁着，ent-limits.ts）
 *   有结果     真实性灯、相关性分、五项基本信息（国家 / 城市、成立、规模、主营、官网，一行放不下省略号、悬停看全文）、
 *              更新时间和发起人；「看完整报告」开右侧宽抽屉（ResearchCard 整份报告和来源）；「重新背调」先确认一句（占今天 1 次）
 *
 * 结果是服务端跑完自动存的（EntCustomerResearch，lib/research/ent-store.ts），这里只读最新一行。
 * 谁能发起由页面算好传进来（能发起：能编辑这位客户的人，只读 / 只读管理员 / 切换视图都不行），服务端发起时再判一遍
 */
import { useEffect, useMemo, useState } from "react";
import { App, Button, Card, Drawer, Grid, Tooltip } from "antd";
import { useBusiness } from "@/lib/business-client";
import { useJob, clearJob } from "@/lib/ai-jobs";
import { runStream, cancelStream, type StreamJob } from "@/lib/ai-stream";
import { useCopy } from "@/lib/clipboard";
import AiWait from "@/components/AiWait";
import ResearchCard from "@/components/research/ResearchCard";
import ResearchRun, { type 背调答案 } from "@/components/research/ResearchRun";
import ResearchPerson from "@/components/research/ResearchPerson";
import { 企业客户背调, 背调价目 } from "@/lib/research/actions";
import { 客户背调对象, 对象说明, type 客户档案 } from "@/lib/research/subject";
import { 报告文本 } from "@/lib/research/report";
import { 阶段表 } from "@/lib/research/types";
import type { 背调状态 } from "@/lib/research/state";
import type { Turn } from "@/lib/home-thread";
import { dayjs } from "@/lib/utils";
// 样式（ent-rs-*）在 research.css，跟 ResearchCard 一起进来

type 卡数据 = Awaited<ReturnType<typeof 企业客户背调>>;

const 灯名 = { green: "可信", yellow: "留意", red: "高危", gray: "没法判断" } as const;
const 五项 = [
  { key: "country", label: "国家 / 城市" },
  { key: "founded", label: "成立" },
  { key: "size", label: "规模" },
  { key: "business", label: "主营" },
  { key: "site", label: "官网" },
] as const;

/** 跑到第几步（1–6）、这一步叫什么：第一个还没做完的那一步 */
export function 当前步(s: 背调状态 | undefined): { 第: number; 名: string } {
  if (!s) return { 第: 1, 名: 阶段表[0].label };
  const i = 阶段表.findIndex((x) => s.stages[x.id].status !== "done");
  const k = i < 0 ? 阶段表.length - 1 : i;
  return { 第: k + 1, 名: 阶段表[k].label };
}

export default function EntResearchCard({
  customerId,
  customerName,
  档案,
  能发起,
}: {
  customerId: string;
  customerName: string;
  档案?: Omit<客户档案, "name">;
  /** 能编辑这位客户（页面按 ent-store.ts 能发起客户背调 算的）：不能的只看历史，不摆发起按钮 */
  能发起: boolean;
}) {
  const b = useBusiness();
  const { modal } = App.useApp();
  const 拷 = useCopy();
  const 屏 = Grid.useBreakpoint();
  const 键 = `research:${customerId}`;
  const 找人键 = `${键}:person`;
  const job = useJob<StreamJob<背调答案>>(键);
  const 找人job = useJob(找人键);
  const 对象 = useMemo(() => 客户背调对象({ name: customerName, ...档案 }, b.fields.school), [customerName, 档案, b.fields.school]);
  const [数据, set数据] = useState<卡数据 | null>(null);
  const [抽屉, set抽屉] = useState<null | "报告" | "过程">(null);
  const [接着, set接着] = useState<Turn["接着"]>();
  const 跑着 = job?.status === "loading" || 找人job?.status === "loading";

  // 上次背调、有没有人在跑：挂上取一次，自己的任务跑完 / 出错再取（跑完服务端已经存好了）
  useEffect(() => {
    let 活 = true;
    企业客户背调(customerId).then((r) => 活 && set数据(r)).catch(() => {});
    return () => {
      活 = false;
    };
  }, [customerId, job?.status]);
  // 别人在跑：隔一会儿再看一眼（跑完就能看到结果）
  const 别人在跑 = !跑着 && !!数据?.在跑;
  useEffect(() => {
    if (!别人在跑) return;
    const id = window.setInterval(() => void 企业客户背调(customerId).then(set数据).catch(() => {}), 15_000);
    return () => window.clearInterval(id);
  }, [别人在跑, customerId]);

  const 公司 = 接着?.候选.公司 ?? (对象.种类 === "公司" ? 对象.公司 : customerName);
  const 开跑 = () => {
    clearJob(键);
    clearJob(找人键);
    set接着(undefined);
    if (对象.种类 === "找人") return set抽屉("过程"); // 没公司：先按名字和电话找公司，在抽屉里点选
    runStream<背调答案>(键, { mode: "research", company: 公司, customerId }, undefined, { 名: `背调 ${公司}`.slice(0, 18), 去: `/customers/${customerId}` });
  };
  const 重新背调 = async () => {
    const 价 = await 背调价目().catch(() => null);
    const 剩 = 价 && 价.可用 ? 价.还剩 : null;
    modal.confirm({
      title: "重新背调这位客户？",
      content: `会占今天 1 次背调额度${剩 != null ? `（今天还剩 ${剩} 次）` : ""}，跑完替换卡上的结果，以前的背调还留着。`,
      okText: "重新背调",
      cancelText: "算了",
      okButtonProps: { disabled: 剩 === 0 },
      onOk: 开跑,
    });
  };

  // 卡上摆哪一份：自己刚跑完、服务端没存上（存失败）时用任务里的；否则用存下的最新一行
  const 刚跑的 = job?.status === "done" && !job.value?.answer?.存了 ? job.value?.answer?.research : undefined;
  const 上次 = 刚跑的 ? { 状态: 刚跑的, at: new Date().toISOString(), 谁: "我", 不完整: !!刚跑的.done?.不完整 } : 数据?.上次 ? { 状态: 数据.上次.状态, at: 数据.上次.at, 谁: 数据.上次.谁, 不完整: !!数据.上次.用量.不完整 } : null;
  const 出错 = job?.status === "error" && !(job.value?.answer?.research ?? job.value?.research) ? job.error : 找人job?.status === "error" ? 找人job.error : undefined;
  const 能点 = 能发起 && 对象.种类 !== "不够" && !跑着 && !别人在跑;
  const 发起说明 = 对象.种类 === "不够" ? 对象.原因 : undefined;

  let 身: React.ReactNode;
  if (跑着) {
    const 步 = 当前步(job?.value?.research ?? job?.value?.answer?.research);
    身 = (
      <div className="ent-rs-run" aria-live="polite">
        <div className="ent-rs-step">
          {找人job?.status === "loading" ? "先按名字和电话找公司" : `第 ${步.第} / ${阶段表.length} 步 · ${步.名}`}
        </div>
        <AiWait className="ent-rs-wait" 在做={`背调 ${公司}`} 起={(job ?? 找人job)!.startedAt} 慢于秒={90} 附注="可以先离开这页" />
        <div className="ent-rs-acts">
          <Button size="small" type="link" onClick={() => set抽屉("过程")}>看过程</Button>
          {job?.status === "loading" && <Button size="small" type="link" onClick={() => cancelStream(键)}>停下</Button>}
        </div>
      </div>
    );
  } else if (别人在跑) {
    身 = (
      <div className="ent-rs-run">
        <div className="ent-rs-step">{数据!.在跑!.我 ? "你在另一个页面正在背调这位客户" : `${数据!.在跑!.谁}正在背调这位客户`}</div>
        <div className="ent-rs-meta">{dayjs(数据!.在跑!.at).format("HH:mm")} 开始，跑完这里自动显示结果</div>
      </div>
    );
  } else if (上次) {
    const s = 上次.状态;
    const 真 = s.真实性;
    const 分 = s.评分?.分;
    身 = (
      <div className="ent-rs-sum">
        <div className="ent-rs-tags">
          {真 ? (
            <span className={`rs-light rs-light-${真.总灯}`} title={真.总字}>
              <span className="rs-dot" aria-hidden />
              真实性{灯名[真.总灯]}
            </span>
          ) : (
            <span className="rs-light">真实性没核成</span>
          )}
          <span className="ent-rs-score" title={s.评分?.信息不足 ? "信息不足，仅供参考" : "和我们的相关性"}>
            相关性 <b>{分 == null ? "—" : 分}</b>
            {分 != null && <span className="ent-rs-of"> / 100</span>}
          </span>
          {上次.不完整 && <span className="rs-pill rs-pill-part">材料不全</span>}
        </div>
        <dl className="ent-rs-fields">
          {五项.map((f) => {
            const v = s.fields[f.key]?.value;
            return (
              <div key={f.key} className="ent-rs-field">
                <dt>{f.label}</dt>
                <dd className="ent-rs-v" title={v || undefined}>{v || <span className="muted">没查到</span>}</dd>
              </div>
            );
          })}
        </dl>
        <div className="ent-rs-meta">
          {dayjs(上次.at).format("YYYY-MM-DD HH:mm")} · {上次.谁}发起
        </div>
        <div className="ent-rs-acts">
          <Button size="small" type="primary" ghost onClick={() => set抽屉("报告")}>看完整报告</Button>
          {能发起 && (
            <Tooltip title={发起说明}>
              <Button size="small" disabled={!能点} onClick={() => void 重新背调()}>重新背调</Button>
            </Tooltip>
          )}
        </div>
      </div>
    );
  } else {
    身 = (
      <div className="ent-rs-empty">
        <div className="ent-rs-note">
          {能发起
            ? 发起说明 ?? `上网查这位${b.customer}的基本面、真实性、相关性和风险，几分钟出一份报告，存在这里。`
            : "还没有背调记录"}
        </div>
        {能发起 && (
          <Button size="small" type="primary" disabled={!能点} onClick={开跑}>开始背调</Button>
        )}
      </div>
    );
  }

  return (
    <Card className="rec-mod ent-rs-card" title="客户背调" aria-label="客户背调">
      {出错 && !跑着 && (
        <div className="ent-rs-err" role="alert">
          <span>{出错}</span>
          <Button size="small" type="link" onClick={() => { clearJob(键); clearJob(找人键); }}>知道了</Button>
        </div>
      )}
      {身}
      <Drawer
        open={抽屉 !== null}
        onClose={() => set抽屉(null)}
        title={`客户背调 · ${公司}`}
        /* antd 6 里 Drawer 的 width 废了，宽度改在 wrapper 上给；窄屏占满 */
        styles={{ wrapper: { width: 屏.md ? 680 : "100%" } }}
        destroyOnHidden
      >
        {抽屉 === "报告" && 上次 ? (
          <ResearchCard
            s={上次.状态}
            running={false}
            actions={
              <div className="rs-actions">
                <button type="button" className="rs-btn" onClick={() => void 拷(报告文本(上次.状态), "报告已复制")}>复制报告</button>
              </div>
            }
          />
        ) : 抽屉 === "过程" ? (
          job || 接着 || 对象.种类 === "公司" ? (
            <ResearchRun jobKey={键} company={公司} 对象={接着 ? `背调 ${接着.候选.公司} · 联系人 ${customerName}` : 对象.种类 === "公司" ? 对象说明(对象) : undefined} customer={{ id: customerId, name: customerName }} 接着={接着} 直接开跑 任务去={`/customers/${customerId}`} onCancel={() => set抽屉(null)} />
          ) : 对象.种类 === "找人" ? (
            <ResearchPerson
              jobKey={找人键}
              名={对象.名}
              电话={对象.电话}
              直接开跑
              onPick={(c, runId, 证据, 出现) => set接着({ runId, 人: { 名: 对象.名, 电话: 对象.电话 }, 候选: c, 出现, 证据 })}
              onCancel={() => set抽屉(null)}
              任务去={`/customers/${customerId}`}
            />
          ) : null
        ) : null}
      </Drawer>
    </Card>
  );
}
