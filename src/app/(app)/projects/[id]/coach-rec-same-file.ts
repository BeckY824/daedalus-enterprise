import type { 录音给界面 } from "@/lib/enterprise/recording/rec-db";
import { 文件名打码 } from "@/lib/enterprise/notice-mask";
import { 文件指纹, 读记 } from "@/components/CoachRecorder/upload-mark";

/** 草稿是不是这个文件：大小一样、名字一样（销售教练看到的名字里号码打了码，按打码后的比） */
export const 是这个文件 = (d: 录音给界面, f: File) => d.总字节 === f.size && (d.文件名 === f.name || d.文件名 === 文件名打码(f.name));

/** 选到这个项目已经传过的同一个文件：只说一句，不拦（T-1610）。本机记号还指着待提交那条的（回话断在路上），点开始会直接接上它，不说 */
export function 同文件话({ 文件, 已有, 续Id, 记名, 用途 }: { 文件: File | null; 已有?: 录音给界面[]; 续Id?: string; 记名: string; /** 不带 = 录音点评 */ 用途?: "沟通" }): string | null {
  const 同 = 文件 ? (已有 ?? []).filter((d) => d.id !== 续Id && d.status !== "上传中" && 是这个文件(d, 文件)) : [];
  if (!同.length) return null;
  const 待交 = 同.filter((d) => d.status === "待提交");
  if (!待交.length) return `这个文件已经传过，在${用途 ? "上面的录音" : "沟通卡"}里；再传会多出一条`;
  if (待交.some((d) => d.id === 读记(记名)[文件指纹(文件!)])) return null;
  return `这个文件上一份已经传好了，点${用途 ? "上面那条的「转文字并整理」" : "沟通卡里那条的「提交整理」"}就行；再传会多出一条`;
}
