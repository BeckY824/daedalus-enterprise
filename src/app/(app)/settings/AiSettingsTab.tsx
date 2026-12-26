"use client";

import { DirtyMark } from "./SaveBar";
import { useSettingsNote } from "./InlineNote";
import AsrCard from "./AsrCard";
import { useConsequence } from "@/components/ConsequenceDialog";
import InlineConfirm from "@/components/InlineConfirm";
import { isFormValidationError } from "@/lib/form-validation";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Input, Radio, Select, Space, Switch, Typography } from "antd";
import { useCopy } from "@/lib/clipboard";
import { 赠送说明 } from "@/lib/credits-copy";
import type { ModelOption, 云端余额 } from "@/lib/llm";
import { saveLlmSettings, testLlmSettings, clearLlmSettings, 查MCP接入, 开启MCP, 关闭MCP, 查自动判断, 设自动判断开关, 查客户背调开关, 设客户背调开关 } from "./actions";
import type { AiUsage } from "@/lib/ai-usage";
import type { 用量行 } from "@/lib/enterprise/credit-usage-report";
import AiUsageReport from "./AiUsageReport";
import AiBalanceLowCard from "./AiBalanceLowCard";
import { PROVIDERS, 认服务商 } from "@/lib/providers";
import { MCP令牌变量, MCP接入命令 } from "@/lib/mcp/commands";
import { useViewAs } from "@/components/ViewAsContext";
import { 视图外部话 } from "@/lib/enterprise/view-as-words";
import { useFlip } from "./use-flip";

export type LlmView = {
  /** ui：界面里填的；cloud：桌面端登录的云端账号给的；env：运维在 .env 里配的；null：未配置 */
  source: "ui" | "cloud" | "env" | null;
  baseUrl: string;
  model: string;
  keyMasked: string | null;
  /** 首页选单里能选的模型 */
  options: ModelOption[];
  /** source=cloud：登录的是哪个账号 */
  account?: string;
  /** source=cloud：免费次数余额。查不到就是 null */
  credits?: 云端余额 | null;
};

/**
 * AI 接入：**两个选择，不是六个字段**。
 *
 * 2026-09-17 改的。原来这一栏摊开接口地址、API Key、模型名、首页可选模型、拉取模型、
 * 测试连接——而其中三样对绝大多数人是同一个答案：用哪家，那家就那几个值。
 * 现在只问两件事：用我们的额度，还是用你自己的 Key；用自己的就选一家、填一个 Key、挑个模型。
 * 自定义接口地址收进「高级」——那是留给知道自己在做什么的人的，不该挡在所有人前面。
 *
 * 本地推理（Ollama 那类）不在选单里：这套 CRM 的 AI 是 agent 循环，要模型稳定按格式调工具，
 * 本地小模型在这件事上的失败率高到会让人以为是产品坏了。要用的人走「高级」。
 */
/**
 * 企业版（客户自己服务器上的网页版，2026-10-24）：没有我们的云端账号和免费次数，
 * 「用我们的」就是运维在这台服务器上配好的那套，文案照这个说，也不再指去我们的隐私政策。
 */
export default function AiSettingsTab({ llm, usage, 用量明细, 企业版 = false }: { llm: LlmView; usage: AiUsage; 用量明细?: 用量行[]; 企业版?: boolean }) {
  const router = useRouter();
  // PR9：就地提示 + 后果框，不弹顶部 message、不用 modal.confirm
  const [就地, 提示条] = useSettingsNote();
  const [问后果, 后果框] = useConsequence();
  const 视图中 = useViewAs();
  const [form] = Form.useForm<{ providerId: string; baseUrl: string; model: string; apiKey?: string }>();
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  /* 表单动过还没存（浮条计数 + 离开提示） */
  const [动过, set动过] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  /**
   * **只有 source=ui 才算「你自己存过 Key」。** cloud 和 env 也有 keyMasked——
   * 那是云端令牌或运维配的那把的尾号，把它显示成「你已保存的 Key」是张冠李戴：
   * 人会以为自己填过，于是留空保存，结果存进去一个空 Key。
   */
  const 已有key = llm.source === "ui" && llm.keyMasked !== null;
  /** 有云端账号（或运维配了环境变量）时，「用我们的」才是一个真选项 */
  const 有平台额度 = llm.source === "cloud" || llm.source === "env" || (llm.source === "ui" && Boolean(llm.account));
  const 初始服务商 = 认服务商(llm.baseUrl)?.id ?? (llm.source === "ui" ? "custom" : PROVIDERS[0].id);
  const [用自己的, set用自己的] = useState(llm.source === "ui");
  /**
   * 表单初值：只有真的用着自己的 Key 时才沿用当前地址和模型。否则当前那套是「我们的」
   * ——地址是云端网关、模型是网关那边的名字（glm-5.3-flash），拿它当 DeepSeek 的默认模型
   * 会让人保存出一个必然调不通的配置。
   */
  const 初始模型 = llm.source === "ui" ? llm.model : (PROVIDERS.find((p) => p.id === 初始服务商) ?? PROVIDERS[0]).models[0].id;
  const [providerId, setProviderId] = useState(初始服务商);
  const provider = PROVIDERS.find((p) => p.id === providerId);

  /** 换一家：地址和模型跟着换成那家的默认值，不用人去查 */
  function 选服务商(id: string) {
    setProviderId(id);
    set动过(true); // 这一格在表单外，不进 onValuesChange
    setTestResult(null);
    const p = PROVIDERS.find((x) => x.id === id);
    if (p) form.setFieldsValue({ baseUrl: p.baseUrl, model: p.models[0].id });
  }

  function 收表单() {
    const v = form.getFieldsValue();
    const p = PROVIDERS.find((x) => x.id === providerId);
    return {
      baseUrl: (providerId === "custom" ? v.baseUrl : p?.baseUrl) ?? v.baseUrl,
      model: v.model,
      apiKey: v.apiKey,
      /** 首页那个选单：就是这家的常用几个，不用人再填一遍 */
      options: providerId === "custom" ? llm.options : (p?.models ?? []),
    };
  }

  async function onTest() {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      await form.validateFields();
      const { baseUrl, model, apiKey } = 收表单();
      const res = await testLlmSettings({ baseUrl, model, apiKey });
      setTestResult(res.ok ? { ok: true, text: `${res.ms} ms · 模型回复：${res.reply}` } : { ok: false, text: res.error });
    } catch (error) {
      if (!isFormValidationError(error)) setTestResult({ ok: false, text: "连接测试失败，请稍后重试" });
    } finally {
      setTesting(false);
    }
  }

  async function onSave() {
    if (saving) return;
    setSaving(true);
    try {
      await form.validateFields();
      const v = 收表单();
      if (!v.apiKey && !已有key) {
        就地.error("请填写 API Key");
        return;
      }
      /**
       * 没测过就保存，等于把整套 AI 能力交给一个没验证过的地址：
       * 首页、简报、问数据会一起哑掉，而报错要等到下一个人去用才看得见。
       * 拦一次，让人自己决定——不禁止，只是说清楚。
       */
      if (!testResult?.ok) {
        const 继续 = await 问后果({
          题: testResult ? "这次测试没通过，还要保存吗？" : "还没测试过连接，要直接保存吗？",
          后果: [
            { 标: "全团队", 级: "警", 话: `首页提问、${企业版 ? "智能总结" : "临战简报"}、问数据、盯盘话术都会走这套配置` },
            { 标: "风险", 级: "警", 话: "地址或 Key 不对的话它们会一起失灵，而且要等下次使用时才发现" },
          ],
          是: "仍然保存",
          危: false,
          做: () => undefined,
        });
        if (!继续) return;
      }
      const res = await saveLlmSettings(v);
      if (res.ok) {
        就地.success("已保存，AI 功能已按新配置生效");
        form.setFieldValue("apiKey", "");
        set动过(false);
        router.refresh();
      } else 就地.error(res.error);
    } catch (error) {
      if (!isFormValidationError(error)) 就地.error("保存失败，请刷新确认结果后重试");
    } finally {
      setSaving(false);
    }
  }

  /** 删掉自己的 Key、回到「用我们的」。单选切回去和底下那颗红字键走同一个确认 */
  function 删Key() {
    void 问后果({
      题: "不用自己的 Key 了？",
      后果: [
        { 标: "删掉", 级: "危", 话: "你填的 Key 会从数据库里删掉，要用得重新填" },
        { 标: "之后", 话: 企业版 ? "回到这台服务器上配好的那套；没配的话 AI 功能整体隐藏" : "回到云端账号的免费次数（如果登录着），否则 AI 功能整体隐藏" },
      ],
      是: "删掉这把 Key",
      做: async () => {
        await clearLlmSettings();
        就地.success("已清除自己的 Key");
        set用自己的(false);
        setTestResult(null);
        router.refresh();
      },
    });
  }

  return (
    <div className="set-col" style={{ paddingTop: 8 }}>
      {后果框}
      {提示条}
      {llm.source === null && !有平台额度 && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="还没有配置 AI，所有 AI 入口当前是隐藏的"
          // 企业版没有转介绍邀请（转介绍分佣链是教培那一套），不列
          description={企业版
            ? "选一家、填一个 Key 并保存，跟进速记、智能总结、问数据、盯盘话术四个功能会立刻出现。其余功能不受影响。"
            : "选一家、填一个 Key 并保存，跟进速记、临战简报、问数据、盯盘话术、转介绍邀请五个功能会立刻出现。其余功能不受影响。"}
        />
      )}

      <Radio.Group data-set-id="ai.mode"
        value={用自己的 ? "own" : "ours"}
        onChange={(e) => {
          /*
            已经存了自己的 Key 时，点「用我们的」不能只是把表单收起来（审查 D6）：那样实际仍在用自己的 Key，
            离开再回来又跳回原样——单选成了一个假开关。切回去就是「删掉这把 Key」，走同一个确认，
            取消的话单选留在原处
          */
          if (e.target.value === "ours" && llm.source === "ui") return 删Key();
          set用自己的(e.target.value === "own");
          setTestResult(null);
        }}
        style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 18 }}
      >
        <Radio value="ours" disabled={!有平台额度}>
          <b>{企业版 ? "用服务器上配好的" : "用我们的"}</b>
          <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 2 }}>
            {企业版 ? (
              llm.source === "env" ? "走运维在这台服务器上配好的模型" : "这台服务器还没配模型，请运维在部署时配好"
            ) : llm.source === "cloud" && llm.account ? (
              llm.credits?.不限 ? (
                <>走你登录的云端账号 <b>{llm.account}</b>（测试账号，AI 不限次数）</>
              ) : llm.credits ? (
                <>
                  走你登录的云端账号 <b>{llm.account}</b>，免费次数还剩 <b>{llm.credits.还剩}</b> 次（共送过 {llm.credits.上限}、已用 {llm.credits.用掉}）
                  {赠送说明(llm.credits) && <div style={{ marginTop: 2 }}>{赠送说明(llm.credits)}</div>}
                </>
              ) : (
                <>走你登录的云端账号 {llm.account}，余额暂时查不到（断网，或云端没开网关）</>
              )
            ) : llm.source === "env" ? (
              "走系统预设好的模型"
            ) : (
              "需要先登录云端账号。桌面端在「设置 → 桌面端」里登录"
            )}
          </div>
        </Radio>
        <Radio value="own">
          <b>用你自己的 API Key</b>
          <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 2 }}>
            {企业版
              ? "Key 加密存在这台服务器上，请求由服务器直接发给你选的那家"
              : "不计我们的免费次数。Key 加密存在这台机器上，请求由本机直接发给你选的那家，不经过我们"}
          </div>
        </Radio>
      </Radio.Group>

      <DirtyMark k="ai-llm" n={用自己的 && 动过 ? 1 : 0} 动作="单独" />
      {用自己的 && (
        <Form
          form={form}
          layout="vertical"
          initialValues={{ baseUrl: llm.source === "ui" ? llm.baseUrl : "", model: 初始模型 }}
          data-own-save="ai-llm"
          onValuesChange={() => { set动过(true); setTestResult(null); }}
        >
          {/* 这一项不受 Form 管（值在外面的 state 里），所以 antd 不会替它把 label 绑上去，
              自己补一个无障碍名字：读屏和 e2e 都按它找 */}
          <Form.Item label="用哪一家">
            <Select data-set-id="ai.provider"
              aria-label="用哪一家"
              value={providerId}
              onChange={选服务商}
              options={[...PROVIDERS.map((p) => ({ value: p.id, label: p.name })), { value: "custom", label: "其它（自己填接口地址）" }]}
            />
          </Form.Item>

          {providerId === "custom" && (
            <Form.Item
              name="baseUrl"
              label="接口地址"
              extra="任何 OpenAI 兼容接口。填错了「测试连接」会告诉你。"
              rules={[{ required: true, message: "请填写接口地址" }, { pattern: /^https?:\/\//, message: "要以 http:// 或 https:// 开头" }]}
            >
              <Input data-set-id="ai.baseurl" placeholder="https://api.example.com/v1" />
            </Form.Item>
          )}

          <Form.Item
            name="apiKey"
            label="API Key"
            extra={
              已有key ? (
                `已保存（尾号 ${llm.keyMasked}）。留空则沿用；填写则替换。加密存储，备份文件里不会出现明文。`
              ) : provider ? (
                <>
                  {provider.keyHint} ·{" "}
                  <a href={provider.keyUrl} target="_blank" rel="noreferrer">
                    去 {provider.name} 拿一个 ↗
                  </a>
                </>
              ) : (
                "加密存储，不会下发到浏览器"
              )
            }
            rules={已有key ? [] : [{ required: true, message: "请填写 API Key" }]}
          >
            <Input.Password data-set-id="ai.key" placeholder={已有key ? "留空沿用已保存的 Key" : provider?.keyHint ?? "sk-…"} autoComplete="off" />
          </Form.Item>

          <Form.Item name="model" label="模型" rules={[{ required: true, message: "请选择模型" }]}>
            {providerId === "custom" ? (
              <Input data-set-id="ai.model" placeholder="deepseek-chat" />
            ) : (
              <Select data-set-id="ai.model"
                options={(provider?.models ?? []).map((m) => ({
                  value: m.id,
                  label: m.note ? `${m.id}（${m.note}）` : m.id,
                }))}
              />
            )}
          </Form.Item>

          <Space wrap>
            {llm.source === "ui" && (
              <Button data-set-id="ai.act.aisettingstab2" danger type="text" onClick={删Key}>
                删掉这把 Key
              </Button>
            )}
            <Button data-set-id="ai.test" onClick={onTest} loading={testing} disabled={视图中} title={视图中 ? 视图外部话 : undefined}>
              测试连接
            </Button>
            <Button data-set-id="ai.act.aisettingstab1" type="primary" onClick={onSave} loading={saving}>
              保存
            </Button>
          </Space>
        </Form>
      )}

      {testResult && (
        <Alert
          style={{ marginTop: 14 }}
          type={testResult.ok ? "success" : "error"}
          showIcon
          title={testResult.ok ? "连接正常" : "连接失败"}
          description={<Typography.Text style={{ wordBreak: "break-all" }}>{testResult.text}</Typography.Text>}
        />
      )}

      <AssistBlock 企业版={企业版} />

      {企业版 && <ResearchSwitchBlock />}

      {/* 录音点评的语音转文字（11-22 PR4）：只有企业版有 */}
      {企业版 && <AsrCard />}

      <McpBlock />

      {llm.source !== null && (
        <div style={{ marginTop: 24 }}>
          <Typography.Text strong>本月用量</Typography.Text>
          <Typography.Text type="secondary" style={{ marginLeft: 8, fontSize: 13 }}>
            共 {usage.reduce((s, u) => s + u.count, 0)} 次，按自然月统计，来自操作日志
          </Typography.Text>
          <Space wrap size={[16, 6]} style={{ marginTop: 6 }}>
            {/* 企业版没有转介绍邀请这个入口：没用过就不列（真用过的照实摆，和上面的合计对得上） */}
            {usage.filter((u) => !(企业版 && u.feature === "invite" && u.count === 0)).map((u) => (
              <span key={u.feature} style={{ fontSize: 13 }}>
                {u.label} <Typography.Text strong>{u.count}</Typography.Text>
                {u.秒 !== undefined && u.count > 0 && <Typography.Text type="secondary">（{Math.max(1, Math.round(u.秒 / 60))} 分钟）</Typography.Text>}
              </span>
            ))}
          </Space>
        </div>
      )}
      {用量明细 && <AiUsageReport 行={用量明细} />}{企业版 && <AiBalanceLowCard />}
    </div>
  );
}

/**
 * 「导入时让 AI 认列」的开关（存储和函数名还叫「自动判断」）。
 *
 * 和这一栏其余部分不是一类东西，所以单独一块、也单独说一遍它发什么：
 * 上面那些是生成类调用（占 AI 次数、一次几分钱）；这一个是判断类，不占次数。
 * 2026-10-04 起它**也要人点**（L-076）：打开之后，导入第 1 步多一颗「让 AI 认一下」，点了才发。
 * 默认关。
 *
 * 界面上必须把「发出去的是什么」写在人眼前，不能只写一句「用 AI 提升准确率」——
 * 政策里怎么写的，这儿就得怎么摆。
 */
function AssistBlock({ 企业版 }: { 企业版: boolean }) {
  const [就地, 提示条] = useSettingsNote();
  const [状态, set状态] = useState<{ 可用: boolean; 已开: boolean } | null>(null);
  const [忙, set忙] = useState(false);

  const [显, 先变] = useFlip();

  useEffect(() => {
    查自动判断().then(set状态).catch(() => {});
  }, []);

  if (!状态?.可用) return null;

  async function 切(开: boolean) {
    set忙(true);
    try {
      await 先变(!开, 开, () => 设自动判断开关(开));
      set状态((v) => (v ? { ...v, 已开: 开 } : v));
      就地.success(开 ? "已打开，导入第 1 步会多一颗「让 AI 认一下」" : "已关掉，导入只用内置的表头对照规则");
    } catch {
      就地.error("改不了，刷新页面再试");
    } finally {
      set忙(false);
    }
  }

  return (
    <div className="mcp-block">
      {提示条}
      <h4>
        导入时让 AI 认列
        <Switch data-set-id="ai.import_clean"
          checked={显(状态.已开)}
          loading={忙}
          onChange={切}
          style={{ marginLeft: 12 }}
          checkedChildren="开"
          unCheckedChildren="关"
        />
      </h4>
      <p>
        导入表格时，规则认不出来的列可以让 AI 猜一下对应哪个字段。打开之后，导入第 1 步会多一颗
        「让 AI 认一下」按钮，<b>你点了才发</b>：发的是认不出的那几列的<b>表头</b>和<b>前三行样例值</b>
        （其余行不发），给一个判断模型，它只回「这一列是姓名还是手机号」这类有固定选项的答案，不生成文字。
        猜出来的只是那几个下拉框的<b>默认选中项</b>，你仍然要自己确认，确认之前不会有任何数据写进库。
      </p>
      <p className="mcp-hint">
        <b>不占 AI 次数</b>。默认关；关着时导入只用内置的表头对照规则，功能照常，只是认不出的列要你手动选。
        {/* 那份隐私政策讲的是我们的服务，企业版的实例不适用（/privacy 在企业版里也不开） */}
        {!企业版 && <>详见<a href="/privacy" target="_blank" rel="noreferrer">《隐私政策》</a>第三节。</>}
      </p>
    </div>
  );
}

function McpCmd({ 命令, 多行 = false }: { 命令: string; 多行?: boolean }) {
  const 复制 = useCopy();
  return (
    <div className="mcp-cmd">
      <code style={多行 ? { whiteSpace: "pre" } : undefined}>{命令}</code>
      <Button data-set-id="ai.mcp"
        size="small"
        onClick={() => void 复制(命令, "命令已复制，去终端里粘贴执行", "复制不了，手动选中拷贝吧")}
      >
        复制
      </Button>
    </div>
  );
}

/**
 * 让别的 agent 连进来（MCP）。
 *
 * 这一小块是整个产品里**唯一反方向**的接口：平时是我们拿着用户的 Key 去调模型，
 * 这条是 Claude Code / Codex / Claude 桌面端拿我们当工具箱，用**他们自己的**订阅来查。
 * 对一个人用的场景意义最大：他多半已经在付那份订阅，而数据一步不出这台机器。
 *
 * 开出去的只有只读查询，写不了任何东西（见 lib/mcp/tools.ts）。
 */
function McpBlock() {
  const [就地, 提示条] = useSettingsNote();
  const [问后果, 后果框] = useConsequence();
  const [状态, set状态] = useState<{ 可用: boolean; 已开: boolean; 地址: string; 令牌: string | null } | null>(null);
  const [忙, set忙] = useState(false);

  useEffect(() => {
    查MCP接入().then(set状态).catch(() => {});
  }, []);

  if (!状态?.可用) return null;

  const 是Windows = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
  const 命令 = 状态.令牌 ? MCP接入命令(状态.地址, 状态.令牌, 是Windows) : null;

  async function 开() {
    set忙(true);
    const r = await 开启MCP();
    set忙(false);
    if (!r.ok) {
      就地.error(r.error);
      return r;
    }
    set状态({ 可用: true, 已开: true, 地址: r.地址, 令牌: r.令牌 });
    就地.success("已生成接入令牌");
    return { ok: true };
  }

  function 关() {
    void 问后果({
      题: "关掉 MCP 接入？",
      后果: [
        { 标: "作废", 级: "危", 话: "令牌立刻作废，已经配好的 Claude Code / Codex 会连不上" },
        { 标: "再开", 话: "重新开启会给一把新的，那边要改配置" },
      ],
      是: "关掉",
      做: async () => {
        await 关闭MCP();
        set状态((v) => (v ? { ...v, 已开: false, 令牌: null } : v));
        就地.success("已关闭 MCP 接入");
      },
    });
  }

  return (
    <div className="mcp-block" data-set-find="MCP 令牌">
      {后果框}
      {提示条}
      <h4>让别的 agent 连进来</h4>
      <p>
        把这个 CRM 接到 Claude Code、Codex 或 Claude 桌面端：在那边直接问「张三最近跟进到哪了」「这个月谁签得最多」，
        它会来查这台机器上的库，用的是<b>你自己</b>的订阅额度。开出去的全是<b>只读</b>查询，
        写不了任何东西——记一笔、改状态、排计划仍然只能在这里点。
      </p>

      {状态.已开 && 命令 ? (
        <>
          <div className="mcp-cmd-k">Claude Code</div>
          <McpCmd 命令={命令.claude} />
          <p className="mcp-hint">粘到终端里执行一次就接上了。</p>
          <div className="mcp-cmd-k">Codex</div>
          {命令.codex.map((c) => <McpCmd key={c} 命令={c} />)}
          <p className="mcp-hint">
            两行按顺序执行。Codex 每次启动都从 <code>{MCP令牌变量}</code> 这个环境变量读令牌，第一行只管当前这个终端窗口；
            想一直有效，{是Windows
              ? <>改用 <code>setx {MCP令牌变量} &quot;令牌&quot;</code>，之后新开的窗口都有。</>
              : <>把第一行加进 <code>~/.zshrc</code>。</>}
          </p>
          <p className="mcp-hint">
            用 ChatGPT / Codex 桌面应用、不开终端的：把下面这段加到{" "}
            <code>{是Windows ? "%USERPROFILE%\\.codex\\config.toml" : "~/.codex/config.toml"}</code> 末尾，重开应用。令牌直接写在这段里，不用设变量。
          </p>
          <McpCmd 命令={命令.codex配置} 多行 />
          <p className="mcp-hint">这把令牌等于这个库的只读钥匙，别贴到公开的地方；重新生成会让旧的立刻失效。</p>
          <Space wrap>
            {/* 重新生成令牌（原型 st.mcp，P-界面-40 原地确认）：原来直接执行；就地问一次，写明旧令牌立即作废 */}
            <InlineConfirm 问="旧令牌立即作废，各处要换成新的" 是="重新生成" 中性 做={开}>
              <Button size="small" loading={忙}>重新生成令牌</Button>
            </InlineConfirm>
            <Button data-set-id="ai.act.aisettingstab3" size="small" danger type="text" onClick={关}>关掉接入</Button>
          </Space>
        </>
      ) : (
        <Button data-set-id="ai.act.aisettingstab4" onClick={() => void 开()} loading={忙}>生成接入令牌</Button>
      )}
    </div>
  );
}

/** 企业版「客户背调」总开关：默认关。关着时客户详情的背调卡、首页的背调入口都不显示，服务端也不让发起 */
function ResearchSwitchBlock() {
  const [就地, 提示条] = useSettingsNote();
  const [状态, set状态] = useState<{ 可用: boolean; 已开: boolean } | null>(null);
  const [忙, set忙] = useState(false);

  const [显, 先变] = useFlip();

  useEffect(() => {
    查客户背调开关().then(set状态).catch(() => {});
  }, []);

  if (!状态?.可用) return null;

  async function 切(开: boolean) {
    set忙(true);
    try {
      await 先变(!开, 开, () => 设客户背调开关(开));
      set状态((v) => (v ? { ...v, 已开: 开 } : v));
      就地.success(开 ? "已打开，刷新页面后客户详情和首页就有背调入口" : "已关掉，背调入口刷新页面后消失；已经在跑的会跑完，以前存下的背调结果不受影响");
    } catch {
      就地.error("改不了，刷新页面再试");
    } finally {
      set忙(false);
    }
  }

  return (
    <div className="mcp-block">
      {提示条}
      <h4>
        客户背调
        <Switch data-set-id="ai.coach_review" checked={显(状态.已开)} loading={忙} onChange={切} checkedChildren="开" unCheckedChildren="关" />
      </h4>
      <p>
        打开后，能编辑客户的人可以在客户详情发起背调，首页也能「帮我背调 X」。背调会联网搜索、读公开网页，每人每天有次数上限，跑一次约几分钟。
      </p>
      <p className="mcp-hint">默认关。关着时客户详情的背调卡和首页的背调入口都不显示，也发起不了；已经在跑的会跑完，以前存下的背调结果保留，重新打开后可见。只有系统管理员能改这个开关。</p>
    </div>
  );
}
