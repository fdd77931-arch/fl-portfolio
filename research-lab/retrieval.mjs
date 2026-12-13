import rules from './metadata.json' with {type:'json'};
// Match the question and the indexed title/metadata with the same vocabulary.
const vocabulary = [
  ['睡眠', /睡眠|失眠|\bsleep\b|insomnia/i], ['心肾代谢', /心肾代谢|\bCKM\b|cardiovascular[- ]kidney[- ]metabolic/i],
  ['死亡', /死亡|mortality/i], ['测量工具', /量表|天花板效应|psychometric|ceiling effect/i],
  ['样本量', /样本量|sample size/i], ['高血压', /高血压|hypertension/i],
  ['糖尿病', /糖尿病|diabetes/i], ['随访', /随访|follow[- ]up/i]
];
function tagsFor(text){return vocabulary.filter(([,pattern])=>pattern.test(text)).map(([name])=>name)}
const designs=Object.entries(rules.designs);
const allDesigns=designs.map(([,pattern])=>'(?:'+pattern+')').join('|');
const label=text=>designs.find(([,pattern])=>new RegExp(pattern,'i').test(text))?.[0];
export function restrictions(question){
  const allowed=new Set();
  for(const marker of question.matchAll(new RegExp(rules.strict,'gi'))){
    let rest=question.slice(marker.index+marker[0].length);
    let match=rest.match(new RegExp('^(?:'+allDesigns+')','i'));
    while(match){
      allowed.add(label(match[0]));
      rest=rest.slice(match[0].length);
      const join=rest.match(/^(?:研究)?\s*(?:或|和|及|、|\/|\bor\b)\s*/i);
      if(!join)break;
      rest=rest.slice(join[0].length);
      match=rest.match(new RegExp('^(?:'+allDesigns+')','i'));
    }
  }
  return {allowed,years:question.match(new RegExp(rules.yearRange))};
}
export function selectPapers(rows,question,limit=8,filterQuestion=question){
  const {allowed,years}=restrictions(filterQuestion);
  const preferred=/排除|不含|不要|exclude|without/i.test(filterQuestion)?null:label(filterQuestion);
  const wanted=tagsFor(question),seen=new Set();
  const terms=[...new Set((question.toLowerCase().match(/[a-z][a-z-]{2,}/g)||[]).filter(t=>!['and','the','not','with','for','from','study','studies','research','pubmed','pmid'].includes(t)))];
  const ranked=[];
  for(const row of rows){
    const title=row.title?.trim(), abstract=row.abstractText?.trim();
    if(!title||!abstract||!row.id||row.retracted||/^(retraction|withdrawn)\b/i.test(title))continue;
    const types=(row.types||[]).join(' ');
    if(/retracted publication|retraction of publication/i.test(types))continue;
    const indexed=[title,types,...(row.headings||[])].join(' ');
    const titleKind=label(title);
    const kind=['研究方案','系统综述'].includes(titleKind)?titleKind:label(types)||titleKind||label((row.headings||[]).join(' '))||'待核实';
    if(allowed.size&&!allowed.has(kind))continue;
    if(years&&!(Number(row.pubYear)>=Number(years[1])&&Number(row.pubYear)<=Number(years[2])))continue;
    const tags=tagsFor(indexed), lower=indexed.toLowerCase();
    const score=wanted.filter(tag=>tags.includes(tag)).length*3+terms.filter(t=>lower.includes(t)).length;
    ranked.push({row:{...row,tags:['医学文献','含摘要',kind,...tags]},preferred:kind===preferred,score});
  }
  const selected=[];
  for(const {row} of ranked.sort((a,b)=>Number(b.preferred)-Number(a.preferred)||b.score-a.score)){
    const keys=['id:'+row.id,'title:'+row.title.trim().toLowerCase()];
    if(row.doi)keys.push('doi:'+row.doi.trim().toLowerCase());
    if(keys.some(k=>seen.has(k)))continue;
    keys.forEach(k=>seen.add(k));selected.push(row);
    if(selected.length===limit)break;
  }
  return selected;
}
