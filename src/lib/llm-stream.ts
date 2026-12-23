/** OpenAI SSE状态；按行处理跨chunk事件，不把正常EOF误认为完整回答。 */
export class CompletionStream {
  private buffer = "";
  text = "";
  done = false;
  private finished = false;
  private truncated = false;
  get complete() { return (this.done || this.finished) && !this.truncated; }
  /** 上游说写满了 max_tokens（finish_reason=length） */
  get 写满() { return this.truncated; }
  hasContent = false;
  /** 收到过几次新字（正文、思考、工具调用都算；空行和保活注释不算），看门按它认「卡住了没有」 */
  新字数 = 0;
  usage: unknown;
  /** 最后一次见到的 finish_reason（记 AI 调用明细用） */
  finishReason: string | undefined;
  constructor(private onToken: (text: string) => void = () => {}) {}
  push(chunk: string) {
    this.buffer += chunk;
    if (this.buffer.length > 2_000_000) throw new Error("AI响应事件过长");
    let i: number;
    while ((i = this.buffer.indexOf("\n")) !== -1) {
      this.line(this.buffer.slice(0, i)); this.buffer = this.buffer.slice(i + 1);
    }
  }
  finish() { if (this.buffer.trim()) this.line(this.buffer); this.buffer = ""; }
  private line(line: string) {
    if (this.done || !line.trim().startsWith("data:")) return;
    const payload = line.trim().slice(5).trim();
    if (payload === "[DONE]") { this.done = true; return; }
    let data;
    try { data = JSON.parse(payload); } catch { return; }
    if (data?.usage) this.usage = data;
    if (typeof data?.choices?.[0]?.finish_reason === "string") this.finishReason = data.choices[0].finish_reason;
    if (["stop", "tool_calls", "function_call"].includes(data?.choices?.[0]?.finish_reason)) this.finished = true;
    if (data?.choices?.[0]?.finish_reason === "length") this.truncated = true;
    const delta = data?.choices?.[0]?.delta;
    if (delta?.content || delta?.reasoning_content || delta?.reasoning || delta?.tool_calls?.length) this.新字数++;
    if (typeof delta?.content === "string" && delta.content) {
      this.text += delta.content; this.hasContent = true;
      if (this.text.length > 4_000_000) throw new Error("AI回答过长");
      this.onToken(delta.content);
    }
    if (Array.isArray(delta?.tool_calls) && delta.tool_calls.length) this.hasContent = true;
  }
}

/** 流式回答开始写以后，连续多久没有新字就算断了（T-0891）。导出给测试改小 */
export const 流式时限 = { 无新字: 25_000 };

/**
 * 流式一趟的时限（T-0891）。原来一个 20 秒从发出管到写完，长回答写到第 20 秒就被掐断。现在分两段：
 * 收到响应头之前按「等首字」算；之后换成「总超时减已用」，再加「连续 25 秒没有新字就断」。
 * 断的时候抛 TimeoutError，和 AbortSignal.timeout 一样，调用方照旧按 name 认。
 */
export class 流式看门 {
  private 控 = new AbortController();
  private 总钟: ReturnType<typeof setTimeout>;
  private 字钟: ReturnType<typeof setTimeout> | undefined;
  readonly signal = this.控.signal;
  constructor(等首字: number) { this.总钟 = this.到点断(等首字); }
  private 到点断(毫秒: number) {
    const t = setTimeout(() => this.控.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")), Math.max(0, 毫秒));
    t.unref?.();
    return t;
  }
  收到响应头(正文还剩: number) { clearTimeout(this.总钟); this.总钟 = this.到点断(正文还剩); }
  /** 开始读正文时、每来一段新字时各调一次 */
  重计无新字() { clearTimeout(this.字钟); this.字钟 = this.到点断(流式时限.无新字); }
  收工() { clearTimeout(this.总钟); clearTimeout(this.字钟); }
}
