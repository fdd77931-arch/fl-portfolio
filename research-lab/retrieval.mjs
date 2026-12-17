import rules from './metadata.json' with {type:'json'};
// Match the question and the indexed title/metadata with the same vocabulary.
const vocabulary = [
  ['睡眠', /睡眠|失眠|\bsleep\b|insomnia/i], ['心肾代谢', /心肾代谢|\bCKM\b|cardiovascular[- ]kidney[- ]metabolic/i],
  ['死亡', /死亡|mortality/i], ['测量工具', /量表|天花板效应|psychometric|ceiling effect/i],
  ['样本量', /样本量|sample size/i], ['高血压', /高血压|hypertension/i],
  ['糖尿病', /糖尿病|diabetes/i], ['随访', /随访|follow[- ]up/i],
  ['回归', /回归|\bregression\b|\blogistic\b/i],
  ['生存分析', /生存(?:分析|模型)?|\bsurvival\b|\bcox\b|kaplan[- ]meier/i],
  ['缺失数据', /缺失(?:数据|值)?|missing (?:data|values?)/i],
  ['多重插补', /多重插补|multiple imputation|\bmice\b/i],
  ['复杂抽样', /复杂抽样|复杂调查|抽样权重|调查权重|complex (?:survey|sampl)|survey[- ]weight|sampling weight/i],
  ['样条', /样条|\bsplines?\b/i],
  ['倾向评分', /倾向(?:性)?评(?:分|值)|倾向得分|propensity score|\bIPTW\b/i],
  ['因果推断', /因果|\bcausal\b|causality/i],
  ['预测评估', /预测(?:模型|评估|性能|效能|验证)?|校准|区分度|判别能力|\bpredict(?:ion|ive)\b|calibration|discrimination|\bAUC\b|\bAUROC\b|brier score|decision curve/i]
];
function tagsFor(text){return vocabulary.filter(([,pattern])=>pattern.test(text)).map(([name])=>name)}
const methodTags=new Set(vocabulary.slice(8).map(([name])=>name));
const stopWords=new Set('and the not with for from study studies research pubmed pmid only include exclude without papers paper articles article evidence please find search show explain about how what why does more details results using use analysis methods method published publication between prioritize prefer'.split(' '));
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
  if(!Number.isInteger(limit)||limit<=0)return [];
  const {allowed,years}=restrictions(filterQuestion);
  const preferred=/排除|不含|不要|exclude|without/i.test(filterQuestion)?null:label(filterQuestion);
  const wanted=tagsFor(question),seen=new Set();
  const topics=wanted.filter(tag=>!methodTags.has(tag));
  // Query syntax and design labels are not topical evidence. Keep design-only
  // browsing compatible, but do not let it bypass a supplied topic/method.
  const semantic=question.replace(new RegExp(rules.strict,'gi'),' ').replace(new RegExp(allDesigns,'gi'),' ').replace(/\b(?:AND|OR|NOT|TITLE_ABS|TITLE|ABSTRACT|EXT_ID|SRC|MED|FIRST_PDATE)\b/gi,' ');
  const terms=[...new Set((semantic.toLowerCase().match(/[a-z][a-z-]{2,}/g)||[]).filter(t=>!stopWords.has(t)))];
  const chineseIntent=semantic.replace(/[a-z0-9\s\p{P}\p{S}]/giu,'').replace(/只看|只要|仅看|仅纳入|只纳入|优先看|优先|仅限|只限|限于|检索|查找|保留|研究|文献|论文|证据|发表|出版|年|期间|间|到|至|或|和|及|请|看/g,'');
  const browseOnly=!wanted.length&&!terms.length&&!chineseIntent&&(allowed.size||years||preferred);
  // Explicit PMID requests are identity lookups, not topical searches. Never
  // infer this exception from arbitrary numbers (years, sample sizes, etc.).
  const requestedIds=new Set([...filterQuestion.matchAll(/(?:\bPMID\s*[:：]?\s*|pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{1,10})\b/gi)].map(match=>match[1]));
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
    // Abstracts are usable evidence too; matching only metadata misses methods
    // that authors describe in the abstract rather than the title or MeSH.
    const evidence=[indexed,abstract].join(' '),tags=tagsFor(evidence);
    const words=new Set(evidence.toLowerCase().match(/[a-z][a-z-]{2,}/g)||[]);
    const score=wanted.filter(tag=>tags.includes(tag)).length*3+terms.filter(t=>words.has(t)).length;
    if(requestedIds.size){if(!requestedIds.has(String(row.id)))continue;}
    else if(!browseOnly&&(score===0||(wanted.length&&!wanted.some(tag=>tags.includes(tag)))||(topics.length&&!topics.some(tag=>tags.includes(tag)))))continue;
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
