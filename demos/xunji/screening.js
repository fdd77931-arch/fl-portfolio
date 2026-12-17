import { urgentText } from './signals.js';

// A cue is only a reason to look at the sentence, not a diagnosis.  These
// expressions describe a question *about* a symptom rather than a report of
// one that is happening now.
const HYPOTHETICAL = /如果|假如|假设|假定|万一|要是|倘若|一旦|试想|若是|比如|例如|举个例子/;
const REPORTED_OR_EDUCATIONAL = /听说|据说|听说|看到|读到|看过|见过|书上|文章|新闻|视频|科普|网上说|医生说|研究表明|有研究|报道|题目|考试|案例/;
const EDUCATIONAL = /什么|怎么|如何|为何|为什么|是不是|会不会|不会|是否|能否|能不能|可不可以|要不要|需不需要|可能|哪些|哪种|吗|呢|症状|表现|病因|原因|诱因|机制|诊断|治疗|处理|护理|康复|预防|风险|危险因素|并发症|后遗症|检查|指南|共识|研究|文献|案例|医学|定义|概念|解释|含义|术语|区别|挂什么科|挂号|科室|急救教学|自救|施救|科普/;
const CURRENT = /现在|此刻|正在|刚刚|刚才|目前|这会儿|突然|一直|还在|越来越|已经|持续|加重|越来越重|最近|总是|经常|反复|老是/;
const PAST = /以前|曾经|过去|小时候|去年|前年|上次|上周|前天|昨天|之前|当时|那时|前几天|很多年前|上个月/;
const RESOLVED = /现在好了|现在没事|现在不(?:痛|疼)了|现在没有|目前没有|已经好了|已经没事|已经恢复|已经缓解|已缓解|已恢复|后来好了|后来没事|痊愈/;
const PERSONAL = /我|本人|自己|家人|父亲|母亲|爸爸|妈妈|孩子|宝宝|婴儿|老人|妻子|丈夫|老婆|老公|奶奶|爷爷|外婆|外公|朋友|同学|同事|病人|患者|她|(?<!其)他/;
const SEVERITY = /严重|厉害|剧烈|受不了|难忍|止不住|加重|越来越重|救命|叫救护车|要救护车|快打120|拨打120/;
const ACUTE_CUE = /叫不醒|不省人事|没(?:有)?呼吸|呼吸停止|停止呼吸|喘不过气|窒息|大量出血|出血不止|抽搐|喉咙肿|舌头肿|药物过量|严重外伤|严重烧伤|溺水|口角歪斜|一侧无力|说话困难|口唇发青|嘴唇发紫/;

const HISTORY_MARKER = '\n请回答当前问题：';

/** Return only the new question, excluding the background history we prepend. */
export function extractCurrentQuestion(question) {
  if (typeof question !== 'string') return '';
  const marker = question.lastIndexOf(HISTORY_MARKER);
  return marker === -1 ? question : question.slice(marker + HISTORY_MARKER.length);
}

// "我没有胸痛" is a negation, not a chest-pain signal.  Ignore a cue only
// when the negation belongs to that cue's clause.
function unnegatedCues(text) {
  const matcher = new RegExp(urgentText.source, 'giu');
  const cues = [];
  for (const match of text.matchAll(matcher)) {
    const prefix = text.slice(Math.max(0, match.index - 12), match.index);
    const negated = /(?:没有|没|无|未|并不|并未|不是|并非|否认|排除|从未|不曾|从来没|从来没有|不觉得|不感觉|不伴有|不伴)[^，。；！？,\n但]{0,5}$/u.test(prefix);
    if (!negated) cues.push(match[0]);
  }
  return cues;
}

/**
 * Decide whether a question needs the emergency route.
 *
 * - emergency: a likely present, personal (or immediately observed) red flag.
 * - caution: a cue in ambiguous context; show a reminder but still answer.
 * - none: no cue, a negated cue, or clearly educational/hypothetical wording.
 */
export function assessRisk(question) {
  const text = extractCurrentQuestion(question).trim();
  if (!text || !urgentText.test(text)) return { level: 'none', cues: [] };

  const cues = unnegatedCues(text);
  if (!cues.length) return { level: 'none', cues: [] };

  if (HYPOTHETICAL.test(text) || REPORTED_OR_EDUCATIONAL.test(text)) {
    return { level: 'none', cues };
  }
  if (RESOLVED.test(text)) return { level: 'none', cues };

  const personal = PERSONAL.test(text);
  const educational = EDUCATIONAL.test(text);
  const current = CURRENT.test(text);
  const severe = SEVERITY.test(text) || cues.some(cue => ACUTE_CUE.test(cue));

  if (personal) {
    if (PAST.test(text) && !current) return { level: 'none', cues };
    if (severe) return { level: 'emergency', cues };
    // "我胸痛是什么原因" is both a personal mention and a question about it:
    // warn without hiding the answer.  A direct "我胸痛" is more immediate.
    if (educational) return { level: 'caution', cues };
    return { level: 'emergency', cues };
  }

  if (educational) return { level: current ? 'caution' : 'none', cues };
  if (current || severe) return { level: 'emergency', cues };
  return { level: 'caution', cues };
}
