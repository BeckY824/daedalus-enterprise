"use client";

import { CheckOutlined, CloseOutlined } from "@/components/icons";
import { DirtyMark } from "@/components/settings/SaveBar";
import { useState } from "react";
import { createSharedRead } from "@/components/settings/shared-read";
import { Button, InputNumber, Radio, Switch, Tag } from "antd";
import { HeadBadge, LastLine } from "./SegExtras";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { 读转写设置, 设录音点评开关, 设沟通录音开关, 设沟通录音保留天, 设大文件交法, 测转写连接, 重试转写失败 } from "./asr-actions";
import type { 转写设置概况 } from "@/lib/enterprise/recording/rec-asr-settings";
import { 录音目录上限字节, 草稿保留天, 音频保留天 } from "@/lib/enterprise/recording/rec";
import { 停用清理中 } from "@/lib/enterprise/rec-pending-words";
import { WhyOff } from "@/components/SchemeC";
import InlineConfirm from "@/components/InlineConfirm";
import { useFlip } from "@/components/settings/use-flip";

const 读GB = (字节: number) => (字节 >= 1024 ** 3 ? `${(字节 / 1024 ** 3).toFixed(1)}GB` : `${Math.round(字节 / 1024 ** 2)}MB`);


const 密钥话: Record<转写设置概况["密钥"], string> = {
  已配置: "已配置（服务器环境）",
  未配置: "还没配好，请联系我们",
  解不开: "读不出来，要重新配，请联系我们",
  假通道: "假通道（测试用，不连腾讯云）",
};

/**
 * 设置 → AI 接入 →「语音转文字」（企业版，11-22 录音点评 PR4）：录音点评把录音交给腾讯云录音文件识别转成文字。
 * 只显示状态，**不提供密钥输入框**（密钥只在服务器环境里，方案 §4.5）；系统管理员能开关、选大文件怎么交、测试连接（两条路都测）。
 * 开关：开了以后客户页「发起点评」里才有「传录音文件」、待提交的录音才能「提交整理」；要密钥在、ffmpeg 自检过才打得开
 */
const 转写读 = createSharedRead<转写设置概况>();
// 不是企业版回 null；回的不像概况（没有 密钥）的也当没有，不画这一块
const 读概况 = async () => { const r = await 读转写设置(); return r && typeof r === "object" && "密钥" in r ? r : null; };

/** 读一份、总开关和它的保存：原段和「功能开关」页同一份。读 = false 时不读（这个人看不到这一栏） */
export function useAsrSwitch(读 = true) {
  const [就地, 提示条] = useSettingsNote();
  const 概况 = 转写读.useValue(读 ? 读概况 : undefined);
  const set概况 = 转写读.放;
  const [忙, set忙] = useState<"开关" | "沟通" | "保留" | "交法" | "测" | "重试" | null>(null);
  const [显, 先变] = useFlip();

  const 包 = async <T extends { ok: true }>(哪个: "开关" | "沟通" | "保留" | "交法" | "测" | "重试", 做: () => Promise<T | { ok: false; error: string }>, 成: (r: T) => void) => {
    set忙(哪个);
    try {
      const r = await 做();
      if (!r.ok) { 就地.error(r.error); return false; }
      成(r);
      return true;
    } catch {
      就地.error("没成功，刷新页面再试");
      return false;
    } finally {
      set忙(null);
    }
  };
  if (!概况) return null;
  const 齐了 = (概况.密钥 === "已配置" || 概况.密钥 === "假通道") && 概况.ffmpeg.ok;
  const 打不开 = !概况.开 && !齐了;
  const 开关 = (
    <Switch data-set-id="asr.switch"
      checked={显(概况.开)}
      loading={忙 === "开关"}
      disabled={!概况.能改 || 打不开}
      title={打不开 ? "录音转写就绪才能打开" : undefined}
      onChange={(开) => void 先变(概况.开, 开, () => 包("开关", () => 设录音点评开关(开), (r) => { set概况(r.概况); 就地.success(开 ? "录音点评已打开" : "录音点评已关掉"); }), "开关")}
      className="asr-switch"
      checkedChildren="开"
      unCheckedChildren="关"
      aria-label="录音点评"
    />
  );
  // 沟通录音总开关：同上，一个控件两处摆
  const 沟通 = 概况.沟通;
  const 沟通开关 = 沟通 && (
    <Switch data-set-id="asr.follow"
      checked={显(沟通.开, "沟通")}
      loading={忙 === "沟通"}
      disabled={!概况.能改 || (!沟通.开 && !齐了)}
      title={!沟通.开 && !齐了 ? "录音转写就绪后才能打开" : undefined}
      onChange={(开) => void 先变(沟通.开, 开, () => 包("沟通", () => 设沟通录音开关(开), (r) => { set概况(r.概况); 就地.success(开 ? "沟通录音已打开" : "沟通录音已关掉，已存的照常能听"); }), "沟通")}
      className="asr-switch"
      checkedChildren="开"
      unCheckedChildren="关"
      aria-label="沟通录音"
    />
  );
  return { 概况, set概况, 忙, set忙, 包, 就地, 齐了, 打不开, 开关, 沟通开关, 提示条 };
}

export default function AsrCard() {
  const x = useAsrSwitch();
  /** 保留天数改了还没存的；undefined = 没动过，显示库里的 */
  const [天, set天] = useState<number | null | undefined>(undefined);
  /** 调小天数会删掉几段声音，等着点确认（段数是服务端回的）；null = 没在问 */
  const [要删, set要删] = useState<number | null>(null);
  if (!x) return null;
  const { 概况, set概况, 忙, set忙, 包, 就地, 齐了, 打不开, 开关, 提示条 } = x;
  const 段头 = <HeadBadge 段="ai"><Tag color={齐了 ? "success" : "error"}>{齐了 ? "录音就绪" : "录音没就绪"}</Tag></HeadBadge>;

  /** 回 false = 没存成（问句留着） */
  const 存天数 = async (天数: number, 确认段数?: number) => {
    set忙("保留");
    try {
      const r = await (确认段数 === undefined ? 设沟通录音保留天(天数) : 设沟通录音保留天(天数, 确认段数));
      if (r.ok) {
        set概况(r.概况);
        set天(undefined);
        就地.success("已保存");
        return true;
      }
      if ("要删" in r && r.要删) set要删(r.要删);
      else 就地.error(r.error);
    } catch {
      就地.error("没成功，刷新页面再试");
    } finally {
      set忙(null);
    }
    return false;
  };
  const 没好 = [概况.密钥 !== "已配置" && 概况.密钥 !== "假通道" && `语音识别的接入信息${密钥话[概况.密钥]}`, !概况.ffmpeg.ok && "录音处理组件没装好，请联系我们"].filter(Boolean).join("；");
  const 打不开因 = <div className="mcp-hint" data-testid="asr-why-off">现在打不开。{没好}</div>;
  const 上次 = 概况.上次测试;
  const 沟通 = 概况.沟通;
  const 沟通打不开 = !沟通.开 && !齐了;
  const 现天 = 天 === undefined ? 沟通.保留天 : 天;
  const 重试不了 = !概况.开 && !沟通.开;
  return (
    <div className="mcp-block" data-testid="asr-card" data-set-find="录音点评 语音转文字" data-own-save="asr-keep">
      <DirtyMark k="asr-keep" n={概况.能改 && 现天 !== 沟通.保留天 ? 1 : 0} 动作="单独" />
      {段头}
      {提示条}
      <h4>
        语音转文字（录音点评）
        {开关}
      </h4>
      {打不开 && 打不开因}
      <LastLine k="coach_rec" 值={概况.开} />
      <p>
        录音点评传上来的录音交给<b>腾讯云录音文件识别</b>转成文字（带说话人），再整理成点评草稿给录的人确认。
        打开后客户页「发起点评」里多一项「传录音文件」。录音只在这台服务器和腾讯云之间传，不进 AI 助手、导出和搜索。
      </p>
      {!齐了 && <p className="asr-missing" data-testid="asr-key">录音转写没就绪：缺 {[!(概况.密钥 === "已配置" || 概况.密钥 === "假通道") && "语音识别的接入信息", !概况.ffmpeg.ok && "录音处理组件"].filter(Boolean).join("、")}，请联系我们。</p>}
      <dl className="asr-status">
        <dt className="muted">录音存储</dt>
        <dd data-testid="asr-storage" className={概况.存储.满了 ? "asr-full" : undefined}>
          点评录音占 {读GB(概况.存储.用了)}（上限 {读GB(录音目录上限字节)}）{概况.存储.剩 !== null ? `，磁盘还剩 ${读GB(概况.存储.剩)}` : ""}
          {概况.存储.满了 ? `：空间不够了，现在不能录新的、传文件。清掉服务器上别的大文件，或者等过期的录音自动删（${停用清理中() ? "" : `草稿 ${草稿保留天} 天、`}音频 ${音频保留天} 天）` : ""}
        </dd>
        <dt className="muted">沟通录音存储</dt>
        <dd data-testid="asr-follow-storage" className={概况.存储.沟通不能录 ? "asr-full" : undefined}>
          沟通录音占 {读GB(概况.存储.沟通用了)}（上限 {读GB(概况.存储.沟通上限)}，跟着保留天数走）
          {概况.存储.沟通不能录 ? "：空间不够了，现在不能录新的、传文件；贴会议纪要照常能用" : ""}
        </dd>
        <dt className="muted">转写失败（近 30 天）</dt>
        <dd data-testid="asr-failed">
          {概况.转写失败} 条
          {概况.转写失败 > 0 && 概况.能改 && (
            <WhyOff why={重试不了 ? "录音点评、沟通录音都没打开" : !齐了 && "录音转写就绪才能重试"}><Button data-set-id="asr.retry"
              size="small"
              className="asr-retry"
              loading={忙 === "重试"}
              disabled={!齐了 || 重试不了}
              onClick={() => void 包("重试", () => 重试转写失败(), (r) => { set概况(r.概况); 就地.success(`${r.重试了 ? `已重新交给转写 ${r.重试了} 条` : "这些刚好变了，没有要重试的"}${r.跳过 ? `，跳过 ${r.跳过} 条（项目已不在或录的人不能再动）` : ""}`); })}
            >
              重试失败的{概况.转写失败 > 20 ? "（一次 20 条）" : ""}
            </Button></WhyOff>
          )}
        </dd>
      </dl>
      <div className="asr-big" data-testid="asr-follow" data-set-find="沟通录音 保留天数">
        <div>
          沟通录音（记沟通时录音、传录音、贴会议纪要）
          {x.沟通开关}
        </div>
        {沟通打不开 && 打不开因}
        <div>
          声音保存后留{" "}
          <InputNumber data-set-id="asr.follow_days" size="small" min={1} max={沟通.最长天} precision={0} value={现天} disabled={!概况.能改} onChange={(v) => { set天(v); set要删(null); }} aria-label="沟通录音声音保留天数" className="asr-follow-days" />
          {" "}天{" "}
          <InlineConfirm 问={`会删掉 ${要删 ?? 0} 段已超期的声音，删了找不回来，文字保留`} 是="确认保存" 毫秒={15000}
            开={要删 !== null} set开={(v) => { if (!v) set要删(null); }}
            做={async () => (现天 !== null && 要删 !== null && !(await 存天数(现天, 要删)) ? { ok: false } : undefined)}>
            <Button data-set-id="asr.follow_days" size="small" loading={忙 === "保留"} disabled={!概况.能改 || 现天 === null || 现天 === 沟通.保留天}
              onClick={() => { if (现天 !== null) void 存天数(现天); }}>
              保存天数
            </Button>
          </InlineConfirm>
        </div>
        {沟通.保留天 === null && <span className="asr-bad" role="alert">设置值不对，请重设。重设前到期的声音先不删</span>}
        <span className="mcp-hint">到期只删声音，文字和沟通记录留着；调短会把已超期的声音也删掉，存之前会先问。留得越久占的磁盘越多，调长前先看磁盘还剩多少。</span>
      </div>
      <div className="asr-big">
        <span>大文件（规整后超过约 3.6MB）怎么交给腾讯云</span>
        <Radio.Group data-set-id="asr.mode"
          value={概况.交法}
          disabled={!概况.能改 || 忙 === "交法"}
          onChange={(e) => void 包("交法", () => 设大文件交法(e.target.value), (r) => { set概况(r.概况); 就地.success("已保存"); })}
          options={[
            { value: "签名地址", label: "签名下载地址（腾讯云来取，说话人整条统一编号）" },
            { value: "切段", label: "切段提交（每段 3.6MB 以下，说话人各段各编号）" },
          ]}
        />
        <span className="mcp-hint">「测试连接」里签名地址那条不通时（腾讯云取不了这台服务器的地址），改成切段提交。</span>
      </div>
      <WhyOff why={!概况.能改 ? "只有系统管理员能测" : !齐了 && "录音转写就绪才能测"}><Button data-set-id="asr.test"
        onClick={() => void 包("测", () => 测转写连接(), (r) => { set概况(r.概况); 就地.success("测完了，结果在下面"); })}
        loading={忙 === "测"}
        disabled={!概况.能改 || !齐了}
      >
        测试连接
      </Button></WhyOff>
      <span className="mcp-hint asr-test-hint">用一段 3 秒的样例音频（不是业务数据）走两条路各交一次，最多等 45 秒</span>
      {上次 && (
        <div className="asr-last" data-testid="asr-last-test">
          <div className="muted">上次测试：{new Date(上次.at).toLocaleString("zh-CN", { hour12: false })}</div>
          <div>请求体（小文件）：{上次.请求体.ok ? <CheckOutlined aria-hidden /> : <CloseOutlined aria-hidden />}{" "}{上次.请求体.话}</div>
          <div>签名下载地址（大文件）：{上次.签名地址.ok ? <CheckOutlined aria-hidden /> : <CloseOutlined aria-hidden />}{" "}{上次.签名地址.话}</div>
        </div>
      )}
      {!概况.能改 && <p className="mcp-hint">只有系统管理员能改（切换视图时只读）。</p>}
    </div>
  );
}
