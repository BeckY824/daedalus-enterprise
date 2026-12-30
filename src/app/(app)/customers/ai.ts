"use server";

/**
 * 「粘任何东西」的那一次模型调用。
 *
 * 整条导入里唯一一处用到 AI 的地方，所以它单独一个文件，不混进 import-actions.ts
 * ——那边三件事都离不开数据库，这边一次网络调用、一行库都不碰。
 *
 * **AI 不自动跑。** 粘进去不会有任何事发生，要人自己按那颗按钮
 * （和记录页「AI 解析」同一条规矩）。理由是这一次调用要花钱、要占次数，
 * 而人粘东西进输入框的动作太便宜了——边想边粘、粘错了重粘都是常事。
 */
import { requireUser } from "@/lib/auth";
import { consumeUserAiQuota } from "@/lib/ai-quota";
import { recordAiUse } from "@/lib/ai-usage";
import { chatJSON } from "@/lib/llm";
import { 分批截止, 到截止, 新一批至少剩 } from "@/lib/llm-fallback";
import { getBusiness } from "@/lib/business";
import { 字段表, type 字段名 } from "@/lib/import/fields";
import { 问选择, type 选择答案 } from "@/lib/jev/client";
import { 组问题 } from "@/lib/jev/columns";
import { 自动判断开着 } from "@/lib/jev/settings";
import { 组提示词, 核对, 粘贴字数上限, 分批粘贴, 合并粘贴批次, type 粘贴结果, type 粘贴续作, type 粘贴批表 } from "@/lib/import/paste";
import { 带额度 } from "@/lib/tenant/ai-allowance";
import { AI文本输入错误 } from "@/lib/ai-input";
import { 视图外部拒, 正在切换视图 } from "@/lib/enterprise/view-as";
import { 有规矩 } from "@/lib/house-rules";
import { 计量回执, 计量调用, 当前用户id, 取预估点数 } from "@/lib/enterprise/credit-meter";

export type 粘贴回执 = ({ ok: true } & 粘贴结果) | { ok: false; error: string; 续作?: 粘贴续作 };

/** 托管版要占一次 AI 次数（带额度，见 lib/tenant/ai-allowance.ts）；没切出人来的那次退回去 */
export async function 粘成表格(原文: string, 续作?: 粘贴续作): Promise<粘贴回执> {
  const error = AI文本输入错误(原文, 1, 粘贴字数上限, "先把名单或聊天记录粘进来");
  if (error) return { ok: false, error: typeof 原文 === "string" && 原文.trim().length > 粘贴字数上限 ? `一次最多粘 ${粘贴字数上限} 字，再多请存成 Excel 走文件那条路` : error };
  try { 分批粘贴(原文.trim()); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "请先按人分行" }; }
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 带额度("paste", () => 计量回执(计量调用({ 入口: "ai-paste", 用户: 当前用户id, 预估点数: () => 取预估点数("ai-paste") }, () => 切成表(原文, 续作))));
}

const 没做完 = "这段太长，一次没整理完";
const 数行 = (批: string[]) => 批.reduce((n, x) => n + x.split("\n").filter((行) => 行.trim()).length, 0);
/** 做好了前几批时给人看的：留着多少行、还差多少行（都按原文的行数，空行不算） */
const 进度话 = (批次: string[], 做好: number) => ({ 留: 数行(批次.slice(0, 做好)), 剩: 数行(批次.slice(做好)) });

async function 切成表(原文: string, 续作?: 粘贴续作): Promise<粘贴回执> {
  const user = await requireUser();
  const 文 = (原文 ?? "").trim();
  if (!文) return { ok: false, error: "先把名单或聊天记录粘进来" };
  if (文.length > 粘贴字数上限) {
    return { ok: false, error: `一次最多粘 ${粘贴字数上限} 字，这段有 ${文.length} 字。再多请存成 Excel 走文件那条路` };
  }

  const wait = consumeUserAiQuota(user);
  const 批次 = 分批粘贴(文);
  if (wait !== null) {
    // 接着做时被挡：做好的几批原样还回去，说清等多久、再点只做剩下的（T-0894）
    const 做好 = 续作?.原文 === 文 && Array.isArray(续作.已完成) && 续作.已完成.length < 批次.length ? 续作.已完成.length : 0;
    if (!续作 || !做好) return { ok: false, error: `AI 调用太频繁，请 ${wait} 秒后再试` };
    const { 留, 剩 } = 进度话(批次, 做好);
    return { ok: false, error: `AI 调用太频繁，请 ${wait} 秒后再点「整理成表格」。原文前 ${留} 行已整理好、都留着，再点只继续剩下的 ${剩} 行`, 续作 };
  }

  const b = await getBusiness();
  // 企业版（11-19）：客户全称、联系人姓名分两列（P-抬头-13），和导入抽屉、落库同一份字段表
  const 建议 = 字段表(b, 有规矩("麦麦")).map((f) => f.label);
  const 完成: 粘贴批表[] = [];
  const 截止 = 分批截止(); // 几批合起来别超过反代的 300 秒（T-0869；没设备用也一样，T-0894）

  try {
    /*
      两个参数都比别处给得大，各有各的道理：

      maxTokens —— 这次的输出长度跟着输入走（每一格都是原文里的字），
      而别处的 prompt 产出的都是一小段话。给默认那 4000 的话，
      一份七八十人的名单会在中途被截断，回来是一段不合法的 JSON。

      timeoutMs —— 同理，几十行的表比一条微信草稿慢得多。默认那 60 秒
      是按「别让销售干等」定的，但这一次人是按了按钮在等一张表，
      等到一半被判超时、次数还照扣，比多等一分钟难受。
    */
    // 续作来自客户端，逐批按原文重新校验；修改原文后不沿用旧结果。
    if (续作?.原文 === 文 && Array.isArray(续作.已完成) && 续作.已完成.length < 批次.length) {
      for (let i = 0; i < 续作.已完成.length; i++) {
        const checked = 核对(续作.已完成[i], 批次[i]);
        if (!checked.数据.length) throw new Error("已保留的结果不完整，请修改原文后重新整理");
        const old = 续作.已完成[i];
        const 原警告 = Array.isArray(old.编造) ? old.编造.slice(0, 20_000).filter((x) =>
          x && Number.isInteger(x.行号) && x.行号 >= 2 && typeof x.列名 === "string" && typeof x.值 === "string"
        ).map((x) => ({ 行号: x.行号, 列名: x.列名.slice(0, 500), 值: x.值.slice(0, 500) })) : [];
        const 截断了 = { 行: Number.isSafeInteger(old.截断了?.行) ? old.截断了?.行 : undefined, 列: Number.isSafeInteger(old.截断了?.列) ? old.截断了?.列 : undefined };
        完成.push({ 表头: checked.表头, 数据: checked.数据, 编造: [...原警告, ...checked.编造], 截断了 });
      }
    }
    const requestId = globalThis.crypto.randomUUID();
    for (let i = 完成.length; i < 批次.length; i++) {
      if (完成.length && 到截止(截止, 新一批至少剩)) throw new Error(没做完);
      const raw = await chatJSON(组提示词(批次[i], 建议, b.customer), { maxTokens: 8000, timeoutMs: 120_000, feature: "paste", requestId, thinking: false, ...截止 });
      const checked = 核对(raw, 批次[i]);
      if (!checked.数据.length) throw new Error("没能从这段文本里读出可用资料，请检查原文后重试");
      完成.push({ 表头: checked.表头, 数据: checked.数据, 编造: checked.编造, 截断了: checked.截断了 });
    }
    const 结果 = 核对(合并粘贴批次(完成), 文);
    let 已有行 = 0;
    for (const part of 完成) {
      结果.编造.push(...(part.编造 ?? []).map((x) => ({ ...x, 行号: x.行号 + 已有行 })));
      已有行 += part.数据.length;
    }
    const 原行数 = 完成.reduce((n, x) => n + (x.截断了?.行 ?? x.数据.length), 0);
    const 原列数 = Math.max(...完成.map((x) => x.截断了?.列 ?? x.表头.length));
    if (完成.some((x) => x.截断了?.行)) 结果.截断了 = { ...结果.截断了, 行: 原行数 };
    if (完成.some((x) => x.截断了?.列)) 结果.截断了 = { ...结果.截断了, 列: 原列数 };
    if (结果.数据.length === 0) {
      return { ok: false, error: "没能从这段文本里读出人来。至少要有姓名和手机号" };
    }
    await recordAiUse(user, "paste", `AI 把粘贴的文本整理成 ${结果.数据.length} 行`);
    return { ok: true, ...结果 };
  } catch (e) {
    const error = 到截止(截止) ? (完成.length ? 没做完 : "AI 响应超时，请稍后重试") : e instanceof Error ? e.message : "整理失败，请稍后重试";
    const { 留, 剩 } = 进度话(批次, 完成.length);
    return { ok: false, error: error + (完成.length ? `。原文前 ${留} 行已整理好，还有 ${剩} 行没整理；点「整理成表格」只继续剩余部分，修改原文则重新开始` : ""),
      ...(完成.length ? { 续作: { 原文: 文, 已完成: 完成 } } : {}) };
  }
}

/**
 * 猜列的兜底：规则认不出来的那几列，问一次判断模型。
 *
 * **人在第 1 步点了「让 AI 认一下」才跑**（2026-10-04 L-076）。原来读完表就自动问，
 * 认不出的列的前 3 行原文（号码、姓名照样在里面）不用点就发出去，抽屉上还写着「文件不上传」，
 * 和 2026-09 拍板的「AI 不自动跑」冲突。
 *
 * 和上面那个 `粘成表格` 仍是两类调用：那个生成类、占 AI 次数；这个判断类、一次两万分之一美分，不占次数。
 * 管理员在「设置 → AI 接入」里打开「导入时让 AI 认列」才有那颗按钮（默认关）；这里再看一遍开关，
 * 不靠界面藏按钮挡。
 *
 * 发出去的只有**表头**和**前三行样例值**，其余行不发——按钮旁边、隐私政策里都是这么写的，这里就得是这样。
 *
 * 回的是**原始答案**而不是合并好的映射：合并要拿抽屉里那一刻的映射当底，
 * 因为这一趟往返里人可能已经手动选了某一列——那一列绝不能被后到的结果盖掉
 * （「用户改过的字段不许被同步覆盖」，同一条规矩）。合并在 lib/jev/columns.ts 的 `并进来`；
 * 人已经去算预览了的话，抽屉直接丢掉这次结果（J-057）。
 *
 * 任何一环出岔子都返回 null：没配 key、关了开关、断网、超时、429。调用方原样保留规则的结果。
 */
export async function 猜列建议(
  表头: string[],
  样例: string[][],
  规则: (字段名 | null)[],
): Promise<Record<string, 选择答案> | null> {
  await requireUser();
  if (!(await 能认列())) return null;

  const 问题 = 组问题(表头, 样例, 规则, 字段表(await getBusiness(), 有规矩("麦麦")));
  if (Object.keys(问题).length === 0) return null;

  return 问选择({ 任务: "把一份客户表格的每一列对应到 CRM 里的字段" }, 问题);
}

/**
 * 导入抽屉开门时问一次：有没有「让 AI 认一下」那颗按钮、文件读完的内容落在哪儿。
 * 本身不碰模型——只看开关和部署形态。
 *
 *   能认列  连得上判断模型、并且管理员打开了「导入时让 AI 认列」（默认关）
 */
export async function 导入认列状态(): Promise<{ 能认列: boolean }> {
  await requireUser();
  return { 能认列: await 能认列() };
}

/** 开关开着才认列 */
async function 能认列(): Promise<boolean> {
  if (await 正在切换视图()) return false; // 只读预览不外发，导入认列回落规则
  return 自动判断开着();
}
