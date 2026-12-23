/**
 * 企业版录音点评 · 读原声 / 给转写取文件 / 删主题的录音文件（从 coach-rec-db.ts 拆出来，那个文件行数卡着基线）。
 * 判定仍在 coach-rec.ts；读录音 / 读项目 / 不行 / 记音频已删 从 coach-rec-db.ts 引。
 */
import fs from "node:fs";
import path from "node:path";
import { defaultClient } from "@/lib/prisma";
import { 企业版 } from "./switch";
import { 读组织 } from "./org";
import { 能听原声, 格式类型, 是录音格式, 是录音编号 } from "./coach-rec";
import { 段文件, 录音根, 认录音文件, 文件大小, 删录音文件 } from "./coach-rec-store";
import { 关着, 读录音, 读项目, 不行, 记音频已删, type 人, type 结果 } from "./coach-rec-db";
import { 是已存沟通录音, 能听已存录音 } from "./follow-rec-saved";

/**
 * 听原声（GET :id/audio）：回文件绝对路径、类型；判定在 coach-rec.ts 能听原声。
 * PR3：录了几段的，交之前（待提交）带 ?seg=N 听第 N 段（audioPath 只指第 1 段；交了以后规整成一整条，seg 不认、给整条）
 */
export async function 取原声(me: 人, id: unknown, 段号?: unknown): Promise<结果<{ 文件: string; 类型: string; 大小: number; 名: string }>> {
  const r = await 读录音(id);
  const 已存 = 是已存沟通录音(r) ? r : null; // 保存后的沟通录音：谁能听跟着沟通附件走，不看开关
  const 关 = 已存 ? null : await 关着(r, me);
  if (关) return 关;
  if (!r) return 不行("找不到这条录音", 404);
  const p = 已存 ? null : await 读项目(r.projectId);
  if (已存 && !(await 能听已存录音(已存))) return 不行(已存.authorId === me.id ? "这条录音听不了：没有权限，或者已经删掉、到期了" : "找不到这条录音", 404); // 和编号不存在一样回 404，试不出编号
  if (!已存 && r.purpose === "沟通" && r.authorId !== me.id) return 不行("找不到这条录音", 404); // 别人没保存的沟通录音：同编号不存在
  if (!已存 && (!p || !能听原声(me, r, p, await 读组织()))) return 不行("原声只有发起人和项目负责人能听", 403);
  const 第 = typeof 段号 === "string" && /^\d{1,2}$/.test(段号) ? Number(段号) : null;
  const 分段 = 第 !== null && 第 >= 1 && 第 <= r.segCount && r.status === "待提交";
  const 段 = 分段 ? await 段文件(r, 第) : null; // 各段格式可以不一样（补录换了设备）
  const 文件 = 分段 ? 段?.文件 ?? null : 认录音文件(r.audioPath);
  const 格式 = 分段 ? 段?.格式 : r.format;
  const 大小 = 文件 ? 文件大小(文件) : null;
  if (!文件 || 大小 === null || !是录音格式(格式)) return 不行(r.status === "上传中" ? "还没传完" : "录音文件不在了", 404);
  return { ok: true, 文件, 类型: 格式类型[格式], 大小, 名: `录音-${r.id.slice(-6)}${分段 ? `-${第}` : ""}.${格式}` };
}

/** 设置页「测试连接」的样例音频（ffmpeg 现生成的 3 秒正弦音，不是业务数据）：编号前缀、放哪、多久以后不给取 */
export const 样例编号头 = "zasrtest";
export const 样例目录 = () => path.join(录音根(), "_asrtest");
const 样例有效毫秒 = 30 * 60 * 1000;

/**
 * 腾讯云取文件（GET fetch/:id，只认签名，签名在路由里验）：只给正在转写的（PR4 起才有）。开关关着照样拒。
 * 设置页「测试连接」走签名地址那条路时取的是样例音频（编号 zasrtest…，cuid 不会这样开头）：开关关着也给（开开关之前先测通），30 分钟后不给
 */
export async function 取给转写(id: string): Promise<{ 文件: string; 类型: string; 大小: number } | null> {
  if (id.startsWith(样例编号头) && 是录音编号(id)) {
    const 文件 = path.join(样例目录(), `${id}.m4a`);
    try {
      const st = fs.statSync(文件);
      return Date.now() - st.mtimeMs < 样例有效毫秒 ? { 文件, 类型: "audio/mp4", 大小: st.size } : null;
    } catch {
      return null;
    }
  }
  const r = await 读录音(id);
  if (!r || (await 关着(r, { id: r.authorId, role: "" })) || r.deletedAt || r.audioPurgedAt || r.status !== "转写中" || !是录音格式(r.format)) return null;
  const 文件 = 认录音文件(r.audioPath);
  const 大小 = 文件 ? 文件大小(文件) : null;
  return 文件 && 大小 !== null ? { 文件, 类型: 格式类型[r.format], 大小 } : null;
}

/** 系统管理员删主题（PR6，coach-topic-db.ts 删主题 调）：这个主题的录音文件删掉、记 audioPurgedAt（行留着）。不看开关。回删了几条 */
export async function 删主题的录音文件(topicId: string): Promise<number> {
  if (!企业版() || !topicId) return 0;
  const 们 = await defaultClient.entCoachRecording.findMany({ where: { topicId, audioPurgedAt: null }, select: { id: true, createdAt: true } });
  let 数 = 0;
  for (const r of 们) {
    if (!(await 删录音文件(r).then(() => true, () => false))) continue;
    await 记音频已删(r.id);
    数 += 1;
  }
  return 数;
}
