'use strict';
const $=id=>document.getElementById(id);
const endpoint='https://fl-public-health-research.fdd77931-drug-safety.workers.dev/research';
function read(key){try{return JSON.parse(localStorage.getItem('phlab-'+key))||[]}catch{return []}}
function write(key,value){try{localStorage.setItem('phlab-'+key,JSON.stringify(value))}catch{}}
let library=read('library'), history=read('history'), featured=[], current=null, request=null;
const pages={research:'证据检索',library:'我的文献夹',forest:'森林图工作台'};
function el(tag,txt,cls){const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n}
function page(id){
 Object.keys(pages).forEach(key=>$(key).hidden=key!==id);
 document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===id));
 $('crumb').textContent=pages[id];document.querySelector('.nav').classList.remove('open');
 if(id==='library')list($('saved'),library);
}
function indexNav(){
 $('count').textContent=library.length;
 $('history').replaceChildren(...history.map(item=>{let b=el('button',item.question);b.onclick=()=>{cancel();display(item);page('research')};return b}));
}
function list(node,items){
 node.replaceChildren();
 if(!items.length){node.append(el('p',node.id==='saved'?'在检索结果中点击「收藏」，即可在这里查看。':'未找到匹配文献。'));return}
 items.forEach((a,i)=>{
  const article=el('article',null,'paper');article.id=node.id+'-'+(i+1);
  const info=el('div');info.append(el('div',[a.pubYear,a.journalTitle,'PMID '+a.id].filter(Boolean).join('　·　'),'meta'),el('h3',a.title));
  const saved=library.some(row=>row.id===a.id),button=el('button',saved?'已收藏 ✓':'＋ 收藏');
  button.setAttribute('aria-pressed',String(saved));
  button.onclick=()=>{library=saved?library.filter(row=>row.id!==a.id):[a,...library];write('library',library);indexNav();list($('papers'),current?.articles||featured);if(!$('library').hidden)list($('saved'),library)};
  const details=el('details'),summary=el('summary','查看摘要与来源'),link=el('a','打开 PubMed 原始记录 ↗');
  link.href='https://pubmed.ncbi.nlm.nih.gov/'+encodeURIComponent(a.id)+'/';link.target='_blank';link.rel='noopener noreferrer';
  details.append(summary,el('p',a.abstractText||'该记录未提供摘要。'),link);
  article.append(info,button,details);node.append(article)
 })
}
function display(item){
 current=item;$('protocol').replaceChildren();$('plan').hidden=!item?.articles?.length;$('plan').disabled=false;$('question').value=item?.question||'';$('findings').hidden=!item;$('notice').textContent='';
 $('resultsTitle').textContent=item?'来源文献':'专题选读';
 $('scope').textContent=item?item.articles.length+' 篇记录':'睡眠与 CKM 综合征';
 if(item){
  $('query').textContent=item.query;$('answer').replaceChildren();
  for(const part of item.answer.split(/(\[\d+\])/g)){
   const n=/^\[(\d+)\]$/.exec(part);
   if(n&&item.articles[Number(n[1])-1]){
    const link=el('a',part);link.href='#papers-'+n[1];link.onclick=()=>{document.querySelector(link.hash+' details').open=true};$('answer').append(link)
   }else $('answer').append(document.createTextNode(part))
  }
 }
 list($('papers'),item?.articles||featured);
}
function cancel(){if(request)request.abort();request=null;$('submit').disabled=false}
async function directSearch(question,signal){
 const pairs=[['睡眠','sleep'],['CKM','cardiovascular-kidney-metabolic'],['死亡','mortality'],['步行','walkability'],['高血压','hypertension'],['体力活动','physical activity'],['老龄化','healthy aging'],['糖尿病','diabetes'],['队列','cohort']];
 const words=pairs.filter(([word])=>question.includes(word)).map(([,term])=>'"'+term+'"');
 const query=/[一-龥]/.test(question)&&words.length?words.join(' AND '):question;
 const url=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
 url.search=new URLSearchParams({query:'('+query+') AND SRC:MED',format:'json',resultType:'core',pageSize:'8'});
 const res=await fetch(url,{signal});if(!res.ok)throw Error('文献服务暂时不可用。');
 const data=await res.json();
 const articles=data.resultList.result.map(a=>({id:a.id,title:a.title,pubYear:a.pubYear,journalTitle:a.journalInfo?.journal?.title||'',abstractText:(a.abstractText||'').replace(/<[^>]+>/g,' ')}));
 return {query,articles,answer:'已切换到公开文献直连检索。'+(articles.length?'请展开下方原始摘要核对研究人群、方法与结局。':'未找到记录，可尝试英文主题词。')};
}
async function search(question){
 if(!question.trim())return $('question').focus();
 cancel();const ctrl=new AbortController();request=ctrl;page('research');$('question').value=question;
 $('submit').disabled=true;$('notice').textContent='正在解析问题、检索文献并整理摘要…';$('findings').hidden=true;$('papers').replaceChildren();$('resultsTitle').textContent='检索中';$('scope').textContent='';
 const timer=setTimeout(()=>ctrl.abort(),90000);
 try{
  let payload;
  try{
   const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question}),signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(55000)])});
   payload=await res.json();
   if(!res.ok){if(res.status===429)throw Error(payload.error);payload=await directSearch(question,ctrl.signal)}
  }catch(error){
   if(ctrl.signal.aborted||error.message?.includes('频繁'))throw error;
   $('notice').textContent='正在通过公开文献库直连检索…';
   payload=await directSearch(question,ctrl.signal);
  }
  if(request!==ctrl)return;
  const item={question,...payload};history=[item,...history.filter(h=>h.question!==question)].slice(0,7);write('history',history);indexNav();display(item)
 }catch(e){
  if(request!==ctrl)return;
  display(null);$('question').value=question;
  $('notice').textContent=(e.name==='AbortError'?'检索超时。':e.message==='Failed to fetch'?'当前网络无法连接检索服务。':e.message)+' 可重新检索，或查看下方专题选读。'
 }finally{clearTimeout(timer);if(request===ctrl){request=null;$('submit').disabled=false}}
}
$('menu').onclick=()=>document.querySelector('.nav').classList.toggle('open');
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>page(b.dataset.page));
$('new').onclick=()=>{cancel();display(null);page('research');$('question').focus()};
$('ask').onsubmit=e=>{e.preventDefault();search($('question').value.trim())};
document.querySelectorAll('.topics button').forEach(b=>b.onclick=()=>search(b.textContent));
function draw(){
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
$('draw').onsubmit=e=>{e.preventDefault();draw()};$('export').onclick=()=>{const a=el('a');const url=URL.createObjectURL(new Blob([$('plot').firstChild.outerHTML],{type:'image/svg+xml'}));a.href=url;a.download='forest-plot.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
indexNav();draw();
fetch('collection.json').then(r=>r.json()).then(a=>{featured=a;if(!current&&!request)display(null)}).catch(()=>{$('notice').textContent='精选文献加载失败，请刷新重试。'});

const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
if(Recognition){
 const voice=$('voice');voice.hidden=false;
 voice.onclick=()=>{const mic=new Recognition();mic.lang='zh-CN';voice.disabled=true;voice.textContent='正在听…';
 mic.onresult=e=>{$('question').value=($('question').value+' '+e.results[0][0].transcript).trim().slice(0,450);$('question').focus()};
 mic.onerror=()=>{$('notice').textContent='未收到语音，可以直接键入问题。'};
 mic.onend=()=>{voice.disabled=false;voice.textContent='语音输入'};mic.start()};
}
$('readFigure').onclick=async()=>{
 const file=$('figure').files[0],status=$('readStatus');
 if(!file||!['image/jpeg','image/png'].includes(file.type)||file.size>1500000){status.textContent='请选择 1.5 MB 以内的 PNG 或 JPEG。';return}
 $('readFigure').disabled=true;status.textContent='正在读取图中标注的数值…';
 try{
  const res=await fetch(endpoint.replace('/research','/read-figure'),{method:'POST',headers:{'Content-Type':file.type},body:file,signal:AbortSignal.timeout(60000)});
  const data=await res.json();if(!res.ok)throw Error(data.error);
  if(!data.rows?.length)throw Error('没有读到完整的效应值及区间，请手动填写。');
  $('rows').value=data.rows.map(row=>row.join(',')).join('\n');$('plot').replaceChildren();$('export').disabled=true;
  $('plotstatus').textContent='';status.textContent='已填入候选数值。请核对组名、指标类型与区间，再点击重绘。';
 }catch(e){status.textContent=e.message||'识别未完成，请手动填写。'}finally{$('readFigure').disabled=false}
};

$('plan').onclick=async()=>{
 const target=current;if(!target)return;
 const area=$('protocol');$('plan').disabled=true;area.textContent='正在起草方案并进行方法学初审…';
 try{
  const res=await fetch(endpoint.replace('/research','/protocol'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:target.question,pmids:target.articles.map(a=>a.id)}),signal:AbortSignal.timeout(90000)});
  const data=await res.json();if(!res.ok)throw Error(data.error);
  if(current!==target)return;
  area.replaceChildren(el('h3','研究方案初稿'),el('p',data.plan),el('h3','方法学初审'),el('p',data.review));
 }catch(e){if(current===target)area.textContent=e.message||'方案生成未完成。'}
 finally{if(current===target)$('plan').disabled=false}
};
