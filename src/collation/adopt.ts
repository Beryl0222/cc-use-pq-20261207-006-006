import {digest} from '../fingerprint.js';
import type {CollationBundle,Reading,VariantPoint} from './model.js';
import {distinct,fields,label,present,ref,requireValue,selected,vector,ordered} from '../value.js';

const stages=['researcher','advisor'] as const;
type Stage=typeof stages[number];

interface Choice {
  point:string;
  witness:string;
  note:string;
}
interface StageRecord {
  stage:Stage;
  reviewer:string;
  choices:Choice[];
}
interface Verdict {
  point:string;
  section:string;
  kind:VariantPoint['kind'];
  effects:VariantPoint['effects'];
  status:'adopted'|'suspended'|'not-decided';
  adoptedWitness:string|null;
  adoptedReading:Reading|null;
  alternative:Reading[];
  researchers:Array<{stage:Stage;reviewer:string;witness:string;note:string}>;
  reason:string|null;
}

function readStage(raw:unknown):StageRecord {
  const d=fields(raw,['stage','reviewer','choices']);
  const stage=selected(d.stage,stages,'审阅岗位');
  const reviewer=ref(d.reviewer,'审阅人');
  const choices=distinct(vector(d.choices,0,500,(entry)=>{
    const c=fields(entry,['point','witness','note']);
    return {point:ref(c.point,'异文编号'),witness:ref(c.witness,'采用抄本'),
      note:label(c.note,'采用说明',700)};
  }),c=>c.point);
  return {stage,reviewer,choices};
}

function chosenReading(point:VariantPoint,witnessId:string):Reading {
  const reading=point.readings.find(r=>r.witness===witnessId);
  requireValue(reading!==undefined,'adoption-witness','该异文不属于所选抄本：'+witnessId);
  requireValue(reading.ch!==null&&reading.ch!=='□','adoption-reading','缺字或无字位置不能选为采用读法');
  return reading;
}

export function collateAdopt(bundle:CollationBundle,raw:unknown){
  const data=fields(raw,['stages','claims'],[]);
  const records=distinct(vector(data.stages,2,2,readStage),r=>r.stage);
  requireValue(records[0].stage==='researcher'&&records[1].stage==='advisor',
    'adoption-stage','须按初核、复核两级给出采用意见');
  const reviewers=records.map(r=>r.reviewer);
  requireValue(new Set(reviewers).size===2,'adoption-reviewer','两级审阅必须由不同人员作出');

  const affecting=bundle.variants.filter(p=>p.effects.length>0);
  const lookup=new Map(bundle.variants.map(p=>[p.id,p]));
  const claims=distinct(vector(data.claims??[],0,200,(entry)=>{
    const c=fields(entry,['id','point']);
    return {id:ref(c.id,'说法编号'),point:ref(c.point,'关键异文')};
  }),c=>c.id);
  for (const claim of claims){
    const point=present(lookup,claim.point);
    requireValue(point.effects.length>0,'adoption-claim','说法只能挂接改变读法的关键异文');
  }

  const verdicts:Verdict[]=affecting.map(point=>{
    const picked=records.map(record=>{
      const choice=record.choices.find(c=>c.point===point.id);
      return {record,choice};
    });
    const decided=picked.filter(x=>x.choice);
    for (const {record,choice} of decided){
      requireValue(choice!==undefined,'adoption-choices','内部选择缺失');
      chosenReading(point,choice.witness);
    }
    if (decided.length<records.length){
      return {
        point:point.id,section:point.section,kind:point.kind,effects:point.effects,
        status:'not-decided',adoptedWitness:null,adoptedReading:null,
        alternative:point.readings,researchers:[],reason:'两级采用意见尚未齐全'
      };
    }
    const [first,second]=picked.map(x=>x.choice!);
    const researchers=picked.map(({record,choice})=>({
      stage:record.stage,reviewer:record.reviewer,witness:choice!.witness,note:choice!.note
    }));
    if (first.witness!==second.witness){
      return {
        point:point.id,section:point.section,kind:point.kind,effects:point.effects,
        status:'suspended',adoptedWitness:null,adoptedReading:null,
        alternative:point.readings,researchers,
        reason:'初核与复核选择了不同抄本，相关说法暂停进入科普说明'
      };
    }
    const adoptedReading=chosenReading(point,first.witness);
    return {
      point:point.id,section:point.section,kind:point.kind,effects:point.effects,
      status:'adopted',adoptedWitness:first.witness,adoptedReading,
      alternative:point.readings.filter(r=>r.witness!==first.witness),
      researchers,reason:null
    };
  });

  const statusByPoint=new Map(verdicts.map(v=>[v.point,v.status]));
  const adoptedByPoint=new Map(verdicts.map(v=>[v.point,v]));
  const gated=claims.map(claim=>{
    const status=statusByPoint.get(claim.point)!;
    const verdict=adoptedByPoint.get(claim.point)!;
    return {
      id:claim.id,point:claim.point,
      released:status==='adopted',
      reason:status==='adopted'?null:verdict.reason,
      citation:status==='adopted'
        ?{witness:verdict.adoptedWitness,reading:verdict.adoptedReading,
          alternative:verdict.alternative}
        :null
    };
  });

  const summary={
    bundle:bundle.id,
    fingerprint:bundle.fingerprint,
    adopted:verdicts.filter(v=>v.status==='adopted').map(v=>v.point),
    suspended:verdicts.filter(v=>v.status==='suspended').map(v=>v.point),
    open:verdicts.filter(v=>v.status==='not-decided').map(v=>v.point),
    digest:''
  };
  const result={...summary,verdicts:verdicts.sort((a,b)=>ordered(a.point,b.point)),claims:gated};
  result.digest=digest({adopted:result.adopted,suspended:result.suspended,open:result.open,
    verdicts:result.verdicts,claims:result.claims});
  return result;
}
