import { 落一轮 } from "@/actions/chat-threads";

const 串 = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

/**
 * 关页面时还在答的那一问（save-turns 用 keepalive 发给 /api/ai/stream，T-1219）。
 * 只写得出「停下的」一轮：refs 在这里定死，浏览器给什么引用卡都不收
 */
export async function 存停下的一轮(v: unknown): Promise<Response> {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const question = 串(o.question, 4000);
  if (!question.trim()) return new Response("请求格式不正确", { status: 400 });
  const r = await 落一轮({
    conversationId: 串(o.conversationId, 64) || null,
    question,
    answer: 串(o.answer, 20_000),
    model: 串(o.model, 100),
    steps: Array.isArray(o.steps) ? o.steps.slice(0, 50) : undefined,
    refs: { 停了: true },
    标题前缀: 串(o.标题前缀, 12) || null,
    scope: 串(o.scope, 200) || null,
    换掉: 串(o.换掉, 64) || undefined,
  });
  return Response.json(r);
}
