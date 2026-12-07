import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBundle,pointContext} from '../src/collation/alignment.js';
import {readBundle} from '../src/collation/model.js';
import {collateSearch} from '../src/collation/search.js';
import {collateView} from '../src/collation/view.js';
import {collateCitation} from '../src/collation/citation.js';
import {collateAdopt} from '../src/collation/adopt.js';
import {agreedAdoption,collationInput,splitAdoption} from './collation-fixture.js';
import {Fault} from '../src/value.js';

const bundle=buildBundle(collationInput);
const witness=(id:string)=>bundle.witnesses.find(w=>w.id===id)!;

function pointByEffect(effect:'negation'|'entity'){
  return bundle.variants.find(p=>p.effects.includes(effect))!;
}

test('卷宗往返保留原文、异文与缺字摘要',()=>{
  const reread=readBundle(bundle);
  assert.equal(reread.fingerprint,bundle.fingerprint);
  assert.deepEqual(reread.variants,bundle.variants);
  const tampered=JSON.parse(JSON.stringify(bundle));
  tampered.witnesses[0].text=tampered.witnesses[0].text.replace('阮岑','阮山');
  assert.throws(()=>readBundle(tampered),(e:Fault)=>e.code==='bundle-integrity');
});

test('小节编号必须一一对应，跨小节重复短句不会被并作同一处',()=>{
  const broken=JSON.parse(JSON.stringify(collationInput));
  broken.witnesses[2].sections[2].no='s9';
  assert.throws(()=>buildBundle(broken),(e:Fault)=>e.code==='section-correspondence');
  const result=collateSearch(bundle,{terms:['校历'],mode:'spacing'});
  const rows=result.witnesses.find(w=>w.witness==='witness-a')!.hits;
  const sections=[...new Set(rows.map(h=>h.section))].sort();
  assert.deepEqual(sections,['s1','s3']);
  assert.ok(rows.length>=2);
});

test('跨行人名检索分别给出两行中的原文位置',()=>{
  const result=collateSearch(bundle,{terms:['阮岑'],mode:'spacing',witnesses:['witness-b']});
  const hit=result.witnesses[0].hits[0];
  assert.equal(hit.fragments.length,2);
  assert.notEqual(hit.fragments[0].line,hit.fragments[1].line);
  const b=witness('witness-b');
  assert.deepEqual(hit.fragments.map(f=>b.text.slice(f.span.start,f.span.end)),['阮','岑']);
  assert.equal(hit.uncertain,false);
  // 甲本同名人名只在一行
  const single=collateSearch(bundle,{terms:['阮岑'],mode:'spacing',witnesses:['witness-a']});
  assert.equal(single.witnesses[0].hits[0].fragments.length,1);
});

test('缺字“□”不被补字凑成命中，且按缺字面返回',()=>{
  // 乙本为“校历□”，检索“校历使”不能命中
  const noHit=collateSearch(bundle,{terms:['校历使'],mode:'spacing',witnesses:['witness-b']});
  assert.deepEqual(noHit.witnesses,[]);
  // 甲本仍是“校历使”，正常命中
  const hit=collateSearch(bundle,{terms:['校历使'],mode:'spacing',witnesses:['witness-a']});
  assert.equal(hit.witnesses[0].hits.length,1);
  // 直接检索缺字符号只能找到字面的“□”，并标记不确定
  const lacuna=collateSearch(bundle,{terms:['历□'],mode:'spacing',witnesses:['witness-b']});
  assert.equal(lacuna.witnesses[0].hits[0].uncertain,true);
  assert.ok(bundle.lacunae.some(l=>l.witness==='witness-b'&&l.section==='s1'));
});

test('改变否定词与实体的异文同时列出两种可读形式',()=>{
  const neg=pointByEffect('negation');
  assert.ok(neg.effects.includes('negation'));
  const chars=Object.fromEntries(neg.readings.map(r=>[r.witness,r.ch]));
  // 甲本肯定叙述作“出”，丙本否定叙述作“无”，两种读法并列
  assert.equal(chars['witness-a'],'出');
  assert.equal(chars['witness-c'],'无');
  const entity=pointByEffect('entity');
  const names=Object.fromEntries(entity.readings.map(r=>[r.witness,r.ch]));
  assert.equal(names['witness-a'],'岑');
  assert.equal(names['witness-c'],'峤');
  const view=collateView(bundle,{section:'s1',effects:['negation','entity']});
  assert.ok(view.points.every(p=>p.effects.length>0));
  assert.ok(pointContext(bundle,neg,4).every(c=>typeof c.context.quote==='string'));
});

test('引证包带选定抄本、原样正文、关键异文与不确定片段',()=>{
  const pack=collateCitation(bundle,{slips:[
    {id:'slip-one',title:'出任校历使',witness:'witness-a',section:'s1',quote:'阮岑出任校历使'}
  ]});
  const slip=pack.slips[0];
  assert.equal(slip.quote.quote,'阮岑出任校历使');
  assert.ok(slip.affecting.some(a=>a.effects.includes('negation')));
  assert.ok(slip.affecting.some(a=>a.effects.includes('entity')));
  // 乙本引证保留缺字片段，不补字
  const slipB=collateCitation(bundle,{slips:[
    {id:'slip-two',title:'乙本留缺',witness:'witness-b',section:'s1'}
  ]}).slips[0];
  assert.ok(slipB.uncertain.some(u=>u.span.quote==='□'));
  assert.ok(slipB.quote.quote.includes('□'));
  // 原文不逐字相符时拒绝
  assert.throws(()=>collateCitation(bundle,{slips:[
    {id:'slip-bad',title:'x',witness:'witness-b',section:'s1',quote:'阮岑出任校历使'}
  ]}),(e:Fault)=>e.code==='citation-quote');
});

test('两级选不同抄本时关键说法暂停，一致时摘要引用选中原文',()=>{
  const neg=pointByEffect('negation');
  const split=collateAdopt(bundle,withPointIds(splitAdoption()));
  const negVerdict=split.verdicts.find(v=>v.point===neg.id)!;
  assert.equal(negVerdict.status,'suspended');
  const claim=split.claims.find(c=>c.id==='claim-appointment')!;
  assert.equal(claim.released,false);
  assert.equal(claim.citation,null);
  const agreed=collateAdopt(bundle,withPointIds(agreedAdoption()));
  const ok=agreed.verdicts.find(v=>v.point===neg.id)!;
  assert.equal(ok.status,'adopted');
  assert.equal(ok.adoptedWitness,'witness-a');
  assert.equal(ok.adoptedReading!.ch,'出');
  // 另一种原文（丙本“无”）仍可查
  assert.ok(ok.alternative.some(r=>r.witness==='witness-c'&&r.ch==='无'));
  const released=agreed.claims.find(c=>c.id==='claim-appointment')!;
  assert.equal(released.released,true);
  assert.equal(released.citation!.reading!.ch,'出');
  assert.equal(agreed.claims.find(c=>c.id==='claim-person')!.released,true);
});

test('同一审阅人不能承担两级，缺字位置不能选为采用读法',()=>{
  const data=withPointIds(agreedAdoption());
  data.stages[1].reviewer=data.stages[0].reviewer;
  assert.throws(()=>collateAdopt(bundle,data),(e:Fault)=>e.code==='adoption-reviewer');
  const neg=pointByEffect('negation');
  const bad=withPointIds(agreedAdoption());
  bad.stages[0].choices.find(c=>c.point===neg.id)!.witness='witness-b';
  bad.stages[1].choices.find(c=>c.point===neg.id)!.witness='witness-b';
  assert.throws(()=>collateAdopt(bundle,bad),(e:Fault)=>e.code==='adoption-reading');
});

function withPointIds<T extends {stages:Array<{choices:Array<{point:string}>}>;claims?:Array<{point:string}>}>(input:T):T {
  const neg=pointByEffect('negation').id;
  const ent=pointByEffect('entity').id;
  const map=(id:string)=>id==='__NEG__'?neg:id==='__ENTITY__'?ent:id;
  return {
    ...input,
    stages:input.stages.map(s=>({...s,choices:s.choices.map(c=>({...c,point:map(c.point)}))})),
    claims:input.claims?.map(c=>({...c,point:map(c.point)}))
  };
}
