'use strict';
const $=id=>document.getElementById(id);
const base='https://fl-public-health-research.fdd77931-drug-safety.workers.dev';
function read(key){try{const value=JSON.parse(localStorage.getItem('phlab-'+key));return Array.isArray(value)?value:[]}catch{return []}}
function write(key,value){try{localStorage.setItem('phlab-'+key,JSON.stringify(value))}catch{}}
function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
function button(text,action,cls){const n=el('button',text,cls);n.type='button';n.onclick=action;return n}
function disclosure(label,cls){const node=el('details',null,cls);node.append(el('summary',label));return node}
const library=read('library');
const prefix='phlab-turn-v3:';
function loadThreads(){
 const grouped=new Map();
 let legacy=read('threads-v2');
 if(!legacy.length)legacy=read('history').filter(t=>typeof t?.question==='string').map(t=>({title:t.question,turns:[t]}));
 function add(threadId,title,turn){
  if(typeof threadId!=='string'||typeof turn?.question!=='string'||typeof turn.id!=='string')return;
  turn.steps=Array.isArray(turn.steps)?turn.steps:[];turn.articles=Array.isArray(turn.articles)?turn.articles.filter(a=>a&&typeof a.title==='string'):[];
  if(!grouped.has(threadId))grouped.set(threadId,{id:threadId,title,turns:[]});
  const turns=grouped.get(threadId).turns, i=turns.findIndex(t=>t.id===turn.id);
  if(i<0)turns.push(turn);else turns[i]=turn;
 }
 legacy.forEach((t,i)=>Array.isArray(t?.turns)&&t.turns.forEach((turn,j)=>add('legacy-'+i,t.title,{...turn,id:'legacy-'+i+'-'+j,time:-100000*i+j})));
 try{
  for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
   try{const {threadId,title,turn}=JSON.parse(localStorage.getItem(key));add(threadId,title,turn)}catch{continue}
  }
 }catch{status('部分本地记忆未能读取。')}
 for(const t of grouped.values())t.turns.sort((a,b)=>a.time-b.time||a.id.localeCompare(b.id));
 return [...grouped.values()].sort((a,b)=>b.turns.at(-1).time-a.turns.at(-1).time);
}
let threads=loadThreads(),active=null,busy=null;
function saveTurn(thread,turn){
 try{localStorage.setItem(prefix+turn.id,JSON.stringify({threadId:thread.id,title:thread.title,turn}))}
 catch{status('本轮未能保存到浏览器，关闭窗口前请保留所需内容。')}
}
function refresh(){
 const id=active?.id;
 threads=loadThreads();active=threads.find(t=>t.id===id)||active;nav();render(true);
}
window.addEventListener('storage',e=>{if(e.key?.startsWith(prefix)&&!busy)refresh()});
function status(text){$('notice').textContent=text}
function show(page){
 $('research').hidden=page!=='research';$('library').hidden=page!=='library';
 $('crumb').textContent=page==='library'?'我的文献夹':'研究对话';
 document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
 document.querySelector('.nav').classList.remove('open');if(page==='library')papers($('saved'),library);
}
function clearFile(){$('figure').value='';$('attached').hidden=true}
function rememberThread(t){try{sessionStorage.setItem('phlab-active',t?.id||'')}catch{}}
function select(t){
 rememberThread(t);
 busy?.abort();busy=null;sending(false);active=t;$('question').value='';clearFile();status('');
 show('research');render(true);nav();
}
function nav(){
 $('count').textContent=library.length;
 $('history').replaceChildren(...threads.map(t=>{const b=button(t.title,()=>select(t));b.classList.toggle('active',t===active);return b}));
}
function papers(node,items){
 node.replaceChildren();
 if(!items.length){node.append(el('p','还没有收藏的文献。'));return}
 items.forEach((a,i)=>{
  const row=el('article',null,'paper'), info=el('div');
  info.append(el('div',[a.pubYear,a.journalTitle,...(a.tags||[]),(/^\d+$/.test(a.id)?'PMID '+a.id:'')].filter(Boolean).join(' · '),'meta'),el('h3',(i+1)+'. '+a.title));
  const toggle=button('',()=>{const idx=library.findIndex(x=>x.id===a.id);if(idx>=0)library.splice(idx,1);else library.unshift(a);write('library',library);nav();if(node===$('saved'))papers(node,library);else sync()});
  function sync(){const on=library.some(x=>x.id===a.id);toggle.textContent=on?'已收藏 ✓':'＋ 收藏';toggle.setAttribute('aria-pressed',String(on))}
  sync();const d=disclosure('查看摘要与来源'),url=el('a','打开原始来源 ↗');url.href=a.url && /^https:\/\//i.test(a.url)?a.url:'https://pubmed.ncbi.nlm.nih.gov/'+encodeURIComponent(a.id)+'/';url.target='_blank';url.rel='noopener noreferrer';
  d.append(el('p',a.abstractText||'这条记录没有提供摘要。'),url);row.append(info,toggle,d);node.append(row);
  });
}
function readableMath(text){
 let value=text.replace(/\$\$?/g,'').replace(/\\[()[\]]/g,'');
 for(let i=0;i<3;i++)value=value.replace(/\\(?:d)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,'($1)/($2)');
 return value.replace(/\\text\s*\{([^{}]+)\}/g,'$1')
  .replace(/\\(?:times|cdot)\b/g,'×').replace(/\\approx\b/g,'≈').replace(/\\ll\b/g,'≪').replace(/\\gg\b/g,'≫')
  .replace(/\\leq?\b/g,'≤').replace(/\\geq?\b/g,'≥').replace(/\\pm\b/g,'±').replace(/\\%/g,'%')
  .replace(/\\(?:left|right)\b/g,'').replace(/\\[,;! ]/g,' ');
}
function plainAnswer(value){
 let item=0,inCode=false;
 return String(value||'').split(/\r?\n/).map(line=>{
  if(/^\s*```/.test(line)){inCode=!inCode;return ''}
  if(inCode)return line;
  let text=line.replace(/^\s{0,3}#{1,6}\s+/,'')
   .replace(/(?<![A-Za-z0-9_])\*\*(?=\S)(.+?)\*\*(?!\*)/g,'$1')
   .replace(/(?<![\w])__(?=\S)(.+?)__(?![\w])/g,'$1');
  text=readableMath(text);
  if(text.includes('|')&&/^\s*\|?\s*:?-{2,}/.test(text))return '';
  if(/^\s*\|.*\|\s*$/.test(text)){
   const cells=text.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(cell=>cell.trim()).filter(Boolean);
   if(cells.length>1)return '· '+cells.join(' · ');
  }
  if(/^\s*[-*•]\s+(?!\d)/.test(text))return text.replace(/^\s*[-*•]\s+/,++item+'. ');
  if(text.trim())item=0;
  return text;
 }).join('\n').trim();
}
function modelLabel(info){
 if(!info?.model)return '';
 const provider={deepseek:'DeepSeek',bailian:'阿里百炼','workers-ai':'Cloudflare Workers AI'}[info.provider]||info.provider;
 return provider+' · '+info.model;
}
function evidenceSummary(status){
 if(!status)return '';
 if(status.retrieval==='matched')return '本轮检索到 '+(status.literatureCount||0)+' 篇相关文献 · 仅核对题录与摘要';
 if(status.retrieval==='no_results')return '本轮未找到符合条件的研究文献 · 以下为通用方法建议，不是已被文献证实的结论';
 if(status.retrieval==='unavailable')return '文献服务暂不可用 · 以下为通用方法建议，不是已被文献证实的结论';
 if(status.retrieval==='not_requested')return '未检索文献 · 以下主要依据模型的方法学推理';
 if(status.retrieval==='metadata_verified')return '已核对 Crossref 题录 · 未核验全文或研究结论';
 return '';
}
function render(reset=false){
 const host=$('conversation'), pane=$('transcript'), turns=active?.turns||[];
 const follow=reset||pane.scrollHeight-pane.clientHeight-pane.scrollTop<48;
 if(reset)host.replaceChildren();
 const start=reset?0:Math.min(host.children.length,Math.max(0,turns.length-1));
 $('research').querySelector('.welcome').hidden=!!turns.length;
 for(let i=start;i<turns.length;i++){
  const turn=turns[i];
  const row=el('article',null,'turn');row.append(el('p',turn.question,'question-bubble'));
  const pending=busy&&turn===active.turns.at(-1),steps=turn.steps||[];
  if(steps.length){const log=disclosure(pending?steps.at(-1):'处理记录 · '+steps.length+' 步','process'+(pending?' pending':''));log.open=!!pending;
   const ol=el('ol');steps.forEach(s=>ol.append(el('li',s)));log.append(ol);row.append(log)}
  const ans=el('div',null,'reply'),articles=turn.articles||[];
  const summary=evidenceSummary(turn.evidenceStatus);
  if(summary){
   const meta=el('div',null,'evidence-state');meta.append(el('strong',summary));
   const model=modelLabel(turn.model);if(model)meta.append(el('span',model,'model-tag'));
   if(turn.evidenceStatus.fullTextVerified===false&&turn.evidenceStatus.retrieval==='matched')meta.append(el('small','未核验全文 · 引文仅限本轮资料'));
   ans.append(meta);
  }
  const refs=disclosure('查看回答来源 · '+articles.length+' 条','evidence'),list=el('div');
  const answer=plainAnswer(turn.answer);
  for(const paragraph of answer.split(/\n\s*\n/).filter(Boolean)){
   const cited=[...paragraph.matchAll(/\[(\d+)\]/g)].map(m=>articles[+m[1]-1]).filter(Boolean);
   const stepsText=steps.join(' ');
   const crossref=stepsText.includes('向 Crossref');
   let label=turn.failed?'处理状态':turn.origin;
   if(!label&&turn.evidenceStatus){
    const categories=[...new Set(cited.map(a=>a.journalTitle==='方法学参考资料'?'方法学索引':a.journalTitle==='公式计算'?'公式计算':/^\d+$/.test(a.id)?'文献摘要':'参考资料'))];
    if(cited.length)label='本轮资料支持 · '+categories.join('、')+' · 模型整理';
   }
   if(!turn.evidenceStatus){
    if(!label&&crossref)label='数据库核查 · Crossref';
    if(!label&&articles.some(a=>a.journalTitle==='公式计算')&&paragraph.includes('计算'))label='公式计算';
    if(!label&&cited.length)label='RAG · '+[...new Set(cited.map(a=>a.journalTitle==='方法学参考资料'?'方法学资料库':/^\d+$/.test(a.id)?'医学文献':'参考资料'))].join('、')+' · 模型整理';
    if(!label&&turn.query&&!articles.length&&turn.answer.startsWith('本轮未取到'))label='文献检索状态';
    if(!label)label=stepsText.includes('整理回答')||stepsText.includes('起草研究')||turn.generated?'模型生成 · 本段无直接引文':'历史回答 · 来源未记录';
   }
   if(label)ans.append(el('small',label,'origin'));
   const block=el('div');ans.append(block);
  for(const part of paragraph.split(/(\[\d+\])/g)){
   const num=/^\[(\d+)\]$/.exec(part);
   if(num&&articles[+num[1]-1])block.append(button(part,()=>{refs.open=true;const target=list.children[+num[1]-1];target.querySelector('details').open=true;target.scrollIntoView({block:'nearest'})},'citation'));
   else block.append(document.createTextNode(part));
  }
  }
  row.append(ans);
  if(!pending&&!turn.failed&&turn.answer){
   const copy=button('复制答案',()=>copyAnswer(answer,copy));
   copy.setAttribute('aria-live','polite');row.append(copy);
  }
  if(articles.length){papers(list,articles);if(turn.query)refs.append(el('p','检索式：'+turn.query,'meta'));refs.append(list);row.append(refs)}
  if(turn.chart)row.append(chartEditor(turn));
  if(!pending){
   const next=el('div',null,'next');
   const suggestions=turn.questions?.length ? turn.questions : articles.length ? ['基于这些文献起草研究方案','这些研究有哪些方法学局限？'] : [];
   for(const question of suggestions) next.append(button(question,()=>submit(question,turn)));
   if(suggestions.length) row.append(next);
  }
  if(turn.failed&&!pending)row.append(button('重新提问',()=>{$('question').value=turn.question;$('question').focus()}));
  if(host.children[i])host.children[i].replaceWith(row);else host.append(row);
 }
 if(follow)pane.scrollTop=pane.scrollHeight;
}
async function copyAnswer(text,control){
 try{
  if(!navigator.clipboard?.writeText)throw Error('clipboard');
  await navigator.clipboard.writeText(text);
 }catch{
  const field=document.createElement('textarea');field.value=text;
  field.style.position='fixed';field.style.opacity='0';document.body.append(field);field.select();
  let copied=false;
  try{copied=document.execCommand('copy')}catch{}finally{field.remove();control.focus()}
  if(!copied){status('浏览器未允许复制，请选中回答正文复制。');return}
 }
 control.textContent='已复制';
 setTimeout(()=>{control.textContent='复制答案'},1600);
}
function chartEditor(turn){
 const thread=active;
 const box=el('div',null,'chart');box.innerHTML='<label>效应量 <select data-key="metric"><option>HR</option><option>OR</option><option>RR</option></select></label><label class="sr">组名、点估计、下限、上限</label><textarea data-key="rows" aria-label="组名、点估计、下限、上限" rows="3" placeholder="每行：组名, 点估计, 下限, 上限"></textarea><button type="button" data-key="redraw">确认数值并绘图</button><p data-key="plotstatus" role="status"></p><div data-key="plot"></div><button type="button" data-key="export" disabled>下载 SVG</button>';
 const field=k=>box.querySelector('[data-key="'+k+'"]');
 field('metric').value=turn.chart.metric;field('rows').value=turn.chart.rows;
 const edit=()=>{Object.assign(turn.chart,{rows:field('rows').value,metric:field('metric').value,confirmed:false});field('plot').replaceChildren();field('export').disabled=true;field('plotstatus').textContent='';saveTurn(thread,turn)};
 field('rows').oninput=edit;field('metric').onchange=edit;
 field('redraw').onclick=()=>{draw(box);turn.chart.confirmed=!field('export').disabled;saveTurn(thread,turn)};
 if(turn.chart.confirmed)draw(box);
 const explain=button('解读这些区间',()=>submit('请解读这些已核对的效应值和置信区间。',turn));
 box.append(explain);
 field('export').onclick=()=>{const url=URL.createObjectURL(new Blob([field('plot').firstChild.outerHTML],{type:'image/svg+xml'}));const a=el('a');a.href=url;a.download='forest-plot.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
 return box;
}
function uniqueId(){
 if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function sending(on){
 $('submit').disabled=on;$('submit').textContent=on?'正在处理…':'发送 ↑';$('stop').hidden=!on;
}
async function submit(question,source=null){
 if(busy)return;
 const file=$('figure').files[0];question=question.trim()||(file?'请概括这个文件的主要内容':'');if(!question)return $('question').focus();
 if(file&&(!$('figure').accept.split(',').includes('.'+file.name.split('.').pop().toLowerCase())||!file.size||file.size>10000000)){status('请选择支持的非空文件，最大 10 MB。');return}
 if(!active){active={id:uniqueId(),title:question,turns:[]};threads.unshift(active);rememberThread(active)}
 const thread=active;
 const current=thread.turns.filter(t=>!t.failed&&t.answer);
 const prior=current.slice(-8).map(({question,answer})=>({question,answer}));
 const evidence=source||[...current].reverse().find(t=>t.articles?.length);
 const turn={id:uniqueId(),time:Date.now(),question,steps:[],answer:''};thread.turns.push(turn);const ctrl=new AbortController();busy=ctrl;
 let timedOut=false;
 const timer=setTimeout(()=>{timedOut=true;ctrl.abort()},120000);
 function step(s){if(active===thread&&busy===ctrl){turn.steps.push(s);render()}}
 try{
 sending(true);$('question').value='';show('research');status('');nav();$('transcript').scrollTop=$('transcript').scrollHeight;step('已收到问题');
  if(file && !(file.size<=1500000 && ['image/png','image/jpeg'].includes(file.type))){
   step('正在解读文件 · '+file.name);
   const fields=new FormData();
   fields.append('file',file);fields.append('question',question);fields.append('context',JSON.stringify(prior));
   const res=await fetch(base+'/file-chat',{method:'POST',body:fields,signal:ctrl.signal});
   const data=await res.json();if(!res.ok||!data.answer)throw Error(data.error||'文件解读未完成。');
   turn.answer=data.answer;turn.origin='上传文件 · '+file.name+' · 模型解读';
  }else if(file){
   const forest=/森林|置信区间|重绘|forest plot/i.test(question);
   step('正在读取图片 · '+file.name);
   const path=forest?'/read-figure':'/image-chat?q='+encodeURIComponent(question);
   const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':file.type},body:file,signal:ctrl.signal});const data=await res.json();if(!res.ok)throw Error(data.error);
   turn.origin='上传图片 · 模型识读';
   if(forest){turn.chart={rows:(data.rows||[]).map(r=>r.join(',')).join('\n'),metric:'HR'};turn.answer='请核对图中的组名、效应量类型与 95% 置信区间，再确认绘图。读不清的行可以手动补录。'}
   else turn.answer=data.answer;
  }else if(((source?.chart&&/解读|解释/.test(question))||(/解读|解释|跨过|包含.?1/.test(question)&&!/[重绘制]图/.test(question)&&thread.turns.at(-2)?.chart))){
   turn.origin='用户数据 · 区间核对';
   const chart=(source||thread.turns.at(-2)).chart;
   step('核对效应量、区间和参考值 1');
   if(!chart.confirmed){turn.answer='请先在上一条回答里核对组名和区间，点击「确认数值并绘图」，再解读这些数值。'}
   else{
    const lines=chart.rows.trim().split(/\n/).map(s=>s.split(/[,，]/).map(v=>v.trim()));
    turn.answer=lines.map(([name,est,lo,hi])=>name+'：'+chart.metric+' '+est+'（95% CI '+lo+'–'+hi+'），区间'+(+lo<=1&&+hi>=1?'包含 1。':+hi<1?'完全低于 1。':'完全高于 1。')).join('\n')+'\n\n效应方向还取决于结局编码和参照组。比较组间效应差异，需要交互检验或直接对比估计。';
   }
  }else if(/森林图|forest plot/i.test(question)){
   turn.origin='绘图工具 · 用户输入';
   step('准备效应量与区间核对表');
   const rows=question.split(/[\n；;]/).map(s=>s.trim()).filter(s=>/^[^,，]+[,，]\s*[\d.]+\s*[,，]\s*[\d.]+\s*[,，]\s*[\d.]+$/.test(s));
   turn.chart={rows:rows.join('\n'),metric:question.match(/\b(OR|RR|HR)\b/i)?.[1].toUpperCase()||'HR'};turn.answer='可以。请按「组名, 点估计, 下限, 上限」逐行核对，或添加图片并输入“重绘森林图”。';
  }else{
   const sourceIds=(evidence?.articles||[]).map(a=>a.id).filter(id=>/^\d+$/.test(id));
   const body=JSON.stringify({question,context:prior,sourceIds,pinned:!!source&&/这些文献|这些研究/.test(question),progress:typeof TextDecoderStream==='function' && typeof ReadableStream!=='undefined' && typeof ReadableStream.prototype.pipeThrough==='function'});
   let data;
   try{
    const res=await fetch(base+'/research',{method:'POST',headers:{'Content-Type':'application/json'},body,signal:ctrl.signal});
    if(!res.ok){const err=await res.json();throw Object.assign(Error(err.error),{http:res.status})}
    if(res.headers.get('Content-Type')?.includes('ndjson')){
     const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();let buffer='';
     while(true){const {done,value}=await reader.read();if(done)break;buffer+=value;const lines=buffer.split('\n');buffer=lines.pop();for(const line of lines){if(!line)continue;const event=JSON.parse(line);if(event.stage)step(event.stage+(event.detail?' · '+event.detail:''));if(event.result)data=event.result}}
    }else data=await res.json();
    if(!data||data.error)throw Error(data?.error||'研究连接中断。');
   }catch(e){if(ctrl.signal.aborted||e.http===429||!/查.{0,5}文献|检索|找.{0,5}(文献|论文)/.test(question))throw e;step('切换到公开文献直连检索');data=await directSearch(question,ctrl.signal)}
   Object.assign(turn,data);turn.generated=!turn.origin;
  }
  if(file&&active===thread&&$('figure').files[0]===file)clearFile();
  step('回答已整理');
 }catch(e){if(active===thread&&!$('question').value)$('question').value=question;turn.answer=ctrl.signal.aborted?(timedOut?'回答超时，请重试。':'本次处理已停止。'):(e instanceof TypeError?'未能连接科研服务，请检查网络后重试。':e.message||'这次处理未完成。');turn.failed=true}
 finally{clearTimeout(timer);saveTurn(thread,turn);if(busy===ctrl){busy=null;sending(false);refresh() }else if(!busy)refresh()}
}
async function directSearch(question,signal){
 const pairs=[['睡眠','sleep'],['CKM','cardiovascular-kidney-metabolic'],['死亡','mortality'],['步行','walkability'],['高血压','hypertension'],['体力活动','physical activity'],['老龄化','healthy aging'],['糖尿病','diabetes'],['队列','cohort']];
 const words=pairs.filter(([word])=>question.includes(word)).map(([,term])=>'"'+term+'"');
 const query=/[一-龥]/.test(question)&&words.length?words.join(' AND '):question;
 const url=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
 url.search=new URLSearchParams({query:'('+query+') AND SRC:MED',format:'json',resultType:'core',pageSize:'30'});
 const res=await fetch(url,{signal});if(!res.ok)throw Error('文献服务暂时不可用。');
 const data=await res.json();
 const {selectPapers}=await import('./retrieval.mjs?v=metadata2');
 const articles=selectPapers(data.resultList.result.map(a=>({id:a.id,title:a.title,doi:a.doi,types:a.pubTypeList?.pubType||[],headings:(a.meshHeadingList?.meshHeading||[]).map(h=>h.descriptorName),retracted:a.isRetracted==='Y',pubYear:a.pubYear,journalTitle:a.journalInfo?.journal?.title||'',abstractText:(a.abstractText||'').replace(/<[^>]+>/g,' ')})),question+' '+query,8,question);
 return {origin:'数据库直查 · Europe PMC',query,articles,answer:'已切换到公开文献直连检索。'+(articles.length?'请展开下方原始摘要核对研究人群、方法与结局。':'未找到记录，可尝试英文主题词。')};
}
function draw(box){
 const $=key=>box.querySelector('[data-key="'+key+'"]');
 const parts=$('rows').value.trim().split(/\n/).map(s=>s.split(/[,，]/).map(v=>v.trim()));
 if(parts.length>30||parts.some(r=>r.length!==4||!r[0]||r.slice(1).some(v=>!Number.isFinite(Number(v))||Number(v)<=0)||+r[2]>+r[1]||+r[1]>+r[3])){
  $('plotstatus').textContent='请填写 1–30 行，所有数值为正数，且下限 ≤ 点估计 ≤ 上限。';$('plot').replaceChildren();$('export').disabled=true;return
 }
 const NS='http://www.w3.org/2000/svg',width=800,height=80+parts.length*48;
 function svgNode(tag,attrs,text){let n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(text)n.textContent=text;return n}
 const svg=svgNode('svg',{xmlns:NS,viewBox:'0 0 '+width+' '+height,role:'img','aria-label':'森林图，对数刻度，参考线为 1'});
 const min=Math.min(0,...parts.map(r=>Math.log(+r[2])))-0.1,max=Math.max(0,...parts.map(r=>Math.log(+r[3])))+0.1;
 const x=v=>175+(Math.log(v)-min)/(max-min)*360;
 function line(x1,y1,x2,y2,color,dash){svg.append(svgNode('line',{x1,y1,x2,y2,stroke:color,'stroke-width':2,'stroke-dasharray':dash||'none'}))}
 function label(x,y,value){svg.append(svgNode('text',{x,y,fill:'#254535','font-size':16,'font-family':'sans-serif'},value))}
 label(16,28,'分组');label(575,28,$('metric').value+'（95% CI）');line(x(1),40,x(1),height-27,'#94a095','4 4');label(x(1)-4,height-9,'1');
 parts.forEach(([name,est,lo,hi],i)=>{const y=61+i*48;label(16,y+5,name.slice(0,10));line(x(lo),y,x(hi),y,'#347451');line(x(lo),y-5,x(lo),y+5,'#347451');line(x(hi),y-5,x(hi),y+5,'#347451');svg.append(svgNode('circle',{cx:x(est),cy:y,r:6,fill:'#20583d'}));label(575,y+5,est+' ('+lo+'–'+hi+')')});
 $('plot').replaceChildren(svg);$('plotstatus').textContent='已绘制 '+parts.length+' 组 · 对数刻度 · 虚线为无效值 1';$('export').disabled=false
}
$('stop').onclick=()=>busy?.abort();
$('ask').onsubmit=e=>{e.preventDefault();submit($('question').value)};
$('question').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();$('ask').requestSubmit()}};
$('attach').onclick=()=>$('figure').click();
$('figure').onchange=()=>{const f=$('figure').files[0];if(!f)return;$('attached').hidden=false;$('attached').querySelector('span').textContent=f.name+' · 发送后解读 · 最大 10 MB，请使用去标识化文件';$('question').focus()};
$('remove').onclick=clearFile;
$('menu').onclick=()=>document.querySelector('.nav').classList.toggle('open');
$('new').onclick=()=>select(null);
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>show(b.dataset.page));
document.querySelectorAll('.topics button').forEach(b=>b.onclick=()=>submit(b.textContent));
$('voice').onclick=()=>{
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!Recognition){status('当前浏览器未提供语音识别，可使用系统听写。');return}
 const mic=new Recognition();mic.lang='zh-CN';const b=$('voice');b.disabled=true;b.textContent='正在听…';
 mic.onresult=e=>{$('question').value=($('question').value+' '+e.results[0][0].transcript).trim().slice(0,450);$('question').focus()};
 mic.onerror=()=>status('未收到语音，请检查麦克风权限或使用系统听写。');
 mic.onend=()=>{b.disabled=false;b.textContent='语音输入'};
 try{mic.start()}catch{mic.onend();status('麦克风未启动。')}
};
let restored;
try{restored=threads.find(t=>t.id===sessionStorage.getItem('phlab-active'))}catch{}
const initialDraft=$('question').value;
select(restored||null);
$('question').value=initialDraft;
