import { spawnSync } from "node:child_process";

// 要真 ffmpeg 的用例都从这里拿判断。GitHub 上缺了整份报红（以前悄悄跳过，录音用例一直没跑）；本机没装照旧跳过。
// scripts/ci/ffmpeg-for.sh 按「哪份用例引了本文件」决定这一片装不装，别在用例里另写一份判断。
export const 有ffmpeg = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
if (!有ffmpeg && process.env.GITHUB_ACTIONS === "true")
  throw new Error("GitHub 这台机器上没有 ffmpeg / ffprobe，录音用例不能跳过。查跑测试那一步之前有没有 bash scripts/ci/ffmpeg-for.sh、它装成没有");
