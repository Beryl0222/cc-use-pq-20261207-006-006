import {fold} from '../nlp/discourse.js';
import type {Span} from '../model.js';
import {span} from '../project.js';
import type {CollationBundle,Token,Witness} from './model.js';
import {sectionSpan} from './model.js';
import {distinct,fields,integer,ref,requireValue,selected,text,vector,ordered} from '../value.js';

export interface SearchFragment {
  line:number;
  span:Span;
}
export interface SearchHit {
  term:string;
  section:string;
  span:Span;
  uncertain:boolean;
  fragments:SearchFragment[];
}

/**
 * 折叠空白后的可检索序列：只保留非空白字（含“□”），
 * 因此跨行相邻字可以相连，而“□”只能与检索词中的“□”字面相等，
 * 不会被任何缺省字符替代来凑命中。
 */
function searchable(witness:Witness,sectionNo:string|null) {
  const tokens=sectionNo===null
    ?witness.tokens
    :witness.tokens.filter(t=>t.section===sectionNo);
  return {tokens,folded:tokens.map(t=>fold(t.ch).toLowerCase()).join('')};
}

function splitFragments(witness:Witness,tokens:Token[]):SearchFragment[] {
  const fragments:SearchFragment[]=[];
  let current:Token[]=[];
  const flush=()=>{
    if (!current.length) return;
    fragments.push({line:current[0].line,
      span:span(witness.text,current[0].start,current[current.length-1].end)});
    current=[];
  };
  for (const token of tokens){
    if (current.length&&token.line!==current[current.length-1].line) flush();
    current.push(token);
  }
  flush();
  return fragments;
}

function spacingHits(witness:Witness,term:string,sectionNo:string|null,limit:number):SearchHit[] {
  const needle=fold(term).toLowerCase().replace(/\s+/g,'');
  requireValue(needle.length>0,'search-term','检索词不能只有空白');
  const {tokens,folded}=searchable(witness,sectionNo);
  const hits:SearchHit[]=[];
  for (let at=folded.indexOf(needle);at>=0;at=folded.indexOf(needle,at+1)){
    const matched=tokens.slice(at,at+needle.length);
    const first=matched[0];
    const last=matched[matched.length-1];
    hits.push({
      term,section:first.section,
      span:span(witness.text,first.start,last.end),
      uncertain:matched.some(t=>t.ch==='□'),
      fragments:splitFragments(witness,matched)
    });
    if (hits.length===limit) break;
  }
  return hits;
}

function exactHits(witness:Witness,term:string,sectionNo:string|null,limit:number):SearchHit[] {
  const hits:SearchHit[]=[];
  const ranges=sectionNo===null?witness.sections:[sectionSpan(witness,sectionNo)];
  for (const range of ranges){
    const body=witness.text.slice(range.start,range.end);
    for (let at=body.indexOf(term);at>=0;at=body.indexOf(term,at+1)){
      const start=range.start+at;
      const end=start+term.length;
      const matched=witness.tokens.filter(t=>t.start>=start&&t.end<=end);
      const lines=new Set(matched.map(t=>t.line));
      hits.push({
        term,section:range.no,
        span:span(witness.text,start,end),
        uncertain:matched.some(t=>t.ch==='□'),
        fragments:[...lines].sort((a,b)=>a-b).map(line=>({line,
          span:span(witness.text,
            Math.max(start,range.lines.find(r=>r.line===line)!.start),
            Math.min(end,range.lines.find(r=>r.line===line)!.end))}))
      });
      if (hits.length===limit) break;
    }
    if (hits.length===limit) break;
  }
  return hits;
}

export function collateSearch(bundle:CollationBundle,raw:unknown){
  const query=fields(raw,['terms'],['mode','witnesses','section','limit','context']);
  const terms=distinct(vector(query.terms,1,8,v=>text(v,'检索词',90).trim()),v=>v);
  const mode=selected(query.mode??'spacing',['exact','spacing'],'匹配规则');
  const ids=distinct(vector(query.witnesses??[],0,5,v=>ref(v,'抄本编号')),v=>v);
  requireValue(ids.every(id=>bundle.witnesses.some(w=>w.id===id)),'collation-witness','检索条件含未登记抄本');
  const sectionNo=query.section===undefined?null:ref(query.section,'小节编号');
  if (sectionNo!==null) requireValue(bundle.sectionOrder.includes(sectionNo),'section','找不到小节',404);
  const limit=integer(query.limit??20,1,80,'单抄本返回条数');
  const radius=integer(query.context??12,0,250,'上下文长度');
  const chosen=bundle.witnesses.filter(w=>!ids.length||ids.includes(w.id));
  return {
    terms,mode,section:sectionNo,
    witnesses:chosen.map(witness=>{
      const hitList=terms.flatMap(term=>
        mode==='exact'
          ?exactHits(witness,term,sectionNo,limit)
          :spacingHits(witness,term,sectionNo,limit))
        .sort((a,b)=>a.span.start-b.span.start||ordered(a.term,b.term)).slice(0,limit);
      return {
        witness:witness.id,siglum:witness.siglum,
        hits:hitList.map(hit=>({
          ...hit,
          context:span(witness.text,
            Math.max(0,hit.span.start-radius),
            Math.min(witness.text.length,hit.span.end+radius))
        }))
      };
    }).filter(row=>row.hits.length)
  };
}
