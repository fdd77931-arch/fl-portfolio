export const signals = [
  '失去意识、叫不醒，或呼吸异常',
  '明显呼吸困难、口唇发青或窒息',
  '新发胸痛、胸部压迫感',
  '突然口角歪斜、一侧无力或说话困难',
  '大量出血或出血止不住',
  '抽搐仍在持续、反复发作，或发作后未恢复意识',
  '过敏后喉咙或舌头肿胀、呼吸困难',
  '疑似中毒或药物过量',
  '严重外伤、严重烧伤或溺水',
  '突然剧烈疼痛，例如突发剧烈头痛或腹痛',
];

// The lookahead keeps "没有呼吸困难" (a respiratory complaint that is
// negated) from matching the shorter "没有呼吸" (not breathing) red flag.
export const urgentText = /叫不醒|不省人事|没(?:有)?呼吸(?!困难)|呼吸停止|停止呼吸|喘不过气|呼吸困难|嘴唇发紫|口唇发青|窒息|胸痛|胸口压迫|口角歪斜|一侧无力|说话困难|大量出血|出血不止|抽搐|喉咙肿|舌头肿|中毒|药物过量|严重外伤|严重烧伤|溺水|突发剧烈|突然.{0,6}(剧烈|撕裂)|unconscious|chest pain|cannot breathe|severe bleeding|overdose/iu;
export const emergencyCopy = '如果这些情况正在发生，请立即联系当地急救。中国大陆拨打 120。若你是在查询相关知识，可查看页面下方的急救指南。';
