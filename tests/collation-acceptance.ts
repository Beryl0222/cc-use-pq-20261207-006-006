import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {agreedAdoption,collationInput,splitAdoption} from './collation-fixture.js';

function exercise(directory:string){
  const file=(name:string)=>join(directory,name+'.json');
  const write=(name:string,body:unknown)=>writeFileSync(file(name),JSON.stringify(body),'utf8');
  const read=(name:string)=>JSON.parse(readFileSync(file(name),'utf8'));
  const run=(command:string,args:string[],output:string)=>{
    const receipt=execFileSync(process.execPath,['dist/src/cli.js',command,...args.map(file),'--out',file(output)],
      {encoding:'utf8'});
    assert.equal(JSON.parse(receipt).created,true);
    return read(output);
  };
  const show=(command:string,args:string[])=>
    JSON.parse(execFileSync(process.execPath,['dist/src/cli.js',command,...args.map(file)],{encoding:'utf8'}));

  write('leaf-input',collationInput);

  // 第一步：录入卷宗（小节编号对应三份抄本）
  const bundle=run('collate-import',['leaf-input'],'bundle');
  assert.equal(bundle.witnesses.length,3);
  assert.deepEqual(bundle.witnesses.map((w:{id:string})=>w.id),['witness-a','witness-b','witness-c']);

  // 查找（一）：跨行人名，两行原文位置分别返回
  write('find-name',{terms:['阮岑'],mode:'spacing',witnesses:['witness-b']});
  const nameHits=show('collate-find',['bundle','find-name']);
  const nameHit=nameHits.witnesses[0].hits[0];
  assert.equal(nameHit.fragments.length,2);
  const b=bundle.witnesses.find((w:{id:string})=>w.id==='witness-b');
  assert.deepEqual(nameHit.fragments.map((f:{span:{start:number;end:number}})=>
    b.text.slice(f.span.start,f.span.end)),['阮','岑']);

  // 查找（二）：缺字不补字，“校历使”在乙本无命中，甲本有命中
  write('find-lacuna',{terms:['校历使'],mode:'spacing'});
  const lacunaHits=show('collate-find',['bundle','find-lacuna']);
  assert.ok(!lacunaHits.witnesses.some((w:{witness:string})=>w.witness==='witness-b'));
  assert.ok(lacunaHits.witnesses.some((w:{witness:string})=>w.witness==='witness-a'));

  // 查找（三）：跨小节重复短句按小节分别成条，不合并为同一处
  write('find-repeat',{terms:['校历'],mode:'spacing',witnesses:['witness-a']});
  const repeat=show('collate-find',['bundle','find-repeat']);
  const sections=[...new Set(repeat.witnesses[0].hits.map((h:{section:string})=>h.section))].sort();
  assert.deepEqual(sections,['s1','s3']);

  // 第二步：对照否定词异文，两种可读形式并列
  const negPoint=bundle.variants.find((p:{effects:string[]})=>p.effects.includes('negation'));
  write('view-neg',{point:negPoint.id,context:4});
  const view=show('collate-view',['bundle','view-neg']);
  const point=view.points[0];
  const readingByW=Object.fromEntries(point.readings.map((r:{witness:string;ch:string})=>[r.witness,r.ch]));
  assert.equal(readingByW['witness-a'],'出');
  assert.equal(readingByW['witness-b'],'□');
  assert.equal(readingByW['witness-c'],'无');
  assert.ok(point.contexts.find((c:{witness:string})=>c.witness==='witness-c').context.quote.includes('无'));

  // 第三步：引证包，带选定抄本、原样正文、影响读法的异文、缺字片段
  write('cite-plan',{slips:[
    {id:'slip-a',title:'出任校历使',witness:'witness-a',section:'s1',quote:'阮岑出任校历使'},
    {id:'slip-b',title:'乙本留缺原样',witness:'witness-b',section:'s1'}
  ]});
  const pack=run('collate-cite',['bundle','cite-plan'],'citation-pack');
  const slipA=pack.slips.find((s:{id:string})=>s.id==='slip-a');
  assert.equal(slipA.quote.quote,'阮岑出任校历使');
  assert.ok(slipA.affecting.some((x:{effects:string[]})=>x.effects.includes('negation')));
  const slipB=pack.slips.find((s:{id:string})=>s.id==='slip-b');
  assert.ok(slipB.uncertain.some((u:{span:{quote:string}})=>u.span.quote==='□'));

  // 下一位按编号读回：选定读法与另一种原文都在
  write('read-query',{id:'slip-a'});
  const back=show('collate-read',['citation-pack','read-query']);
  assert.equal(back.fingerprint,bundle.fingerprint);
  const neg=back.slip.affecting.find((x:{effects:string[]})=>x.effects.includes('negation'));
  assert.ok(neg.readings.some((r:{witness:string;ch:string})=>r.witness==='witness-a'&&r.ch==='出'));
  assert.ok(neg.readings.some((r:{witness:string;ch:string})=>r.witness==='witness-c'&&r.ch==='无'));

  // 两级采用：意见不一致 -> 关键说法暂停，不产出摘要引文
  const withIds=<T extends {stages:Array<{choices:Array<{point:string}>}>;claims?:Array<{point:string}>}>(input:T):T=>{
    const map=(id:string)=>id==='__NEG__'?negPoint.id:id==='__ENTITY__'
      ?bundle.variants.find((p:{effects:string[]})=>p.effects.includes('entity')).id:id;
    return {...input,
      stages:input.stages.map(s=>({...s,choices:s.choices.map(c=>({...c,point:map(c.point)}))})),
      claims:input.claims?.map(c=>({...c,point:map(c.point)}))};
  };
  write('split-choice',withIds(splitAdoption()));
  const split=show('collate-adopt',['bundle','split-choice']);
  const suspended=split.claims.find((c:{id:string})=>c.id==='claim-appointment');
  assert.equal(suspended.released,false);
  assert.equal(suspended.citation,null);
  assert.deepEqual(split.suspended,[negPoint.id]);

  // 两级一致 -> 采用选中原文，另一种原文仍保留
  write('agreed-choice',withIds(agreedAdoption()));
  const agreed=show('collate-adopt',['bundle','agreed-choice']);
  const released=agreed.claims.find((c:{id:string})=>c.id==='claim-appointment');
  assert.equal(released.released,true);
  assert.equal(released.citation.reading.ch,'出');
  assert.ok(released.citation.alternative.some((r:{witness:string;ch:string})=>
    r.witness==='witness-c'&&r.ch==='无'));

  console.log(JSON.stringify({ok:true,witnesses:bundle.witnesses.length,
    crossLineFragments:nameHit.fragments.length,
    repeatSections:sections,
    negationReadings:['出','□','无'],
    suspended:split.suspended.length,released:released.citation.reading.ch}));
}
const directory=mkdtempSync(join(tmpdir(),'collation-desk-'));
try {
  exercise(directory);
} finally {
  rmSync(directory,{recursive:true,force:true});
}
