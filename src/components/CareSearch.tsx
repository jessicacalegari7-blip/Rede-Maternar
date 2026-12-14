import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Mic, Send, Sparkles } from 'lucide-react'
import './CareSearch.css'
import { interpretCareSearch, rankCareCandidates, rankLocalCareAlternatives, summarizeCareSearch, relatedCareArticles, editorialCareExcerpt } from '../lib/careSearch'
import { cachedPortalArticles, getPortalArticle, listPortalArticles } from '../lib/news'
import { searchPremiumCareCity } from '../lib/operations'

type Speech = {lang:string; start():void; abort():void; onend:()=>void; onerror:()=>void; onresult:(event:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void}
type SpeechWindow = Window & {SpeechRecognition?:new()=>Speech;webkitSpeechRecognition?:new()=>Speech}
const modeNames:Record<string,string>={presencial:'Consultório',online:'Online',domiciliar:'A domicílio'}

export function CareSearch({home=false}:{home?:boolean}){
  const Heading=home?'h1':'h2'
  const [context,setContext]=useState('')
  const [awaitingCity,setAwaitingCity]=useState(false)
  const [input,setInput]=useState('')
  const [submitted,setSubmitted]=useState('')
  const [lastMessage,setLastMessage]=useState('')
  const [articles,setArticles]=useState(cachedPortalArticles)
  useEffect(()=>{let active=true;void listPortalArticles().then(data=>{if(active)setArticles(data)}).catch(()=>{});return()=>{active=false}},[])
  const [editorial,setEditorial]=useState<{title:string;slug:string;text:string}|null>(null)
  const [readingBusy,setReadingBusy]=useState(false)
  useEffect(()=>{
    let active=true
    setEditorial(null)
    const sources=relatedCareArticles(articles,submitted).filter(item=>item.score>0)
    setReadingBusy(sources.length>0)
    void (async()=>{
      for(const {article} of sources){
        try{
          const full=article.content?article:await getPortalArticle(article.slug)
          if(!active)return
          const excerpt=editorialCareExcerpt(full,submitted)
          if(excerpt){setEditorial({title:full.title,slug:full.slug,text:excerpt});break}
        }catch{if(!active)return}
      }
      if(active)setReadingBusy(false)
    })()
    return()=>{active=false}
  },[articles,submitted])
  const [voiceConsent,setVoiceConsent]=useState(false)
  const [listening,setListening]=useState(false)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [summary,setSummary]=useState('')
  const [matches,setMatches]=useState<ReturnType<typeof rankCareCandidates>>([])
  const [alternatives,setAlternatives]=useState(false)
  const speech=useRef<Speech|null>(null)
  useEffect(()=>()=>speech.current?.abort(),[])
  const Recognition=(window as SpeechWindow).SpeechRecognition||(window as SpeechWindow).webkitSpeechRecognition
  function startVoice(){
    if(!Recognition||!voiceConsent||speech.current)return
    const recognition=new Recognition()
    speech.current=recognition
    recognition.lang='pt-BR'
    recognition.onresult=event=>setInput(Array.from(event.results,row=>row[0].transcript).join(' ').slice(0,500))
    recognition.onerror=()=>setNotice('Não foi possível usar o microfone. Você pode continuar digitando.')
    recognition.onend=()=>{speech.current=null;setListening(false)}
    try{recognition.start();setNotice('');setListening(true)}catch{recognition.onend();recognition.onerror()}
  }
  return <section className="card care-search" aria-labelledby="care-search-title">
    <div className="care-search-brand"><span className="care-search-eyebrow"><Sparkles size={16}/> CONECTA · ACOLHE · TRANSFORMA</span>
    <Heading id="care-search-title">Digite sua Cidade e Diga como a Materplace pode ajudar vocês e sua família hoje?</Heading></div>
    <div className={lastMessage?'care-conversation':undefined} aria-label="Conversa com o Assistente MaterPlace">
    {lastMessage&&<div className="care-user-message"><strong>Você</strong><p>{lastMessage}</p></div>}
    <div role="status">
      {submitted&&<strong>Assistente MaterPlace</strong>}
      {busy&&<p>Consultando profissionais Premium…</p>}
      {summary&&<><h3>Resumo da sua busca</h3><p>{summary}</p></>}
      {notice&&<p>{notice}</p>}
      {summary&&!busy&&<small>Para refinar, escreva “online”, “presencial” ou “a domicílio”.</small>}
    </div>
    {summary&&<section className="care-search-reading" aria-label="O que dizem as matérias da MaterPlace" aria-busy={readingBusy}>
      <h3>O que dizem as matérias da MaterPlace</h3>
      {readingBusy?<p>Consultando as matérias relacionadas…</p>:editorial?<><blockquote>{editorial.text}</blockquote><Link to={`/noticias/${editorial.slug}`}>Ler matéria: {editorial.title}</Link></>:<p>Não encontrei nas matérias consultadas um trecho relacionado com depoimento profissional identificado.</p>}
    </section>}
    {matches.length>0&&<h3>{alternatives?'Alternativas locais em outras modalidades':'Profissionais Premium sugeridas'}</h3>}
    {matches.map(({candidate,service,evidence})=><article key={candidate.id} className="card">
      <h3>{candidate.full_name}</h3>
      <p>Serviço compatível: {service.name||service.description||'Atendimento cadastrado'}</p>
      <p><strong>Por que sugerimos este perfil?</strong></p>
      <ul>{evidence.map(item=><li key={item.topic}>{item.topic} · {item.source} do serviço: “{item.excerpt}”</li>)}</ul>
      {(service.modes||[]).length>0&&<p>{service.modes!.map(mode=>modeNames[mode]||mode).join(' · ')}</p>}
      {candidate.specialties?.length>0&&<p>Especialidades informadas: {candidate.specialties.join(' · ')}</p>}
      <Link className="btn btn-primary" to={candidate.public_slug?`/${candidate.public_slug}`:`/perfil/${candidate.id}`}>Conhecer profissional</Link>
    </article>)}
    <form onSubmit={async event=>{
      event.preventDefault()
      if(busy||listening||!input.trim())return
      const message=input.trim()
      setLastMessage(message)
      const skipCity=/^(?:online|sem cidade)[.!]?$/i.test(message)
      if(awaitingCity&&!skipCity&&!/^(?:moro em\s+)?[\p{L}][\p{L} .'-]{1,74},\s*[A-Za-z]{2}[.!]?$/iu.test(message)){
        setNotice('Responda com cidade e UF (por exemplo, “São Paulo, SP”) ou “online” para buscar sem cidade.')
        return
      }
      const refinement=/^(?:(?:prefiro|quero|somente|apenas)\s+)?(?:online|presencial|a domicílio)[.!]?$/i.test(message)
      const full=awaitingCity?(skipCity?context:`moro em ${message.replace(/^moro em\s+/i,'').replace(/[.!]$/,'')} e ${context}`):refinement&&context?`${message.replace(/[.!]$/,'')}. ${context}`:message
      const query=interpretCareSearch(full)
      setSubmitted(full);setMatches([]);setAlternatives(false);setSummary('');setInput('')
      if(!query.topics.length&&!query.keywords.length){setNotice('Conte um pouco sobre o atendimento que você procura.');return}
      if(!query.city&&!awaitingCity){
        setContext(full);setAwaitingCity(true)
        setNotice('Em qual cidade você gostaria de ser atendida? Escreva cidade e UF, por exemplo, “São Paulo, SP”. Se preferir, responda “online”.')
        return
      }
      setAwaitingCity(false);setContext(full)
      const {city,uf}=query
      const onlineOnly=!city
      const effective={...query,modes:onlineOnly?['online']:refinement?interpretCareSearch(message).modes:query.modes}
      setSummary(summarizeCareSearch(effective))
      setBusy(true);setNotice('')
      try{
        const candidates=await searchPremiumCareCity(city,uf)
        let results=rankCareCandidates(candidates,effective)
        let usedOnline=onlineOnly
        if(city&&!results.length&&(!effective.modes.length||effective.modes.includes('online'))){
          results=rankCareCandidates(await searchPremiumCareCity('',''),{...effective,modes:['online']})
          usedOnline=results.length>0
        }
        const localAlternatives=results.length?[]:rankLocalCareAlternatives(candidates,effective)
        setAlternatives(localAlternatives.length>0)
        setMatches(results.length?results:localAlternatives)
        if(onlineOnly)setNotice(`Busca sem localização confirmada: mostramos apenas opções online relacionadas.${results.length?'':' Nenhum serviço online compatível foi encontrado.'} Para refinar, informe cidade e UF ou use a busca tradicional abaixo.`)
        else if(usedOnline)setNotice('Não encontramos opções compatíveis nessa cidade. Estas sugestões oferecem atendimento online.')
        else if(localAlternatives.length)setNotice('Não encontramos atendimento compatível na modalidade solicitada. Veja, abaixo, opções na mesma cidade em outras modalidades.')
        else if(!results.length)setNotice('Nenhum serviço Premium compatível foi encontrado nessa cidade. Você pode tentar outra cidade ou retirar a preferência de modalidade.')
      }catch{setNotice('Não foi possível consultar o diretório agora. Tente novamente.')}
      finally{setBusy(false)}
    }}>
      <div className="care-prompt">
        <textarea aria-label="Sua cidade e como podemos ajudar" rows={2} maxLength={500} value={input} onChange={event=>setInput(event.target.value)} placeholder={awaitingCity?'Ex: São Paulo, SP ou online':'Ex: Moro em São Paulo e meu bebê de 4 meses está com dificuldade na amamentação e refluxo...'}/>
        <button className="btn btn-primary" aria-label="Enviar mensagem" disabled={busy||listening||!input.trim()}><Send size={18}/></button>
      </div>
      <a className="care-search-help" href="#buscar-profissionais">Se preferir, você pode buscar diretamente pelo profissional e cidade no campo de busca logo abaixo.</a>
      <div className="care-search-actions">
      {Recognition&&<>{!voiceConsent&&<button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>setVoiceConsent(true)}><Mic size={17}/> Falar</button>}
        {listening&&<span role="status">Ouvindo…</span>}
        {voiceConsent&&!listening&&<p>O reconhecimento de voz pode enviar áudio ao provedor do seu navegador. Evite nomes e detalhes íntimos. <button className="btn btn-secondary" type="button" disabled={busy} onClick={startVoice}>Concordo, ativar microfone</button></p>}
        {listening&&<button className="btn btn-secondary" type="button" onClick={()=>speech.current?.abort()}>Cancelar gravação</button>}</>}
      </div>
    </form>
    </div>
    <p className="muted">Revise o texto antes de buscar. A busca ajuda a encontrar atendimento, mas não substitui avaliação profissional nem atendimento de emergência.</p>
  </section>
}
