import {digest} from '../fingerprint.js';
import type {Span} from '../model.js';
import {span} from '../project.js';
import {distinct,fields,label,ref,requireValue,text,vector} from '../value.js';

export interface CollationEntity {
  id:string;
  name:string;
}
export interface Token {
  /** 全卷 token 序号，跨小节连续 */
  index:number;
  ch:string;
  start:number;
  end:number;
  section:string;
  line:number;
}
export interface LineRange {
  line:number;
  start:number;
  end:number;
}
export interface SectionRange {
  no:string;
  start:number;
  end:number;
  lines:LineRange[];
}
export interface Witness {
  id:string;
  siglum:string;
  credit:string;
  text:string;
  /** 按录入顺序排列的小节范围，JSON 可安全往返 */
  sections:SectionRange[];
  tokens:Token[];
}
export interface Reading {
  witness:string;
  ch:string|null;
  line:number|null;
  span:Span|null;
}
export type VariantKind='graphic'|'omission'|'addition'|'lacuna';
export interface VariantPoint {
  id:string;
  section:string;
  order:number;
  kind:VariantKind;
  effects:Array<'entity'|'negation'>;
  /** 参照本（第一份抄本）中的定位偏移，缺字增字点取邻近位置 */
  anchor:number;
  readings:Reading[];
}
export interface LacunaFragment {
  witness:string;
  section:string;
  line:number;
  span:Span;
}
export interface CollationBundle {
  schema:1;
  id:string;
  leaf:string;
  entities:CollationEntity[];
  sectionOrder:string[];
  witnesses:Witness[];
  variants:VariantPoint[];
  lacunae:LacunaFragment[];
  fingerprint:string;
}

interface SectionInput {
  no:string;
  lines:string[];
}
interface WitnessInput {
  id:string;
  siglum:string;
  credit:string;
  sections:SectionInput[];
}

function entity(raw:unknown):CollationEntity {
  const d=fields(raw,['id','name']);
  const name=label(d.name,'实体名称',32);
  requireValue(!/\s/.test(name),'entity-name','实体名称不能含空白');
  return {id:ref(d.id,'实体编号'),name};
}
function section(raw:unknown):SectionInput {
  const d=fields(raw,['no','lines']);
  return {
    no:ref(d.no,'小节编号'),
    lines:vector(d.lines,1,20,(line)=>{
      const value=text(line,'抄本行款',4000);
      requireValue(/\S/.test(value),'section-line','抄本行不能只有空白');
      return value;
    })
  };
}
function witness(raw:unknown):WitnessInput {
  const d=fields(raw,['id','siglum','credit','sections']);
  const sections=distinct(vector(d.sections,1,50,section),s=>s.no);
  return {id:ref(d.id,'抄本编号'),siglum:label(d.siglum,'抄本简称',24),
    credit:label(d.credit,'抄本出处',200),sections};
}

function tokenize(input:WitnessInput):Witness {
  const parts:string[]=[];
  const sections:SectionRange[]=[];
  const tokens:Token[]=[];
  let cursor=0;
  let lineNo=0;
  let tokenIndex=0;
  for (const s of input.sections){
    const sectionStart=cursor;
    const lines:LineRange[]=[];
    for (let li=0;li<s.lines.length;li++){
      const line=s.lines[li];
      if (cursor>sectionStart||li>0||parts.length>0){
        parts.push('\n');
        cursor+=1;
      }
      const lineStart=cursor;
      parts.push(line);
      for (let i=0;i<line.length;i++){
        const ch=line[i];
        if (/\s/.test(ch)){
          cursor+=1;
          continue;
        }
        tokens.push({index:tokenIndex++,ch,start:cursor,end:cursor+1,section:s.no,line:lineNo});
        cursor+=1;
      }
      lineNo+=1;
      lines.push({line:lineNo-1,start:lineStart,end:cursor});
    }
    sections.push({no:s.no,start:sectionStart,end:cursor,lines});
  }
  return {id:input.id,siglum:input.siglum,credit:input.credit,
    text:parts.join(''),sections,tokens};
}

export function parseBundle(raw:unknown):Omit<CollationBundle,'variants'|'lacunae'|'fingerprint'> {
  const d=fields(raw,['id','leaf','entities','witnesses']);
  const id=ref(d.id,'卷宗编号');
  const leaf=label(d.leaf,'叶名');
  const entities=distinct(vector(d.entities,1,50,entity),e=>e.id);
  requireValue(new Set(entities.map(e=>e.name)).size===entities.length,'entity-name','实体名称重复');
  const inputs=distinct(vector(d.witnesses,2,5,witness),w=>w.id);
  const order=inputs[0].sections.map(s=>s.no);
  for (const w of inputs.slice(1)){
    const nos=w.sections.map(s=>s.no);
    requireValue(nos.length===order.length&&nos.every((no,i)=>no===order[i]),
      'section-correspondence','各抄本小节编号与顺序必须一一对应');
  }
  const witnesses=inputs.map(tokenize);
  return {schema:1,id,leaf,entities,sectionOrder:order,witnesses};
}

export function sectionSpan(witness:Witness,no:string):SectionRange {
  const range=witness.sections.find(s=>s.no===no);
  requireValue(range!==undefined,'section','该抄本找不到小节：'+no,404);
  return range;
}
export function tokenSpan(witness:Witness,token:Token):Span {
  return span(witness.text,token.start,token.end);
}
export function bundleDigest(bundle:Pick<CollationBundle,'id'|'leaf'|'entities'|'sectionOrder'|'witnesses'>){
  return digest({
    id:bundle.id,leaf:bundle.leaf,entities:bundle.entities,sectionOrder:bundle.sectionOrder,
    witnesses:bundle.witnesses.map(w=>({id:w.id,siglum:w.siglum,credit:w.credit,text:w.text}))
  });
}

export function readBundle(raw:unknown):CollationBundle {
  const d=fields(raw,['schema','id','leaf','entities','sectionOrder','witnesses','variants','lacunae','fingerprint']);
  requireValue(d.schema===1,'bundle-schema','抄本卷宗版本不受支持');
  const rebuilt=buildFromStored(raw as CollationBundle);
  requireValue(rebuilt.fingerprint===d.fingerprint,'bundle-integrity','抄本卷宗摘要与原文计算结果不符');
  requireValue(digest(d.variants)===digest(rebuilt.variants)&&
    digest(d.lacunae)===digest(rebuilt.lacunae),'bundle-integrity','异文或缺字清单与抄本原文不一致');
  return rebuilt;
}

import {buildBundle} from './alignment.js';
function buildFromStored(stored:CollationBundle):CollationBundle {
  return buildBundle({
    id:stored.id,leaf:stored.leaf,entities:stored.entities,
    witnesses:stored.witnesses.map(w=>({
      id:w.id,siglum:w.siglum,credit:w.credit,
      sections:stored.sectionOrder.map(no=>{
        const range=w.sections.find(s=>s.no===no)!;
        return {no,lines:range.lines.map(line=>w.text.slice(line.start,line.end))};
      })
    }))
  });
}
