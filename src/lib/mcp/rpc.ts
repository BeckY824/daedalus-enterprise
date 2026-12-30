import { 列工具, 跑工具, 只用项目 } from "./tools";
import { recordAiUse } from "@/lib/ai-usage";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { AI范围注 } from "@/lib/enterprise/coach-scope";
import { 能看全部, 兼读全部 } from "@/lib/enterprise/permissions";
import { 占一次, 超限要记, 条数 } from "./ent-keys";

/**
 * MCP 的 JSON-RPC 处理。传输那一层（HTTP）在 api/mcp/route.ts，这里只管消息。
 *
 * 只实现**工具**这一块能力：initialize / tools/list / tools/call / ping。
 * 不做 resources、prompts、sampling——我们要交出去的就是那九个只读查询，
 * 多实现一样就多一样要长期对得上的协议面。
 *
 * 为什么是我们自己写而不是拿官方 SDK：这一层加起来不到一百行，
 * 而 SDK 会把一套传输、会话、能力协商的抽象带进桌面端的打包体积里。
 * 真到了要做 sampling / resources 那天再换不迟。
 */

/** 这个人本来就看得到全公司（总管理、不收窄的教练等）：范围说明里不写「不代表全公司」 */
async function 看得到全部(id: string): Promise<boolean> {
  const org = await 权限组织();
  return !!org && (能看全部({ id }, org) || 兼读全部({ id }, org));
}

/** 跟着客户端走：它报哪个版本我们就回哪个，认不出来的回我们支持的那个 */
const 支持的协议 = ["2025-06-18", "2025-03-26", "2024-11-05"];

export type 请求 = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };
export type 回应 = { jsonrpc: "2.0"; id: string | number | null; result: unknown } | { jsonrpc: "2.0"; id: string | number | null; error: { code: number; message: string } };

const 结果 = (id: 请求["id"], result: unknown): 回应 => ({ jsonrpc: "2.0", id: id ?? null, result });
const 出错 = (id: 请求["id"], code: number, message: string): 回应 => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function 处理(req: 请求, who: { id: string; name: string }, 版本: string): Promise<回应 | null> {
  switch (req.method) {
    case "initialize": {
      const 想要 = String((req.params as { protocolVersion?: unknown } | undefined)?.protocolVersion ?? "");
      return 结果(req.id, {
        protocolVersion: 支持的协议.includes(想要) ? 想要 : 支持的协议[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "daedalus-crm", version: 版本 },
        // 客户端会把这段显示给用户看，说清这把钥匙能干什么、不能干什么
        instructions:
          "这是一个 CRM 的只读接口：查客户、渠道、线索、商机、跟进记录和业务指标。" +
          "它写不了任何东西——要记一笔、改状态、排计划，请到 Daedalus CRM 里操作。" +
          (!有规矩("对外接口") ? "数据在这台机器上，不经过我们的服务器。" : (await 看得到全部(who.id)) ? "查到的是钥匙主人本人看得到的数据。" : "查到的只是钥匙主人本人看得到的数据，回答数量、金额、清单时要说明这一点，不要说成全公司的数。") +
          "结果里带「合计」的数，照抄、不要自己加减；合计覆盖哪些项，看结果里的「合计说明」。",
      });
    }

    // 通知没有 id，也不该回任何东西
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;

    case "ping":
      return 结果(req.id, {});

    case "tools/list":
      return 结果(req.id, { tools: 列工具(await 只用项目()) });

    case "tools/call": {
      const p = (req.params ?? {}) as { name?: unknown; arguments?: unknown };
      const name = typeof p.name === "string" ? p.name : "";
      const args = (p.arguments ?? {}) as Record<string, unknown>;
      /*
        留痕（批次 20d）：外部 agent 每调一次工具记一条 ai_use，记在令牌那个人名下。原来只记令牌生成和关闭，
        谁用 MCP 读了什么在操作日志里看不到。只记工具名和成没成，参数（可能带客户名、号码）不进日志——那张表全员可读
      */
      const 记 = (成: boolean, 尾 = "") => recordAiUse(who, "mcp", `MCP 调用：${name.slice(0, 40) || "(没给工具名)"}${尾}${成 ? "" : "（出错）"}`);
      const 企 = 有规矩("对外接口"), 等 = 企 ? 占一次(who.id) : null;
      if (等 !== null) {
        if (超限要记(who.id)) await 记(false, "，超过每分钟次数上限");
        return 结果(req.id, { content: [{ type: "text", text: `查得太频繁了，请 ${等} 秒后再试` }], isError: true });
      }
      try {
        const 原 = await 跑工具(name, args, who);
        let r: typeof 原 & { 范围说明?: string } = 原;
        if (企) {
          const org = await 权限组织();
          const 只一部分 = (await 看得到全部(who.id)) ? "" : "，不代表全公司";
          r = { 范围说明: `按 ${who.name} 本人看得到的范围查的${只一部分}。${AI范围注(org, who.id) ?? ""}`, ...原 };
        }
        await 记(true, 企 ? `，${条数(原.data)} 条` : "");
        return 结果(req.id, {
          content: [{ type: "text", text: JSON.stringify(r, null, 1) }],
          structuredContent: r,
          isError: false,
        });
      } catch (e) {
        /*
          工具自己出的错回成 isError 的**结果**，不是 JSON-RPC 的 error：
          协议里那个 error 表示「这条消息没法处理」，而「客户不存在」是一个
          模型应该看见并据此改口的答案。回成协议错误的话，对面只会说「工具坏了」。
        */
        await 记(false);
        return 结果(req.id, {
          content: [{ type: "text", text: e instanceof Error ? e.message : "调用失败" }],
          isError: true,
        });
      }
    }

    default:
      return 出错(req.id, -32601, `不支持的方法：${req.method}`);
  }
}
