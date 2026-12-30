# real-shapes 语料（T-0608）
格式照真实来源，内容全部虚构（号码用 1990000xxxx，邮箱 example.invalid）。每条对应一个解析入口，由 tests/real-shapes-corpus.test.ts 检查。

| 文件 | 来源格式 | 解析入口 |
|---|---|---|
| judge/judge-reply.txt | 判官模型回答（代码块包 JSON） | 解析判官回答（lib/enterprise/ai-judge.ts） |
| judge/follow-note.txt | 销售沟通记录正文 | 打码 / 提示词用户（同上） |
| ai/dsml-call.txt | DeepSeek 工具调用 DSML 标记混在正文 | 解析DSML（lib/llm-dsml.ts） |
| ai/bare-json-bubble.txt | 历史气泡里的 **{json}** 裸 JSON | 去裸JSON（lib/bare-json.ts） |
| im/wechat-export.txt | 微信聊天导出 txt（·昵称 / 时间 / 正文） | 解析聊天记录（lib/enterprise/wechat-zip.ts） |
| im/feishu-text-event.json | 飞书 im.message.receive_v1 文本事件（解密后） | 加密飞书事件 / 解密飞书事件 往返（packs/feishu/lib/feishu-events.ts） |
