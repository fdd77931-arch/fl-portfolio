import assert from 'node:assert/strict';
import {selectPapers} from './retrieval.mjs';
const rows=[
 ['A cohort study of sleep',2023,[]],['Sleep in cohort studies',2023,['Systematic Review']],
 ['Sleep patterns',2023,[]],['Sleep and diet',2018,['Cohort Studies']],['Cohort study protocol',2023,[]],
 ['Sleep results',2023,['Retracted Publication']]
].map(([title,pubYear,types],i)=>({id:String(i),title,pubYear,types,abstractText:'Test abstract'}));
const ids=q=>selectPapers(rows,q).map(row=>row.id);
assert.deepEqual(ids('只看队列研究，2020–2024年发表'),['0']);
for(const prefix of ['只检索','只保留','仅查找','限于','only include '])assert.deepEqual(ids(prefix+'队列研究，2020–2024年发表'),['0']);
assert.deepEqual(ids('仅纳入横断面研究'),[]);
assert.deepEqual(ids('只看队列研究或系统综述，2020–2024年发表').sort(),['0','1']);
assert.equal(ids('优先看队列研究')[0],'0');
assert.ok(ids('优先看队列研究').includes('2'));
assert.ok(!ids('睡眠').includes('5'));
// Zero-score rows, generic English words and partial words are not evidence.
assert.deepEqual(ids('量子纠缠'),[]);
assert.deepEqual(ids('please explain the evidence'),[]);
assert.deepEqual(ids('sleepy'),[]);
assert.deepEqual(ids('睡眠').sort(),['0','1','2','3']);
const paper=(id,title,abstractText='Detailed abstract',extra={})=>({id,title,abstractText,pubYear:2023,types:[],...extra});
const methods=[
 ['回归','Logistic regression'],['生存分析','Cox proportional hazards survival analysis'],
 ['缺失数据','Missing data'],['多重插补','Multiple imputation'],
 ['复杂抽样','Complex survey sampling weights'],['样条','Restricted cubic splines'],
 ['倾向评分','Propensity score weighting'],['因果推断','Causal inference'],
 ['预测评估','Prediction model calibration and discrimination']
];
for(const [zh,en] of methods){
 const sample=[paper('method','Statistical methods',en),paper('unrelated','Vitamin supplementation')];
 assert.deepEqual(selectPapers(sample,zh).map(p=>p.id),['method'],zh);
 assert.deepEqual(selectPapers([paper('zh',zh)],en).map(p=>p.id),['zh'],en);
}
// Matching a method alone cannot satisfy an explicitly requested health topic.
assert.deepEqual(selectPapers([paper('wrong','Diabetes regression'),paper('right','Sleep regression')],'睡眠 回归').map(p=>p.id),['right']);
// Broad query words cannot bypass a recognized method requirement.
assert.deepEqual(selectPapers([paper('wrong','Statistical models'),paper('right','Regression models')],'回归 models').map(p=>p.id),['right']);
// Follow-ups use the expanded question/query, while filters use this turn only.
assert.deepEqual(selectPapers(rows,'再详细一些 sleep',8,'再详细一些').map(p=>p.id).sort(),['0','1','2','3']);
assert.deepEqual(ids('再详细一些'),[]);
assert.deepEqual(selectPapers([paper('mesh','Clinical findings','abstract',{headings:['Sleep']})],'睡眠').map(p=>p.id),['mesh']);
assert.deepEqual(selectPapers([paper('noabstract','Sleep',''),paper('notitle','','abstract')],'睡眠'),[]);
const explicit=[paper('12345678','Unrelated topic'),paper('87654321','Sleep')];
assert.deepEqual(selectPapers(explicit,'请取 PMID: 12345678').map(p=>p.id),['12345678']);
assert.deepEqual(selectPapers(explicit,'https://pubmed.ncbi.nlm.nih.gov/12345678/').map(p=>p.id),['12345678']);
assert.deepEqual(selectPapers(explicit,'PMID: 99999999'),[]);
assert.deepEqual(selectPapers(explicit,'12345678'),[]);
assert.deepEqual(selectPapers([paper('12345678','Retracted result','abstract',{retracted:true})],'PMID: 12345678'),[]);
assert.deepEqual(selectPapers(explicit,'PMID: 12345678，2020–2022年发表'),[]);
const duplicates=[paper('a','Sleep A','abstract',{doi:'10/example'}),paper('a','Sleep B'),paper('c','sleep a'),paper('d','Sleep D','abstract',{doi:'10/EXAMPLE'}),paper('e','Sleep E')];
assert.deepEqual(selectPapers(duplicates,'睡眠').map(p=>p.id),['a','e']);
assert.deepEqual(selectPapers(duplicates,'睡眠',1).map(p=>p.id),['a']);
assert.deepEqual(selectPapers(duplicates,'睡眠',0),[]);
console.log('Metadata retrieval checks passed.');
