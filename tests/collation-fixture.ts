/**
 * 三份拟造抄本对同一叶的抄录，全部人物、年号与文献均为虚构。
 * 覆盖验收要求：跨行人名、跨小节重复短句、缺字“□”、改变否定词的异文。
 */
export interface CollationInput {
  id:string;
  leaf:string;
  entities:Array<{id:string;name:string}>;
  witnesses:Array<{id:string;siglum:string;credit:string;sections:Array<{no:string;lines:string[]}>}>;
}

export const collationInput:CollationInput={
  id:'leaf-yan-one',
  leaf:'拟造《盐泽小事》卷三叶七',
  entities:[
    {id:'person-ruan',name:'阮岑'},
    {id:'person-qiao',name:'阮峤'}
  ],
  witnesses:[
    {
      id:'witness-a',siglum:'甲',credit:'拟造抄本甲（工整本）',
      sections:[
        {no:'s1',lines:['青曦元年，阮岑出任校历使。']},
        {no:'s2',lines:['次年阮岑抵达榆渡。']},
        {no:'s3',lines:['又记校历事。']}
      ]
    },
    {
      id:'witness-b',siglum:'乙',credit:'拟造抄本乙（留空格与缺字本）',
      sections:[
        // 人名被拆到两行，行首留有空白；否定词位置与末字均缺
        {no:'s1',lines:['青曦元年，阮','　岑□任校历□。']},
        {no:'s2',lines:['次年阮岑抵达榆渡。']},
        {no:'s3',lines:['又记校历吏。']}
      ]
    },
    {
      id:'witness-c',siglum:'丙',credit:'拟造抄本丙（异文最多本）',
      sections:[
        // 否定词异文（无→未），且人名换字（岑→峤，改变实体）
        {no:'s1',lines:['青曦元年，阮峤无任校历使。']},
        {no:'s2',lines:['次年阮岑抵达榆渡。']},
        {no:'s3',lines:['又记校历事。']}
      ]
    }
  ]
};

/** 初核与复核各选不同抄本的两级意见（关键否定词异文被暂停） */
export function splitAdoption(){
  return {
    stages:[
      {stage:'researcher',reviewer:'clerk-one',choices:[
        {point:'__NEG__',witness:'witness-a',note:'初核从甲本肯定说法'},
        {point:'__ENTITY__',witness:'witness-a',note:'人名从甲本作阮岑'}
      ]},
      {stage:'advisor',reviewer:'clerk-two',choices:[
        {point:'__NEG__',witness:'witness-c',note:'复核从丙本否定说法'},
        {point:'__ENTITY__',witness:'witness-a',note:'人名仍从甲本'}
      ]}
    ],
    claims:[
      {id:'claim-appointment',point:'__NEG__'},
      {id:'claim-person',point:'__ENTITY__'}
    ]
  };
}

export function agreedAdoption(){
  return {
    stages:[
      {stage:'researcher',reviewer:'clerk-one',choices:[
        {point:'__NEG__',witness:'witness-a',note:'初核从甲本'},
        {point:'__ENTITY__',witness:'witness-a',note:'人名从甲本'}
      ]},
      {stage:'advisor',reviewer:'clerk-two',choices:[
        {point:'__NEG__',witness:'witness-a',note:'复核同意甲本'},
        {point:'__ENTITY__',witness:'witness-a',note:'人名同意甲本'}
      ]}
    ],
    claims:[
      {id:'claim-appointment',point:'__NEG__'},
      {id:'claim-person',point:'__ENTITY__'}
    ]
  };
}
