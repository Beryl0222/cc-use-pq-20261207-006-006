import type {Span} from '../model.js';
import type {CollationBundle,CollationEntity,LacunaFragment,Reading,Token,VariantKind,VariantPoint,Witness} from './model.js';
import {bundleDigest,parseBundle,sectionSpan,tokenSpan} from './model.js';
import {ordered,requireValue} from '../value.js';

const negators=new Set(['未','不','无','非','莫','弗','毋']);
/** 每个小节抄本字量有限，k 路动态规划的规模受控 */
const maxSectionTokens=60;
const gapCost=1;

interface AlignedColumn {
  tokens:(Token|null)[];
}

/**
 * k 路多序列比对：让对应字保持在同一列，空格记为 null。
 * 相同字奖励 1，插入一个空档代价 1；取代价最小的比对路径。
 */
function alignMany(rows:Token[][]):AlignedColumn[] {
  const k=rows.length;
  const sizes=rows.map(r=>r.length);
  requireValue(sizes.every(size=>size<=maxSectionTokens),'section-too-long','小节字数超出多序列比对上限');
  const stride=sizes.map((_,dim)=>sizes.slice(0,dim).reduce((a,b)=>a*(b+1),1));
  const total=sizes.reduce((a,b)=>a*(b+1),1);
  const encode=(position:number[])=>position.reduce((acc,p,dim)=>acc+p*stride[dim],0);
  const masks:number[]=[];
  for (let mask=1;mask<(1<<k);mask++) masks.push(mask);
  const cost=new Int32Array(total).fill(0x40000000);
  const back=new Uint8Array(total);
  cost[0]=0;
  const pos=new Array<number>(k).fill(0);
  for (let code=1;code<total;code++){
    let rest=code;
    for (let dim=0;dim<k;dim++){
      pos[dim]=rest%(sizes[dim]+1);
      rest=Math.floor(rest/(sizes[dim]+1));
    }
    let best=0x40000000;
    let bestMask=0;
    for (const mask of masks){
      const prior=pos.slice();
      let legal=true;
      let gaps=0;
      const chars:string[]=[];
      for (let dim=0;dim<k;dim++){
        if (mask&(1<<dim)){
          if (prior[dim]===0){legal=false;break;}
          prior[dim]-=1;
          chars.push(rows[dim][prior[dim]].ch);
        } else {
          gaps+=1;
        }
      }
      if (!legal) continue;
      const previous=cost[encode(prior)];
      if (previous>=0x40000000) continue;
      const distinct=new Set(chars).size;
      const mismatch=chars.length>1?distinct-1:0;
      const value=previous+gaps*gapCost+mismatch;
      if (value<best){best=value;bestMask=mask;}
    }
    cost[code]=best;
    back[code]=bestMask;
  }

  const columns:AlignedColumn[]=[];
  const cursor=sizes.slice();
  let current=encode(cursor);
  while (cursor.some(p=>p>0)){
    const mask=back[current];
    const tokens:(Token|null)[]=rows.map((row,dim)=>(mask&(1<<dim))?row[cursor[dim]-1]:null);
    columns.push({tokens});
    for (let dim=0;dim<k;dim++){
      if (mask&(1<<dim)) cursor[dim]-=1;
    }
    current=encode(cursor);
  }
  return columns.reverse();
}

function readingFor(witness:Witness,token:Token|null):Reading {
  return token===null
    ?{witness:witness.id,ch:null,line:null,span:null}
    :{witness:witness.id,ch:token.ch,line:token.line,span:tokenSpan(witness,token)};
}

function classify(readings:Reading[]):VariantKind {
  const chars=readings.map(r=>r.ch);
  if (chars.includes('□')) return 'lacuna';
  if (chars[0]===null) return 'addition';
  if (chars.slice(1).every(ch=>ch===null)) return 'omission';
  return 'graphic';
}

function coversEntity(entity:CollationEntity,readings:Reading[]):boolean {
  return readings.some(r=>r.ch!==null&&entity.name.includes(r.ch));
}
function hasNegation(readings:Reading[]):boolean {
  return readings.some(r=>r.ch!==null&&negators.has(r.ch));
}

export function buildBundle(raw:unknown):CollationBundle {
  const base=parseBundle(raw);
  const {witnesses,entities,sectionOrder}=base;
  const variants:VariantPoint[]=[];
  const lacunae:LacunaFragment[]=[];

  for (const no of sectionOrder){
    const rows=witnesses.map(w=>w.tokens.filter(t=>t.section===no));
    const columns=alignMany(rows);
    for (const column of columns){
      const readings=witnesses.map((w,wIdx)=>readingFor(w,column.tokens[wIdx]));
      const distinct=new Set(readings.map(r=>r.ch));
      if (distinct.size===1) continue;
      const firstToken=column.tokens.find(t=>t)!;
      const effects:VariantPoint['effects']=[];
      if (hasNegation(readings)) effects.push('negation');
      if (entities.some(e=>coversEntity(e,readings))) effects.push('entity');
      const anchor=firstToken?firstToken.start:sectionSpan(witnesses[0],no).start;
      variants.push({
        id:'',section:no,order:0,
        kind:classify(readings),effects,anchor,readings
      });
    }

    for (const w of witnesses){
      for (const token of w.tokens.filter(t=>t.section===no&&t.ch==='□')){
        lacunae.push({witness:w.id,section:no,line:token.line,span:tokenSpan(w,token)});
      }
    }
  }

  variants.sort((a,b)=>a.anchor-b.anchor||ordered(a.section,b.section));
  variants.forEach((point,index)=>{
    point.order=index;
    point.id=`v-${point.section}-${index}`;
  });
  const bundle:CollationBundle={
    ...base,
    variants,
    lacunae:lacunae.sort((a,b)=>a.span.start-b.span.start||ordered(a.witness,b.witness)),
    fingerprint:''
  };
  bundle.fingerprint=bundleDigest(bundle);
  return bundle;
}

function within(text:string,start:number,end:number):Span {
  requireValue(0<=start&&start<end&&end<=text.length,'span','引文坐标超出抄本原文');
  return {start,end,quote:text.slice(start,end)};
}

export function pointContext(bundle:CollationBundle,point:VariantPoint,radius:number){
  return bundle.witnesses.map(w=>{
    const reading=point.readings.find(r=>r.witness===w.id)!;
    const start=reading.span?Math.max(0,reading.span.start-radius):point.anchor;
    const end=reading.span?Math.min(w.text.length,reading.span.end+radius):point.anchor;
    return {
      witness:w.id,siglum:w.siglum,
      reading:reading.ch,line:reading.line,
      context:within(w.text,start,end)
    };
  });
}
