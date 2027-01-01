"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Input, Alert, Typography, Tooltip, Dropdown } from "antd";
import { ThunderboltOutlined, ReloadOutlined, CopyOutlined, ArrowUpOutlined, DownOutlined, EditOutlined, FormOutlined, LockOutlined } from "@/components/icons";
import { motion, AnimatePresence } from "motion/react";
import type { CustomerBrief, BriefRecord } from "@/lib/ai-draft";
import { useBusiness } from "@/lib/business-client";
import { 视图只读话 } from "@/lib/biz-core/view-as-words";
import { useJob, setJobValue, clearJob, getJob } from "@/lib/ai-jobs";
import { runStream, type StreamJob } from "@/lib/agent/ai-stream";
import AiStatus from "@/components/AiStatus";
import { AI流错误码 } from "@/lib/ai-stream-codes";
import AiWait from "@/components/AiWait";
import BriefBody from "./BriefBody";
import StuckSection from "./StuckSection";
import AiCost, { useAiMeter, useAiOutOfCredits } from "@/components/AiCost";
import { WhyOff } from "@/components/SchemeC";
import { AI用完话 } from "@/lib/disabled-why";
import { 起草, 草稿键, useCopyDraft, type 草稿类 } from "@/components/draft-jobs";
import { 起草语言们, 起草语气们, type 起草语言, type 起草语气 } from "@/lib/draft-style";
import { useLocalPref } from "@/lib/local-pref";
import type { 客户档案 } from "@/lib/research/subject";
import { useCustomerResearch } from "./useCustomerResearch";
import type { 最近背调结果 } from "@/lib/research/latest";
import { 真回车 } from "@/lib/enter-key";

type BriefAnswer = { brief: CustomerBrief; records: BriefRecord[] };

/**
 * 记录页右栏的 AI 面板：打开谁，它就已经读完了谁。
 *
 * 所有调用都挂在进程内任务表（ai-jobs）上，不挂在组件 state 上：
 * 切去别的页面再回来，转圈还在转、结果还在。简报走 /api/ai/stream，过程一步步可见；
 * 结果另外按「客户 + 时间线指纹」缓存进 sessionStorage，整页刷新也不重复调模型。
 */
export default function AiPanel({
  customerId,
  customerName,
  显示名,
  档案,
  fingerprint,
  signed,
  hasRecords,
  on记跟进,
  on填进沟通,
  简报叫 = "简报",
  企业版,
  不背调 = false,
  背调另放 = false,
  上次背调,
  AI写不了话,
}: {
  customerId: string;
  /** 客户全称（企业版可能空着）：只给背调认对象用 */
  customerName: string;
  /** 界面上叫这位（11-19 企业版全称选填：客户显名）；不给 = 用全称 */
  显示名?: string;
  /** 背调查谁看它（lib/research/subject.ts）：有公司查公司、客户名当联系人；没公司按电话先找公司。不给就只有客户名 */
  档案?: Omit<客户档案, "name">;
  /** 时间线指纹：跟进条数 + 最新一条时间，用来判断缓存是否还新鲜 */
  fingerprint: string;
  signed: boolean;
  hasRecords: boolean;
  /** 背调卡上「记一条跟进」：就地打开记录页的跟进表单（RecordView 给） */
  on记跟进?: () => void;
  /** 起草好的话术带进新建跟进；不给 = 只读，不摆「填进沟通」 */
  on填进沟通?: (文: string) => void;
  /** 企业版叫「智能总结」（10-27 会议：「将简报功能名称改为智能总结」），别的版本照旧叫简报 */
  简报叫?: string;
  /**
   * 企业版：和外贸一样不摆「起草转介绍邀请」（转介绍分佣链是教培那一套）。
   * 不给时按 简报叫 认——记录页只在企业版（只用项目）才传「智能总结」，开关关着时一定是「简报」
   */
  企业版?: boolean;
  /** 企业版项目模式客户页不摆背调按钮（定稿 P5 待定 14 红框）；以前存下的背调摘要照样能看 */
  不背调?: boolean;
  /** 企业版客户页：背调整段交给右栏「客户背调」卡（CustomerResearchCard），AI 面板里一点不摆（P14 第 5 条） */
  背调另放?: boolean;
  /** 详情页渲染时带下来的上一次背调（11-22 C3，useCustomerResearch 的 上次初值）；不给 = 进页自己取 */
  上次背调?: 最近背调结果;
  /** U218：服务端 AI写不了 的话（只读账号 / 切换视图），输入框下常显一行 */
  AI写不了话?: string | null;
}) {
  const b = useBusiness();
  const 企业 = 企业版 ?? 简报叫 === "智能总结";
  /** 摆不摆「起草转介绍邀请」：签了约、且不是企业版（外贸由记录页传 signed 时已排除） */
  const 能邀转介绍 = signed && !企业;
  // 自己 Key、付费、自部署的人不花次数，那句「会用掉 1 次」对他们不成立（lib/ai-meter.ts）
  const { 计次 } = useAiMeter();
  const AI已用完 = useAiOutOfCredits();
  const briefKey = `brief:${customerId}:${fingerprint}`;
  const askKey = `brief-q:${customerId}`;

  const briefJob = useJob<StreamJob<BriefAnswer>>(briefKey);
  const askJob = useJob<StreamJob<BriefAnswer> & { question?: string }>(askKey);
  const wakeupJob = useJob<string>(草稿键("wakeup", customerId));
  const inviteJob = useJob<string>(草稿键("invite", customerId));
  const [q, setQ] = useState("");
  /* 背调（lib/research）整段在 useCustomerResearch：企业版客户页把它单拎成一张卡（P14 第 5 条），这里就不摆 */
  const 背调 = useCustomerResearch({ customerId, customerName, 显示名, 档案, on记跟进, 能发起: !不背调, 开: !背调另放, 上次初值: 上次背调 });
  const 叫 = 显示名 || customerName;

  /** 侧栏那条「AI 任务」认这个：叫什么、点了回哪儿 */
  const 标签 = useMemo(() => ({ 名: `${叫} 的${简报叫}`, 去: `/customers/${customerId}` }), [叫, customerId, 简报叫]);

  function regenerate() {
    if (AI已用完) return;
    clearJob(askKey);
    clearJob(briefKey);
    runStream<BriefAnswer>(briefKey, { mode: "brief", customerId }, undefined, 标签);
  }
  function ask(question: string) {
    if (AI已用完) return;
    runStream<BriefAnswer>(askKey, { mode: "brief", customerId, question }, question, { 名: `问 ${叫}：${question.slice(0, 12)}`, 去: `/customers/${customerId}` });
  }

  // 简报生成完写进 sessionStorage；首次进入有缓存就直接用
  useEffect(() => {
    if (briefJob?.status === "done" && briefJob.value?.answer) {
      try {
        sessionStorage.setItem(briefKey, JSON.stringify(briefJob.value.answer));
      } catch {
        /* 存不了就不存 */
      }
    }
  }, [briefJob, briefKey]);

  /**
   * 进这一页**不自动生成简报**（2026-09-18 改）。
   *
   * 原来是打开一位学员就先去问一次 AI。看着贴心，实际是：随手点开三个人看看电话，
   * 三次调用就没了——而免费额度一个月只有 30 次。翻记录和问 AI 是两件事，
   * 前者是每天几十次的动作，后者是"我要准备这一通电话了"。
   *
   * 这里只做一件免费的事：把这一版记录**之前已经生成过**的简报从缓存里捞回来
   * （key 里带 fingerprint，记录变了就自然落空）。要新的，点按钮。
   */
  useEffect(() => {
    if (!hasRecords || getJob(briefKey)) return;
    try {
      const raw = sessionStorage.getItem(briefKey);
      if (raw) setJobValue<StreamJob<BriefAnswer>>(briefKey, { steps: [], answer: JSON.parse(raw) as BriefAnswer });
    } catch {
      /* 读不到就等人点「生成简报」 */
    }
  }, [briefKey, hasRecords]);

  /*
    起草的语言和语气（输入框底下那两枚芯片，2026-10-02 照毛玻璃原型）：外贸客户多半不说中文，
    原来起草出来一律是中文微信。选过的记在这台电脑上，下一位客户接着用
  */
  const [语言, set语言] = useLocalPref<起草语言>("draft.lang", "自动");
  const [语气, set语气] = useLocalPref<起草语气>("draft.tone", "随和");
  const doDraft = (kind: 草稿类) => 起草(kind, customerId, "从记录页发起", { 语言, 语气 });
  const 复制 = useCopyDraft();

  // 有追问就显示追问的结果，否则显示简报本身
  const shown = askJob ?? briefJob;
  const loading = shown?.status === "loading";
  /* 没记录这句还用黄条说；调用出错改由状态条说（「停在第 N 步：原因」+ 重试），不再两处各说一遍 */
  const 无记录 = !hasRecords ? `该${b.customer}还没有任何沟通记录，暂时没有可提炼的内容` : null;
  const 调用错 = shown?.status === "error" ? shown.error ?? "调用失败" : null;
  const 打断了 = 调用错 === "已取消";
  const result = shown?.status === "done" ? shown.value?.answer : undefined;
  // 出错 / 打断时还挂着 running 的那一步：打断算做完（写「被打断」），出错标成停在这一步。和首页 TurnView 同一套
  const steps = (shown?.value?.steps ?? []).map((s) =>
    调用错 && s.status === "running" ? { ...s, status: 打断了 ? ("done" as const) : ("error" as const), detail: 打断了 ? "被打断" : s.detail } : s,
  );
  /** 重试走原来那条路：追问就再问一遍同一句，简报就重新生成 */
  const 重试 = () => (askJob && shown === askJob && askJob.meta ? ask(askJob.meta) : regenerate());

  return (
    <div className="rec-ai">
      <div className="rec-ai-head">
        <span className="rec-ai-title">
          {/* 没生成过就别说「已读完」——那是句还没发生的话 */}
          <ThunderboltOutlined /> {result ? `AI 已读完 ${叫} 的记录` : `AI 可以读 ${叫} 的记录`}
        </span>
        {(result || loading) && (
          <Tooltip title={`重新生成${简报叫}`}>
            <Button size="small" type="text" icon={<ReloadOutlined spin={loading} />} onClick={regenerate} disabled={loading || !hasRecords || AI已用完} aria-label={简报叫}>
              {简报叫}
              <AiCost />
            </Button>
          </Tooltip>
        )}
        {背调.按钮}
      </div>

      {背调.区}

      {hasRecords && (loading || steps.length > 0 || 调用错) && (
        <AiStatus
          steps={steps}
          态={loading ? "running" : 打断了 ? "interrupted" : 调用错 ? "error" : "done"}
          起={shown?.startedAt}
          ms={shown?.value?.ms ?? (shown?.status === "error" && shown.endedAt ? shown.endedAt - shown.startedAt : undefined)}
          客户={b.customer}
          原因={调用错 ?? undefined}
          超时={shown?.status === "error" && shown.code === AI流错误码.超时}
          onRetry={AI已用完 ? undefined : 重试}
          compact
        />
      )}

      {/* 还没生成过：摆一颗按钮，不替人做决定。点了才花那一次额度 */}
      {hasRecords && !loading && !result && !调用错 && (
        <div className="rec-ai-idle">
          <WhyOff why={AI已用完 && AI用完话}><Button type="primary" size="small" icon={<ThunderboltOutlined />} onClick={regenerate} disabled={AI已用完}>
            生成{简报叫}
          </Button></WhyOff>
          <span>读完这位{b.customer}的全部跟进，给一段故事线和下一步建议。{计次 && "会用掉 1 次 AI 额度。"}</span>
        </div>
      )}

      {hasRecords && 简报叫 === "智能总结" && <StuckSection key={`${customerId}:${fingerprint}`} customerId={customerId} 叫={叫} fingerprint={fingerprint} 能记={!AI写不了话} />}

      <AnimatePresence mode="wait">
        {!loading && 无记录 && (
          <motion.div key="error" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <Alert type="warning" showIcon title={无记录} />
          </motion.div>
        )}
        {!loading && result && (
          <motion.div key={`brief-${shown?.meta ?? ""}-${result.brief.story.slice(0, 12)}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ marginTop: 8 }}>
            {shown?.meta && (
              <div className="rec-ai-q">
                问：{shown.meta}
                <a style={{ marginLeft: 8 }} onClick={() => clearJob(askKey)}>
                  回到{简报叫}
                </a>
              </div>
            )}
            <BriefBody brief={result.brief} records={result.records} />
          </motion.div>
        )}
      </AnimatePresence>

      {/*
        一个框：上面问一句，下面一排芯片——起草什么、用什么语言、什么语气，最右边是发送。
        芯片是「起草」的参数，不影响「问一句」（问答按你提问的语言答）。
      */}
      <div className={`rec-composer${!hasRecords ? " off" : ""}`}>
        <Input
          variant="borderless"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`问一句，比如"下次该怎么谈报价"`}
          maxLength={200}
          disabled={!hasRecords}
          aria-label={`问 AI 关于 ${叫} 的事`}
          onPressEnter={(e) => {
            if (真回车(e) && q.trim() && !AI已用完) {
              ask(q.trim());
              setQ("");
            }
          }}
          suffix={
          <WhyOff placement="topRight" why={loading ? null : AI已用完 ? AI用完话 : !hasRecords ? "还没有跟进记录，先记一条才能问" : !q.trim() && "先写要问的，才能发"}><Button
              type="primary"
              size="small"
              className="rec-send"
              icon={<ArrowUpOutlined />}
              disabled={!q.trim() || loading || AI已用完}
              onClick={() => {
                ask(q.trim());
                setQ("");
              }}
              aria-label="问"
            /></WhyOff>
          }
        />
        <div className="rec-chips">
          <Dropdown
            trigger={["click"]}
            menu={{
              items: [
                { key: "wakeup", label: <>起草跟进话术 <AiCost /></>, disabled: wakeupJob?.status === "loading" || AI已用完 },
                ...(能邀转介绍 ? [{ key: "invite", label: <>起草转介绍邀请 <AiCost /></>, disabled: inviteJob?.status === "loading" || AI已用完 }] : []),
              ],
              onClick: ({ key }) => doDraft(key as 草稿类),
            }}
          >
            <button type="button" className="rec-chip rec-chip-main">
              <EditOutlined /> 起草
              <DownOutlined className="rec-chip-caret" />
            </button>
          </Dropdown>
          <Dropdown
            trigger={["click"]}
            menu={{ items: 起草语言们.map((x) => ({ key: x, label: x === "自动" ? "自动（跟着记录里对方的语言）" : x })), selectable: true, selectedKeys: [语言], onClick: ({ key }) => set语言(key as 起草语言) }}
          >
            <button type="button" className="rec-chip" aria-label={`起草用的语言：${语言}`}>
              {语言 === "自动" ? "语言：自动" : 语言}
              <DownOutlined className="rec-chip-caret" />
            </button>
          </Dropdown>
          <Dropdown
            trigger={["click"]}
            menu={{ items: 起草语气们.map((x) => ({ key: x, label: x })), selectable: true, selectedKeys: [语气], onClick: ({ key }) => set语气(key as 起草语气) }}
          >
            <button type="button" className="rec-chip" aria-label={`起草用的语气：${语气}`}>
              语气：{语气}
              <DownOutlined className="rec-chip-caret" />
            </button>
          </Dropdown>
        </div>
      </div>

      {AI写不了话 && (
        <div className="cli-ro" role="note">
          <LockOutlined />
          {AI写不了话 === 视图只读话 ? 视图只读话 : "只读账号能问，不能让 AI 记录或修改"}
        </div>
      )}

      {[
        { kind: "wakeup" as const, job: wakeupJob, title: "跟进话术草稿", 在做: `读 ${叫} 的跟进，起草一段能直接发的微信` },
        ...(企业 ? [] : [{ kind: "invite" as const, job: inviteJob, title: "转介绍邀请草稿", 在做: `照 ${叫} 的情况，起草一段请他介绍朋友的微信` }]),
      ].map(({ kind, job, title, 在做 }) => (
        <AnimatePresence key={kind}>
          {job?.status === "loading" && (
            <div key="run" className="u-mt2">
              <AiWait 在做={在做} 起={job.startedAt} />
            </div>
          )}
          {job?.status === "error" && (
            <motion.div key="err" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ marginTop: 8 }}>
              <Alert type="warning" showIcon title={job.error} closable onClose={() => clearJob(`draft:${kind}:${customerId}`)} />
            </motion.div>
          )}
          {job?.status === "done" && job.value && (
            <motion.div key={job.value.slice(0, 8)} className="rec-ai-draft" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <div className="rec-ai-draft-t">{title}</div>
              <div>{job.value}</div>
              <div style={{ display: "flex", gap: 12, marginTop: 6 }}>
                <Button
                  size="small"
                  type="link"
                  icon={<CopyOutlined />}
                  style={{ padding: 0 }}
                  onClick={() => 复制(job.value!)}
                >
                  复制
                </Button>
                {on填进沟通 && (
                  <Button size="small" type="link" icon={<FormOutlined />} style={{ padding: 0 }} onClick={() => on填进沟通(job.value!)}>
                    填进沟通
                  </Button>
                )}
                <Button size="small" type="link" style={{ padding: 0 }} onClick={() => clearJob(草稿键(kind, customerId))}>
                  收起
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      ))}

      <Typography.Text type="secondary" className="rec-ai-foot">
        只起草，不落库。
      </Typography.Text>
    </div>
  );
}
