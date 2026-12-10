const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
const topics=[
  {label:'Amamentação',direct:/amament|lacta|pega do peito|leite materno|desmame/, affinity:/amament|lacta|desmame/,
    offer:/\b(?:apoio|orientacao|consultoria|acompanhamento|suporte|assessoria)\s+(?:a|na|em|para|durante|ao|no)\s+(?:(?:a|o)\s+)?(?:amamentacao|lactacao|desmame)\b/},
  {label:'Pós-parto',direct:/pos.parto|puerper|depois do parto|apos o parto/, affinity:/pos.parto|puerper/,
    offer:/\b(?:apoio|orientacao|consultoria|acompanhamento|suporte|atendimento)\s+(?:no|em|para|durante|ao)\s+(?:(?:o|as)\s+)?(?:pos.parto|puerper[ao]s?)\b/},
]
const modes=[
  {id:'presencial',pattern:/consultorio|presencial/},
  {id:'online',pattern:/online|videochamada/},
  {id:'domiciliar',pattern:/domicili|em casa/},
]

export function interpretCareSearch(input:string){
  const markers=[...input.matchAll(/\b(?:moro em\s+|cidade\s*:\s*|em\s+)/giu)]
  const marker=markers.at(-1)
  const locality=marker&&input.slice(marker.index!+marker[0].length).match(/^([\p{L}][\p{L} .'-]{1,74}?)(?:\s*[,/-]\s*([A-Za-z]{2}))?\s*[.!?]?$/iu)
  const need=normalize(locality?input.slice(0,marker!.index):input)
  return {city:locality?.[1].trim()||'',uf:locality?.[2].toUpperCase()||'',topics:topics.filter(topic=>topic.direct.test(need)),modes:modes.filter(mode=>mode.pattern.test(need)).map(mode=>mode.id)}
}

export type CareCandidate={id:string; full_name:string; public_slug:string|null; specialties:string[]; bio:string|null; services:{name:string|null; description:string|null; modes:string[]|null}[]}

export function summarizeCareSearch(query:ReturnType<typeof interpretCareSearch>){
  const labels:Record<string,string>={presencial:'no consultório',online:'online',domiciliar:'a domicílio'}
  const preference=query.modes.map(mode=>labels[mode]).join(' ou ')
  return `Você procura apoio em ${query.topics.map(topic=>topic.label.toLowerCase()).join(' e ')} na região de ${query.city}, ${query.uf}${preference?`, com preferência por atendimento ${preference}`:''}.`
}

export function rankCareCandidates(candidates:CareCandidate[],query:ReturnType<typeof interpretCareSearch>){
  return candidates.flatMap(candidate=>{
    const qualifications=normalize([...(candidate.specialties||[]),candidate.bio||''].join(' '))
    const matches=candidate.services.flatMap(service=>{
      if(query.modes.length&&!query.modes.some(mode=>service.modes?.includes(mode)))return []
      const evidence=query.topics.flatMap(topic=>{
        const title=service.name?.trim()||''
        if(topic.affinity.test(normalize(title))&&!/\b(?:nao|sem|exceto)\b/.test(normalize(title)))
          return [{topic:topic.label,source:'nome',excerpt:title,score:4+Number(topic.affinity.test(qualifications))}]
        const excerpt=service.description?.split(/[.!?;\n]+/).map(line=>line.trim()).find(line=>{
          const text=normalize(line)
          return !/\b(?:nao|sem|exceto|encaminh\w*)\b/.test(text)&&topic.offer.test(text)
        })
        return excerpt?[{topic:topic.label,source:'descrição',excerpt,score:2+Number(topic.affinity.test(qualifications))}]:[]
      })
      const score=evidence.reduce((total,item)=>total+item.score,0)
      return score?[{service,score,evidence}]:[]
    }).sort((a,b)=>b.score-a.score)
    if(matches.length)return [{candidate,...matches[0]}]
    return []
  }).sort((a,b)=>b.score-a.score)
}
