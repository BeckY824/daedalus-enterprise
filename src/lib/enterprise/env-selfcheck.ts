/**
 * 开关总览顶上的「环境密钥自检」（短板清单 4.1-2）：飞书推送 / 通讯录同步 / 录音三类所需的服务器环境变量设没设。
 * 只回布尔：不回变量值、不回变量名以外的任何片段（连长度、前缀都没有）；也不解密（_ENC 只看有没有）。
 * 变量名全部沿用现有代码里读的那几个（feishu-push.ts / org-sync.ts / asr/tencent.ts / asr/channel.ts），不新造。
 * 注意只看环境：飞书、钉钉的凭据也能在设置页存进库里，那份不算在这里（这行问的是「服务器环境里有没有」）。
 */
type 环境 = Record<string, string | undefined>;
export type 环境自检 = { 飞书推送: boolean; 通讯录同步: boolean; 录音: boolean };

const 有 = (env: 环境, 名: string) => !!env[名]?.trim();

export function 算环境自检(env: 环境 = process.env): 环境自检 {
  const 飞书 = 有(env, "ENT_FEISHU_APP_ID") && 有(env, "ENT_FEISHU_APP_SECRET");
  const 钉钉 = 有(env, "ENT_DINGTALK_APP_KEY") && 有(env, "ENT_DINGTALK_APP_SECRET");
  // 腾讯云密钥：_ENC（密文）或不带 _ENC 的明文，两个都要；假通道（ENT_ASR_FAKE，非 0）也算能跑
  const 腾讯 = (名: string) => 有(env, `${名}_ENC`) || 有(env, 名);
  const 假通道 = 有(env, "ENT_ASR_FAKE") && env.ENT_ASR_FAKE!.trim() !== "0";
  return {
    飞书推送: 飞书,
    通讯录同步: 飞书 || 钉钉,
    录音: 假通道 || (腾讯("ENT_TENCENT_ASR_SECRET_ID") && 腾讯("ENT_TENCENT_ASR_SECRET_KEY")),
  };
}
