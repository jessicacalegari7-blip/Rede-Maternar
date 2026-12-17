import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Crown, LoaderCircle, Mic, Send } from 'lucide-react'
import './CareSearch.css'
import { resolveCareTurn, interpretCareSearch, rankCareCandidates, rankLocalCareAlternatives, summarizeCareSearch, relatedCareArticles, editorialCareExcerpt, careEditorialClarification, resolveCareEditorialFollowup } from '../lib/careSearch'
import { cachedPortalArticles, verifyCareArticle, listCareEditorialCatalog } from '../lib/news'
import { careBodyMatch } from '../lib/careSearch'
import { listCareProfileContacts, searchPremiumCareCity } from '../lib/operations'

type Speech = {lang:string; start():void; abort():void; onend:()=>void; onerror:()=>void; onresult:(event:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void}
type SpeechWindow = Window & {SpeechRecognition?:new()=>Speech;webkitSpeechRecognition?:new()=>Speech}
const modeNames:Record<string,string>={presencial:'Consultório',online:'Online',domiciliar:'A domicílio'}
const memoryKey='materplace.maia.history.v1'
const memoryDuration=24*60*60*1000
type SavedArticle={title:string;slug:string;summary:string;expert:string|null}
type SavedTurn={message:string;reply:string;article?:SavedArticle}
type SavedConversation={expires:number;history:SavedTurn[];submitted:string;city:string;uf:string;modes:string[];awaitingCity:boolean}
function readMaiaMemory():SavedConversation|null{
  try{
    const value=JSON.parse(localStorage.getItem(memoryKey)||'null') as SavedConversation|null
    if(value&&value.expires>Date.now()&&Array.isArray(value.history)&&typeof value.submitted==='string'&&Array.isArray(value.modes))return value
    localStorage.removeItem(memoryKey)
  }catch{}
  return null
}

export function CareSearch({home=false}:{home?:boolean}){
  const Heading=home?'h1':'h2'
  const [saved]=useState(readMaiaMemory)
  const [persist,setPersist]=useState(!!saved)
  const [context,setContext]=useState<ReturnType<typeof interpretCareSearch>|null>(()=>saved?.submitted?{...interpretCareSearch(saved.submitted),city:saved.city,uf:saved.uf,modes:saved.modes}:null)
  const [awaitingCity,setAwaitingCity]=useState(saved?.awaitingCity??false)
  const [input,setInput]=useState('')
  const [submitted,setSubmitted]=useState(saved?.submitted??'')
  const [lastMessage,setLastMessage]=useState('')
  const [history,setHistory]=useState<SavedTurn[]>(()=>saved?.history.map(({message,reply})=>({message,reply}))??[])
  const [sleepClarification,setSleepClarification]=useState(false)
  const [articles,setArticles]=useState(cachedPortalArticles)
  const editorialStarted=useRef(false)
  const [editorial,setEditorial]=useState<{title:string;slug:string;summary:string;expert:string|null}|null>(null)
  const [readingBusy,setReadingBusy]=useState(false)
  const [readingError,setReadingError]=useState(false)
  useEffect(()=>{
    let active=true
    setEditorial(null)
    setReadingError(false)
    const sources=submitted?relatedCareArticles(articles,submitted).filter(item=>item.score>0):[]
    setReadingBusy(sources.length>0)
    void (async()=>{
      let selected:null|{title:string;slug:string;summary:string;expert:string|null}=null
      let failed=false
      for(const {article,score} of sources){
        if(score<sources[0].score*.65)break
        let expert:string|null=null
        try{
          const full=await verifyCareArticle(article.slug)
          if(!active)return
          if(!full)continue
          expert=editorialCareExcerpt(full,submitted)
          const body=careBodyMatch(full.content,submitted)
          const item={title:full.title,slug:full.slug,summary:body?.text||full.excerpt.trim()||`A matéria aborda: ${full.title}.`,expert}
          if(!selected||expert)selected=item
          if(expert)break
        }catch{failed=true;continue}
      }
      if(active){setEditorial(selected);setReadingError(failed&&!selected);setReadingBusy(false)}
    })()
    return()=>{active=false}
  },[articles,submitted])
  const [voiceConsent,setVoiceConsent]=useState(false)
  const [listening,setListening]=useState(false)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState(saved?.awaitingCity?'Para buscar profissionais, me diga sua cidade ou escolha atendimento online.':'')
  const [summary,setSummary]=useState('')
  const [matches,setMatches]=useState<ReturnType<typeof rankCareCandidates>>([])
  const [alternatives,setAlternatives]=useState(false)
  useEffect(()=>{
    if(!persist||!lastMessage)return
    const turns=[...history,...(lastMessage?[{message:lastMessage,reply:[summary,notice].filter(Boolean).join(' ')}]:[])]
    if(!turns.length)return
    try{
      localStorage.setItem(memoryKey,JSON.stringify({expires:Date.now()+memoryDuration,history:turns.slice(-20).map(({message,reply})=>({message,reply})),submitted,city:context?.city??'',uf:context?.uf??'',modes:context?.modes??[],awaitingCity}))
    }catch{}
  },[persist,history,lastMessage,summary,notice,submitted,context,awaitingCity])
  useEffect(()=>{
    if(!submitted||editorialStarted.current)return
    editorialStarted.current=true
    void listCareEditorialCatalog().then(setArticles).catch(()=>{editorialStarted.current=false})
  },[submitted])
  const weaningSearch=context?.keywords.some(word=>word.startsWith('desmam'))
  const groups=weaningSearch?[
    {label:alternatives?'Consultoria de desmame em outras modalidades':'Consultoria de desmame',entries:matches.filter(match=>match.explicitWeaning),featured:true},
    {label:'Opções relacionadas à amamentação',entries:matches.filter(match=>!match.explicitWeaning),featured:false},
  ]:[{label:alternatives?(context?.modes.length===1&&context.modes[0]==='online'&&context.topics.some(topic=>topic.label==='Amamentação')&&!weaningSearch?`Opções presenciais em ${context.city}`:'Alternativas locais em outras modalidades'):'Profissionais Premium sugeridas',entries:matches,featured:false}]
  const [contacts,setContacts]=useState<Record<string,{photo:string|null|undefined;whatsapp:string|null}>>({})
  useEffect(()=>{
    if(!matches.length)return
    let active=true
    void listCareProfileContacts(matches.map(({candidate})=>candidate.id))
      .then(data=>{if(active)setContacts(previous=>({...previous,...data}))}).catch(()=>{})
    return()=>{active=false}
  },[matches])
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
    <div className="care-search-brand">
      <Heading id="care-search-title">Oi, eu sou a <span className="care-title-name">Maia</span>, Assistente Virtual da Materplace. Em que posso te orientar <span className="care-title-today">hoje</span>?</Heading>
    </div>
    <details className="care-search-memory">
      <summary>Privacidade e histórico</summary>
      <label><input type="checkbox" checked={persist} onChange={event=>{
        const enabled=event.target.checked
        if(!enabled)try{localStorage.removeItem(memoryKey)}catch{}
        setPersist(enabled)
      }}/> Salvar neste navegador por até 24 horas após o último uso</label>
      <p>O histórico pode incluir informações de saúde. Só ative em um dispositivo de uso pessoal. Não é sincronizado entre dispositivos.</p>
      <button type="button" className="btn btn-secondary btn-small" disabled={busy||listening} onClick={()=>{setPersist(false);resetConversation()}}>Excluir histórico</button>
    </details>
    <div className={lastMessage?'care-conversation':undefined} aria-label="Conversa com o Assistente MaterPlace">
    {history.map(({message,reply,article},index)=><div className="care-dialogue-turn" key={index}>
      <div className="care-user-message"><strong>Você</strong><p>{message}</p></div>
      <div className="care-assistant-message"><strong>Maia</strong>{reply&&<p>{reply}</p>}{article&&<><p>{article.summary}</p>{article.expert&&<blockquote>{article.expert}</blockquote>}<Link to={`/noticias/${article.slug}`}>Ler matéria: {article.title}</Link></>}</div>
    </div>)}
    {lastMessage&&<div className="care-user-message"><strong>Você</strong><p>{lastMessage}</p></div>}
    <div role="status" className={lastMessage?'care-assistant-message':undefined}>
      {lastMessage&&<strong>Maia</strong>}
      {lastMessage&&<button type="button" className="btn btn-secondary btn-small" onClick={resetConversation}>Nova conversa</button>}
      {busy&&<p className="care-search-loading"><LoaderCircle size={17} aria-hidden="true"/> Buscando profissionais Premium…</p>}
      {summary&&<p>{summary}</p>}
      {notice&&!awaitingCity&&<p>{notice}</p>}
    </div>
    {submitted&&<section className="care-search-reading" aria-label="O que dizem as matérias da MaterPlace" aria-busy={readingBusy}>
      <h3>O que dizem as matérias da MaterPlace</h3>
      {readingBusy?<p>Consultando as matérias relacionadas…</p>:editorial?<><p>{editorial.summary}</p>{editorial.expert&&<blockquote>{editorial.expert}</blockquote>}<Link to={`/noticias/${editorial.slug}`}>Ler matéria: {editorial.title}</Link></>:readingError?<p>Não consegui verificar as matérias agora. Tente novamente em instantes.</p>:<p>Não encontrei uma matéria diretamente relacionada à sua dúvida. Se precisar de orientação individual, procure um profissional de saúde da área.</p>}
    </section>}
    {awaitingCity&&!readingBusy&&notice&&<div className="care-assistant-message" role="status"><p>{notice}</p></div>}
    {weaningSearch&&matches.length>0&&!matches.some(match=>match.explicitWeaning)&&<p>Não encontramos um serviço específico de desmame nesta busca.</p>}
    {groups.filter(group=>group.entries.length>0).map(group=><section key={group.label} className="care-result-group" aria-label={group.label}>
    <h3>{group.label}</h3>
    {group.entries.map(({candidate,service,evidence})=><article key={candidate.id} className={group.featured?'card care-result-featured':'card'}>
      <div className="care-profile-header">
        <span className="care-profile-avatar" aria-hidden="true">
          {candidate.full_name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('')}
          {contacts[candidate.id]?.photo&&<img src={contacts[candidate.id].photo||undefined} alt="" width={64} height={64} loading="lazy" onError={()=>setContacts(previous=>({...previous,[candidate.id]:{...previous[candidate.id],photo:null}}))}/>}
        </span>
        <div><span className="premium-profile-badge"><Crown size={15} aria-hidden="true"/> Perfil Premium</span><h3>{candidate.full_name}</h3></div>
      </div>
      {(service.name||service.description)&&<p>{weaningSearch&&!group.featured?'Serviço relacionado':'Serviço compatível'}: {service.name||service.description}</p>}
      <p><strong>Por que sugerimos este perfil?</strong></p>
      <ul>{evidence.map(item=><li key={item.topic}>{item.topic} · {item.source==='especialidade cadastrada'?item.source:item.source+' do serviço'}: “{item.excerpt}”</li>)}</ul>
      {(service.modes||[]).length>0&&<p>{service.modes!.map(mode=>modeNames[mode]||mode).join(' · ')}</p>}
      {candidate.specialties?.length>0&&<p>Especialidades informadas: {candidate.specialties.join(' · ')}</p>}
      <div className="care-search-actions">
        <Link className="btn btn-secondary" to={candidate.public_slug?`/${candidate.public_slug}`:`/perfil/${candidate.id}`}>Conhecer profissional</Link>
        {contacts[candidate.id]?.whatsapp&&<a className="btn btn-primary" href={contacts[candidate.id].whatsapp||undefined} target="_blank" rel="noopener noreferrer">Falar no WhatsApp</a>}
      </div>
    </article>)}
    </section>)}
    {(summary||editorial)&&!busy&&<div className="care-search-followup">
      <a className="care-search-help" href="#buscar-profissionais">Se preferir, busque diretamente por profissional e cidade.</a>
      <p className="muted care-search-note">A busca não substitui avaliação profissional nem atendimento de emergência.</p>
    </div>}
    <form onSubmit={event=>{event.preventDefault();void sendMessage(input)}}>
      <div className="care-prompt">
        <textarea aria-label="Sua cidade e como podemos ajudar" rows={2} maxLength={500} value={input} onChange={event=>setInput(event.target.value)} placeholder={awaitingCity?'Ex: São Paulo, SP ou online':'Ex: Moro em São Paulo e meu bebê de 4 meses está com dificuldade na amamentação e refluxo...'}/>
        {Recognition&&<button className="btn care-microphone" type="button" aria-label={listening?'Cancelar gravação':'Buscar por voz'} aria-pressed={listening} disabled={busy} onClick={()=>listening?speech.current?.abort():setVoiceConsent(open=>!open)}><Mic size={19} aria-hidden="true"/></button>}
        <button type="submit" className="btn btn-primary" aria-label="Enviar mensagem" disabled={busy||listening||!input.trim()}><Send size={18}/></button>
      </div>
      <div className="care-search-actions">
      {!busy&&!listening&&(awaitingCity||summary)&&<div className="care-search-actions" aria-label="Sugestões de resposta">
        {(awaitingCity?['Online']:['Online','Presencial','A domicílio']).map(option=><button key={option} type="button" className="btn btn-secondary btn-small" onClick={()=>void sendMessage(option)}>{awaitingCity?'Buscar online sem cidade':option}</button>)}
      </div>}
      {Recognition&&<>
        {listening&&<span role="status">Ouvindo…</span>}
        {voiceConsent&&!listening&&<p>O reconhecimento de voz pode enviar áudio ao provedor do seu navegador. Evite nomes e detalhes íntimos. <button className="btn btn-secondary" type="button" disabled={busy} onClick={startVoice}>Concordo, ativar microfone</button></p>}</>}
      </div>
    </form>
    </div>
  </section>

  function resetConversation(){
    if(busy||listening)return
    try{localStorage.removeItem(memoryKey)}catch{}
    setContext(null);setHistory([]);setLastMessage('');setSubmitted('');setEditorial(null)
    setInput('');setSummary('');setNotice('');setAwaitingCity(false);setSleepClarification(false)
    setMatches([]);setAlternatives(false);setContacts({})
  }

  async function sendMessage(raw:string){
      if(busy||listening||!raw.trim())return
      const message=raw.trim()
      if(lastMessage)setHistory(previous=>[...previous,{message:lastMessage,reply:[summary,notice].filter(Boolean).join(' '),article:editorial??undefined}])
      setLastMessage(message)
      const clarification=careEditorialClarification(message)
      if(clarification){
        setSleepClarification(/^sono(?: infantil)?[.!?]?$/i.test(message)||context?.keywords.includes('sono')===true)
        setSubmitted('');setEditorial(null);setMatches([]);setAlternatives(false);setSummary('');setInput('')
        setAwaitingCity(false);setNotice(clarification)
        return
      }
      const detail=sleepClarification&&/\b(?:acorda\w*|dorm\w*|soneca\w*|noite)\b/i.test(message)?`Sono infantil: ${message}`:resolveCareEditorialFollowup(message,submitted)
      setSleepClarification(false)
      const {query,askCity,refined}=resolveCareTurn(detail,context,awaitingCity)
      if(!refined)setSubmitted(detail)
      if(!editorialStarted.current){
        editorialStarted.current=true
        void listCareEditorialCatalog().then(setArticles).catch(()=>{editorialStarted.current=false})
      }
      setMatches([]);setAlternatives(false);setSummary('');setInput('')
      if(!query.topics.length&&!query.keywords.length){setNotice('Conte um pouco sobre o atendimento que você procura.');return}
      setContext(query);setAwaitingCity(askCity)
      if(askCity){
        setNotice(query.topics.some(topic=>topic.label==='Gestação')?'Para sugerir profissionais, me diga sua cidade ou escolha atendimento online.':`${query.topics.some(topic=>topic.label==='Amamentação')?'Entendi que você procura ajuda com a mamada. ':''}Em qual cidade você quer atendimento? Se preferir, posso buscar opções online.`)
        return
      }
      const {city,uf}=query
      const onlineOnly=!city
      const effective={...query,modes:onlineOnly?['online']:query.modes}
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
        const onlineRequested=effective.modes.length===1&&effective.modes[0]==='online'
        const localAlternatives=results.length||onlineRequested?[]:rankLocalCareAlternatives(candidates,effective)
        setAlternatives(localAlternatives.length>0)
        setMatches(results.length?results:localAlternatives)
        if(onlineOnly)setNotice(`Busca sem localização confirmada: mostramos apenas opções online relacionadas.${results.length?'':' Nenhum serviço online compatível foi encontrado.'} Para refinar, informe cidade e UF ou use a busca tradicional abaixo.`)
        else if(usedOnline)setNotice('Não encontramos opções compatíveis nessa cidade. Estas sugestões oferecem atendimento online.')
        else if(!results.length&&onlineRequested)setNotice('Não encontramos atendimento online compatível. Se quiser, escolha “Presencial” para buscar nessa modalidade.')
        else if(localAlternatives.length)setNotice('Não encontramos atendimento compatível na modalidade solicitada. Veja, abaixo, opções na mesma cidade em outras modalidades.')
        else if(!results.length)setNotice('Nenhum serviço Premium compatível foi encontrado nessa cidade. Você pode tentar outra cidade ou retirar a preferência de modalidade.')
      }catch{setNotice('Não foi possível consultar o diretório agora. Tente novamente.')}
      finally{setBusy(false)}
  }
}
