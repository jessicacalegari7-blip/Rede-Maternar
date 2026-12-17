import test from 'node:test'
import assert from 'node:assert/strict'
import {fallbackArticles} from '../api/_lib/public-content-fallback.mjs'
import {careEditorialClarification,resolveCareEditorialFollowup} from '../src/lib/careSearch.ts'

test('Maia encontra um assunto presente apenas no corpo da matéria',()=>{
  const article={title:'Cuidados no puerpério',category:'Artigo',excerpt:'',content:'A diástase abdominal pode ser avaliada durante a recuperação após a gestação.',status:'published',isDemo:false}
  assert.ok(relatedCareArticles([article],'diástase abdominal')[0].score>0)
  assert.equal(relatedCareArticles([{...article,status:'draft'}],'diástase abdominal').length,0)
})

test('Maia normaliza linguagem informal e preserva a intenção após correção',()=>{
  for(const phrase of ['Meu bebe n pega o peito','Meu bebe ta com difisuldade pra mama','Meu peito está rachado']){
    assert.ok(interpretCareSearch(phrase).topics.some(topic=>topic.label==='Amamentação'),phrase)
  }
  assert.ok(interpretCareSearch('Minha barriga ficou aberta depois da gravidez').keywords.includes('diastase'))
  const correction=interpretCareSearch('Não é dificuldade para falar, é para comer.')
  assert.ok(correction.keywords.includes('alimentacao'))
  assert.ok(!correction.keywords.includes('falar'))
})

test('Maia indica a matéria da gripe que usa “a partir de quantos meses”',()=>{
  const question=resolveCareEditorialFollowup('quando meu bebê deve tomar?','e a vacina da gripe?')
  const [result]=relatedCareArticles(fallbackArticles(),question)
  assert.ok(result.score>0)
  assert.match(result.article.slug,/^vacina-da-gripe-infantil-a-partir-de-quantos-meses/)
})

test('Maia mantém a BCG em perguntas de seguimento e não troca por outro tema',()=>{
  const question='quando meu bebê deve tomar?'
  const followup=resolveCareEditorialFollowup(question,'e a BCG?')
  assert.match(followup,/vacina bcg/i)
  assert.equal(resolveCareEditorialFollowup('e a vacina da gripe?','e a BCG?'),'e a vacina da gripe?')
  assert.equal(resolveCareEditorialFollowup(question,'BCG ou febre amarela?'),question)
  const article={category:'Vacinas',status:'published',isDemo:false,excerpt:''}
  const results=relatedCareArticles([
    {...article,title:'Vacina BCG: entenda a cicatriz'},
    {...article,title:'Vacina da gripe: quando tomar'},
    {...article,title:'Vacina BCG: quando tomar'},
  ],followup).filter(x=>x.score>0)
  assert.deepEqual(results.map(x=>x.article.title),['Vacina BCG: quando tomar'])
})
import {interpretCareSearch,rankCareCandidates,rankLocalCareAlternatives,summarizeCareSearch,relatedCareArticles,editorialCareExcerpt,resolveCareTurn} from '../src/lib/careSearch.ts'

for(const [initial,reply,city,mode,topic,ask] of [
  ['Meu bebê não mama direitor','Estou e São Paulo','São Paulo',undefined,'Amamentação',false],
  ['Amamentação','São Paulo','São Paulo',undefined,'Amamentação',false],
  ['Amamentação','Recife, PE','Recife',undefined,'Amamentação',false],
  ['Amamentação','Online.','', 'online','Amamentação',false],
  ['Amamentação','Quero apoio em casa','', 'domiciliar','Amamentação',true],
  ['Amamentação','Preciso de nutricionista infantil em São Paulo','São Paulo',undefined,'Nutrição infantil',false],
  ['Nutricionista infantil online em São Paulo','Presencial','São Paulo','presencial','Nutrição infantil',false],
  ['Amamentação em Recife, PE','Em Olinda','Olinda',undefined,'Amamentação',false],
])test(`conversa: ${initial} → ${reply}`,()=>{
  const first=resolveCareTurn(initial,null,false)
  const next=resolveCareTurn(reply,first.query,first.askCity)
  assert.equal(next.query.city,city)
  assert.equal(next.query.modes[0],mode)
  assert.equal(next.query.topics[0]?.label,topic)
  assert.equal(next.askCity,ask)
})

test('dificuldade na mamada prioriza consultoria cadastrada e não recomenda doula sem evidência',()=>{
  const query=interpretCareSearch('Meu bebê não mama direito, estou em São Paulo')
  assert.equal(query.city,'São Paulo')
  const base={full_name:'Teste',public_slug:null,bio:null,services:[]}
  const consultant={...base,id:'consultora',specialties:['Consultora de Amamentação']}
  const doulaWithService={...base,id:'doula-com-serviço',specialties:['Doula'],services:[{name:'Consultoria em amamentação',description:null,modes:['presencial']}]}
  const doula={...base,id:'doula',specialties:['Doula']}
  assert.deepEqual(rankCareCandidates([doulaWithService,doula,consultant],query).map(({candidate})=>candidate.id),['consultora','doula-com-serviço'])
  assert.deepEqual(rankCareCandidates([consultant],{...query,modes:['online']}),[])
})

test('prioriza amamentação para dificuldade na mamada e desmame quando solicitado',()=>{
  const profile={id:'1',full_name:'Consultora',public_slug:null,bio:null,specialties:['Consultora de Amamentação'],services:['Consultoria de Desmame','Consultoria de Amamentação'].map(name=>({name,description:null,modes:['presencial']}))}
  const first=resolveCareTurn('meu bebê não mama direito',null,false)
  const next=resolveCareTurn('estou em São Paulo',first.query,first.askCity)
  const followup=resolveCareTurn('agora quero ajuda com o desmame',next.query,next.askCity)
  assert.equal(followup.query.city,'São Paulo')
  assert.equal(summarizeCareSearch(followup.query),'Você procura apoio no desmame em São Paulo.')
  const generic={...profile,id:'2',services:[profile.services[1]]}
  const explicit={...profile,id:'3',specialties:['Doula'],services:[profile.services[0]]}
  assert.equal(rankCareCandidates([generic,explicit],followup.query)[0]?.candidate.id,'3')
  assert.equal(followup.askCity,false)
  assert.equal(followup.refined,false)
  assert.equal(resolveCareTurn('quero ajuda com desmame em Recife, PE',next.query,false).query.city,'Recife')
  assert.equal(resolveCareTurn('sem cidade',next.query,false).query.city,'')
  for(const services of [profile.services,[...profile.services].reverse()]){
    assert.equal(rankCareCandidates([{...profile,services}],next.query)[0]?.service.name,'Consultoria de Amamentação')
    assert.equal(rankCareCandidates([{...profile,services}],followup.query)[0]?.service.name,'Consultoria de Desmame')
  }
})

test('mamada online não usa desmame e só oferece consultório local como alternativa',()=>{
  const first=resolveCareTurn('Meu bebê não mama direito em São Paulo',null,false)
  const {query}=resolveCareTurn('prefiro atendimento online',first.query,false)
  const candidate={id:'1',full_name:'Consultora',public_slug:null,bio:null,specialties:['Consultora de Amamentação'],services:[
    {name:'Consultoria de Desmame',description:null,modes:['online']},
    {name:'Consultoria de Amamentação',description:null,modes:['presencial']},
  ]}
  assert.deepEqual(rankCareCandidates([candidate],query),[])
  assert.equal(rankLocalCareAlternatives([candidate],query)[0]?.service.name,'Consultoria de Amamentação')
  const weaning=resolveCareTurn('agora quero ajuda com o desmame',query,false).query
  assert.equal(weaning.city,'São Paulo')
  assert.deepEqual(weaning.modes,['online'])
  const inPerson={...candidate,id:'2',services:[{...candidate.services[0],modes:['presencial']}]}
  assert.deepEqual(rankCareCandidates([inPerson,candidate],weaning).map(match=>[match.candidate.id,match.service.name]),[['1','Consultoria de Desmame']])
  assert.deepEqual(resolveCareTurn('agora quero ajuda com o desmame presencial',query,false).query.modes,['presencial'])
  assert.deepEqual(rankLocalCareAlternatives([candidate],{...query,city:''}),[])
})

test('busca de nutricionista infantil em São Paulo usa especialidade e serviço, sem exigir UF',()=>{
  const query=interpretCareSearch('preciso de nutricionista infantil em São Paulo')
  assert.equal(query.city,'São Paulo')
  assert.equal(query.uf,'')
  const profile={id:'1',full_name:'Teste',public_slug:null,bio:null,specialties:['Nutricionista Infantil'],services:[{name:'Consulta nutricional',description:null,modes:['presencial']}]}
  assert.equal(rankCareCandidates([profile],query)[0]?.evidence[0].source,'especialidade cadastrada')
  assert.deepEqual(rankCareCandidates([{...profile,specialties:['Doula']}],query),[])
})

test('Maia separa calendário de vacinas específicas e pede contexto quando necessário',()=>{
  const catalog=fallbackArticles()
  assert.match(relatedCareArticles(catalog,'Quais vacinas meu bebê precisa?')[0].article.title,/calendário vacinal/i)
  assert.match(relatedCareArticles(catalog,'Vacina BCG')[0].article.title,/BCG/i)
  assert.match(careEditorialClarification('Sono infantil'),/idade/)
  assert.match(careEditorialClarification('essa matéria não tem nada a ver'),/Obrigada/)
  assert.equal(relatedCareArticles([{title:'Alimentação infantil',excerpt:'A criança acorda',category:'Alimentação',status:'published',isDemo:false}],'Meu bebê acorda à noite')[0].score,0)
})

test('Maia cruza novas dúvidas com matérias do portal em cidades diferentes',()=>{
  let previous=null
  for(const [question,city,topic] of [
    ['Quais vacinas meu bebê precisa em Campinas, SP?','Campinas',/vacin|sarampo|imuniz/i],
    ['Sangramento depois do parto em Recife, PE','Recife',/parto|lóquios|puerp/i],
    ['Introdução alimentar em Curitiba, PR','Curitiba',/aliment|comida|refei/i],
    ['Meu bebê acorda várias vezes em São Paulo, SP','São Paulo',/sono|dorm|acord/i],
  ]){
    const turn=resolveCareTurn(question,previous,false)
    const [result]=relatedCareArticles(fallbackArticles(),question)
    assert.equal(turn.refined,false)
    assert.equal(turn.query.city,city)
    assert.ok(result.score>0)
    assert.match(result.article.title,topic)
    assert.ok(result.article.excerpt.trim())
    previous=turn.query
  }
  assert.equal(resolveCareTurn('em Campinas',previous,false).refined,true)
})

test('Maia encontra a matéria sobre primeiros sintomas e reconhece o obstetra citado',()=>{
  const question='Quais são os primeiros sintomas da gravidez?'
  const results=relatedCareArticles(fallbackArticles(),question)
  assert.match(results[0].article.slug,/^primeiros-sintomas-de-gravidez/)
  const result=results.find(({article})=>article.slug==='primeiros-sintomas-de-gravidez-o-que-muda-no-corpo')
  assert.ok(result)
  assert.match(editorialCareExcerpt({...result.article,isDemo:false},question),/Victor Campello/)
  const {query}=resolveCareTurn(question,null,false)
  const local=resolveCareTurn('Em São Paulo',query,true).query
  const candidate={id:'1',full_name:'Teste',public_slug:null,bio:null,specialties:['Ginecologista e Obstetra'],services:[]}
  assert.equal(rankCareCandidates([candidate],local)[0]?.candidate.id,'1')
  assert.deepEqual(rankCareCandidates([candidate],{...local,modes:['online']}),[])
  assert.deepEqual(rankCareCandidates([{...candidate,specialties:['Consultora de Amamentação']}],local),[])
})

test('resposta editorial preserva atribuição e exige fonte publicada e relevante',()=>{
  const content='A fonoaudióloga infantil Ana Silva explica como funciona a avaliação de linguagem infantil.'
  const article={content,status:'published',isDemo:false}
  assert.equal(editorialCareExcerpt(article,'Meu filho fala pouco'),content)
  assert.equal(editorialCareExcerpt(article,'Amamentação'),null)
  assert.equal(editorialCareExcerpt({...article,status:'draft'},'Linguagem infantil'),null)
  assert.equal(editorialCareExcerpt({...article,content:'Entenda a avaliação de linguagem infantil.'},'Linguagem infantil'),null)
})

test('amamentação online sem correspondência preserva alternativa presencial apenas com cidade',()=>{
  const query=interpretCareSearch('Apoio à amamentação online em São Paulo, SP')
  const candidate={id:'1',full_name:'Teste',public_slug:null,bio:null,specialties:[],services:[
    {name:'Consultoria em amamentação',description:null,modes:['presencial']},
    {name:'Consulta nutricional',description:null,modes:['online']},
  ]}
  assert.deepEqual(rankCareCandidates([candidate],query),[])
  assert.equal(rankLocalCareAlternatives([candidate],query)[0].service.name,'Consultoria em amamentação')
  assert.deepEqual(rankLocalCareAlternatives([candidate],{...query,city:''}),[])
})

test('extrai cidade antes do relato no campo único',()=>{
  const query=interpretCareSearch('Moro em São Paulo e meu bebê de 4 meses está com dificuldade na amamentação e refluxo')
  assert.equal(query.city,'São Paulo')
  assert.equal(query.topics[0].label,'Amamentação')
})

test('fala pouco encontra linguagem infantil, mas sem cidade exige serviço online',()=>{
  const query={...interpretCareSearch('Meu filho tem 3 anos e fala pouco'),modes:['online']}
  assert.equal(query.city,'')
  const service={name:'Avaliação de linguagem infantil',description:null,modes:['presencial']}
  const candidate={id:'3',full_name:'Teste',public_slug:null,specialties:[],bio:null,services:[service]}
  assert.deepEqual(rankCareCandidates([candidate],query),[])
  service.modes.push('online')
  assert.equal(rankCareCandidates([candidate],query)[0].evidence[0].topic,'Linguagem infantil')
})

test('prioriza matérias relacionadas e exclui rascunhos e demonstrações',()=>{
  const article={title:'Apoio à amamentação',category:'Cuidados',excerpt:'',status:'published',isDemo:false}
  const result=relatedCareArticles([{...article,title:'Introdução alimentar'},{...article,status:'draft'},{...article,isDemo:true},article],'Amamentação em Recife, PE')
  assert.deepEqual(result.map(item=>item.article.title),['Apoio à amamentação','Introdução alimentar'])
  assert.equal(result[1].score,0)
})

test('encontra serviço novo sem depender das duas categorias iniciais',()=>{
  const query=interpretCareSearch('Preciso de fisioterapia pélvica em Recife, PE')
  assert.equal(query.topics.length,0)
  const candidate={id:'2',full_name:'Profissional',public_slug:null,specialties:[],bio:null,services:[
    {name:'Fisioterapia pélvica',description:null,modes:['presencial']},
  ]}
  assert.equal(rankCareCandidates([candidate],query)[0].evidence[0].excerpt,'Fisioterapia pélvica')
  assert.deepEqual(rankCareCandidates([candidate],interpretCareSearch('Fisioterapia pélvica online em Recife, PE')),[])
})

test('consulta nutricional genérica só entra com oferta explícita no próprio serviço',()=>{
  const query=interpretCareSearch('Ajuda com amamentação em Recife, PE')
  const service={name:'Consulta nutricional',description:'Nutrição para mães durante a amamentação.',modes:[]}
  const candidate={id:'1',full_name:'Profissional',public_slug:null,specialties:['Consultora de Amamentação'],bio:null,services:[service]}
  assert.deepEqual(rankCareCandidates([candidate],query),[])
  service.description='Não oferecemos apoio à amamentação.'
  assert.deepEqual(rankCareCandidates([candidate],query),[])
  service.description='Também oferecemos orientação em amamentação.'
  assert.equal(rankCareCandidates([candidate],query)[0].evidence[0].excerpt,'Também oferecemos orientação em amamentação')
})

test('resume a busca sem repetir detalhes livres do relato',()=>{
  const query=interpretCareSearch('Sou Maria. Quero apoio no pós-parto online em Recife, PE.')
  assert.equal(summarizeCareSearch(query),'Você procura apoio em pós-parto na região de Recife, PE, com preferência por atendimento online.')
})

test('interpreta necessidade, modalidade e cidade com UF no mesmo campo',()=>{
  const result=interpretCareSearch('Preciso de apoio no pós-parto em casa, em São Paulo, SP.')
  assert.equal(result.city,'São Paulo')
  assert.equal(result.uf,'SP')
  assert.deepEqual(result.modes,['domiciliar'])
  assert.equal(result.topics[0].label,'Pós-parto')
  assert.deepEqual(interpretCareSearch('Quero um pediatra em São Paulo, SP').topics,[])
})

test('a modalidade precisa estar no mesmo serviço compatível',()=>{
  const query=interpretCareSearch('Ajuda para amamentar online em Recife, PE')
  const candidate={id:'1',full_name:'Profissional',public_slug:null,specialties:['Consultora de Amamentação'],bio:null,services:[
    {name:'Consultoria de amamentação',description:null,modes:['presencial']},
    {name:'Outro atendimento',description:null,modes:['online']},
  ]}
  assert.deepEqual(rankCareCandidates([candidate],query),[])
  candidate.services[0].modes.push('online')
  assert.equal(rankCareCandidates([candidate],query)[0].service.name,'Consultoria de amamentação')
})
