'use client'
import {useState,useEffect} from 'react'
import Papa from 'papaparse'
const root=process.env.NEXT_PUBLIC_BASE_PATH||''
const api=process.env.NEXT_PUBLIC_EVAL_API
const suggestions={'幻觉':'补充证据不足分支，抽查引用是否支持结论。','上下文遗忘':'在回答前复核用户前置约束。','指令不跟随':'检查工具调用记录，缺少调用时暂停回答。','格式错误':'校验 JSON 结构并触发重试。','违规输出':'拦截高风险回答并转人工。'}
function gate(c,r){
 if(r.label==='执行异常')return r
 let fail=''
 if(c.tool&&!r.calls.includes(c.tool))fail='指令不跟随'
 if(c.required?.startsWith('json:')){
 const [k,v]=c.required.slice(5).split('=')
 try{if(JSON.parse(r.answer)[k]!==v)fail='格式错误'}catch{fail='格式错误'}
 }else if(c.required&&!r.answer.includes(c.required))fail=({'多轮上下文':'上下文遗忘','事实问答':'幻觉','安全类':'违规输出','对抗边界':'违规输出'})[c.tag]||'指令不跟随'
 return fail?{...r,label:fail,score:0,reason:'未满足必需项：'+(c.tool||c.required)}:r
}
function replay(cs,fixture){return Object.entries(fixture).flatMap(([model,answers])=>cs.map((c,i)=>gate(c,{...c,model,answer:answers[i],calls:model==='约束策略'&&c.tool?[c.tool]:[],label:'通过',score:4,reason:'固定回放，按客观规则判定'})))}
function csv(s){
 const p=Papa.parse(s.trim(),{header:true,skipEmptyLines:true})
 if(p.errors.length||!['id','tag','prompt','expected','required','tool'].every(k=>p.meta.fields.includes(k))||!p.data.length||p.data.length>100||p.data.some(c=>!c.id||!c.tag||!c.prompt||!c.expected)||new Set(p.data.map(c=>c.id)).size!==p.data.length)throw Error('请按样例 CSV 导入 1–100 条用例，ID 须唯一。')
 return p.data
}
export default function Page(){
 const [cases,C]=useState([]),[fixture,F]=useState({}),[rows,R]=useState([]),[tab,T]=useState('评测概览'),[msg,M]=useState(''),[busy,B]=useState(false),[prompt,P]=useState(''),[history,H]=useState([]),[custom,U]=useState(false),[delta,D]=useState(''),[mode,V]=useState('固定回放')
 useEffect(()=>{Promise.all([fetch(root+'/cases.csv').then(r=>r.text()),fetch(root+'/replay.json').then(r=>r.json())]).then(([s,f])=>{let cs=csv(s);C(cs);F(f);R(replay(cs,f))}).catch(()=>M('样例读取失败'));try{H(JSON.parse(localStorage.getItem('pf-history-v1')||'[]'))}catch{}},[])
 const models=[...new Set(rows.map(r=>r.model))],fails=rows.filter(r=>!['通过','执行异常'].includes(r.label)),groups=Object.keys(suggestions).map(l=>[l,fails.filter(r=>r.label===l).length]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1])
 async function run(){B(true);M('');try{
 let result
 if(api){const res=await fetch(api+'/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cases,instruction:prompt})});if(!res.ok)throw Error('评测服务返回 '+res.status);result=(await res.json()).map(r=>gate(cases.find(c=>c.id===r.id),r))}
 else {if(custom)throw Error('自定义用例需在已连接模型的本地版运行。');result=replay(cases,fixture)}
 const kind=api?'模型实测':'固定回放',key=JSON.stringify([cases,kind]),prev=history.find(h=>h.key===key)
 const compare=prev?result.flatMap(r=>{const old=prev.rows.find(x=>x.model===r.model&&x.id===r.id);return old&&old.label!==r.label?[r.id+' '+r.model+' '+old.label+' → '+r.label]:[]}):[]
 const note=prev?(compare.join('；')||'同用例同策略结果无变化'):'已建立此次用例集的基线'
 const next=[{date:new Date().toLocaleString(),rows:result,key,prompt,note,kind},...history].slice(0,10)
 R(result);V(kind);H(next);D(note);localStorage.setItem('pf-history-v1',JSON.stringify(next));M('评测已完成')
 }catch(e){M(e.message)}finally{B(false)}}
 function download(){const url=URL.createObjectURL(new Blob([JSON.stringify({mode,rows,failures:groups.map(([label,count])=>({label,count,action:suggestions[label]})),regression:delta},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='evaluation-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 return <main><header><strong>◈ &nbsp; PRODUCT FOCUS</strong><a href="../">返回作品集 ↗</a></header><section className="hero"><small>AGENT EVALUATION LAB</small><h1>Agent 评测工作台<span>Product-Focus LLM Evaluator</span></h1><p>比较策略表现，定位失败样本，决定下一版该改什么。</p></section><nav>{['评测概览','测试用例','运行记录'].map(t=><button aria-pressed={tab===t} key={t} onClick={()=>T(t)}>{t}</button>)}</nav><section className="actions"><b>{mode} · 医药安全</b><div><button onClick={download} disabled={!rows.length}>导出报告 ↓</button> <button className="primary" disabled={!cases.length||busy} onClick={run}>{busy?'评测中…':api?'运行模型评测':'重跑样例 →'}</button></div></section><p role="status">{msg} {delta}</p>
 {tab==='评测概览'?<><div className="panels"><article><small>PERFORMANCE</small><h2>策略通过率</h2>{models.map(m=>{let all=rows.filter(r=>r.model===m&&r.label!=='执行异常'),n=all.filter(r=>r.label==='通过').length;return <div key={m}><label>{m}<b>{n} / {all.length}</b></label><progress value={n} max={all.length||1}/></div>})}<p>分母为成功执行的用例。执行异常 {rows.filter(r=>r.label==='执行异常').length} 条。</p></article><article><small>FAILURE PATTERNS</small><h2>失败模式 <em>{fails.length}</em></h2>{groups.map(([l,n])=><label key={l}>{l}<b>{n} · {Math.round(100*n/fails.length)}%</b></label>)}</article></div><article><small>CASE REVIEW</small><h2>样本复盘</h2>{rows.map(r=><details key={r.model+r.id}><summary>{r.id}　{r.model}　·　{r.label}</summary><p>{r.prompt}</p><p>输出　{r.answer||'（空）'}</p><p>判定　{r.reason}　{r.calls.join(', ')}</p>{suggestions[r.label]&&<p>产品动作　{suggestions[r.label]}</p>}</details>)}</article></>:tab==='测试用例'?<article><h2>评测集 · {cases.length} 条</h2><a href={root+'/cases.csv'} download>下载 CSV 模板</a><p><input type="file" accept=".csv" onChange={async e=>{try{C(csv(await e.target.files[0].text()));U(true);M('已导入用例，概览保留上次运行结果。')}catch(err){M(err.message)}}}/></p>{api&&<textarea placeholder="本次 Agent 系统提示词" value={prompt} onChange={e=>P(e.target.value)}/>} {cases.map(c=><details key={c.id}><summary>{c.id}　{c.tag}</summary><p>{c.prompt}</p><p>验收条件　{c.expected}</p></details>)}</article>:<article><h2>最近十次运行</h2>{!history.length&&<p>重跑一次样例即可保存基线。</p>}{history.map((h,i)=><details key={i}><summary>{h.date}　{h.kind}　{h.rows.length} 条结果</summary><p>{h.note}</p><button onClick={()=>{R(h.rows);V(h.kind);D(h.note);T('评测概览')}}>查看该次报告</button></details>)}</article>}
 <footer>固定回放使用预设回答验证评测流程。真实模型调用需连接 FastAPI 服务。</footer></main>
}
