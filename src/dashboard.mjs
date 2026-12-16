// Cálculo em centavos, com a mesma ordenação usada no banco.
export function calculateMeetingShares(total, attendees){
 const cents=Math.round(Number(total)*100);
 if(!Number.isSafeInteger(cents)||cents<0||attendees.some(r=>!Number.isInteger(r.guests)||r.guests<0||r.guests>99))throw new Error('Valor ou quantidade inválida.');
 if(new Set(attendees.map(r=>r.member_id)).size!==attendees.length)throw new Error('Integrante repetido.');
 const people=attendees.reduce((n,r)=>n+1+r.guests,0);
 if(!people)return {people:0,shares:[]};
 const unit=Math.floor(cents/people);let remainder=cents%people;
 const shares=[...attendees].sort((a,b)=>a.member_id<b.member_id?-1:a.member_id>b.member_id?1:0).map(r=>{
  const seats=1+r.guests,extra=Math.min(seats,remainder);remainder-=extra;
  return {...r,seats,cents:unit*seats+extra};
 });
 return {people,shares};
}

export function initializeDashboard(supabase, profile){
let active=true;
const role=profile.role;
const writable=k=>role==='admin';
const $=s=>document.querySelector(s), uid=()=>crypto.randomUUID(), today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}, month=()=>today().slice(0,7);
const base={members:[],fees:[],transactions:[],trails:[],meetings:[],points:[],benefits:[],announcements:[],checkins:[],settings:{fee:40,due_day:'',name:'Trilheiros Os Preparados',trailPoints:'',meetingPoints:'',freeAfter:''}};
let data=structuredClone(base);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});const date=v=>v?v.split('-').reverse().join('/'):'—';const name=id=>data.members.find(m=>m.id===id)?.name||'Integrante removido';const sum=(arr,fn)=>arr.reduce((a,b)=>a+Number(fn(b)||0),0);const monthName=m=>{if(!m)return '—';return m.slice(5)+'/'+m.slice(0,4)};let page='dashboard',query='',feeMonth=month(),feeStatus='',feeMember='',selectedMemberId=null;
const allPages=[['PRINCIPAL',[['dashboard','▥','Visão geral'],['members','♙','Integrantes'],['fees','▤','Mensalidades'],['transactions','◈','Financeiro']]],['ATIVIDADES',[['trails','▲','Trilhas'],['meetings','▦','Reuniões'],['checkins','▧','Check-in'],['points','★','Pontuação e ranking'],['benefits','◇','Benefícios']]],['GRUPO',[['announcements','◉','Comunicados'],['birthdays','♧','Aniversariantes'],['reports','▣','Relatórios'],['settings','⚙','Configurações']]]];
const allowed=role==='admin'?null:['dashboard','members','fees','trails','meetings','checkins','points','benefits','announcements'];
const pages=allowed?allPages.map(([g,items])=>[g,items.filter(([id])=>allowed.includes(id))]).filter(x=>x[1].length):allPages;
function titleOf(p){return pages.flatMap(x=>x[1]).find(x=>x[0]===p)?.[2]||p}
function nav(){ $('#nav').innerHTML=pages.map(([group,items])=>'<div class="nav-title">'+group+'</div><div class="nav">'+items.map(([id,ic,t])=>'<button class="'+(page===id?'active':'')+'" onclick="go(\''+id+'\')"><span class="ic">'+ic+'</span>'+t+'</button>').join('')+'</div>').join('');$('#crumb').textContent=titleOf(page)}
function go(p){if(allowed&&!allowed.includes(p))return;page=p;selectedMemberId=null;query='';$('#side').classList.remove('open');render();window.scrollTo(0,0)}
function toast(s){const el=$('#toast');if(!active||!el)return;el.textContent=s;el.hidden=false;clearTimeout(window.tt);window.tt=setTimeout(()=>el.hidden=true,2600)}
function head(t,sub,actions=''){return '<div class="heading"><div><h1>'+t+'</h1><p class="sub">'+sub+'</p></div><div class="actions">'+actions+'</div></div>'}
function button(t,action,cls=''){return '<button class="btn '+cls+'" onclick="'+action+'">'+t+'</button>'}
function empty(t,sub,action=''){return '<div class="empty"><span class="empty-icon">◇</span><b>'+t+'</b><p>'+sub+'</p>'+action+'</div>'}
function tag(t,cls='neutral'){return '<span class="tag '+cls+'">'+esc(t)+'</span>'}
function metric(t,v,ic,desc,cl=''){return '<div class="metric"><span class="metric-icon">'+ic+'</span><div class="metric-label">'+t+'</div><strong class="'+cl+'">'+v+'</strong><small>'+desc+'</small></div>'}
function table(headers,rows){return '<div class="table-wrap"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function editBtns(k,id){if(!writable(k))return '';return '<div class="actions">'+button('Editar',"openForm('"+k+"','"+id+"')",'secondary sm')+button('Excluir',"removeItem('"+k+"','"+id+"')",'danger sm')+'</div>'}
function records(k){if(k==='fees')return filteredFees();return data[k].filter(x=>!query||JSON.stringify(x).toLowerCase().includes(query.toLowerCase())||name(x.memberId).toLowerCase().includes(query.toLowerCase()))}
function searchBox(){return '<input class="search" aria-label="Buscar registros" placeholder="Buscar registros..." value="'+esc(query)+'" oninput="opSearch(this.value)">'}
function refreshTable(){const list=$('#records');if(list)list.innerHTML=recordBody();if(page==='fees'&&$('#fee-count'))$('#fee-count').textContent=filteredFees().length+' registro(s)'}
function amountBalance(){return sum(data.fees.filter(f=>f.status==='Pago'),f=>f.amount)+sum(data.transactions.filter(t=>t.type==='Receita'),t=>t.amount)-sum(data.transactions.filter(t=>t.type==='Despesa'),t=>t.amount)}
function rank(){return data.members.map(m=>({name:m.name,id:m.id,points:sum(data.points.filter(p=>p.memberId===m.id),p=>p.value)+data.trails.filter(t=>t.status==='Realizada'&&t.attendees?.includes(m.id)).length*Number(data.settings.trailPoints||0)+data.meetings.filter(t=>t.status==='Realizada'&&t.attendees?.includes(m.id)).length*Number(data.settings.meetingPoints||0)})).sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name))}
function memberDashboard(){
const m=data.members[0], paid=data.fees.filter(f=>f.status==='Pago'), pending=data.fees.filter(f=>f.status==='Pendente'), r=rank()[0];
return head('Minha área','Consulte seus dados, mensalidades e participações.')+'<div class="hero"><div><div class="mini">TRILHEIROS · SÃO JOÃO DO SUL/SC</div><h2>Bem-vindo, '+esc(m?.name||profile.display_name)+'!</h2><p>Acompanhe sua participação no grupo.</p></div></div><div class="stats">'+metric('Minhas mensalidades pagas',money(sum(paid,f=>f.amount)),'▤','Total registrado')+metric('Minhas pendências',money(sum(pending,f=>f.amount)),'◷',pending.length+' mensalidade(s)')+metric('Meus pontos',r?.points||0,'★','Participações registradas')+metric('Minhas trilhas',data.trails.filter(t=>t.status==='Realizada'&&t.attendees.includes(profile.memberId)).length,'▲','Trilhas realizadas')+metric('Minhas reuniões',data.meetings.filter(t=>t.status==='Realizada'&&t.attendees.includes(profile.memberId)).length,'▦','Reuniões realizadas')+metric('Benefícios disponíveis',data.benefits.filter(b=>b.status==='Disponível').length,'◇','No seu cadastro')+'</div><div class="panel"><div class="panel-head"><h2>Comunicados</h2>'+button('Ver todos',"go('announcements')",'link')+'</div>'+(data.announcements.length?data.announcements.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5).map(t=>'<div class="list-row"><div><b>'+esc(t.title)+'</b><small>'+date(t.date)+'</small><p class="member-records">'+esc(t.message)+'</p></div></div>').join(''):empty('Nenhum comunicado','Os avisos do grupo aparecerão aqui.'))+'</div>'}
function dashboard(){if(role==='member')return memberDashboard();const pending=data.fees.filter(f=>f.status==='Pendente'),paid=data.fees.filter(f=>f.status==='Pago'&&String(f.paid_at||'').slice(0,7)===month()),future=[...data.trails.map(a=>({...a,kind:'Trilha'})),...data.meetings.map(a=>({...a,kind:'Reunião'}))].filter(a=>a.date>=today()&&a.status==='Agendada').sort((a,b)=>a.date.localeCompare(b.date));return head('Visão geral','Acompanhe a gestão e as atividades do grupo.',button('+ Novo integrante',"openForm('members')"))+
'<div class="hero"><div><div class="mini">TRILHEIROS · SÃO JOÃO DO SUL/SC</div><h2>Bem-vindo, Os Preparados!</h2><p>Seu grupo, organizado em um só lugar.</p></div></div><div class="stats">'+metric('Integrantes ativos',data.members.filter(m=>m.status==='Ativo').length,'♙','Cadastrados no grupo')+metric('Saldo do caixa',money(amountBalance()),'◈','Receitas menos despesas',amountBalance()<0?'red':'green')+metric('Mensalidades recebidas',money(sum(paid,f=>f.amount)),'▤','No mês atual')+metric('Mensalidades pendentes',pending.length,'◷',money(sum(pending,f=>f.amount))+' a receber')+metric('Trilhas realizadas',data.trails.filter(t=>t.status==='Realizada').length,'▲','No histórico do grupo')+metric('Próximas atividades',future.length,'▦','Trilhas e reuniões')+'</div><div class="two"><div class="panel"><div class="panel-head"><h2>Próximas atividades</h2>'+button('Ver trilhas',"go('trails')",'link')+'</div>'+(future.length?future.slice(0,5).map(a=>'<div class="list-row"><div class="calendar-item"><div class="cal-date">'+esc(a.date.slice(-2))+'<small>'+esc(a.date.slice(5,7))+'</small></div><div><b>'+esc(a.title)+'</b><small>'+esc(a.kind)+' · '+esc(a.location||'Local não definido')+'</small></div></div></div>').join(''):empty('Nenhuma atividade agendada','Cadastre uma trilha ou reunião.'))+'</div><div class="panel"><div class="panel-head"><h2>Acesso rápido</h2></div><div class="quick-grid">'+[['♙','Cadastrar integrante','members'],['▤','Lançar mensalidade','fees'],['◈','Nova movimentação','transactions'],['▲','Cadastrar trilha','trails'],['▦','Nova reunião','meetings'],['◉','Novo comunicado','announcements']].map(([ic,t,k])=>'<button class="quick" onclick="openForm(\''+k+'\')"><span>'+ic+'</span>'+t+'</button>').join('')+'</div></div></div>'}
const conf={members:['Integrantes','Gerencie os dados e o vínculo de cada trilheiro.','Novo integrante'],fees:['Mensalidades','Controle cobranças, pagamentos e pendências.','Lançar mensalidade'],transactions:['Financeiro','Acompanhe entradas, saídas e saldo do grupo.','Nova movimentação'],trails:['Trilhas','Organize o calendário e registre participações.','Nova trilha'],meetings:['Reuniões','Cadastre encontros, pautas e presenças.','Nova reunião'],checkins:['Check-in','Registre presenças em atividades.','Registrar presença'],points:['Pontuação e ranking','Acompanhe a participação de cada integrante.','Lançar pontos'],benefits:['Benefícios','Controle os benefícios e premiações dos integrantes.','Novo benefício'],announcements:['Comunicados','Centralize avisos internos do grupo.','Novo comunicado']};
function recordBody(){let a=records(page),e=editBtns;if(page==='members')return a.length?table(['Nome','Número','Situação','Mensalidade','Data de nascimento','Ações'],a.map(m=>[button(esc(m.name)+ '<small>Ver ficha</small>',"openMemberSheet('"+m.id+"')",'member-sheet-link'),esc(m.rider_number||'—'),tag(m.status,m.status==='Ativo'?'ok':'neutral'),tag(m.fee_exempt?'Isento':'Pagante',m.fee_exempt?'ok':'neutral'),date(m.birth),e(page,m.id)])):empty('Nenhum integrante encontrado','Adicione o primeiro integrante ao grupo.');
if(page==='fees')return a.length?table(['Integrante','Referência','Vencimento','Valor','Situação','Pago em','Ações'],a.map(f=>[esc(name(f.memberId)),monthName(f.month),f.status==='Isento'?'—':date(f.due_date),money(f.amount),tag(feeState(f),f.status==='Pago'?'ok':feeState(f)==='Em atraso'?'no':'neutral'),f.paid_at?new Date(f.paid_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'—','<div class="actions">'+(f.status==='Pendente'&&writable('fees')?button('Dar baixa',"pay('"+f.id+"')",'sm'):'')+e(page,f.id)+'</div>'])):empty('Nenhuma mensalidade encontrada','Altere os filtros ou gere as mensalidades.');
if(page==='transactions')return a.length?table(['Data','Descrição','Categoria','Tipo','Valor','Ações'],a.map(t=>[date(t.date),esc(t.title),esc(t.category||'—'),tag(t.type,t.type==='Receita'?'ok':'no'),money(t.amount),e(page,t.id)])):empty('Nenhuma movimentação','Registre as receitas ou despesas do grupo.');
if(page==='meetings')return meetingRows(a);
if(page==='trails')return a.length?table(['Data','Nome','Local',role==='member'?'Minha presença':'Presenças','Situação','Ações'],a.map(t=>[date(t.date),esc(t.title),esc(t.location||'—'),role==='member'?(t.attendees?.includes(profile.memberId)?'Registrada':'Não registrada'):(t.attendees?.length||0),tag(t.status,t.status==='Realizada'?'ok':'neutral'),e(page,t.id)])):empty('Nenhuma atividade cadastrada','Cadastre uma atividade para acompanhar sua organização.');
if(page==='checkins')return a.length?table(['Integrante','Atividade','Data','Ações'],a.map(t=>[esc(name(t.memberId)),esc(activityName(t.activity)),date(t.date),e(page,t.id)])):empty('Nenhuma presença registrada','Selecione uma atividade e um integrante.');
if(page==='points')return a.length?table(['Integrante','Atividade','Data','Pontos','Ações'],a.map(t=>[esc(name(t.memberId)),esc(t.title),date(t.date),esc(t.value),e(page,t.id)])):empty('Nenhum lançamento manual','Registre contribuições e pontos aprovados.');
if(page==='benefits')return a.length?table(['Integrante','Benefício','Data','Situação','Ações'],a.map(t=>[esc(name(t.memberId)),esc(t.title),date(t.date),tag(t.status,t.status==='Utilizado'?'ok':'neutral'),e(page,t.id)])):empty('Nenhum benefício registrado','Cadastre os benefícios concedidos.');
if(page==='announcements')return a.length?a.map(t=>'<div class="list-row"><div><b>'+esc(t.title)+'</b><small>'+date(t.date)+'</small><p style="white-space:pre-wrap;color:#c4c4c4;font-size:14px">'+esc(t.message)+'</p></div>'+e(page,t.id)+'</div>').join(''):empty('Nenhum comunicado','Adicione os avisos destinados ao grupo.')}
function section(){let [t,s,b]=conf[page];if(role==='member'&&page==='members'){t='Meu cadastro';s='Consulte os dados registrados pela diretoria.'}if(role==='member'&&page==='fees'){t='Minhas mensalidades';s='Consulte seus pagamentos e pendências.'}if(role==='member'&&page==='points'){t='Minha pontuação';s='Veja seus pontos registrados.'}let top='';if(page==='fees'){top='<div class="stats">'+metric('Recebido',money(sum(data.fees.filter(f=>f.status==='Pago'),f=>f.amount)),'▤','Total das mensalidades')+metric('A receber',money(sum(data.fees.filter(f=>f.status==='Pendente'),f=>f.amount)),'◷','Pendentes')+metric('Isenções',data.fees.filter(f=>f.status==='Isento').length,'◇','Mensalidades isentas')+'</div>'}if(page==='transactions'){top='<div class="stats">'+metric('Receitas',money(sum(data.transactions.filter(t=>t.type==='Receita'),t=>t.amount)+sum(data.fees.filter(f=>f.status==='Pago'),f=>f.amount)),'+','Inclui mensalidades pagas','green')+metric('Despesas',money(sum(data.transactions.filter(t=>t.type==='Despesa'),t=>t.amount)),'−','Total registrado','red')+metric('Saldo',money(amountBalance()),'◈','Receitas menos despesas')+'</div>'}if(page==='points'){const r=rank();top='<div class="panel" style="margin-bottom:20px"><div class="panel-head"><h2>Ranking geral</h2></div>'+(r.length?(role==='member'?table(['Integrante','Meus pontos'],r.map(m=>[esc(m.name),m.points])):table(['Posição','Integrante','Pontos'],r.map((m,i)=>['#'+(i+1),esc(m.name),m.points]))):empty('Ranking indisponível','Cadastre integrantes para começar.'))+'</div>'}return head(t,s,writable(page)?button('+ '+b,"openForm('"+page+"')")+(page==='fees'?button('Gerar mês',"openGenerate()",'secondary'):''):'')+top+'<div class="panel"><div class="toolrow">'+searchBox()+'<span class="faint">'+data[page].length+' registro(s)</span></div><div id="records">'+recordBody()+'</div></div>'+(page==='checkins'?'<div class="notice">A presença é registrada pela diretoria. O check-in por QR Code ainda não está habilitado.</div>':'')}


// Ficha individual: consulta dos registros existentes, sem criar cobranças.
function openMemberSheet(id){
 if(role!=='admin'&&!(role==='member'&&id===profile.memberId))return;
 if(!data.members.some(m=>m.id===id))return;
 page='members';selectedMemberId=id;render();window.scrollTo(0,0);
}
function memberSheet(){
 const m=data.members.find(x=>x.id===selectedMemberId);
 if(!m||(role!=='admin'&&m.id!==profile.memberId))return head('Integrante','Cadastro não encontrado.',button('Voltar',"go('members')",'secondary'));
 const fees=data.fees.filter(f=>f.memberId===m.id).sort((a,b)=>b.month.localeCompare(a.month));
 const meetings=data.meetings.filter(t=>t.attendees.includes(m.id)).sort((a,b)=>b.date.localeCompare(a.date)).map(t=>({t,r:t.attendanceRecords.find(r=>r.memberId===m.id)}));
 const trails=data.trails.filter(t=>t.attendees.includes(m.id)).sort((a,b)=>b.date.localeCompare(a.date));
 const manual=data.points.filter(p=>p.memberId===m.id).sort((a,b)=>b.date.localeCompare(a.date));
 const ready=meetings.filter(({t,r})=>r&&meetingRateioReady(t));
 const paidFees=sum(fees.filter(f=>f.status==='Pago'),f=>f.amount);
 const pendingFees=sum(fees.filter(f=>f.status==='Pendente'),f=>f.amount);
 const overdue=sum(fees.filter(f=>feeState(f)==='Em atraso'),f=>f.amount);
 const paidShares=sum(ready.filter(({r})=>r.share_paid_at),({r})=>r.share_amount);
 const pendingShares=sum(ready.filter(({r})=>!r.share_paid_at),({r})=>r.share_amount);
 const trailCount=trails.filter(t=>t.status==='Realizada').length;
 const meetingCount=meetings.filter(({t})=>t.status==='Realizada').length;
 const ranking=rank(),position=ranking.findIndex(r=>r.id===m.id),points=ranking[position]?.points??0;
 const paidDate=v=>v?new Date(v).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'—';
 const statusTag=t=>tag(t.status,t.status==='Realizada'?'ok':t.status==='Cancelada'?'no':'neutral');
 const block=(title,body,detail='')=>'<section class="panel member-sheet-section"><div class="panel-head"><h2>'+title+'</h2>'+detail+'</div>'+body+'</section>';
 const actions=button('Voltar aos integrantes',"go('members')",'secondary')+(writable('members')?button('Editar cadastro',"openForm('members','"+m.id+"')"):'');
 return head(role==='admin'?'Ficha do integrante':'Minha ficha','Cadastro e histórico individual.',actions)
  +'<section class="panel member-sheet-profile"><div class="member-sheet-number"><small>Número</small><strong>'+esc(m.rider_number||'—')+'</strong></div><div class="member-sheet-identity"><h2>'+esc(m.name)+'</h2><div class="member-sheet-tags">'+tag(m.status,m.status==='Ativo'?'ok':'neutral')+tag(m.fee_exempt?'Isento':'Pagante',m.fee_exempt?'ok':'neutral')+'</div><p class="sub">Nascimento: '+date(m.birth)+'</p></div></section>'
  +'<div class="stats member-sheet-stats">'+metric('Total pendente',money(pendingFees+pendingShares),'◷','Mensalidades + rateios',pendingFees+pendingShares>0?'red':'green')+metric('Mensalidades pendentes',money(pendingFees),'▤',money(overdue)+' em atraso')+metric('Rateios pendentes',money(pendingShares),'▦','Somente cotas definidas')+metric('Mensalidades pagas',money(paidFees),'✓','Histórico completo','green')+metric('Rateios pagos',money(paidShares),'✓','Separados do caixa geral','green')+metric('Pontuação',esc(points),'★',role==='admin'&&position>=0?'#'+(position+1)+' no ranking geral':'Pontos registrados')+'</div>'
  +block('Histórico de mensalidades',fees.length?table(['Referência','Vencimento','Valor','Situação','Pago em'],fees.map(f=>[monthName(f.month),f.status==='Isento'?'—':date(f.due_date),money(f.amount),tag(feeState(f),f.status==='Pago'||f.status==='Isento'?'ok':feeState(f)==='Em atraso'?'no':'neutral'),paidDate(f.paid_at)])):empty('Sem mensalidades registradas','As cobranças e isenções do integrante aparecerão aqui.'),'<span class="faint">'+fees.length+' registro(s)</span>')
  +block('Reuniões e rateios',meetings.length?table(['Data','Reunião','Situação','Acompanhantes','Cota','Pagamento','Pago em'],meetings.map(({t,r})=>[date(t.date),esc(t.title),statusTag(t),esc(r?.guest_count??0),meetingRateioReady(t)&&r?money(r.share_amount):'—',t.split_enabled?(meetingRateioReady(t)&&r?shareTag(r):tag('A definir','neutral')):tag('Sem rateio','neutral'),paidDate(r?.share_paid_at)])):empty('Sem presenças em reuniões','As reuniões com presença registrada aparecerão aqui.'),'<span class="faint">'+meetingCount+' realizada(s)</span>')
  +block('Participação em trilhas',trails.length?table(['Data','Trilha','Local','Situação'],trails.map(t=>[date(t.date),esc(t.title),esc(t.location||'—'),statusTag(t)])):empty('Sem presenças em trilhas','As trilhas com presença registrada aparecerão aqui.'),'<span class="faint">'+trailCount+' realizada(s)</span>')
  +block('Pontuação',table(['Origem','Participações','Pontos'],[['Trilhas realizadas',trailCount,esc(trailCount*Number(data.settings.trailPoints||0))],['Reuniões realizadas',meetingCount,esc(meetingCount*Number(data.settings.meetingPoints||0))],['Lançamentos manuais',manual.length,esc(sum(manual,p=>p.value))],['Total','—',esc(points)]])+(manual.length?'<div class="section-gap">'+table(['Data','Motivo','Pontos'],manual.map(p=>[date(p.date),esc(p.title),esc(p.value)]))+'</div>':''),role==='admin'&&position>=0?tag((position+1)+'º lugar','ok'):'')
  +'<p class="form-help">O total pendente soma apenas mensalidades lançadas e cotas de reuniões já definidas. Rateios não alteram o caixa geral. A pontuação segue as regras atuais do grupo.</p>';
}

function feeState(f){return f.status==='Pendente'&&f.due_date&&f.due_date<today()?'Em atraso':f.status}
function feeScope(){return data.fees.filter(f=>(!feeMonth||f.month===feeMonth)&&(!feeMember||f.memberId===feeMember))}
function filteredFees(){const q=query.trim().toLowerCase();return feeScope().filter(f=>(!feeStatus||feeState(f)===feeStatus)&&(!q||name(f.memberId).toLowerCase().includes(q)||String(data.members.find(m=>m.id===f.memberId)?.rider_number||'').includes(q))).sort((a,b)=>b.month.localeCompare(a.month)||name(a.memberId).localeCompare(name(b.memberId),'pt-BR'))}
function setFeeFilter(k,v){if(k==='month')feeMonth=v;else if(k==='status')feeStatus=v;else if(k==='member')feeMember=v;render()}
function feeFilter(label,k,value,options){return '<div class="field"><label for="filter-'+k+'">'+label+'</label><select id="filter-'+k+'" onchange="setFeeFilter(\''+k+'\',this.value)">'+options.map(([v,t])=>'<option value="'+esc(v)+'" '+(value===v?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></div>'}
function feesPage(){
 const a=feeScope(),paid=a.filter(f=>f.status==='Pago'),pending=a.filter(f=>f.status==='Pendente'),late=a.filter(f=>feeState(f)==='Em atraso'),exempt=a.filter(f=>f.status==='Isento');
 const actions=writable('fees')?button('+ Lançar mensalidade',"openForm('fees')")+button('Gerar mês',"openGenerate()",'secondary'):'';
 const filters='<div class="form-grid"><div class="field"><label for="fee-month">Mês de referência</label><input id="fee-month" type="month" value="'+esc(feeMonth)+'" onchange="setFeeFilter(\'month\',this.value)"></div>'+feeFilter('Situação','status',feeStatus,[['','Todas'],['Pago','Pago'],['Pendente','Pendente'],['Em atraso','Em atraso'],['Isento','Isento']])+(role==='admin'?feeFilter('Integrante','member',feeMember,[['','Todos os integrantes'],...data.members.map(m=>[m.id,m.name])]):'')+'</div><div class="toolbar section-gap">'+button('Mês atual',"setFeeFilter('month','"+month()+"')",'secondary sm')+button('Histórico completo',"setFeeFilter('month','')",'secondary sm')+'</div>';
 return head(role==='admin'?'Mensalidades':'Minhas mensalidades','Resumo da referência e do integrante selecionados.',actions)+'<div class="panel">'+filters+'</div><div class="stats section-gap" style="grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr))">'+metric('Recebido',money(sum(paid,f=>f.amount)),'▤',paid.length+' paga(s)','green')+metric('A receber',money(sum(pending,f=>f.amount)),'◷',pending.length+' pendente(s)')+metric('Em atraso',money(sum(late,f=>f.amount)),'! ',late.length+' vencida(s)','red')+metric('Isenções',exempt.length,'◇','Sem cobrança')+'</div><div class="panel"><div class="toolrow">'+searchBox()+'<span id="fee-count" class="faint">'+filteredFees().length+' registro(s)</span></div><div id="records">'+recordBody()+'</div></div>'+(!data.settings.due_day&&role==='admin'?'<div class="notice">Defina o dia de vencimento em Configurações. Lançamentos sem vencimento não serão marcados como atrasados.</div>':'')
}

function meetingRateioReady(t){return t.split_enabled&&Number(t.split_total)>0&&t.attendanceRecords.length>0}
function meetingRows(a){
 if(!a.length)return empty('Nenhuma reunião cadastrada','Cadastre uma reunião para registrar presenças e, se necessário, dividir os gastos.');
 if(role==='member')return table(['Data','Reunião','Minha presença','Acompanhantes','Minha cota','Pagamento','Situação'],a.map(t=>{
  const r=t.attendanceRecords.find(r=>r.memberId===profile.memberId);
  return [date(t.date),esc(t.title),r?'Registrada':'Não registrada',r?esc(r.guest_count||0):'—',meetingRateioReady(t)&&r?money(r.share_amount):'—',t.split_enabled&&r?(meetingRateioReady(t)?shareTag(r):tag('A definir','neutral')):'—',tag(t.status,t.status==='Realizada'?'ok':'neutral')];
 }));
 return table(['Data','Reunião','Integrantes','Pessoas','Rateio','A receber','Situação','Ações'],a.map(t=>{
  const people=t.attendanceRecords.reduce((n,r)=>n+1+Number(r.guest_count||0),0),pending=sum(t.attendanceRecords.filter(r=>!r.share_paid_at),r=>r.share_amount);
  return [date(t.date),esc(t.title),t.attendees.length,people,t.split_enabled?(meetingRateioReady(t)?money(t.split_total):tag('A definir','neutral')):'Sem rateio',meetingRateioReady(t)?money(pending):'—',tag(t.status,t.status==='Realizada'?'ok':'neutral'),'<div class="actions">'+button(t.split_enabled?(meetingRateioReady(t)?'Ver rateio':'Completar rateio'):'Presenças',t.split_enabled&&!meetingRateioReady(t)?"openForm('meetings','"+t.id+"')":"openMeetingCosts('"+t.id+"')",'secondary sm')+editBtns('meetings',t.id)+'</div>'];
 }));
}
function shareTag(r){return Number(r.share_amount)<=0?tag('Sem cobrança','neutral'):r.share_paid_at?tag('Pago','ok'):tag('Pendente','no')}
function openMeetingCosts(id){
 if(role!=='admin')return;
 const t=data.meetings.find(m=>m.id===id);if(!t)return;
 const rows=t.attendanceRecords.slice().sort((a,b)=>name(a.memberId).localeCompare(name(b.memberId),'pt-BR'));
 const people=rows.reduce((n,r)=>n+1+Number(r.guest_count||0),0),paid=sum(rows.filter(r=>r.share_paid_at),r=>r.share_amount),pending=sum(rows.filter(r=>!r.share_paid_at),r=>r.share_amount);
 $('#dialogTitle').textContent=t.split_enabled?'Rateio da reunião':'Presenças da reunião';
 $('#form').innerHTML='<h3>'+esc(t.title)+'</h3><p class="sub">'+date(t.date)+' · '+people+' pessoa(s)</p>'+(meetingRateioReady(t)?'<div class="notice">Total: <b>'+money(t.split_total)+'</b> · Pago: <b>'+money(paid)+'</b> · A receber: <b>'+money(pending)+'</b><p class="form-help">Valores separados do caixa geral.</p></div>':t.split_enabled?'<div class="notice">Rateio a definir. Edite a reunião para informar os gastos e as presenças.</div>':'')+(rows.length?rows.map(r=>'<div class="list-row"><div><b>'+esc(name(r.memberId))+'</b><small>'+ (Number(r.guest_count||0)?'Integrante + '+r.guest_count+' acompanhante(s)':'Somente integrante')+'</small>'+(meetingRateioReady(t)?'<small>'+money(r.share_amount)+' · '+shareTag(r)+(r.share_paid_at?' · '+new Date(r.share_paid_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'')+'</small>':'')+'</div>'+(meetingRateioReady(t)&&Number(r.share_amount)>0?button(r.share_paid_at?'Desfazer baixa':'Dar baixa',"payMeetingShare('"+t.id+"','"+r.memberId+"',"+(!r.share_paid_at)+")",'sm '+(r.share_paid_at?'secondary':'')):'')+'</div>').join(''):empty('Nenhuma presença','Edite a reunião para registrar os presentes.'))+'<div class="dialog-foot"><button type="button" class="btn secondary" onclick="closeDialog()">Fechar</button></div>';
 $('#form').onsubmit=e=>e.preventDefault();
 if(!$('#dialog').open)$('#dialog').showModal();
}
async function payMeetingShare(id,memberId,paid){
 if(role!=='admin'||!confirm(paid?'Confirma o recebimento desta cota?':'Confirma desfazer a baixa desta cota?'))return;
 try{const {error}=await supabase.rpc('set_meeting_share_payment',{p_activity:id,p_member:memberId,p_paid:paid});ensure(error);await loadData();openMeetingCosts(id);toast(paid?'Cota recebida.':'Baixa desfeita.')}catch(e){toast(errorMessage(e))}
}
function activityName(id){return [...data.trails,...data.meetings].find(x=>x.id===id)?.title||'Atividade removida'}
function birthdays(){const a=data.members.filter(x=>x.birth).sort((a,b)=>a.birth.slice(5).localeCompare(b.birth.slice(5)));return head('Aniversariantes','Veja os aniversários cadastrados dos integrantes.')+'<div class="panel">'+(a.length?table(['Integrante','Aniversário'],a.map(m=>[esc(m.name),m.birth.slice(8)+'/'+m.birth.slice(5,7)])):empty('Nenhum aniversário cadastrado','Preencha a data de nascimento no cadastro dos integrantes.'))+'</div>'}
function reports(){return head('Relatórios','Consulte os totais ou exporte os registros.',button('Imprimir / PDF','window.print()','secondary'))+'<div class="stats">'+metric('Integrantes',data.members.length,'♙','Total cadastrado')+metric('Mensalidades pagas',money(sum(data.fees.filter(f=>f.status==='Pago'),f=>f.amount)),'▤','Total registrado')+metric('Saldo',money(amountBalance()),'◈','Caixa do grupo')+'</div><div class="panel"><div class="panel-head"><h2>Resumo dos módulos</h2></div>'+table(['Módulo','Registros'],Object.keys(conf).map(k=>[conf[k][0],data[k].length]))+'<div class="toolbar section-gap">'+button('Exportar backup JSON','downloadBackup()')+button('Exportar CSV financeiro','downloadCSV()','secondary')+'</div></div>'}
function settings(){return head('Configurações','Personalize as regras conforme as decisões da diretoria.')+'<div class="panel"><div class="panel-head"><h2>Regras do grupo</h2></div><form onsubmit="saveSettings(event)"><div class="form-grid">'+field('Nome do grupo','name','text',data.settings.name,true,true)+field('Valor padrão da mensalidade (R$)','fee','number',data.settings.fee,false)+field('Dia de vencimento (1 a 31)','due_day','number',data.settings.due_day,false)+field('Pontos por trilha','trailPoints','number',data.settings.trailPoints,false)+field('Pontos por reunião','meetingPoints','number',data.settings.meetingPoints,false)+field('Trilhas para benefício (referência)','freeAfter','number',data.settings.freeAfter,false)+'</div><p class="form-help">O vencimento vale para novos lançamentos; em meses mais curtos, usa o último dia. Campos sem valor ficam desativados. Os pontos são calculados com a regra atual; o benefício permanece de controle manual.</p><button class="btn" type="submit">Salvar configurações</button></form></div><div class="notice">Dados sincronizados com o Supabase. A criação e liberação de contas é feita pelo responsável técnico no painel Supabase. Check-in por QR Code ainda não implementado.</div>'}
function render(){if(!active||!$('#content'))return;nav();$('#content').innerHTML=page==='dashboard'?dashboard():page==='birthdays'?birthdays():page==='reports'?reports():page==='settings'?settings():page==='fees'?feesPage():page==='members'&&selectedMemberId?memberSheet():section()}
function field(label,k,type,v='',required=true,wide=false){return '<div class="field '+(wide?'wide':'')+'"><label for="f-'+k+'">'+label+'</label>'+(type==='textarea'?'<textarea id="f-'+k+'" name="'+k+'" '+(required?'required':'')+'>'+esc(v)+'</textarea>':'<input id="f-'+k+'" name="'+k+'" type="'+type+'" value="'+esc(v)+'" '+(required?'required':'')+(k==='rider_number'?' inputmode="numeric" pattern="[0-9]+"':'')+(type==='number'?(k==='due_day'?' min="1" max="31" step="1"':k==='freeAfter'?' min="1" step="1"':k==='amount'&&page==='transactions'?' min="0.01" step="0.01"':' min="0" step="0.01"'):'')+'/>')+'</div>'}
function select(label,k,opts,v='',required=true,wide=false){return '<div class="field '+(wide?'wide':'')+'"><label for="f-'+k+'">'+label+'</label><select id="f-'+k+'" name="'+k+'" '+(required?'required':'')+'><option value="">Selecione</option>'+opts.map(o=>{let [id,txt]=Array.isArray(o)?o:[o,o];return '<option value="'+esc(id)+'" '+(String(id)===String(v)?'selected':'')+'>'+esc(txt)+'</option>'}).join('')+'</select></div>'}
function memSelect(o){return select('Integrante','memberId',data.members.map(m=>[m.id,m.name]),o.memberId)}
function showDialog(title,html,save){$('#dialogTitle').textContent=title;$('#form').innerHTML=html+'<div class="dialog-foot"><button type="button" class="btn secondary" onclick="closeDialog()">Cancelar</button><button type="submit" class="btn">Salvar</button></div>';$('#form').onsubmit=async ev=>{ev.preventDefault();const form=ev.currentTarget,submit=form.querySelector('[type=submit]');submit.disabled=true;try{await save(new FormData(form))}catch(e){toast(errorMessage(e))}finally{submit.disabled=false}};$('#dialog').showModal()}
function closeDialog(){$('#dialog').close()}

function meetingForm(o){
 const locked=o.attendanceRecords?.some(r=>r.share_paid_at);
 const attendees=data.members.slice().sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')).map(m=>{
  const existing=o.attendanceRecords?.find(r=>r.memberId===m.id);
  return '<div class="meeting-attendee"><label><input type="checkbox" name="attendees" value="'+esc(m.id)+'" '+(existing?'checked':'')+' onchange="updateMeetingPreview()"><span>'+esc(m.name)+(m.rider_number?' · '+esc(m.rider_number):'')+'</span></label><div><label for="guest-'+esc(m.id)+'" class="guest-label">Acompanhantes</label><input id="guest-'+esc(m.id)+'" type="number" inputmode="numeric" name="guests_'+esc(m.id)+'" min="0" max="99" step="1" value="'+esc(existing?.guest_count||0)+'" '+(existing?'':'disabled')+' oninput="updateMeetingPreview()"></div></div>';
 }).join('');
 return field('Título da reunião','title','text',o.title,true,true)+field('Data','date','date',o.date||today())+field('Local','location','text',o.location,false)+select('Situação','status',['Agendada','Realizada','Cancelada'],o.status||'Agendada',true,true)+field('Pauta / ata','notes','textarea',o.notes,false,true)+'<div class="field wide"><label for="f-split_enabled">Dividir gastos?</label><select id="f-split_enabled" name="split_enabled" onchange="updateMeetingPreview()"><option value="false" '+(!o.split_enabled?'selected':'')+'>Não — somente presença</option><option value="true" '+(o.split_enabled?'selected':'')+'>Sim — ratear por pessoa</option></select></div><div class="field wide" id="meeting-total-field"><label for="f-split_total">Valor total dos gastos (R$) — opcional</label><input id="f-split_total" name="split_total" type="number" placeholder="Informe durante a reunião" min="0" max="9999999999.99" step="0.01" value="'+esc(o.split_enabled&&Number(o.split_total)>0?o.split_total:'')+'" oninput="updateMeetingPreview()"></div><div class="field wide"><label>Integrantes presentes</label><p class="form-help">As presenças são opcionais no agendamento. Durante a reunião, marque os presentes e informe os acompanhantes; zero significa somente o integrante.</p><div class="meeting-attendees">'+(attendees||'<span class="faint">Cadastre os integrantes primeiro.</span>')+'</div></div><div class="field wide" id="meeting-preview"></div>'+(locked?'<div class="field wide"><div class="notice">Há cotas pagas. Desfaça as baixas antes de alterar valores ou presenças.</div></div>':'')
}
function updateMeetingPreview(){
 const form=$('#form');
 if(!form?.querySelectorAll||!form.querySelector)return;
 const split=form.querySelector('[name=split_enabled]')?.value==='true',totalInput=form.querySelector('[name=split_total]'),totalField=form.querySelector('#meeting-total-field'),out=form.querySelector('#meeting-preview');
 if(!totalInput||!out)return;
 totalField.hidden=!split;totalInput.disabled=!split;totalInput.required=false;
 const attended=[];
 for(const cb of form.querySelectorAll('[name=attendees]')){
  const guest=form.querySelector('[name="guests_'+cb.value+'"]');
  if(!guest)continue;guest.disabled=!cb.checked;
  if(cb.checked)attended.push({member_id:cb.value,guests:Number(guest.value||0)});
 }
 try{
  const total=split?Number(totalInput.value||0):0;
  const calc=calculateMeetingShares(total,attended);
  out.innerHTML='<div class="notice"><b>'+attended.length+' integrante(s) · '+calc.people+' pessoa(s)</b>'+(split?(total>0&&calc.people?'<p>Total: <b>'+money(total)+'</b> · Cota média: <b>'+money(total/calc.people)+'</b></p>'+calc.shares.map(r=>'<div class="meeting-preview-row"><span>'+esc(name(r.member_id))+' ('+r.seats+' pessoa(s))</span><b>'+money(r.cents/100)+'</b></div>').join(''):'<p>Rateio a definir. Você pode salvar agora e completar durante a reunião.</p>'):'<p>Reunião sem rateio.</p>')+'</div>';
 }catch(e){out.innerHTML='<div class="notice">'+esc(e.message)+'</div>'}
}

function openForm(k,id){if(!writable(k))return;let o=data[k].find(x=>x.id===id)||{},f='';if(['fees','points','benefits','checkins'].includes(k)&&!data.members.length){toast('Cadastre um integrante primeiro.');go('members');return}
if(k==='members')f=field('Nome','name','text',o.name,true,true)+field('Número','rider_number','text',o.rider_number,false)+select('Situação','status',['Ativo','Inativo'],o.status||'Ativo')+select('Mensalidade','fee_exempt',[['false','Pagante'],['true','Isento']],String(!!o.fee_exempt))+field('Data de nascimento','birth','date',o.birth,false);
if(k==='fees')f=select('Integrante','memberId',data.members.map(m=>[m.id,m.name+(m.fee_exempt?' (Isento)':'')]),o.memberId)+field('Mês de referência','month','month',o.month||feeMonth||month())+field('Valor (R$)','amount','number',o.amount??data.settings.fee)+select('Situação','status',['Pendente','Pago','Isento'],o.status||'Pendente')+(!id?'<div class="field wide"><p class="form-help">Novos lançamentos para integrantes isentos serão registrados com valor zero e situação Isento.</p></div>':'');
if(k==='transactions')f=field('Descrição','title','text',o.title,true,true)+select('Tipo','type',['Receita','Despesa'],o.type||'Receita')+field('Valor (R$)','amount','number',o.amount)+field('Data','date','date',o.date||today())+field('Categoria','category','text',o.category,false);
if(k==='meetings')f=meetingForm(o);
if(k==='trails')f=field(k==='trails'?'Nome da trilha':'Título da reunião','title','text',o.title,true,true)+field('Data','date','date',o.date||today())+field('Local','location','text',o.location,false)+select('Situação','status',['Agendada','Realizada','Cancelada'],o.status||'Agendada',true,true)+field(k==='meetings'?'Pauta / ata':'Observações','notes','textarea',o.notes,false,true)+'<div class="field wide"><label>Integrantes presentes</label><div class="checklist">'+(data.members.length?data.members.map(m=>'<label><input type="checkbox" name="attendees" value="'+m.id+'" '+(o.attendees?.includes(m.id)?'checked':'')+'>'+esc(m.name)+'</label>').join(''):'<span class="faint">Cadastre os integrantes primeiro.</span>')+'</div></div>';
if(k==='checkins'){if(data.meetings.some(m=>m.id===o.activity&&m.split_enabled)){toast('Edite as presenças pela reunião com rateio.');return}let acts=[...data.trails,...data.meetings.filter(m=>!m.split_enabled)];if(!acts.length){toast('Cadastre uma trilha ou reunião primeiro.');return}f=memSelect(o)+select('Atividade','activity',acts.map(a=>[a.id,a.title+' ('+date(a.date)+')']),o.activity)+field('Data','date','date',o.date||today(),true,true)}
if(k==='points')f=memSelect(o)+field('Pontos','value','number',o.value)+field('Motivo / atividade','title','text',o.title,true,true)+field('Data','date','date',o.date||today());
if(k==='benefits')f=memSelect(o)+field('Benefício','title','text',o.title)+field('Data','date','date',o.date||today())+select('Situação','status',['Disponível','Utilizado','Cancelado'],o.status||'Disponível');
if(k==='announcements')f=field('Título','title','text',o.title,true,true)+field('Data','date','date',o.date||today(),true,true)+field('Mensagem','message','textarea',o.message,true,true);
showDialog(id?'Editar registro':conf[k][2],'<div class="form-grid">'+f+'</div>',async fd=>{
let item={...Object.fromEntries(fd),id:id||uid()};
if(k==='members'){item.fee_exempt=item.fee_exempt==='true';item.birth=item.birth||null;item.name=item.name.trim();item.rider_number=item.rider_number.trim()||null;if(item.rider_number!==null&&!/^[0-9]+$/.test(item.rider_number))throw new Error('Informe apenas dígitos no número.');}
if(k==='meetings'){
 const attendees=fd.getAll('attendees').map(member_id=>({member_id,guests:Number(fd.get('guests_'+member_id)||0)}));
 const split=item.split_enabled==='true',total=split?Number(item.split_total||0):0;
 if(split&&(!Number.isFinite(total)||total<0||total>9999999999.99))throw new Error('Informe um valor de gastos válido.');
 calculateMeetingShares(total,attendees);
 const {error}=await supabase.rpc('save_meeting',{p_id:item.id,p_title:item.title.trim(),p_date:item.date,p_location:item.location||null,p_status:item.status,p_notes:item.notes||null,p_split_enabled:split,p_split_total:total,p_attendees:attendees});ensure(error)
}else if(k==='trails'){
 const {error}=await supabase.rpc('save_activity',{p_id:item.id,p_kind:k,p_title:item.title.trim(),p_date:item.date,p_location:item.location||null,p_status:item.status,p_notes:item.notes||null,p_attendees:fd.getAll('attendees')});ensure(error)
}else{
 if(k==='fees'||k==='transactions')item.amount=Number(item.amount);
 if(k==='fees'&&!id&&(item.status==='Isento'||data.members.some(m=>m.id===item.memberId&&m.fee_exempt))){item.amount=0;item.status='Isento';}
 if(k==='points')item.value=Number(item.value);
 const {error}=id?await supabase.from(tableName(k)).update(item).eq('id',id).select('id').single():await supabase.from(tableName(k)).insert(item).select('id').single();
 ensure(error)
}
if(k==='fees'){feeMonth=item.month;feeStatus='';feeMember='';query='';}
await afterMutation('Registro salvo.');
});if(k==='meetings')updateMeetingPreview()}
function openGenerate(){if(!writable('fees'))return;if(!data.members.some(m=>m.status==='Ativo')){toast('Cadastre integrantes ativos primeiro.');return}
showDialog('Gerar mensalidades','<div class="form-grid">'+field('Mês de referência','month','month',feeMonth||month())+field('Valor (R$)','amount','number',data.settings.fee)+'</div><p class="form-help">Integrantes ativos sem mensalidade no mês serão incluídos. Isentos serão registrados com valor zero, sem cobrança.</p>',async fd=>{
 const {data:count,error}=await supabase.rpc('generate_fees',{p_month:fd.get('month'),p_amount:Number(fd.get('amount'))});ensure(error);feeMonth=fd.get('month');feeStatus='';feeMember='';query='';await afterMutation(count+' mensalidade(s) gerada(s).');
})}
async function pay(id){if(!writable('fees')||!confirm('Confirma o recebimento desta mensalidade?'))return;try{
 const {error}=await supabase.from('fees').update({status:'Pago'}).eq('id',id).eq('status','Pendente').select('id').single();ensure(error);await afterMutation('Mensalidade recebida.');
}catch(e){toast(errorMessage(e))}}
async function removeItem(k,id){if(!writable(k))return;
if(k==='checkins'&&data.meetings.some(m=>m.split_enabled&&m.id===data.checkins.find(r=>r.id===id)?.activity)){toast('Edite as presenças pela reunião com rateio.');return}
if(k==='members'&&(['fees','points','benefits','checkins'].some(a=>data[a].some(x=>x.memberId===id))||[...data.trails,...data.meetings].some(x=>x.attendees?.includes(id)))){toast('Integrante com histórico: altere para Inativo.');return}
if((k==='trails'||k==='meetings')&&data.checkins.some(x=>x.activity===id)){toast('Remova os registros de presença antes de excluir a atividade.');return}
if(!confirm('Excluir este registro? Esta ação não pode ser desfeita.'))return;
try{const {error}=await supabase.from(tableName(k)).delete().eq('id',id).select('id').single();ensure(error);await afterMutation('Registro excluído.')}catch(e){toast(errorMessage(e))}}
async function saveSettings(e){e.preventDefault();if(!writable('settings'))return;const f=e.currentTarget,b=f.querySelector('button[type=submit],button:not([type])');if(b)b.disabled=true;
try{let values=Object.fromEntries(new FormData(f));for(let k of ['fee','due_day','trailPoints','meetingPoints','freeAfter'])values[k]=values[k]===''?null:Number(values[k]);const {error}=await supabase.from('settings').update(values).eq('id',1).select('id').single();ensure(error);await afterMutation('Configurações salvas.')}catch(e){toast(errorMessage(e))}finally{if(b)b.disabled=false}}

function dl(text,type,filename){const a=document.createElement('a'),u=URL.createObjectURL(new Blob([text],{type}));a.href=u;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),2000)}
function downloadBackup(){if(role==='member')return;dl(JSON.stringify(data,null,2),'application/json','os-preparados-backup.json')}
function downloadCSV(){if(role==='member')return;const q=v=>'"'+String(v??'').replace(/"/g,'""').replace(/^[=+@-]/,"'$&")+'"';let rows=[['Data/Referência','Descrição','Tipo','Valor'],...data.transactions.map(t=>[t.date,t.title,t.type,t.amount]),...data.fees.filter(f=>f.status==='Pago').map(f=>[f.month,'Mensalidade - '+name(f.memberId),'Receita',f.amount])];dl('\uFEFF'+rows.map(r=>r.map(q).join(';')).join('\n'),'text/csv;charset=utf-8','os-preparados-financeiro.csv')}

function tableName(k){return k==='trails'||k==='meetings'?'activities':k==='checkins'?'attendance':k}
function ensure(error){if(error)throw error}
function errorMessage(e){if(e?.code==='23505')return 'Registro já existente.';if(e?.code==='23503')return 'Este registro possui vínculos e não pode ser excluído.';if(e?.code==='42501')return 'Permissão insuficiente.';return 'Falha: '+(e?.message||'não foi possível concluir a operação.')}
async function allRows(table){const out=[];for(let from=0;;from+=500){const {data:rows,error}=await supabase.from(table).select('*').order('id',{ascending:true}).range(from,from+499);ensure(error);out.push(...rows);if(rows.length<500)break;}return out;}
async function loadData(){
 const tables=['members','fees','transactions','activities','attendance','points','benefits','announcements','settings'];
 const results=await Promise.all(tables.map(allRows));if(!active)return;
 const map=Object.fromEntries(tables.map((t,i)=>[t,results[i]]));
 data={members:map.members,fees:map.fees,transactions:map.transactions,checkins:map.attendance,points:map.points,benefits:map.benefits,announcements:map.announcements,settings:{...base.settings,...map.settings[0]}};
 for(const kind of ['trails','meetings'])data[kind]=map.activities.filter(a=>a.kind===kind).map(a=>({...a,attendanceRecords:map.attendance.filter(r=>r.activity===a.id),attendees:map.attendance.filter(r=>r.activity===a.id).map(r=>r.memberId)}));
 render();
}
async function afterMutation(message){if($('#dialog')?.open)closeDialog();try{await loadData();toast(message)}catch(e){toast('Registro gravado, mas não foi possível recarregar. Atualize a página.');}}
async function start(){try{await loadData()}catch(e){if(!active)return;$('#content').innerHTML='<div class="panel"><h2>Não foi possível carregar o sistema</h2><p class="sub">'+esc(errorMessage(e))+'</p><p class="sub">Confira a configuração do Supabase e execute o SQL inicial.</p><button class="btn" onclick="window.location.reload()">Tentar novamente</button></div>';}}
const opSearch=value=>{query=value;refreshTable()};
const globals={go,openForm,openGenerate,pay,removeItem,closeDialog,saveSettings,downloadBackup,downloadCSV,opSearch,setFeeFilter,openMeetingCosts,payMeetingShare,updateMeetingPreview,openMemberSheet};
Object.assign(window,globals);

start();
return ()=>{active=false;for(const k of Object.keys(globals))if(window[k]===globals[k])delete window[k];}
}
