const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
const careSpelling:Record<string,string>={amamentasao:'amamentacao',mastitti:'mastite',difisuldade:'dificuldade',gaguejano:'gaguejando',distase:'diastase',frreio:'freio',fisio:'fisioterapia',ta:'esta',pra:'para'}
export function normalizeCareNeed(value:string){
  return normalize(value)
    .replace(/\b[a-z]+\b/g,word=>careSpelling[word]??word)
    .replace(/\bn\s+(?=pega|mama|fala|dorme|aceita)/g,'nao ')
    .replace(/\b(?:bebe|crianca)\s+(?:esta\s+)?com dificuldade para mama\b/g,'bebe com dificuldade para amamentacao')
    .replace(/\bnao (?:e|tem) (?:dificuldade )?(?:para|de|em) (?:falar|fala|comer|dormir)\b\s*[,;]?\s*(?:mas\s+)?(?:(?:ele|ela) tem dificuldade para |e para )/g,'dificuldade para ')
    .replace(/\b(?:dificuldade para comer|so aceita comida batida)\b/g,'dificuldade de alimentacao infantil')
    .replace(/\bbarriga ficou aberta\b/g,'diastase abdominal pos parto')
    .replace(/\bpeito (?:esta )?(?:rachado|machucado)\b/g,'fissuras na amamentacao')
}
const ignored=new Set('preciso quero gostaria ajuda atendimento consulta profissional profissionais para pela pelo com sem minha meu meus sua seu uma umas uns dos das aos nas nos que tem tenho esta estou quem como perto cidade presencial consultorio online videochamada domicilio domiciliar casa'.split(' '))
const terms=(value:string)=>[...new Set((normalize(value).match(/[a-z]{3,}/g)||[]).filter(word=>!ignored.has(word)).map(word=>word.replace(/s$/,'')))]
const overlaps=(left:string[],right:string[])=>left.filter(word=>right.some(other=>other===word||(word.length>=6&&other.length>=6&&other.slice(0,-1)===word.slice(0,-1))))
const editorialThemes=[
  /\b(?:vacin\w*|imuniz\w*|carteirinha de vacinas?|calendario vacinal)\b/,
  /\b(?:pos[- ]?parto|puerper\w*|depois do parto|apos o parto|loquios)\b/,
  /\b(?:aliment\w*|comida|refeic\w*|seletividade alimentar|solidos)\b/,
  /\b(?:sono|son[eo]ca[s]?|dorm\w*|acorda\w*|despert\w*)\b/,
]
const editorialNoise=new Set(['quai','qual','sobre','quando','onde','saber','duvida','criar','hoje','agora','pode','podem','bebe','filho','crianca','ano','mes'])
const vaccineNames=/\b(?:bcg|febre amarela|sarampo|catapora|varicela|gripe|influenza|meningococ\w*|pneumococ\w*|rotavirus|hepatite(?: [ab])?|poliomielite|hpv|covid|dengue|tetano|coqueluche|triplice viral|pentavalente|hexavalente|v sr|vsr)\b/g
const vaccineNamesIn=(value:string):string[]=>value.match(vaccineNames)||[]
const vaccineTiming=/\b(?:quando.{0,65}\b(?:tomar|aplicar|dar|receber)|(?:qual|que|com que) idade)\b/
export function resolveCareEditorialFollowup(message:string,previous:string){
  const current=normalize(message)
  const last=[...new Set(vaccineNamesIn(normalize(previous))) ]
  if(last.length!==1||vaccineNamesIn(current).length||! /^(?:e\s+)?(?:quando\b.{0,65}\b(?:tomar|aplicar|dar|receber)|(?:com |a )?(?:qual|que) idade)\s*[.!?]*$/.test(current))return message
  return `Vacina ${last[0]}: ${message}`
}
const calendarTitle=/calendario vacinal|calendario (?:nacional |infantil )?de vacinas|vacinas em dia|vacina particular ou sus/
export function careEditorialClarification(message:string){
  const normalized=normalize(message)
  if(/nada (?:a )?(?:ver|haver)|nao (?:tem a ver|era isso|ajudou|foi isso|respondeu|e sobre isso)|materia (?:errada|sem contexto)/.test(normalized))
    return 'Obrigada por me avisar. O que você queria entender melhor? Se puder, me conte um pouco mais para eu não sugerir outra leitura fora do assunto.'
  const keywords=editorialTerms(message).filter(word=>word!=='infantil')
  if(keywords.length===1&&keywords[0]==='sono')
    return 'Posso ajudar. Qual é a idade da criança e o que mais preocupa: dificuldade para pegar no sono, acordar à noite ou a rotina de sonecas?'
  return null
}
const editorialTerms=(query:string)=>{
  const {keywords,topics}=interpretCareSearch(query)
  return [...new Set([...keywords,...topics.flatMap(topic=>terms(topic.label))])].filter(word=>!editorialNoise.has(word)&&word!=='quais')
}
export function editorialCareExcerpt(article:{status:string;isDemo:boolean;content:string},query:string){
  if(article.status!=='published'||article.isDemo)return null
  const keywords=editorialTerms(query)
  const attribution=/(?:obstetra|ginecologista|pediatr[ao]|fonoaudi[oó]log[ao]|nutricionista|fisioterapeuta|enfermeir[ao]|psic[oó]log[ao]|consultor[ao] de amamenta[çc][ãa]o)(?:\s+(?:infantil|pedi[aá]tric[ao]|p[eé]lvic[ao]|obst[eé]tric[ao]|perinatal))?\s+(?:Dra?\.?\s+)?\p{Lu}[\p{L}'-]+\s+\p{Lu}[\p{L}'-]+/u
  const paragraphs=article.content.split(/\r?\n\s*\r?\n/).map(p=>p.replace(/\*\*/g,'').trim())
  return paragraphs.map((p,index)=>attribution.test(p)&&/^“/.test(paragraphs[index+1]||'')&&p.length+paragraphs[index+1].length<650?`${p} ${paragraphs[index+1]}`:p).filter(p=>p.length<=650&&!/^\s*(?:#|!|\[|-|>)/.test(p))
    .filter(p=>attribution.test(p)&&/\b(?:explica|afirma|destaca|ressalta|esclarece|observa|segundo|diz)\b/i.test(p))
    .map(p=>({text:p,score:overlaps(keywords,terms(p)).length}))
    .filter(p=>p.score>0).sort((a,b)=>b.score-a.score)[0]?.text??null
}
export function careBodyMatch(content:string,query:string){
  const keywords=editorialTerms(query)
  return content.split(/\r?\n\s*\r?\n/).map(p=>p.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/[*_]/g,'').trim())
    .filter(p=>p.length>=40&&p.length<=500&&!/^[#!>]/.test(p))
    .map(text=>({text,score:overlaps(keywords,terms(normalizeCareNeed(text))).length}))
    .filter(p=>p.score>=2).sort((a,b)=>b.score-a.score)[0]
}
export function relatedCareArticles<T extends {title:string;category:string;excerpt:string;status:string;isDemo:boolean;content?:string}>(articles:T[],query:string){
  const keywords=editorialTerms(query)
  const subject=keywords.join(' ')
  const themes=editorialThemes.filter(theme=>theme.test(subject))
  const vaccineSearch=editorialThemes[0].test(subject)||vaccineNamesIn(subject).length>0
  const requestedVaccines=vaccineNamesIn(subject)
  const sleepSearch=editorialThemes[3].test(subject)
  return articles.filter(article=>article.status==='published'&&!article.isDemo)
    .map(article=>{
      const title=overlaps(keywords,terms(article.title)).length
      const excerpt=overlaps(keywords,terms(article.excerpt)).length
      const body=article.content?careBodyMatch(article.content,query)?.score??0:0
      const headline=normalize(article.title)
      const heading=headline+' '+normalize(article.category)
      const thematic=themes.filter(theme=>theme.test(heading)).length
      if(vaccineSearch){
        const named=vaccineNamesIn(headline)
        if(requestedVaccines.length){
          const timingMatch=/\b(?:quando (?:tomar|dar|aplicar)|ao nascer|nascimento|idade|primeir\w* (?:mes|dia)|a partir de (?:quantos?|\d+) (?:mes(?:es)?|anos?|semanas?|dias?))\b/.test(normalize(article.title+' '+article.excerpt))
          return {article,score:named.some(name=>requestedVaccines.includes(name))&&(!vaccineTiming.test(normalize(query))||timingMatch)?30+5*title+2*excerpt:0}
        }
        return {article,score:calendarTitle.test(headline)&&!named.length?30+(/calendario/.test(headline)?25:0)+5*title+2*excerpt:0}
      }
      if(sleepSearch&&!editorialThemes[3].test(headline))return {article,score:0}
      return {article,score:(!themes.length||thematic||body>=3)&&(title||excerpt||thematic||body)?5*title+2*excerpt+Math.min(body,5)*2+8*thematic+overlaps(keywords,terms(article.category)).length:0}
    })
    .sort((a,b)=>b.score-a.score).slice(0,3)
}
const topics=[
  {label:'Gestação',direct:/\b(?:gravidez|gravid[ao]s?|gestacao|gestantes?|pre[- ]natal|obstetra|obstetricia|atraso menstrual)\b/,
    affinity:/\b(?:pre[- ]natal|obstetra|obstetric[ao]|obstetricia|gestacao|gestantes?|gestacional|gravidez)\b/,
    offer:/\b(?:consulta|avaliacao|acompanhamento|orientacao|atendimento|apoio)\b.{0,45}\b(?:pre[- ]natal|gestacao|gestantes?|gravidez)\b/},
  {label:'Nutrição infantil',direct:/\b(?:nutricion(?:ista[s]?|al|ais)|nutricao)\s+(?:materno[- ]?)?infanti(?:l|s)\b/,
    affinity:/\b(?:nutricion(?:ista[s]?|al|ais)|nutricao)\s+(?:materno[- ]?)?infanti(?:l|s)\b/,
    offer:/\b(?:consulta|avaliacao|acompanhamento|orientacao)\s+(?:nutricional|de nutricao)\s+(?:infantil|para (?:bebes|criancas))\b/},
  {label:'Linguagem infantil',direct:/\b(?:fala (?:muito )?pouco|nao fala|atraso (?:na|de) fala|linguagem infantil)\b/,
    affinity:/\b(?:linguagem infantil|desenvolvimento da fala|avaliacao (?:da|de) fala|fonoaudiolog\w* infantil)\b/,
    offer:/\b(?:avaliacao|terapia|acompanhamento)\s+(?:da|de|do|em)\s+(?:linguagem infantil|fala|comunicacao infantil)\b/},
  {label:'Amamentação',direct:/amament|lacta|pega do peito|leite materno|desmame|\b(?:nao (?:quer |consegue )?mam(?:a|ar)|mam(?:a|ando) (?:mal|pouco)|nao pega (?:o )?peito)\b/, affinity:/amament|lacta|desmame/,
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
  const leading=input.match(/^\s*moro em\s+([\p{L} .'-]{2,75}?)(?:\s*,\s*([A-Za-z]{2}))?\s+e\s+(.+)$/iu)
  if(leading){
    const rest=interpretCareSearch(leading[3])
    return {...rest,city:leading[1].trim(),uf:leading[2]?.toUpperCase()||''}
  }
  const markers=[...input.matchAll(/\b(?:moro em\s+|(?:estou|to) (?:em|e)\s+|cidade\s*:\s*|em\s+)/giu)]
  const marker=markers.at(-1)
  const locationTail=marker&&input.slice(marker.index!+marker[0].length)
  const locality=locationTail&&!/^(?:casa|domicilio|consultorio|amamentacao|nutricao)\s*[.!?]?$/i.test(normalize(locationTail))?locationTail.match(/^([\p{L}][\p{L} .'-]{1,74}?)(?:\s*[,/-]\s*([A-Za-z]{2}))?\s*[.!?]?$/iu):null
  const need=normalizeCareNeed(locality?input.slice(0,marker!.index):input)
  return {city:locality?.[1].trim()||'',uf:locality?.[2]?.toUpperCase()||'',topics:topics.filter(topic=>topic.direct.test(need)),keywords:terms(need),modes:modes.filter(mode=>mode.pattern.test(need)).map(mode=>mode.id)}
}

export type CareCandidate={id:string; full_name:string; public_slug:string|null; specialties:string[]; bio:string|null; services:{name:string|null; description:string|null; modes:string[]|null}[]}

type CareQuery=ReturnType<typeof interpretCareSearch>
export function resolveCareTurn(message:string,previous:CareQuery|null,awaitingCity:boolean){
  const input=message.trim().replace(/[.!?]+$/,'')
  const simple=normalize(input)
  const mode=simple.match(/^(?:(?:prefiro|quero|somente|apenas|e)\s+)?(?:(?:apoio|atendimento)\s+)?(online|presencial|a domicilio|em casa)$/)?.[1]??(/^(?:(?:quero ver|mostre|mostrar|ver)\s+)?(?:as\s+)?opcoes presenciais$/.test(simple)?'presencial':undefined)
  const withoutCity=simple==='sem cidade'||(awaitingCity&&mode==='online')
  const place=input.match(/^(?:(moro em|estou em|estou e|em|cidade:)\s*)?([\p{L}][\p{L} .'-]{1,74})(?:\s*[,/-]\s*([A-Za-z]{2}))?$/iu)
  const query=interpretCareSearch(input)
  if(previous&&withoutCity)return {query:{...previous,city:'',uf:'',modes:['online']},askCity:false,refined:true}
  if(previous&&mode)return {query:{...previous,modes:[mode==='a domicilio'||mode==='em casa'?'domiciliar':mode]},askCity:!previous.city&&mode!=='online',refined:true}
  if(previous&&place&&(!query.city||!query.keywords.length)&&!query.topics.length&&!query.modes.length&&(place[1]||place[3]||(awaitingCity&&/^\p{Lu}/u.test(place[2])&&!/^(?:quero|preciso|busco|meu|minha|gostaria)\b/i.test(place[2])&&place[2].trim().split(/\s+/).length<=4))){
    return {query:{...previous,city:place[2].trim(),uf:place[3]?.toUpperCase()||''},askCity:false,refined:true}
  }
  const next={
    ...query,
    ...(!query.city&&previous?.city?{city:previous.city,uf:previous.uf}:{}),
    modes:query.modes.length?query.modes:previous?.modes??[],
  }
  return {query:next,askCity:!next.city&&!next.modes.includes('online'),refined:false}
}

export function summarizeCareSearch(query:ReturnType<typeof interpretCareSearch>){
  const labels:Record<string,string>={presencial:'no consultório',online:'online',domiciliar:'a domicílio'}
  const preference=query.modes.map(mode=>labels[mode]).join(' ou ')
  const weaning=query.keywords.some(word=>word.startsWith('desmam'))
  const subjects=query.topics.map(topic=>weaning&&topic.label==='Amamentação'?'no desmame':`em ${topic.label.toLowerCase()}`)
  const context=subjects.length?`apoio ${subjects.join(' e ')}`:'serviços relacionados ao que você descreveu'
  return `Você procura ${context}${query.city?` ${weaning?'em':'na região de'} ${query.city}${query.uf?', '+query.uf:''}`:' sem informar uma localidade'}${preference?`, com preferência por atendimento ${preference}`:''}.`
}

export function rankCareCandidates(candidates:CareCandidate[],query:ReturnType<typeof interpretCareSearch>){
  const wantsWeaning=query.keywords.some(word=>word.startsWith('desmam'))
  const feedingOnly=!wantsWeaning&&query.topics.some(topic=>topic.label==='Amamentação')
  return candidates.flatMap(candidate=>{
    const qualifications=normalize([...(candidate.specialties||[]),candidate.bio||''].join(' '))
    const lactationSpecialty=query.topics.some(topic=>topic.label==='Amamentação')&&candidate.specialties?.find(name=>/amament|lacta/.test(normalize(name)))
    const matches=candidate.services.flatMap(service=>{
      if(query.modes.length&&!query.modes.some(mode=>service.modes?.includes(mode)))return []
      if(feedingOnly&&/\bdesmam/.test(normalize(service.name||'')))return []
      const evidence=query.topics.flatMap(topic=>{
        const title=service.name?.trim()||''
        if(topic.affinity.test(normalize(title))&&!/\b(?:nao|sem|exceto)\b/.test(normalize(title)))
          return [{topic:topic.label,source:'nome',excerpt:title,score:4+Number(topic.affinity.test(qualifications))}]
        const excerpt=service.description?.split(/[.!?;\n]+/).map(line=>line.trim()).find(line=>{
          const text=normalize(line)
          return !/\b(?:nao|sem|exceto|encaminh\w*)\b/.test(text)&&topic.offer.test(text)&&!(feedingOnly&&topic.label==='Amamentação'&&/\bdesmam/.test(text)&&!/\b(?:amamentacao|lactacao)\b/.test(text))
        })
        if(excerpt)return [{topic:topic.label,source:'descrição',excerpt,score:2+Number(topic.affinity.test(qualifications))}]
        const specialty=topic.label==='Nutrição infantil'&&candidate.specialties?.find(name=>topic.affinity.test(normalize(name)))
        return specialty&&/\b(?:nutricional|nutricao|nutricionista)\b/.test(normalize(title))
          ?[{topic:topic.label,source:'especialidade cadastrada',excerpt:specialty,score:2}]:[]
      })
      if(!query.topics.length){
        const title=service.name?.trim()||''
        const hits=overlaps(query.keywords,terms(title))
        if(hits.length)evidence.push({topic:'Termos em comum',source:'nome',excerpt:title,score:3*hits.length})
        else{
          const excerpt=service.description?.split(/[.!?;\n]+/).map(line=>line.trim()).find(line=>! /\b(?:nao|sem|exceto|encaminh\w*)\b/.test(normalize(line))&&overlaps(query.keywords,terms(line)).length>=2)
          if(excerpt)evidence.push({topic:'Termos em comum',source:'descrição',excerpt,score:2})
        }
      }
      const lactationMatch=evidence.some(item=>item.topic==='Amamentação')
      const isWeaning=/\bdesmam/.test(normalize(service.name||''))
      const isFeeding=/amament|lacta/.test(normalize(service.name||''))
      const intentBoost=lactationMatch&&(wantsWeaning?isWeaning:isFeeding&&!isWeaning)?4:0
      const score=evidence.reduce((total,item)=>total+item.score,0)+(lactationMatch&&lactationSpecialty?10:0)+(evidence.length&&!query.topics.length?overlaps(query.keywords,terms(qualifications)).length:0)
      return score?[{service,score,evidence,intentBoost}]:[]
    }).sort((a,b)=>b.score+b.intentBoost-a.score-a.intentBoost)
    if(matches.length){
      const {service,score,evidence}=matches[0]
      return [{candidate,service,score,evidence,explicitWeaning:wantsWeaning&&evidence.some(item=>/\bdesmam/.test(normalize(item.excerpt)))}]
    }
    const pregnancySpecialty=query.topics.some(topic=>topic.label==='Gestação')&&candidate.specialties?.find(name=>topics[0].affinity.test(normalize(name)))
    if(pregnancySpecialty&&query.city&&!query.modes.length)return [{candidate,service:{name:null,description:null,modes:[]},score:1,explicitWeaning:false,evidence:[{topic:'Gestação',source:'especialidade cadastrada',excerpt:pregnancySpecialty,score:1}]}]
    if(lactationSpecialty&&!candidate.services.length&&query.city&&!query.modes.length)return [{candidate,service:{name:null,description:null,modes:[]},score:6,explicitWeaning:false,evidence:[{topic:'Amamentação',source:'especialidade cadastrada',excerpt:lactationSpecialty,score:6}]}]
    return []
  }).sort((a,b)=>Number(b.explicitWeaning)-Number(a.explicitWeaning)||b.score-a.score)
}

export function rankLocalCareAlternatives(candidates:CareCandidate[],query:ReturnType<typeof interpretCareSearch>){
  const feedingOnline=query.modes.length===1&&query.modes[0]==='online'&&query.topics.some(topic=>topic.label==='Amamentação')&&!query.keywords.some(word=>word.startsWith('desmam'))
  return query.city&&query.modes.length?rankCareCandidates(candidates,{...query,modes:feedingOnline?['presencial']:[]}):[]
}
