import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { interpretCareSearch, rankCareCandidates, summarizeCareSearch } from '../lib/careSearch'
import { searchPremiumCareCity } from '../lib/operations'

type Speech = {lang:string; start():void; abort():void; onend:()=>void; onerror:()=>void; onresult:(event:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void}
type SpeechWindow = Window & {SpeechRecognition?:new()=>Speech;webkitSpeechRecognition?:new()=>Speech}
const modeNames:Record<string,string>={presencial:'Consultório',online:'Online',domiciliar:'A domicílio'}

export function CareSearch(){
  const [input,setInput]=useState('')
  const [voiceConsent,setVoiceConsent]=useState(false)
  const [listening,setListening]=useState(false)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [summary,setSummary]=useState('')
  const [matches,setMatches]=useState<ReturnType<typeof rankCareCandidates>>([])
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
  return <section className="card" aria-labelledby="care-search-title">
    <h2 id="care-search-title">Em que podemos ajudar?</h2>
    <p>Busca inicial para amamentação e pós-parto. Conte o que precisa e termine com sua cidade e UF.</p>
    <form onSubmit={async event=>{
      event.preventDefault()
      if(busy||listening)return
      setMatches([])
      setSummary('')
      const query=interpretCareSearch(input)
      if(!query.topics.length){setNotice('Nesta primeira versão, descreva uma necessidade de amamentação ou pós-parto.');return}
      if(!query.city||!query.uf){setNotice('Inclua a cidade e a UF no final, por exemplo: “em São Paulo, SP”.');return}
      setSummary(summarizeCareSearch(query))
      setBusy(true);setNotice('')
      try{
        const results=rankCareCandidates(await searchPremiumCareCity(query.city,query.uf),query)
        setMatches(results)
        if(!results.length)setNotice('Nenhum serviço Premium compatível foi encontrado nessa cidade. Você pode tentar outra cidade ou retirar a preferência de modalidade.')
      }catch{setNotice('Não foi possível consultar o diretório agora. Tente novamente.')}
      finally{setBusy(false)}
    }}>
      <label className="field"><span>Necessidade, modalidade e cidade</span><textarea rows={2} maxLength={500} value={input} onChange={event=>setInput(event.target.value)} placeholder="Ex.: Preciso de ajuda com amamentação online em São Paulo, SP"/></label>
      <button className="btn btn-primary" disabled={busy||listening||!input.trim()}>{busy?'Buscando…':'Buscar profissionais'}</button>
      {Recognition&&<>{!voiceConsent&&<button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>setVoiceConsent(true)}>Falar</button>}
        {listening&&<span role="status">Ouvindo…</span>}
        {voiceConsent&&!listening&&<p>O reconhecimento de voz pode enviar áudio ao provedor do seu navegador. Evite nomes e detalhes íntimos. <button className="btn btn-secondary" type="button" disabled={busy} onClick={startVoice}>Concordo, ativar microfone</button></p>}
        {listening&&<button className="btn btn-secondary" type="button" onClick={()=>speech.current?.abort()}>Cancelar gravação</button>}</>}
    </form>
    <p className="muted">Revise o texto antes de buscar. A busca não faz diagnóstico nem atende emergências.</p>
    <div role="status">
      {summary&&<><h3>Resumo da sua busca</h3><p>{summary}</p></>}
      {notice}
    </div>
    {matches.length>0&&<h3>Profissionais Premium sugeridas</h3>}
    {matches.map(({candidate,service,evidence})=><article key={candidate.id} className="card">
      <h3>{candidate.full_name}</h3>
      <p>Serviço compatível: {service.name||service.description||'Atendimento cadastrado'}</p>
      <p><strong>Por que sugerimos este perfil?</strong></p>
      <ul>{evidence.map(item=><li key={item.topic}>{item.topic} · {item.source} do serviço: “{item.excerpt}”</li>)}</ul>
      {(service.modes||[]).length>0&&<p>{service.modes!.map(mode=>modeNames[mode]||mode).join(' · ')}</p>}
      {candidate.specialties?.length>0&&<p>Especialidades informadas: {candidate.specialties.join(' · ')}</p>}
      <Link to={candidate.public_slug?`/${candidate.public_slug}`:`/perfil/${candidate.id}`}>Ver perfil</Link>
    </article>)}
  </section>
}
