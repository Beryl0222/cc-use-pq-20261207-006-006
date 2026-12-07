import type {CollationBundle,VariantPoint} from './model.js';
import {pointContext} from './alignment.js';
import {distinct,fields,integer,present,ref,requireValue,selected,vector} from '../value.js';

const effectKinds=['entity','negation','graphic','omission','addition','lacuna'] as const;

function matches(point:VariantPoint,effect:string):boolean {
  if (effect==='entity'||effect==='negation') return point.effects.includes(effect);
  return point.kind===effect;
}

export function collateView(bundle:CollationBundle,raw:unknown){
  const query=fields(raw,[],['section','point','effects','limit','context']);
  const sectionNo=query.section===undefined?null:ref(query.section,'小节编号');
  if (sectionNo!==null) requireValue(bundle.sectionOrder.includes(sectionNo),'section','找不到小节',404);
  const pointId=query.point===undefined?null:ref(query.point,'异文编号');
  const filters=distinct(vector(query.effects??[],0,6,v=>selected(v,effectKinds,'异文类别')),v=>v);
  const limit=integer(query.limit??50,1,300,'返回条数');
  const radius=integer(query.context??12,0,250,'上下文长度');

  let points=bundle.variants;
  if (sectionNo!==null) points=points.filter(p=>p.section===sectionNo);
  if (pointId!==null){
    const single=present(new Map(points.map(p=>[p.id,p])),pointId);
    points=[single];
  }
  if (filters.length) points=points.filter(p=>filters.some(f=>matches(p,f)));
  const page=points.slice(0,limit);
  return {
    fingerprint:bundle.fingerprint,
    section:sectionNo,
    total:points.length,
    points:page.map(point=>({
      id:point.id,section:point.section,kind:point.kind,effects:point.effects,
      anchor:point.anchor,
      readings:point.readings,
      contexts:pointContext(bundle,point,radius)
    }))
  };
}
