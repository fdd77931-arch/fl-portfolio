// Match the question and the indexed title/metadata with the same vocabulary.
const vocabulary = [
  ['队列研究', /队列|\bcohort\b/i], ['横断面研究', /横断面|cross[- ]sectional/i],
  ['病例对照', /病例对照|case[- ]control/i], ['随机试验', /随机.{0,3}试验|randomi[sz]ed|\bRCT\b/i],
  ['系统综述', /系统综述|荟萃分析|systematic review|meta[- ]analysis/i],
  ['睡眠', /睡眠|失眠|\bsleep\b|insomnia/i], ['心肾代谢', /心肾代谢|\bCKM\b|cardiovascular[- ]kidney[- ]metabolic/i],
  ['死亡', /死亡|mortality/i], ['测量工具', /量表|天花板效应|psychometric|ceiling effect/i],
  ['样本量', /样本量|sample size/i], ['高血压', /高血压|hypertension/i],
  ['糖尿病', /糖尿病|diabetes/i], ['随访', /随访|follow[- ]up/i]
];
function tagsFor(text){return vocabulary.filter(([,pattern])=>pattern.test(text)).map(([name])=>name)}
export function selectPapers(rows,question,limit=8){
  const wanted=tagsFor(question),seen=new Set();
  const terms=[...new Set((question.toLowerCase().match(/[a-z][a-z-]{2,}/g)||[]).filter(t=>!['and','the','not','with','for','from','study','studies','research','pubmed','pmid'].includes(t)))];
  const ranked=[];
  for(const row of rows){
    const title=row.title?.trim(), abstract=row.abstractText?.trim();
    if(!title||!abstract||!row.id||row.retracted||/^(retraction|withdrawn)\b/i.test(title))continue;
    const types=(row.types||[]).join(' ');
    if(/retracted publication|retraction of publication/i.test(types))continue;
    const indexed=[title,types,...(row.headings||[])].join(' ');
    const tags=tagsFor(indexed), lower=indexed.toLowerCase();
    const score=wanted.filter(tag=>tags.includes(tag)).length*3+terms.filter(t=>lower.includes(t)).length;
    ranked.push({row:{...row,tags:['医学文献','含摘要',...tags]},score});
  }
  const selected=[];
  for(const {row} of ranked.sort((a,b)=>b.score-a.score)){
    const keys=['id:'+row.id,'title:'+row.title.trim().toLowerCase()];
    if(row.doi)keys.push('doi:'+row.doi.trim().toLowerCase());
    if(keys.some(k=>seen.has(k)))continue;
    keys.forEach(k=>seen.add(k));selected.push(row);
    if(selected.length===limit)break;
  }
  return selected;
}
