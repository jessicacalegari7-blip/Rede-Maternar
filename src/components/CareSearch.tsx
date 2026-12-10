import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Mic, Search, Sparkles } from 'lucide-react'
import './CareSearch.css'
import { interpretCareSearch, rankCareCandidates, summarizeCareSearch } from '../lib/careSearch'
import { searchPremiumCareCity } from '../lib/operations'

type Speech = {lang:string; start():void; abort():void; onend:()=>void; onerror:()=>void; onresult:(event:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void}
type SpeechWindow = Window & {SpeechRecognition?:new()=>Speech;webkitSpeechRecognition?:new()=>Speech}
const modeNames:Record<string,string>={presencial:'Consultório',online:'Online',domiciliar:'A domicílio'}

export function CareSearch(){
  const [input,setInput]=useState('')
  const [location,setLocation]=useState('')
  const [locating,setLocating]=useState(false)
  const [voiceConsent,setVoiceConsent]=useState(false)
  const [listening,setListening]=useState(false)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [summary,setSummary]=useState('')
  const [matches,setMatches]=useState<ReturnType<typeof rankCareCandidates>>([])
  const speech=useRef<Speech|null>(null)
  useEffect(()=>()=>speech.current?.abort(),[])
  const Recognition=(window as SpeechWindow).SpeechRecognition||(window as SpeechWindow).webkitSpeechRecognition
  function locate(){
    if(!navigator.geolocation){setNotice('Localização indisponível. Informe cidade e UF ou busque online.');return}
    setLocating(true)
    navigator.geolocation.getCurrentPosition(async ({coords})=>{
      try{
        const params=new URLSearchParams({latitude:coords.latitude.toFixed(2),longitude:coords.longitude.toFixed(2),localityLanguage:'pt'})
        const response=await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?${params}`,{signal:AbortSignal.timeout(7000)})
        if(!response.ok)throw new Error()
        const place=await response.json()
        const uf=/^BR-([A-Z]{2})$/.exec(place.principalSubdivisionCode)?.[1]
        if(!place.city||!uf)throw new Error()
        setLocation(`${place.city}, ${uf}`)
        setNotice('Cidade aproximada preenchida. Confira antes de buscar.')
      }catch{setNotice('Não foi possível identificar a cidade. Informe-a manualmente ou busque online.')}
      finally{setLocating(false)}
    },()=>{setLocating(false);setNotice('Localização não disponível. Você pode informar a cidade ou buscar online.')},{timeout:8000})
  }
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
    <span className="care-search-eyebrow"><Sparkles size={16}/> Busca MaterPlace</span>
    <h2 id="care-search-title">Como podemos ajudar você e sua família hoje?</h2>
    <p>Descreva o que procura por texto ou voz. Use sua localização ou informe cidade e UF para refinar. Sem localização, a busca considera apenas atendimentos online.</p>
    <form onSubmit={async event=>{
      event.preventDefault()
      if(busy||locating||listening)return
      setMatches([])
      setSummary('')
      const query=interpretCareSearch(input)
      if(!query.topics.length&&!query.keywords.length){setNotice('Descreva a necessidade, o serviço ou procedimento que você procura.');return}
      const typed=location.trim().match(/^(.+),\s*([A-Za-z]{2})$/)
      if(location.trim()&&!typed){setNotice('Use cidade e UF, por exemplo: São Paulo, SP, ou deixe o campo vazio.');return}
      const city=typed?.[1].trim()||(query.uf?query.city:'')
      const uf=typed?.[2].toUpperCase()||query.uf
      const onlineOnly=!city
      const effective={...query,city,uf,modes:onlineOnly?['online']:query.modes}
      setSummary(summarizeCareSearch(effective))
      setBusy(true);setNotice('')
      try{
        const results=rankCareCandidates(await searchPremiumCareCity(city,uf),effective)
        setMatches(results)
        if(onlineOnly)setNotice(`Busca sem localização confirmada: mostramos apenas opções online relacionadas.${results.length?'':' Nenhum serviço online compatível foi encontrado.'} Para refinar, informe cidade e UF ou use a busca tradicional abaixo.`)
        else if(!results.length)setNotice('Nenhum serviço Premium compatível foi encontrado nessa cidade. Você pode tentar outra cidade ou retirar a preferência de modalidade.')
      }catch{setNotice('Não foi possível consultar o diretório agora. Tente novamente.')}
      finally{setBusy(false)}
    }}>
      <label className="field"><span>Cidade e UF (opcional)</span><input value={location} onChange={event=>setLocation(event.target.value)} placeholder="São Paulo, SP"/></label>
      <button className="btn btn-secondary" type="button" disabled={locating||busy} onClick={locate}>{locating?'Identificando cidade…':'Usar minha localização aproximada'}</button>
      <p className="muted">Ao usar a localização, coordenadas arredondadas são enviadas ao BigDataCloud para identificar a cidade. Sem isso, você também pode buscar online.</p>
      <label className="field"><span>Necessidade, modalidade e cidade</span><textarea rows={2} maxLength={500} value={input} onChange={event=>setInput(event.target.value)} placeholder="Digite ou fale o que procura, por exemplo: fisioterapia pélvica"/></label>
      <div className="care-search-actions">
      <button className="btn btn-primary" disabled={busy||locating||listening||!input.trim()}><Search size={17}/>{busy?'Buscando…':'Buscar profissionais'}</button>
      {Recognition&&<>{!voiceConsent&&<button className="btn btn-secondary" type="button" disabled={busy} onClick={()=>setVoiceConsent(true)}><Mic size={17}/> Falar</button>}
        {listening&&<span role="status">Ouvindo…</span>}
        {voiceConsent&&!listening&&<p>O reconhecimento de voz pode enviar áudio ao provedor do seu navegador. Evite nomes e detalhes íntimos. <button className="btn btn-secondary" type="button" disabled={busy} onClick={startVoice}>Concordo, ativar microfone</button></p>}
        {listening&&<button className="btn btn-secondary" type="button" onClick={()=>speech.current?.abort()}>Cancelar gravação</button>}</>}
      </div>
      <div className="care-search-examples" aria-label="Exemplos de busca"><span>Experimente:</span>{['Apoio à amamentação online em São Paulo, SP','Acompanhamento pós-parto em Recife, PE','Introdução alimentar em Curitiba, PR'].map(example=><button className="btn btn-secondary btn-small" type="button" disabled={busy||listening} key={example} onClick={()=>setInput(example)}>{example}</button>)}</div>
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
