/**
 * 导入预览要读库的那两件（T-1393 从 import-actions.ts 抽出来）：停用渠道和改选名单、短号提示。只在服务端用。
 */
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 可选渠道条件, 能落的主渠道入口 } from "@/lib/enterprise/channel-main";
import { 渠道启用 } from "@/lib/enterprise/channel-main-core";
import { 归档号键 } from "@/lib/enterprise-import/clean";

export type 停用与短号预览 = {
  /** 号码太短（不到 10 位）没查重、照导的行数和行号（企业版，T-1393） */
  短号?: number;
  短号行号?: number[];
  /** 有「已停用」渠道时给：能改选的渠道名 */
  可选渠道?: string[];
};

/** 停用的渠道不挂；停用了、底下还没有渠道的主渠道名也照样说「已停用」 */
export async function 停用渠道名(库里渠道: ({ name: string } & Parameters<typeof 渠道启用>[0])[]): Promise<Set<string>> {
  const 停用 = new Set(库里渠道.filter((c) => !渠道启用(c)).map((c) => c.name));
  if (有规矩("渠道")) {
    for (const m of await prisma.entChannelMain.findMany({ where: { active: false }, select: { name: true } })) {
      if (!库里渠道.some((c) => c.name === m.name)) 停用.add(m.name);
    }
  }
  return 停用;
}

/** 「已停用」那一格能改选的渠道名：眼下启用、非历史的，加上能落的主渠道入口（和落库认的一致） */
async function 可选渠道名(): Promise<string[]> {
  const 们 = await prisma.channel.findMany({ where: 可选渠道条件, select: { name: true }, orderBy: { name: "asc" } });
  return [...new Set([...们.map((c) => c.name), ...(有规矩("渠道") ? (await 能落的主渠道入口()).keys() : [])])];
}

/** 不到 10 位的号不参与查重（M-导入-29）：照导，预览提一句 */
export function 短号账() {
  let 几行 = 0;
  const 行号们: number[] = [];
  return {
    记(r: { 行号: number; 值: { phone?: string } }) {
      if (!r.值.phone || 归档号键(r.值.phone)) return;
      几行++;
      if (行号们.length < 20) 行号们.push(r.行号);
    },
    出: () => (几行 ? { 短号: 几行, 短号行号: 行号们 } : {}),
  };
}

export async function 停用与短号(短号: ReturnType<typeof 短号账>, 归并: Map<string, { 标?: string }>): Promise<停用与短号预览> {
  return { ...短号.出(), ...([...归并.values()].some((q) => q.标 === "已停用") ? { 可选渠道: await 可选渠道名() } : {}) };
}
