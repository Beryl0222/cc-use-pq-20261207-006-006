import {digest} from '../fingerprint.js';
import type {Span} from '../model.js';
import type {CollationBundle,LacunaFragment,VariantPoint} from './model.js';
import {sectionSpan} from './model.js';
import {span} from '../project.js';
import {distinct,fields,label,present,ref,requireValue,text,vector,ordered} from '../value.js';

export interface CitationSlip {
  id:string;
  title:string;
  bundle:string;
  fingerprint:string;
  witness:string;
  siglum:string;
  section:string;
  quote:Span;
  affecting:Array<{point:string;kind:VariantPoint['kind'];effects:VariantPoint['effects'];readings:VariantPoint['readings']}>;
  uncertain:LacunaFragment[];
}

function locate(bundle:CollationBundle,witnessId:string,sectionNo:string,quoteText:string):Span {
  const witness=bundle.witnesses.find(w=>w.id===witnessId);
  requireValue(witness!==undefined,'collation-witness','找不到选定抄本',404);
  const range=sectionSpan(witness,sectionNo);
  const body=witness.text.slice(range.start,range.end);
  const at=body.indexOf(quoteText);
  requireValue(at>=0,'citation-quote','引证原文必须与选定抄本逐字相符');
  requireValue(body.indexOf(quoteText,at+1)<0,'citation-quote','引证原文在该小节出现多次，请改用坐标');
  return span(witness.text,range.start+at,range.start+at+quoteText.length);
}

function locateExact(bundle:CollationBundle,witnessId:string,sectionNo:string,start:number,end:number):Span {
  const witness=bundle.witnesses.find(w=>w.id===witnessId);
  requireValue(witness!==undefined,'collation-witness','找不到选定抄本',404);
  const range=sectionSpan(witness,sectionNo);
  requireValue(start>=range.start&&end<=range.end,'citation-quote','引文坐标必须落在指定小节内');
  return span(witness.text,start,end);
}

interface CitationRequest {
  id:string;
  title:string;
  witness:string;
  section:string;
  quote?:string;
  start?:number;
  end?:number;
}

function request(raw:unknown):CitationRequest {
  const d=fields(raw,['id','title','witness','section'],['quote','start','end']);
  const hasCoords=Object.hasOwn(d,'start')||Object.hasOwn(d,'end');
  requireValue(!(Object.hasOwn(d,'quote')&&hasCoords),'citation-quote','原文与坐标只能选一种定位方式');
  requireValue(!hasCoords||(Object.hasOwn(d,'start')&&Object.hasOwn(d,'end')),'citation-quote','坐标须同时给出起点与终点');
  return {
    id:ref(d.id,'引证编号'),
    title:label(d.title,'引证标题',120),
    witness:ref(d.witness,'选定抄本'),
    section:ref(d.section,'小节编号'),
    quote:d.quote===undefined?undefined:text(d.quote,'引证原文',4000),
    start:d.start as number|undefined,
    end:d.end as number|undefined
  };
}

function overlaps(point:VariantPoint,witnessId:string,quote:Span):boolean {
  const reading=point.readings.find(r=>r.witness===witnessId);
  if (!reading?.span) return false;
  return reading.span.start<quote.end&&reading.span.end>quote.start;
}

export function collateCitation(bundle:CollationBundle,raw:unknown){
  const data=fields(raw,['slips'],[]);
  const requests=distinct(vector(data.slips,1,100,request),r=>r.id);
  const slips:CitationSlip[]=requests.map(req=>{
    const witness=bundle.witnesses.find(w=>w.id===req.witness);
    requireValue(witness!==undefined,'collation-witness','找不到选定抄本',404);
    requireValue(bundle.sectionOrder.includes(req.section),'section','找不到小节',404);
    const quote=req.quote!==undefined
      ?locate(bundle,req.witness,req.section,req.quote)
      :req.start!==undefined
        ?locateExact(bundle,req.witness,req.section,req.start,req.end!)
        :span(witness.text,sectionSpan(witness,req.section).start,sectionSpan(witness,req.section).end);
    const affecting=bundle.variants
      .filter(p=>p.section===req.section&&overlaps(p,req.witness,quote)&&p.effects.length>0)
      .map(p=>({point:p.id,kind:p.kind,effects:p.effects,readings:p.readings}));
    const uncertain=bundle.lacunae
      .filter(l=>l.witness===req.witness&&l.section===req.section&&
        l.span.start<quote.end&&l.span.end>quote.start)
      .sort((a,b)=>a.span.start-b.span.start||ordered(a.witness,b.witness));
    return {
      id:req.id,title:req.title,bundle:bundle.id,fingerprint:bundle.fingerprint,
      witness:witness.id,siglum:witness.siglum,section:req.section,
      quote,affecting,uncertain
    };
  });
  return {
    bundle:bundle.id,
    fingerprint:bundle.fingerprint,
    digest:digest(slips),
    slips
  };
}

export function readSlip(raw:unknown){
  const data=fields(raw,['bundle','fingerprint','digest','slips']);
  requireValue(typeof data.bundle==='string'&&typeof data.fingerprint==='string'
    &&typeof data.digest==='string','citation-package','引证包字段不完整');
  requireValue(Array.isArray(data.slips)&&data.slips.length>0,'citation-package','引证包没有条目');
  return data as {bundle:string;fingerprint:string;digest:string;slips:CitationSlip[]};
}

export function findPoint(bundle:CollationBundle,pointId:string):VariantPoint {
  return present(new Map(bundle.variants.map(p=>[p.id,p])),pointId);
}
