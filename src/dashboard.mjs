import {getDevicePush,activateDevicePush,deactivateDevicePush,testDevicePush,resumeDevicePush} from './push-client.mjs';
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

const TRAIL_PRESENT_POINTS=60, TRAIL_ABSENT_POINTS=40;
export function calculateTrailPoints(trail,memberId){
 if(!['Agendada','Realizada'].includes(trail.status))return 0;
 if(trail.attendees?.includes(memberId))return TRAIL_PRESENT_POINTS;
 if(trail.registrations?.some(r=>r.memberId===memberId))return TRAIL_ABSENT_POINTS;
 return 0;
}
const trailRuleText='Pontuação automática ao salvar: '+TRAIL_PRESENT_POINTS+' pontos com presença confirmada ou '+TRAIL_ABSENT_POINTS+' pontos por inscrição confirmada sem presença. Não são cumulativos. Trilhas canceladas não pontuam.';

// Extrato derivado das confirmações salvas: uma linha por integrante e atividade.
// O mesmo extrato alimenta o ranking, evitando duplicar créditos em cada edição.
export function buildPointHistory({trails=[],meetings=[],points=[],settings={}}){
 const history=points.map(p=>({...p,source:'manual',reason:'Lançamento manual'}));
 for(const t of trails){
  const members=new Set([...(t.attendees||[]),...(t.registrations||[]).map(r=>r.memberId)]);
  for(const memberId of members){
   const value=calculateTrailPoints(t,memberId);
   if(value>0)history.push({id:'auto:trail:'+t.id+':'+memberId,activityId:t.id,memberId,title:t.title,date:t.date,value,source:'trail',reason:value===TRAIL_PRESENT_POINTS?'Presença confirmada':'Inscrição confirmada'});
  }
 }
 const meetingPoints=Number(settings.meetingPoints||0);
 if(Number.isFinite(meetingPoints)&&meetingPoints>0)for(const t of meetings){
  if(t.status!=='Realizada')continue;
  for(const memberId of new Set(t.attendees||[]))history.push({id:'auto:meeting:'+t.id+':'+memberId,activityId:t.id,memberId,title:t.title,date:t.date,value:meetingPoints,source:'meeting',reason:'Presença em reunião'});
 }
 return history.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(a.id).localeCompare(String(b.id)));
}

/* Extrato em regime de caixa: somente movimentos recebidos/pagos. */
export function cashPaymentDate(value){
  if(!value)return '';
  const d=new Date(value);
  if(!Number.isFinite(d.getTime()))return '';
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
  const get=k=>parts.find(p=>p.type===k)?.value;
  return get('year')+'-'+get('month')+'-'+get('day');
}
const cashCents=v=>Math.round(Number(v||0)*100);
export function buildCashLedger({transactions=[],fees=[],members=[]}){
  const memberNames=new Map(members.map(m=>[m.id,m.name]));
  const rows=transactions.map(t=>({
    id:t.id,date:t.date||'',title:t.title||'Movimentação',category:t.category||'Sem categoria',
    type:t.is_opening_balance?'Saldo inicial':t.type,
    source:t.is_opening_balance?'opening':t.trail_registration_id?'trail':'manual',
    cents:cashCents(t.amount)
  }));
  for(const f of fees)if(f.status==='Pago'&&cashCents(f.amount)>0)rows.push({
    id:f.id,date:cashPaymentDate(f.paid_at),title:'Mensalidade - '+(memberNames.get(f.memberId)||'Integrante removido')+' ('+f.month+')',
    category:'Mensalidades',type:'Receita',source:'fee',cents:cashCents(f.amount)
  });
  return rows.sort((a,b)=>b.date.localeCompare(a.date)||String(a.id).localeCompare(String(b.id)));
}
export function summarizeCash(ledger,period=''){
  // Período vazio = histórico total; YYYY = ano; YYYY-MM = mês.
  const rows=ledger.filter(r=>!period||r.date.startsWith(period));
  const prior=period?ledger.filter(r=>r.date&&r.date<period):[];
  const signed=r=>r.type==='Despesa'?-r.cents:r.cents;
  const total=(rs,fn)=>rs.reduce((s,r)=>s+fn(r),0);
  const opening=total(rows.filter(r=>r.type==='Saldo inicial'),r=>r.cents);
  const income=total(rows.filter(r=>r.type==='Receita'),r=>r.cents);
  const expense=total(rows.filter(r=>r.type==='Despesa'),r=>r.cents);
  const previous=total(prior,signed);
  const categories=Object.entries(rows.filter(r=>r.type!=='Saldo inicial').reduce((acc,r)=>{
    const item=acc[r.category]||(acc[r.category]={income:0,expense:0});
    if(r.type==='Receita')item.income+=r.cents;
    if(r.type==='Despesa')item.expense+=r.cents;
    return acc;
  },Object.create(null))).sort(([a],[b])=>a.localeCompare(b));
  return {rows,opening,income,expense,previous,closing:previous+opening+income-expense,categories,undated:ledger.filter(r=>!r.date).length};
}

/* Central de notificações: avisos derivados de dados já autorizados pelas RLS. */
const dateOnly=/^\d{4}-\d{2}-\d{2}$/;
function shiftDate(day,days){
 const d=new Date(day+'T00:00:00Z');
 d.setUTCDate(d.getUTCDate()+days);
 return d.toISOString().slice(0,10);
}
function validDate(day){if(typeof day!=='string'||!dateOnly.test(day))return false;const d=new Date(day+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===day}
function birthdayInYear(birth,year){
 if(!validDate(birth))return '';
 const day=year+birth.slice(4);
 return validDate(day)?day:birth.slice(5)==='02-29'?year+'-02-28':'';
}
const noticeDate=day=>validDate(day)?day.split('-').reverse().join('/'):'—';
const noticeMoney=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export function buildNotifications({members=[],fees=[],activities=[],announcements=[],events=[]},profile,day=cashPaymentDate(new Date())){
 if(!validDate(day)||!['admin','member'].includes(profile?.role)||(profile.role==='member'&&!profile.memberId))return [];
 const admin=profile.role==='admin',end=shiftDate(day,7),recent=shiftDate(day,-30),year=day.slice(0,4),rows=[];
 const names=new Map(members.map(m=>[m.id,m.name]));
 const own=id=>admin||id===profile.memberId;
 const allowed=e=>e.audience==='group'||(e.audience==='admin'&&admin)||(e.audience==='member'&&own(e.member_id))||(e.audience==='user'&&e.user_id===profile.userId);
 const activeFee=f=>own(f.memberId)&&f.status==='Pendente'&&Number(f.amount)>0;
 const eligibleFee=f=>activeFee(f)&&(!validDate(f.due_date)?f.month<=shiftDate(day,3).slice(0,7):f.due_date<=shiftDate(day,3));
 const todays=events.filter(e=>e.reminder_day===day&&allowed(e)&&
   (e.type!=='fees'||fees.some(f=>f.memberId===e.member_id&&eligibleFee(f))));
 const hasReminder=(type,id)=>todays.some(e=>e.type===type&&e.reminder_ref===id);
 for(const f of fees){
  if(!own(f.memberId)||f.status!=='Pendente'||Number(f.amount)<=0||!/^\d{4}-(0[1-9]|1[0-2])$/.test(f.month))continue;
  const due=validDate(f.due_date)?f.due_date:'';
  if(due?due>end:f.month>day.slice(0,7))continue;
  if(eligibleFee(f)&&hasReminder('fees',f.memberId))continue;
  const state=!due?'pending':due<day?'late':due===day?'today':'soon';
  const title=state==='late'?'Mensalidade em atraso':state==='today'?'Mensalidade vence hoje':state==='soon'?'Mensalidade próxima do vencimento':'Mensalidade pendente';
  rows.push({key:'fee:'+f.id+':'+state+':'+(due||f.month),type:'fees',title,
   message:(admin?(names.get(f.memberId)||'Integrante')+' · ':'')+'Referência '+f.month.slice(5)+'/'+f.month.slice(0,4)+' · '+noticeMoney(f.amount)+(due?' · Vencimento '+noticeDate(due):' · Sem vencimento definido'),
   date:due||f.month+'-01',priority:state==='late'?0:state==='today'?1:2,memberId:f.memberId,month:f.month});
 }
 for(const a of activities){
  if(a.status!=='Agendada'||!validDate(a.date)||a.date<day||a.date>end||!['trails','meetings'].includes(a.kind))continue;
  if(hasReminder(a.kind,a.id))continue;
  const label=a.kind==='trails'?'Trilha':'Reunião',state=a.date===day?'today':'soon';
  rows.push({key:'activity:'+a.id+':'+a.date+':'+state,type:a.kind,title:state==='today'?label+' hoje':label+' nos próximos dias',message:a.title+' · '+noticeDate(a.date)+(a.location?' · '+a.location:''),date:a.date,priority:state==='today'?1:2});
 }
 for(const m of members){
  if(!own(m.id)||m.status!=='Ativo'||!validDate(m.birth))continue;
  for(const y of new Set([year,end.slice(0,4)])){
   const birthday=birthdayInYear(m.birth,y);
   if(!birthday||birthday<day||birthday>end)continue;
   if(hasReminder('birthdays',m.id))continue;
   const state=birthday===day?'today':'soon';
   rows.push({key:'birthday:'+m.id+':'+birthday+':'+state,type:'birthdays',title:state==='today'?(admin?'Aniversário hoje':'Feliz aniversário!'):'Aniversário próximo',message:(admin?m.name:'Seu aniversário')+' · '+noticeDate(birthday),date:birthday,priority:state==='today'?1:3});
  }
 }
 for(const a of announcements){
  if(!validDate(a.date)||a.date<recent||a.date>day)continue;
  rows.push({key:'announcement:'+a.id+':'+a.date,type:'announcements',title:'Comunicado: '+a.title,message:a.message,date:a.date,priority:1});
 }
 for(const e of events){
  const when=cashPaymentDate(e.created_at);
  if(!allowed(e)||!when||when<recent||when>day||!['fees','trails','meetings','birthdays','points','benefits','transactions','test'].includes(e.type))continue;
  if(e.reminder_day&&(!todays.includes(e)||(['meetings','trails'].includes(e.type)&&!activities.some(a=>a.id===e.reminder_ref&&a.status==='Agendada'&&[day,shiftDate(day,1)].includes(a.date)))))continue;
  rows.push({key:'event:'+e.id,type:e.type,title:e.title,message:(admin&&e.audience==='member'?(names.get(e.member_id)||'Integrante')+' · ':'')+e.message,date:when,createdAt:e.created_at,priority:e.type==='test'?-1:1,memberId:e.member_id,month:e.ref_month,event:true,reminder:!!e.reminder_day});
 }
 return rows.sort((a,b)=>(Number(!!b.event)-Number(!!a.event))||(a.event&&b.event?String(b.createdAt).localeCompare(String(a.createdAt)):a.priority-b.priority||(a.type==='announcements'&&b.type==='announcements'?b.date.localeCompare(a.date):a.date.localeCompare(b.date)))||a.key.localeCompare(b.key));
}

/* Relatórios somente de consulta: datas de caixa, referência de mensalidade e
 * data de atividade/lançamento têm significados diferentes. */
export function buildManagementReport(data,period='',day=cashPaymentDate(new Date())){
 if(typeof period!=='string'||(period&&!/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(period))||!validDate(day))throw new Error('Período inválido.');
 const inPeriod=v=>!period||String(v||'').startsWith(period);
 const members=data.members||[],names=new Map(members.map(m=>[m.id,m]));
 const memberName=id=>names.get(id)?.name||'Integrante removido';
 const total=(rows,fn)=>rows.reduce((n,r)=>n+Number(fn(r)||0),0);
 const amounts=rows=>total(rows,r=>cashCents(r.amount));
 const cash=summarizeCash(buildCashLedger(data),period);
 const fees=(data.fees||[]).filter(f=>inPeriod(f.month)).map(f=>({
  ...f,memberName:memberName(f.memberId),cents:cashCents(f.amount),
  reportStatus:f.status==='Pendente'&&validDate(f.due_date)&&f.due_date<day?'Em atraso':f.status
 })).sort((a,b)=>b.month.localeCompare(a.month)||a.memberName.localeCompare(b.memberName,'pt-BR'));
 const paid=fees.filter(f=>f.status==='Pago'),pending=fees.filter(f=>f.status==='Pendente'),late=pending.filter(f=>f.reportStatus==='Em atraso');
 const exempt=fees.filter(f=>f.status==='Isento');
 const overdueByMember=new Map();
 for(const f of late){
  const item=overdueByMember.get(f.memberId)||{id:f.memberId,name:f.memberName,number:names.get(f.memberId)?.rider_number||'',count:0,cents:0,months:[],oldest:f.due_date};
  item.count++;item.cents+=f.cents;item.months.push(f.month);if(f.due_date<item.oldest)item.oldest=f.due_date;
  overdueByMember.set(f.memberId,item);
 }
 const debts=[...overdueByMember.values()].sort((a,b)=>b.cents-a.cents||a.name.localeCompare(b.name,'pt-BR'));
 const history=buildPointHistory(data).filter(p=>inPeriod(p.date));
 const totals=new Map(members.map(m=>[m.id,{id:m.id,name:m.name,number:m.rider_number||'',status:m.status,points:0,trailPresent:0,trailRegistered:0,meetingPoints:0,manual:0}]));
 for(const h of history){
  const r=totals.get(h.memberId);if(!r)continue;
  r.points+=Number(h.value||0);
  if(h.source==='trail'){if(h.value===TRAIL_PRESENT_POINTS)r.trailPresent++;else if(h.value===TRAIL_ABSENT_POINTS)r.trailRegistered++}
  else if(h.source==='meeting')r.meetingPoints+=Number(h.value||0);
  else r.manual+=Number(h.value||0);
 }
 const ranking=[...totals.values()].sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name,'pt-BR'));
 const trails=(data.trails||[]).filter(t=>inPeriod(t.date)).map(t=>{
  const registrations=t.registrations||[],present=new Set(t.attendees||[]),registered=new Set(registrations.map(r=>r.memberId));
  const isPaid=registrations.filter(r=>!!r.paid_at);
  return {id:t.id,title:t.title,date:t.date,location:t.location||'',status:t.status,registered:registered.size,present:present.size,
   absent:[...registered].filter(id=>!present.has(id)).length,paidCount:isPaid.length,
   pending:registrations.filter(r=>!r.paid_at&&r.amount!=null&&Number(r.amount)>0&&t.status!=='Cancelada').length,
   undefinedAmount:registrations.filter(r=>!r.paid_at&&r.amount==null&&t.status!=='Cancelada').length,
   paidByGroup:amounts(isPaid.filter(r=>r.payer==='Grupo')),paidByMember:amounts(isPaid.filter(r=>r.payer==='Integrante')),
   paidUndefined:amounts(isPaid.filter(r=>!r.payer))};
 }).sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title,'pt-BR'));
 const meetings=(data.meetings||[]).filter(t=>inPeriod(t.date)).map(t=>{
  const attendance=t.attendanceRecords||[],present=new Set(t.attendees||attendance.map(r=>r.memberId)).size;
  const guests=total(attendance,r=>r.guest_count),ready=!!t.split_enabled&&Number(t.split_total)>0&&attendance.length>0;
  return {id:t.id,title:t.title,date:t.date,location:t.location||'',status:t.status,present,guests,people:present+guests,
   split:!t.split_enabled?'Sem rateio':ready?'Definido':'A definir',
   splitTotal:ready?cashCents(t.split_total):0,
   paid:ready?total(attendance.filter(r=>!!r.share_paid_at),r=>cashCents(r.share_amount)):0,
   pending:ready?total(attendance.filter(r=>!r.share_paid_at),r=>cashCents(r.share_amount)):0};
 }).sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title,'pt-BR'));
 return {period,day,cash,fees:{rows:fees,paid:amounts(paid),paidCount:paid.length,pending:amounts(pending),pendingCount:pending.length,
  overdue:amounts(late),overdueCount:late.length,exemptCount:exempt.length,debts,noDue:pending.filter(f=>!validDate(f.due_date)).length},
  members:{total:members.length,active:members.filter(m=>m.status==='Ativo').length,exempt:members.filter(m=>m.status==='Ativo'&&m.fee_exempt).length},
  ranking,history,trails,meetings};
}


export function initializeDashboard(supabase, profile){
let active=true;
resumeDevicePush();
const role=profile.role;
const writable=k=>role==='admin';
const $=s=>document.querySelector(s), uid=()=>crypto.randomUUID(), today=()=>cashPaymentDate(new Date()), month=()=>today().slice(0,7);
const base={members:[],fees:[],transactions:[],trails:[],meetings:[],points:[],benefits:[],announcements:[],checkins:[],trailRegistrations:[],settings:{fee:40,due_day:'',name:'Trilheiros Os Preparados',meetingPoints:''}};
let data=structuredClone(base);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});const date=v=>v?v.split('-').reverse().join('/'):'—';const name=id=>data.members.find(m=>m.id===id)?.name||'Integrante removido';const sum=(arr,fn)=>arr.reduce((a,b)=>a+Number(fn(b)||0),0);const monthName=m=>{if(!m)return '—';return m.slice(5)+'/'+m.slice(0,4)};let page=new URLSearchParams(window.location?.search||"").get('open')==='notifications'?'notifications':'dashboard',query='',feeMonth=month(),feeStatus='',feeMember='',selectedMemberId=null,cashYear='',cashMonth='',cashSource='',cashType='',cashCategory='',reportYear=month().slice(0,4),reportMonth=month().slice(5),reportType='all';
const allPages=[['PRINCIPAL',[['dashboard','▥','Visão geral'],['notifications','◉','Notificações'],['members','♙','Integrantes'],['fees','▤','Mensalidades'],['transactions','◈','Financeiro']]],['ATIVIDADES',[['trails','▲','Trilhas'],['meetings','▦','Reuniões'],['checkins','▧','Check-in'],['points','★','Pontuação e ranking'],['benefits','◇','Benefícios']]],['GRUPO',[['announcements','◉','Comunicados'],['birthdays','♧','Aniversariantes'],['reports','▣','Relatórios'],['settings','⚙','Configurações'],['users','♙','Administração de usuários'],['account','◉','Minha conta']]]];
const allowed=role==='admin'?null:['dashboard','notifications','members','fees','trails','meetings','checkins','points','benefits','announcements','account'];
const pages=allowed?allPages.map(([g,items])=>[g,items.filter(([id])=>allowed.includes(id))]).filter(x=>x[1].length):allPages;
function titleOf(p){return pages.flatMap(x=>x[1]).find(x=>x[0]===p)?.[2]||p}
function nav(){ $('#nav').innerHTML=pages.map(([group,items])=>'<div class="nav-title">'+group+'</div><div class="nav">'+items.map(([id,ic,t])=>'<button class="'+(page===id?'active':'')+'" onclick="go(\''+id+'\')"><span class="ic">'+ic+'</span>'+t+(id==='notifications'?'<span class="notice-nav-count" id="notice-nav-count" hidden></span>':'')+'</button>').join('')+'</div>').join('');$('#crumb').textContent=titleOf(page)}
function go(p){if(allowed&&!allowed.includes(p))return;page=p;selectedMemberId=null;query='';$('#side').classList.remove('open');render();if(p==='users')void refreshUsers();if(p==='notifications')void refreshNotifications();if(p==='notifications'||p==='account')void refreshDevicePush();window.scrollTo(0,0)}
function toast(s){const el=$('#toast');if(!active||!el)return;el.textContent=s;el.hidden=false;clearTimeout(window.tt);window.tt=setTimeout(()=>el.hidden=true,2600)}
function head(t,sub,actions=''){return '<div class="heading"><div><h1>'+t+'</h1><p class="sub">'+sub+'</p></div><div class="actions">'+actions+'</div></div>'}
function button(t,action,cls=''){return '<button class="btn '+cls+'" onclick="'+action+'">'+t+'</button>'}
function empty(t,sub,action=''){return '<div class="empty"><span class="empty-icon">◇</span><b>'+t+'</b><p>'+sub+'</p>'+action+'</div>'}
function tag(t,cls='neutral'){return '<span class="tag '+cls+'">'+esc(t)+'</span>'}
function metric(t,v,ic,desc,cl=''){return '<div class="metric"><span class="metric-icon">'+ic+'</span><div class="metric-label">'+t+'</div><strong class="'+cl+'">'+v+'</strong><small>'+desc+'</small></div>'}
function table(headers,rows){return '<div class="table-wrap"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function editBtns(k,id){if(!writable(k))return '';return '<div class="actions">'+button('Editar',"openForm('"+k+"','"+id+"')",'secondary sm')+button('Excluir',"removeItem('"+k+"','"+id+"')",'danger sm')+'</div>'}
function records(k){if(k==='fees')return filteredFees();return (k==='points'?buildPointHistory(data):data[k]).filter(x=>!query||JSON.stringify(x).toLowerCase().includes(query.toLowerCase())||name(x.memberId).toLowerCase().includes(query.toLowerCase()))}
function searchBox(){return '<input class="search" aria-label="Buscar registros" placeholder="Buscar registros..." value="'+esc(query)+'" oninput="opSearch(this.value)">'}
function refreshTable(){if(page==='users'){const list=$('#records');if(list)list.innerHTML=userRows();if($('#users-count'))$('#users-count').textContent=filteredUserRows().length+' registro(s)';return}const list=$('#records');if(list)list.innerHTML=recordBody();if(page==='transactions'&&$('#cash-count'))$('#cash-count').textContent=filteredCashRows().length+' registro(s)';if(page==='fees'&&$('#fee-count'))$('#fee-count').textContent=filteredFees().length+' registro(s)';if(page==='points'&&$('#points-count'))$('#points-count').textContent=records('points').length+' registro(s)'}
function amountBalance(){return summarizeCash(buildCashLedger(data)).closing/100}
const cashSourceLabels={manual:'Manual',fee:'Mensalidade',trail:'Inscrição paga pelo grupo',opening:'Saldo inicial'};
function cashPeriod(){return cashYear+(cashYear&&cashMonth?'-'+cashMonth:'')}
function cashSummary(){return summarizeCash(buildCashLedger(data),cashPeriod())}
function cashPeriodLabel(){return cashYear?(cashMonth?monthName(cashPeriod()):cashYear):'Todos os períodos'}
function filteredCashRows(){
 const q=query.trim().toLowerCase();
 return cashSummary().rows.filter(r=>(!cashSource||r.source===cashSource)&&(!cashType||r.type===cashType)&&(!cashCategory||r.category===cashCategory)&&(!q||[r.title,r.category,r.type,cashSourceLabels[r.source],r.date,date(r.date)].join(' ').toLowerCase().includes(q)));
}
function cashRows(){
 const rows=filteredCashRows();
 return rows.length?table(['Data','Descrição','Categoria','Origem','Tipo','Valor','Ações'],rows.map(r=>[
   date(r.date),esc(r.title),esc(r.category),esc(cashSourceLabels[r.source]),tag(r.type,r.type==='Receita'?'ok':r.type==='Despesa'?'no':'neutral'),
   money(r.cents/100),r.source==='manual'?editBtns('transactions',r.id):r.source==='opening'?button('Alterar','openCashOpening()','secondary sm'):r.source==='trail'?tag('Inscrição vinculada','neutral'):tag('Baixa da mensalidade','neutral')
 ])):empty('Nenhuma movimentação encontrada','Altere os filtros ou registre uma movimentação.');
}
function cashFilter(label,k,value,options,disabled=false){
 return '<div class="field"><label for="cash-'+k+'">'+label+'</label><select id="cash-'+k+'" onchange="setCashFilter(\''+k+'\',this.value)" '+(disabled?'disabled':'')+'>'+options.map(([v,t])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></div>';
}
function setCashFilter(k,v){
 if(role!=='admin')return;
 if(k==='year'){cashYear=v;if(!v)cashMonth=''}
 else if(k==='month')cashMonth=cashYear?v:'';
 else if(k==='source')cashSource=v;
 else if(k==='type')cashType=v;
 else if(k==='category')cashCategory=v;
 if(k==='year'||k==='month'){cashCategory='';}
 render();
}
function cashCurrentMonth(){if(role!=='admin')return;cashYear=month().slice(0,4);cashMonth=month().slice(5);cashCategory='';render()}
function cashAllPeriods(){if(role!=='admin')return;cashYear='';cashMonth='';cashCategory='';render()}
function cashPage(){
 const ledger=buildCashLedger(data),s=cashSummary(),period=cashPeriodLabel();
 const years=[...new Set([today().slice(0,4),cashYear,...ledger.map(r=>r.date.slice(0,4))].filter(Boolean))].sort().reverse();
 const months=Array.from({length:12},(_,i)=>[String(i+1).padStart(2,'0'),new Intl.DateTimeFormat('pt-BR',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2020,i,1)))]);
 const categories=[...new Set(s.rows.map(r=>r.category))].sort((a,b)=>a.localeCompare(b));
 const opening=data.transactions.find(t=>t.is_opening_balance);
 return head('Financeiro','Acompanhe o caixa geral do grupo.',button('Saldo inicial','openCashOpening()','secondary')+button('+ Nova movimentação',"openForm('transactions')"))+
 '<div class="panel cash-panel"><div class="panel-head"><h2>Fechamento do período</h2><span class="faint">'+esc(period)+'</span></div><div class="cash-period-controls no-print"><div class="cash-filters">'+cashFilter('Ano','year',cashYear,[['','Todos os anos'],...years.map(y=>[y,y])])+cashFilter('Mês','month',cashMonth,[['','Todos os meses'],...months],!cashYear)+'</div><div class="actions">'+button('Mês atual','cashCurrentMonth()','secondary sm')+button('Todo o histórico','cashAllPeriods()','secondary sm')+'</div></div>'+
 '<div class="stats cash-stats">'+metric('Saldo anterior',money(s.previous/100),'◈','Antes do período')+metric('Saldo inicial no período',money(s.opening/100),'◈',opening?'Referência: '+date(opening.date):'Não configurado')+metric('Receitas',money(s.income/100),'+','Inclui mensalidades recebidas','green')+metric('Despesas',money(s.expense/100),'−','Inclui inscrições pagas pelo grupo','red')+metric('Saldo final',money(s.closing/100),'◈','Fechamento calculado',s.closing<0?'red':'green')+'</div>'+
 (s.undated?'<p class="form-help cash-warning">'+s.undated+' movimentação(ões) sem data. Aparecem somente no histórico total; corrija a data na origem para incluí-las no fechamento de um mês ou ano.</p>':'')+
 '<div class="actions no-print">'+button('CSV do período','downloadCSV()','secondary')+button('Imprimir / PDF','printCash()','secondary')+'</div></div>'+
 '<div class="panel cash-panel"><div class="panel-head"><h2>Extrato do caixa</h2></div><p class="form-help">Mensalidades entram pela data do pagamento. Rateios de reuniões e inscrições pagas pelo próprio integrante ficam fora do caixa.</p>'+
 '<div class="cash-filters no-print">'+cashFilter('Origem','source',cashSource,[['','Todas'],...Object.entries(cashSourceLabels)])+cashFilter('Tipo','type',cashType,[['','Todos'],...['Receita','Despesa','Saldo inicial'].map(t=>[t,t])])+cashFilter('Categoria','category',cashCategory,[['','Todas'],...categories.map(c=>[c,c])])+'</div>'+
 '<div class="toolrow">'+searchBox()+'<span id="cash-count" class="faint">'+filteredCashRows().length+' registro(s)</span></div><div id="records">'+cashRows()+'</div></div>'+
 '<div class="panel cash-panel"><div class="panel-head"><h2>Resumo por categoria</h2></div>'+(s.categories.length?table(['Categoria','Receitas','Despesas'],s.categories.map(([c,v])=>[esc(c),money(v.income/100),money(v.expense/100)])):empty('Sem receitas ou despesas no período','O saldo inicial não é contabilizado como receita.'))+'</div>';
}
function openCashOpening(){
 if(role!=='admin')return;
 const o=data.transactions.find(t=>t.is_opening_balance);
 showDialog('Saldo inicial do caixa','<div class="form-grid">'+field('Valor existente (R$)','opening_amount','number',o?.amount??0)+field('Data de referência','opening_date','date',o?.date||today())+'<div class="field wide"><p class="form-help">Informe apenas o dinheiro que já existia no caixa e que não está registrado em outras movimentações. A data determina quando esse saldo entra no extrato. Salve com valor zero para remover o saldo inicial.</p></div></div>',async fd=>{
   const amount=Number(fd.get('opening_amount')),date=String(fd.get('opening_date')||'');
   if(!Number.isFinite(amount)||amount<0||amount>9999999999.99||Math.abs(amount*100-Math.round(amount*100))>0.0001||(!date&&amount>0))throw new Error('Informe um saldo e uma data válidos.');
   const {error}=await supabase.rpc('save_cash_opening',{p_amount:amount,p_date:date||null});ensure(error);
   await afterMutation('Saldo inicial atualizado.');
 });
}
function printCash(){
 if(role!=='admin')return;
 // O fechamento exporta o período inteiro, não somente o resultado da busca.
 const old=[query,cashSource,cashType,cashCategory];
 query=cashSource=cashType=cashCategory='';render();
 try{window.print()}finally{[query,cashSource,cashType,cashCategory]=old;render()}
}

let noticeSource={members:[],fees:[],activities:[],announcements:[],events:[]},noticeReads=new Set(),noticeReady=false,noticeSyncError='',noticeLoading=false,noticeBusy=false,noticeEpoch=0,noticeFilter='all',noticeType='',noticeEventsReady=false;
let renderedNotices=[];
let pushState=null,pushBusy=false,pushChecking=false,pushMessage='';
function pushPanel(management=false){
 const state=pushState;
 if(!management&&(!state||state.enabled))return '';
 let status=state?.install?'No iPhone, abra no Safari, toque em Compartilhar → Adicionar à Tela de Início. Abra pelo novo ícone.':state?.denied?'Permissão bloqueada. Libere em Ajustes → Notificações → Os Preparados.':state&&!state.supported?'Este navegador não oferece notificações push.':state?.enabled?'Ativadas neste aparelho.':'Ative para receber avisos na tela bloqueada, mesmo com o aplicativo fechado.';
 let actions=state?.supported&&!state.install&&!state.denied?(state.enabled?button('Testar neste aparelho','manageDevicePush(\'test\')','secondary')+button('Desativar','manageDevicePush(\'disable\')','secondary'):button('Ativar notificações','manageDevicePush(\'enable\')')):'';
 if(pushBusy)actions='<span class="faint">Aguarde…</span>';
 return '<div class="panel push-panel"><div><h2>Notificações no celular</h2><p class="sub">'+esc(status)+'</p>'+(pushMessage?'<p role="status" class="form-help">'+esc(pushMessage)+'</p>':'')+'</div><div class="actions">'+actions+'</div></div>';
}
async function refreshDevicePush(){
 if(!active||pushBusy||pushChecking)return;
 pushChecking=true;
 try{const result=await getDevicePush(supabase,profile.userId);if(!active||pushBusy)return;pushState=result}
 catch(e){if(!active||pushBusy)return;pushMessage=errorMessage(e);if(!pushState)pushState={supported:true,enabled:false}}
 finally{pushChecking=false;if(active&&(page==='notifications'||page==='account'))render()}
}
async function manageDevicePush(action){
 if(pushBusy||!active)return;
 pushBusy=true;pushMessage='';
 try{
  const task=action==='enable'?activateDevicePush(supabase,profile.userId):action==='disable'?deactivateDevicePush(supabase,{userId:profile.userId}):testDevicePush(supabase);
  if(page==='notifications'||page==='account')render();
  const result=await task;if(!active)return;
  if(action==='enable'){
   pushState={supported:true,enabled:true};
   pushMessage=result.testAccepted===false?'Notificações ativadas, mas o teste não foi confirmado. Tente novamente em Minha conta.':result.testAccepted?'Notificações ativadas! Teste aceito pelo serviço de push.':'Notificações já estavam ativadas.';
   toast(pushMessage);
  }
  else if(action==='disable'){pushState={supported:true,enabled:false};pushMessage='Notificações desligadas neste aparelho.'}
  else pushMessage='Teste aceito pelo serviço de push. Confira a notificação neste aparelho.';
 }catch(e){if(active){pushMessage=errorMessage(e);toast(pushMessage)}}
 finally{pushBusy=false;if(active&&(page==='notifications'||page==='account'))render()}
}
const noticeTypes={fees:'Mensalidades',trails:'Trilhas',meetings:'Reuniões',birthdays:'Aniversários',announcements:'Comunicados',points:'Pontuação',benefits:'Benefícios',transactions:'Financeiro',test:'Testes'};
const noticeIcons={fees:'▤',trails:'▲',meetings:'▦',birthdays:'♧',announcements:'◉',points:'★',benefits:'◇',transactions:'◈',test:'✓'};
function currentNotices(){return buildNotifications(noticeSource,profile,today())}
function unreadNotices(){return currentNotices().filter(n=>!noticeReads.has(n.key))}
function updateNoticeBadge(){
 const count=unreadNotices().length,badge=$('#notice-badge'),navBadge=$('#notice-nav-count');
 for(const el of [badge,navBadge])if(el){el.textContent=count>99?'99+':String(count);el.hidden=!count}
}
function setNoticeFilter(k,v){
 if(k==='read')noticeFilter=v;
 else if(k==='type')noticeType=v;
 if(page==='notifications')render();
}
function notificationRows(){
 return currentNotices().filter(n=>(!noticeType||n.type===noticeType)&&(noticeFilter==='all'||(noticeFilter==='read'?noticeReads.has(n.key):!noticeReads.has(n.key))));
}
function notificationsPage(){
 const all=currentNotices(),unread=unreadNotices(),rows=notificationRows();
 renderedNotices=all;
 const selectFilter=(label,key,value,opts)=>'<div class="field"><label for="notification-'+key+'">'+label+'</label><select id="notification-'+key+'" onchange="setNoticeFilter(\''+key+'\',this.value)">'+opts.map(([v,t])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></div>';
 const actions=(role==='admin'&&noticeEventsReady?button('Enviar teste','openNotificationTest()','secondary'):'')+button('Atualizar','refreshNotifications()','secondary')+(noticeReady&&unread.length?button('Marcar todas como lidas','markAllNotices()'):'');
 return head('Notificações','Confira os lembretes e comunicados do grupo.',actions)+pushPanel()+
 '<div class="stats notice-stats">'+metric('Não lidas',unread.length,'◉','Avisos atuais')+metric('Avisos atuais',all.length,'◇','Lembretes e comunicados')+'</div>'+
 (noticeSyncError?'<div class="notice notice-notification-error">'+esc(noticeSyncError)+'</div>':'')+
 '<div class="panel"><div class="panel-head"><h2>Central de avisos</h2><span class="faint">'+(noticeLoading?'Atualizando…':rows.length+' aviso(s)')+'</span></div>'+
 '<div class="notice-filters">'+selectFilter('Situação','read',noticeFilter,[['all','Todos'],['unread','Não lidas'],['read','Lidas']])+selectFilter('Tipo','type',noticeType,[['','Todos os tipos'],...Object.entries(noticeTypes)])+'</div>'+
 (rows.length?'<div class="notification-list">'+rows.map(n=>{
  const read=noticeReads.has(n.key);
  // O índice se refere à lista atual; os IDs reais não são interpolados em onclick.
  const i=all.findIndex(r=>r.key===n.key);
  return '<article class="notification-row '+(!read?'notification-unread':'')+'"><span class="notification-icon">'+noticeIcons[n.type]+'</span><div class="notification-text"><div class="notification-meta">'+esc(noticeTypes[n.type])+' · '+date(n.date)+(n.reminder?' · Lembrete':n.event?' · Lançamento':'')+(read?'':' · Não lida')+'</div><b>'+esc(n.title)+'</b><p>'+esc(n.message)+'</p></div><div class="actions">'+(n.type==='test'||(n.reminder&&n.type==='birthdays'&&role==='member')?'':button('Ver',"openNotice("+i+")",'secondary sm'))+(!read&&noticeReady?button('Marcar como lida',"markNotice("+i+")",'link sm'):'')+'</div></article>';
 }).join('')+'</div>':empty('Nenhum aviso encontrado',noticeLoading?'Aguarde a atualização.':'Você não possui avisos para estes filtros.'))+'</div>'+
 '<p class="form-help">Avisos programados às 8h (Brasília): mensalidades a partir de 3 dias antes do vencimento até a baixa; reuniões, trilhas e aniversários na véspera e no dia. Novos lançamentos e comunicados aparecem por 30 dias. A central também antecipa vencimentos e atividades em até 7 dias. Para receber no celular, ative as notificações em cada aparelho.</p>';
}
async function readMarkers(){
 const keys=new Set();
 for(let from=0;;from+=500){
  const {data:rows,error}=await supabase.from('notification_reads').select('notice_key').order('notice_key',{ascending:true}).range(from,from+499);
  ensure(error);
  for(const r of rows)keys.add(r.notice_key);
  if(rows.length<500)return keys;
 }
}
async function loadNoticeEvents(){
 const since=new Date(Date.now()-31*86400000).toISOString(),out=[];
 for(let from=0;;from+=500){
  const {data:rows,error}=await supabase.from('notification_events').select('*').gte('created_at',since).order('id',{ascending:true}).range(from,from+499);
  ensure(error);out.push(...rows);if(rows.length<500)return out;
 }
}
function noticeErrors(reads,events){
 return [reads.error?'Leituras indisponíveis. Confira a migração 12.':'',events.error?'Avisos de lançamento indisponíveis. Confira a migração 13.':''].filter(Boolean).join(' ');
}
function openNotificationTest(){
 if(role!=='admin'||!noticeEventsReady)return;
 const choices=[['self','Somente minha conta'],...data.members.map(m=>[m.id,m.name+' · Nº '+(m.rider_number||'—')])];
 // O servidor valida se o destinatário realmente possui uma conta ativa.
 showDialog('Enviar notificação de teste','<div class="form-grid">'+select('Destinatário','recipient',choices,'self',true,true)+'<div class="field wide"><p class="form-help">Selecione sua própria conta ou um integrante com acesso ativo. O teste não movimenta o caixa, não lança pontos e não cria atividades.</p></div></div>',async fd=>{
  const recipient=fd.get('recipient');
  if(!recipient)throw new Error('Selecione o destinatário.');
  const memberId=recipient==='self'?null:recipient;
  const {error}=await supabase.rpc('send_test_notification',{p_member_id:memberId});ensure(error);
  closeDialog();noticeFilter='all';noticeType='';
  await loadData();toast('Teste registrado. Confira a central e os aparelhos com push ativado.');
 });
}
async function refreshNotifications(){
 if(!active||noticeLoading||noticeBusy)return;
 noticeLoading=true;const epoch=++noticeEpoch;
 if(page==='notifications')render();
 try{
  const [members,fees,activities,announcements,reads,events]=await Promise.all([
   allRows('members'),allRows('fees'),allRows('activities'),allRows('announcements'),
   readMarkers().then(keys=>({keys})).catch(()=>({error:true})),
   loadNoticeEvents().then(rows=>({rows})).catch(()=>({error:true}))
  ]);
  if(!active||epoch!==noticeEpoch)return;
  noticeSource={members,fees,activities,announcements,events:events.rows||[]};
  noticeReady=!reads.error;noticeEventsReady=!events.error;
  if(reads.keys)noticeReads=reads.keys;
  noticeSyncError=noticeErrors(reads,events);
 }catch{if(active&&epoch===noticeEpoch)noticeSyncError='Não foi possível atualizar os avisos. Confira a conexão e tente novamente.'}
 finally{noticeLoading=false;if(active){updateNoticeBadge();if(page==='notifications')render()}}
}
async function markNoticeKeys(keys){
 if(!active||!noticeReady||noticeBusy||!keys.length)return;
 noticeBusy=true;
 // Invalida uma consulta antiga que poderia restaurar marcadores desatualizados.
 ++noticeEpoch;
 try{
  for(let i=0;i<keys.length;i+=200){
   const chunk=keys.slice(i,i+200),{error}=await supabase.rpc('mark_notifications_read',{p_keys:chunk});
   ensure(error);
   if(!active)return;
   chunk.forEach(k=>noticeReads.add(k));
  }
 }catch(e){toast(errorMessage(e))}
 finally{noticeBusy=false;if(active){updateNoticeBadge();if(page==='notifications')render()}}
}
async function markNotice(index){const n=renderedNotices[index];if(n)await markNoticeKeys([n.key])}
async function markAllNotices(){await markNoticeKeys(unreadNotices().map(n=>n.key))}
async function openNotice(index){
 const n=renderedNotices[index];if(!n)return;
 if(!noticeReads.has(n.key))await markNoticeKeys([n.key]);
 if(!active)return;
 try{await loadData()}catch{toast('Não foi possível atualizar os registros. Confira a conexão.')}
 if(!active)return;
 if(n.type==='test')return;
 if(n.type==='fees'){feeMonth=n.reminder?'':(n.month||month());feeMember=role==='admin'?n.memberId:'';feeStatus='';go('fees')}
 else go(n.type==='birthdays'&&role!=='admin'?'members':n.type);
}

/* Administração de contas de integrantes. A autorização real é validada novamente no servidor. */
let userAccounts=null,userAccountsLoading=false,userAccountsError='',userFilter='',userBusy=false,credentialDialog=false;
async function usersApi(body){
 if(role!=='admin')throw new Error('Acesso restrito.');
 const {data:sessionData,error:sessionError}=await supabase.auth.getSession();
 if(sessionError||!sessionData?.session?.access_token)throw new Error('Entre novamente no sistema.');
 const headers={Authorization:'Bearer '+sessionData.session.access_token};
 if(body)headers['Content-Type']='application/json';
 const result=await fetch('/api/admin/users',{method:body?'POST':'GET',headers,cache:'no-store',...(body?{body:JSON.stringify(body)}:{})});
 let payload;try{payload=await result.json()}catch{throw new Error('API de usuários indisponível. Confira o deploy.')}
 if(!result.ok)throw new Error(payload.error||'Não foi possível concluir.');
 return payload;
}
async function refreshUsers(){
 if(role!=='admin'||userAccountsLoading)return;
 userAccountsLoading=true;userAccountsError='';if(page==='users')render();
 try{
  const result=await usersApi();
  if(!Array.isArray(result.accounts))throw new Error('Resposta inválida do servidor.');
  if(active)userAccounts=result.accounts;
 }catch(e){if(active){userAccounts=null;userAccountsError=e.message||'Não foi possível carregar as contas.'}}
 finally{userAccountsLoading=false;if(active&&page==='users')render()}
}
function userMemberRows(){
 const accountMap=new Map((userAccounts||[]).map(a=>[a.memberId,a]));
 return data.members.map(member=>({member,account:accountMap.get(member.id)}));
}
function userState({account}){return !account?'Sem acesso':account.role==='admin'?'Administrador':account.active?'Ativo':'Bloqueado'}
function filteredUserRows(){
 const q=query.trim().toLowerCase();
 return userMemberRows().filter(row=>{
  return (!userFilter||userState(row)===userFilter)&&(!q||[row.member.name,row.member.rider_number,row.account?.email,userState(row)].join(' ').toLowerCase().includes(q));
 });
}
function setUserFilter(value){if(role!=='admin')return;userFilter=value;render()}
function userRows(){
 if(!userAccounts)return empty('Contas indisponíveis','Carregue os usuários para continuar.');
 const rows=filteredUserRows();
 return rows.length?table(['Integrante','Número','E-mail de acesso','Situação da conta','Ações'],rows.map(row=>{
  const {member:m,account:a}=row,state=userState(row);
  let actions='';
  if(!a)actions=button('Criar acesso',"openUserCreate('"+m.id+"')",'sm');
  else if(a.role==='member')actions='<div class="actions">'+button('Redefinir senha',"resetUserPassword('"+m.id+"')",'secondary sm')+button(a.active?'Bloquear':'Liberar',"setUserAccess('"+m.id+"',"+(!a.active)+")",a.active?'danger sm':'sm')+'</div>';
  else actions='<span class="faint">Gerenciado no Supabase</span>';
  return [esc(m.name),esc(m.rider_number||'—'),esc(a?.email||'—'),tag(state,state==='Ativo'?'ok':state==='Bloqueado'?'no':'neutral'),actions];
 })):empty('Nenhum integrante encontrado','Cadastre integrantes ou altere a busca.');
}
function usersPage(){
 if(role!=='admin')return '';
 const heading=head('Administração de usuários','Crie e controle o acesso individual dos integrantes.',button('Atualizar','refreshUsers()','secondary')+(userAccounts&&userMemberRows().some(r=>!r.account)?button('+ Criar acesso','openUserCreate()'):''));
 if(userAccountsLoading)return heading+'<div class="panel loading">Carregando contas…</div>';
 if(userAccountsError)return heading+'<div class="panel"><h2>Não foi possível carregar as contas</h2><p class="form-help user-error">'+esc(userAccountsError)+'</p>'+button('Tentar novamente','refreshUsers()','secondary')+'</div>';
 if(!userAccounts)return heading+'<div class="panel">'+button('Carregar contas','refreshUsers()')+'</div>';
 const rows=userMemberRows();
 return heading+'<div class="stats user-stats">'+metric('Contas ativas',rows.filter(r=>r.account?.role==='member'&&r.account.active).length,'♙','Integrantes com acesso')+metric('Sem acesso',rows.filter(r=>!r.account).length,'◇','Aguardando criação')+metric('Bloqueados',rows.filter(r=>r.account?.role==='member'&&!r.account.active).length,'×','Acesso desativado')+'</div>'+
 '<div class="panel"><div class="panel-head"><h2>Contas dos integrantes</h2></div><div class="toolrow">'+searchBox()+'<select class="user-filter" aria-label="Filtrar situação da conta" onchange="setUserFilter(this.value)">'+[['','Todas as situações'],['Ativo','Ativo'],['Sem acesso','Sem acesso'],['Bloqueado','Bloqueado'],['Administrador','Administrador']].map(([v,t])=>'<option value="'+esc(v)+'" '+(v===userFilter?'selected':'')+'>'+t+'</option>').join('')+'</select><span class="faint" id="users-count">'+filteredUserRows().length+' registro(s)</span></div><div id="records">'+userRows()+'</div></div>'+
 '<p class="form-help">Bloquear uma conta retira o acesso aos dados e não exclui a ficha, os pontos nem o histórico. A situação de acesso é independente da situação do cadastro. Contas de administradores são gerenciadas diretamente no Supabase.</p>';
}
function openUserCreate(memberId){
 if(role!=='admin'||!userAccounts||userBusy)return;
 const eligible=userMemberRows().filter(r=>!r.account).map(r=>[r.member.id,r.member.name+(r.member.rider_number?' · Nº '+r.member.rider_number:'')]);
 if(!eligible.length){toast('Todos os integrantes já possuem acesso.');return}
 showDialog('Criar acesso do integrante','<div class="form-grid">'+select('Integrante','memberId',eligible,memberId||'',true,true)+field('E-mail de acesso','email','email','',true,true)+'<div class="field wide"><p class="form-help">Confira o e-mail antes de salvar. A conta será criada com uma senha forte gerada pelo sistema, exibida somente uma vez para que você entregue ao integrante em particular.</p></div></div>',async fd=>{
  if(userBusy)return;
  userBusy=true;
  try{
   const result=await usersApi({action:'create',memberId:fd.get('memberId'),email:String(fd.get('email')||'').trim()});
   if(!active)return;
   // Depois da criação, mostre as credenciais mesmo que a atualização da lista falhe.
   showUserCredentials('Acesso criado',result);
   await refreshUsers();
  }finally{userBusy=false}
 });
}
function showUserCredentials(title,result){
 if(!active||role!=='admin')return;
 credentialDialog=true;
 $('#dialogTitle').textContent=title;
 $('#form').innerHTML='<div class="form-grid"><div class="field wide"><label for="issued-email">E-mail de acesso</label><input id="issued-email" type="text" readonly value="'+esc(result.email)+'" autocomplete="off"></div><div class="field wide"><label for="issued-password">Senha gerada</label><input id="issued-password" type="text" readonly value="'+esc(result.password)+'" autocomplete="off"></div></div><p class="form-help">Copie a senha agora e envie apenas ao titular por um canal privado. Ela não poderá ser consultada depois. O integrante pode trocá-la em Minha conta.</p><div class="dialog-foot"><button class="btn secondary" type="button" onclick="copyUserPassword()">Copiar senha</button><button class="btn" type="button" onclick="closeDialog()">Concluir</button></div>';
 $('#form').onsubmit=e=>e.preventDefault();
 if(!$('#dialog').open)$('#dialog').showModal();
}
function clearUserCredentials(){
 if(!credentialDialog)return;
 credentialDialog=false;
 const form=$('#form');if(form){form.innerHTML='';form.onsubmit=null}
}
async function copyUserPassword(){
 if(!credentialDialog||!active)return;
 const input=$('#issued-password');if(!input)return;
 try{await navigator.clipboard.writeText(input.value);toast('Senha copiada.')}catch{input.select();toast('Selecione e copie a senha.')}
}
async function setUserAccess(memberId,enabled){
 if(role!=='admin'||!userAccounts||userBusy||!userAccounts.some(a=>a.memberId===memberId&&a.role==='member'))return;
 if(!confirm(enabled?'Liberar o acesso deste integrante?':'Bloquear o acesso deste integrante? O histórico será preservado.'))return;
 userBusy=true;
 try{await usersApi({action:'set_active',memberId,active:enabled});if(active){await refreshUsers();toast(enabled?'Acesso liberado.':'Acesso bloqueado.')}}catch(e){toast(errorMessage(e))}finally{userBusy=false}
}
async function resetUserPassword(memberId){
 if(role!=='admin'||!userAccounts||userBusy||!userAccounts.some(a=>a.memberId===memberId&&a.role==='member'))return;
 if(!confirm('Gerar uma nova senha? A senha anterior deixará de funcionar em novos logins.'))return;
 userBusy=true;
 try{const result=await usersApi({action:'reset_password',memberId});if(active)showUserCredentials('Senha redefinida',result)}catch(e){toast(errorMessage(e))}finally{userBusy=false}
}
function accountPage(){
 return head('Minha conta','Gerencie sua senha e as notificações neste aparelho.')+
 '<div class="panel account-panel"><div class="panel-head"><h2>Segurança da conta</h2></div><div class="list-row"><div><b>'+esc(profile.display_name||'Minha conta')+'</b><small>'+esc(role==='admin'?'Administrador':'Integrante')+'</small></div></div><p class="form-help">Use uma senha exclusiva e não compartilhe suas credenciais com outras pessoas.</p>'+button('Alterar minha senha','openMyPassword()')+'</div>'+pushPanel(true);
}
function openMyPassword(){
 showDialog('Alterar minha senha','<div class="form-grid"><div class="field wide"><label for="current-password">Senha atual</label><input id="current-password" name="current_password" type="password" autocomplete="current-password" required></div><div class="field wide"><label for="new-password">Nova senha (mínimo de 12 caracteres)</label><input id="new-password" name="new_password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></div><div class="field wide"><label for="confirm-password">Confirme a nova senha</label><input id="confirm-password" name="confirm_password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></div></div>',async fd=>{
  const current=String(fd.get('current_password')||''),password=String(fd.get('new_password')||''),confirmation=String(fd.get('confirm_password')||'');
  if(password.length<12||password.length>128||password!==confirmation||password===current||!current)throw new Error('Confira a senha atual e a nova senha; use pelo menos 12 caracteres e confirme corretamente.');
  const {data:auth,error:authError}=await supabase.auth.getUser();
  if(authError||!auth?.user?.email)throw new Error('Entre novamente no sistema.');
  const verified=await supabase.auth.signInWithPassword({email:auth.user.email,password:current});
  if(verified.error||verified.data?.user?.id!==auth.user.id)throw new Error('Não foi possível confirmar a senha atual.');
  const changed=await supabase.auth.updateUser({password});
  if(changed.error)throw new Error('Não foi possível alterar a senha. Confira os requisitos de segurança do Supabase.');
  if(active){closeDialog();$('#form').innerHTML='';toast('Senha alterada com sucesso.')}
 });
}

function rank(){const history=buildPointHistory(data),totals=new Map();for(const p of history)totals.set(p.memberId,(totals.get(p.memberId)||0)+Number(p.value||0));return data.members.map(m=>({name:m.name,id:m.id,points:totals.get(m.id)||0})).sort((a,b)=>b.points-a.points||a.name.localeCompare(b.name))}
function memberDashboard(){
const m=data.members[0], paid=data.fees.filter(f=>f.status==='Pago'), pending=data.fees.filter(f=>f.status==='Pendente'), r=rank()[0];
return head('Minha área','Consulte seus dados, mensalidades e participações.')+'<div class="hero"><div><div class="mini">TRILHEIROS · SÃO JOÃO DO SUL/SC</div><h2>Bem-vindo, '+esc(m?.name||profile.display_name)+'!</h2><p>Acompanhe sua participação no grupo.</p></div></div><div class="stats">'+metric('Minhas mensalidades pagas',money(sum(paid,f=>f.amount)),'▤','Total registrado')+metric('Minhas pendências',money(sum(pending,f=>f.amount)),'◷',pending.length+' mensalidade(s)')+metric('Meus pontos',r?.points||0,'★','Participações registradas')+metric('Minhas trilhas',data.trails.filter(t=>calculateTrailPoints(t,profile.memberId)===TRAIL_PRESENT_POINTS).length,'▲','Presenças confirmadas')+metric('Minhas reuniões',data.meetings.filter(t=>t.status==='Realizada'&&t.attendees.includes(profile.memberId)).length,'▦','Reuniões realizadas')+metric('Benefícios disponíveis',data.benefits.filter(b=>b.status==='Disponível').length,'◇','No seu cadastro')+'</div><div class="panel"><div class="panel-head"><h2>Comunicados</h2>'+button('Ver todos',"go('announcements')",'link')+'</div>'+(data.announcements.length?data.announcements.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5).map(t=>'<div class="list-row"><div><b>'+esc(t.title)+'</b><small>'+date(t.date)+'</small><p class="member-records">'+esc(t.message)+'</p></div></div>').join(''):empty('Nenhum comunicado','Os avisos do grupo aparecerão aqui.'))+'</div>'}
function dashboard(){if(role==='member')return memberDashboard();const pending=data.fees.filter(f=>f.status==='Pendente'),paid=data.fees.filter(f=>f.status==='Pago'&&cashPaymentDate(f.paid_at).slice(0,7)===month()),future=[...data.trails.map(a=>({...a,kind:'Trilha'})),...data.meetings.map(a=>({...a,kind:'Reunião'}))].filter(a=>a.date>=today()&&a.status==='Agendada').sort((a,b)=>a.date.localeCompare(b.date));return head('Visão geral','Acompanhe a gestão e as atividades do grupo.',button('+ Novo integrante',"openForm('members')"))+
'<div class="hero"><div><div class="mini">TRILHEIROS · SÃO JOÃO DO SUL/SC</div><h2>Bem-vindo, Os Preparados!</h2><p>Seu grupo, organizado em um só lugar.</p></div></div><div class="stats">'+metric('Integrantes ativos',data.members.filter(m=>m.status==='Ativo').length,'♙','Cadastrados no grupo')+metric('Saldo do caixa',money(amountBalance()),'◈','Saldo inicial + entradas − saídas',amountBalance()<0?'red':'green')+metric('Mensalidades recebidas',money(sum(paid,f=>f.amount)),'▤','No mês atual')+metric('Mensalidades pendentes',pending.length,'◷',money(sum(pending,f=>f.amount))+' a receber')+metric('Trilhas realizadas',data.trails.filter(t=>t.status==='Realizada').length,'▲','No histórico do grupo')+metric('Próximas atividades',future.length,'▦','Trilhas e reuniões')+'</div><div class="two"><div class="panel"><div class="panel-head"><h2>Próximas atividades</h2>'+button('Ver trilhas',"go('trails')",'link')+'</div>'+(future.length?future.slice(0,5).map(a=>'<div class="list-row"><div class="calendar-item"><div class="cal-date">'+esc(a.date.slice(-2))+'<small>'+esc(a.date.slice(5,7))+'</small></div><div><b>'+esc(a.title)+'</b><small>'+esc(a.kind)+' · '+esc(a.location||'Local não definido')+'</small></div></div></div>').join(''):empty('Nenhuma atividade agendada','Cadastre uma trilha ou reunião.'))+'</div><div class="panel"><div class="panel-head"><h2>Acesso rápido</h2></div><div class="quick-grid">'+[['♙','Cadastrar integrante','members'],['▤','Lançar mensalidade','fees'],['◈','Nova movimentação','transactions'],['▲','Cadastrar trilha','trails'],['▦','Nova reunião','meetings'],['◉','Novo comunicado','announcements']].map(([ic,t,k])=>'<button class="quick" onclick="openForm(\''+k+'\')"><span>'+ic+'</span>'+t+'</button>').join('')+'</div></div></div>'}
const conf={members:['Integrantes','Gerencie os dados e o vínculo de cada trilheiro.','Novo integrante'],fees:['Mensalidades','Controle cobranças, pagamentos e pendências.','Lançar mensalidade'],transactions:['Financeiro','Acompanhe entradas, saídas e saldo do grupo.','Nova movimentação'],trails:['Trilhas','Organize eventos, inscrições e presenças.','Nova trilha'],meetings:['Reuniões','Cadastre encontros, pautas e presenças.','Nova reunião'],checkins:['Check-in','Registre presenças em atividades.','Registrar presença'],points:['Pontuação e ranking','Acompanhe as confirmações e os pontos de cada integrante.','Lançar pontos manuais'],benefits:['Benefícios','Controle os benefícios e premiações dos integrantes.','Novo benefício'],announcements:['Comunicados','Centralize avisos internos do grupo.','Novo comunicado']};
function recordBody(){let a=records(page),e=editBtns;if(page==='members')return a.length?table(['Nome','Número','Situação','Mensalidade','Data de nascimento','Ações'],a.map(m=>[button(esc(m.name)+ '<small>Ver ficha</small>',"openMemberSheet('"+m.id+"')",'member-sheet-link'),esc(m.rider_number||'—'),tag(m.status,m.status==='Ativo'?'ok':'neutral'),tag(m.fee_exempt?'Isento':'Pagante',m.fee_exempt?'ok':'neutral'),date(m.birth),e(page,m.id)])):empty('Nenhum integrante encontrado','Adicione o primeiro integrante ao grupo.');
if(page==='fees')return a.length?table(['Integrante','Referência','Vencimento','Valor','Situação','Pago em','Ações'],a.map(f=>[esc(name(f.memberId)),monthName(f.month),f.status==='Isento'?'—':date(f.due_date),money(f.amount),tag(feeState(f),f.status==='Pago'?'ok':feeState(f)==='Em atraso'?'no':'neutral'),f.paid_at?new Date(f.paid_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'—','<div class="actions">'+(f.status==='Pendente'&&writable('fees')?button('Dar baixa',"pay('"+f.id+"')",'sm'):'')+e(page,f.id)+'</div>'])):empty('Nenhuma mensalidade encontrada','Altere os filtros ou gere as mensalidades.');
if(page==='transactions')return cashRows();
if(page==='meetings')return meetingRows(a);
if(page==='trails')return trailRows(a);
if(page==='checkins')return a.length?table(['Integrante','Atividade','Data','Ações'],a.map(t=>[esc(name(t.memberId)),esc(activityName(t.activity)),date(t.date),e(page,t.id)])):empty('Nenhuma presença registrada','Selecione uma atividade e um integrante.');
if(page==='points')return a.length?table(['Integrante','Atividade','Data da atividade / lançamento','Origem','Pontos','Ações'],a.map(t=>[esc(name(t.memberId)),esc(t.title),date(t.date),tag(t.source==='manual'?'Manual':'Automático',t.source==='manual'?'neutral':'ok')+'<small class="point-reason">'+esc(t.reason)+'</small>','<b>+'+esc(t.value)+'</b>',t.source==='manual'?e(page,t.id):'<span class="faint">Vinculado à atividade</span>'])):empty('Nenhum lançamento de pontos','Confirme inscrições ou presenças nas trilhas para lançar pontos automaticamente.');
if(page==='benefits')return a.length?table(['Integrante','Benefício','Data','Situação','Ações'],a.map(t=>[esc(name(t.memberId)),esc(t.title),date(t.date),tag(t.status,t.status==='Utilizado'?'ok':'neutral'),e(page,t.id)])):empty('Nenhum benefício registrado','Cadastre os benefícios concedidos.');
if(page==='announcements')return a.length?a.map(t=>'<div class="list-row"><div><b>'+esc(t.title)+'</b><small>'+date(t.date)+'</small><p style="white-space:pre-wrap;color:#c4c4c4;font-size:14px">'+esc(t.message)+'</p></div>'+e(page,t.id)+'</div>').join(''):empty('Nenhum comunicado','Adicione os avisos destinados ao grupo.')}
function section(){let [t,s,b]=conf[page];if(role==='member'&&page==='members'){t='Meu cadastro';s='Consulte os dados registrados pela diretoria.'}if(role==='member'&&page==='fees'){t='Minhas mensalidades';s='Consulte seus pagamentos e pendências.'}if(role==='member'&&page==='points'){t='Minha pontuação';s='Veja seus pontos registrados.'}let top='';if(page==='fees'){top='<div class="stats">'+metric('Recebido',money(sum(data.fees.filter(f=>f.status==='Pago'),f=>f.amount)),'▤','Total das mensalidades')+metric('A receber',money(sum(data.fees.filter(f=>f.status==='Pendente'),f=>f.amount)),'◷','Pendentes')+metric('Isenções',data.fees.filter(f=>f.status==='Isento').length,'◇','Mensalidades isentas')+'</div>'}if(page==='points'){const r=rank();top='<div class="panel" style="margin-bottom:20px"><div class="panel-head"><h2>Ranking geral</h2></div><p class="form-help">'+trailRuleText+'</p>'+(r.length?(role==='member'?table(['Integrante','Meus pontos'],r.map(m=>[esc(m.name),m.points])):table(['Posição','Integrante','Pontos'],r.map((m,i)=>['#'+(i+1),esc(m.name),m.points]))):empty('Ranking indisponível','Cadastre integrantes para começar.'))+'</div>'}return head(t,s,writable(page)?button('+ '+b,"openForm('"+page+"')")+(page==='fees'?button('Gerar mês',"openGenerate()",'secondary'):''):'')+top+'<div class="panel">'+(page==='points'?'<div class="panel-head"><h2>Histórico de pontos</h2></div>':'')+'<div class="toolrow">'+searchBox()+'<span '+(page==='points'?'id="points-count" ':'')+'class="faint">'+(page==='points'?records('points').length:data[page].length)+' registro(s)</span></div><div id="records">'+recordBody()+'</div></div>'+(page==='checkins'?'<div class="notice">A presença é registrada pela diretoria. O check-in por QR Code ainda não está habilitado.</div>':'')}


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
 const trails=data.trails.filter(t=>t.attendees.includes(m.id)||t.registrations.some(r=>r.memberId===m.id)).sort((a,b)=>b.date.localeCompare(a.date));
 const manual=data.points.filter(p=>p.memberId===m.id).sort((a,b)=>b.date.localeCompare(a.date));
 const ready=meetings.filter(({t,r})=>r&&meetingRateioReady(t));
 const paidFees=sum(fees.filter(f=>f.status==='Pago'),f=>f.amount);
 const pendingFees=sum(fees.filter(f=>f.status==='Pendente'),f=>f.amount);
 const overdue=sum(fees.filter(f=>feeState(f)==='Em atraso'),f=>f.amount);
 const paidShares=sum(ready.filter(({r})=>r.share_paid_at),({r})=>r.share_amount);
 const pendingShares=sum(ready.filter(({r})=>!r.share_paid_at),({r})=>r.share_amount);
 const trailCount=trails.filter(t=>calculateTrailPoints(t,m.id)===TRAIL_PRESENT_POINTS).length;
 const trailAbsentCount=trails.filter(t=>calculateTrailPoints(t,m.id)===TRAIL_ABSENT_POINTS).length;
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
  +block('Trilhas e inscrições',trails.length?table(['Data','Trilha','Local','Situação','Presença','Valor','Pagamento','Pago por','Pago em','Pontos'],trails.map(t=>{
   const r=t.registrations.find(r=>r.memberId===m.id);
   return [date(t.date),esc(t.title),esc(t.location||'—'),statusTag(t),presenceTag(t,m.id),r?registrationAmount(r):'—',registrationTag(t,r),payerLabel(r),paidDate(r?.paid_at),calculateTrailPoints(t,m.id)];
  })):empty('Sem presenças em trilhas','As inscrições e participações do integrante aparecerão aqui.'),'<span class="faint">'+trailCount+' com presença · '+trailAbsentCount+' inscrita(s) sem presença</span>')
  +block('Pontuação',table(['Origem','Participações','Pontos'],[['Trilhas com presença',trailCount,esc(trailCount*TRAIL_PRESENT_POINTS)],['Inscrições sem presença',trailAbsentCount,esc(trailAbsentCount*TRAIL_ABSENT_POINTS)],['Reuniões realizadas',meetingCount,esc(meetingCount*Number(data.settings.meetingPoints||0))],['Lançamentos manuais',manual.length,esc(sum(manual,p=>p.value))],['Total','—',esc(points)]])+(manual.length?'<div class="section-gap">'+table(['Data','Motivo','Pontos'],manual.map(p=>[date(p.date),esc(p.title),esc(p.value)]))+'</div>':''),role==='admin'&&position>=0?tag((position+1)+'º lugar','ok'):'')
  +'<p class="form-help">O total pendente soma apenas mensalidades lançadas e cotas de reuniões já definidas. Inscrições pagas pelo integrante ficam apenas no histórico; as pagas pelo grupo geram despesa vinculada no caixa. Não entram na dívida de mensalidades/rateios. A pontuação segue as regras atuais do grupo.</p>';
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



function registrationAmount(r){
 return !r||r.amount==null?tag('A definir','neutral'):Number(r.amount)===0?tag('Gratuita','ok'):money(r.amount);
}
function registrationState(t,r){
 if(!r)return 'Não inscrito';
 if(r.paid_at)return 'Pago';
 if(t.status==='Cancelada')return 'Cancelada';
 if(r.amount==null)return 'A definir';
 if(Number(r.amount)===0)return 'Gratuita';
 return 'Pendente';
}
function registrationTag(t,r){
 const state=registrationState(t,r);
 return tag(state,['Pago','Gratuita'].includes(state)?'ok':['Pendente','Cancelada'].includes(state)?'no':'neutral');
}
function payerLabel(r){return r?.payer?esc(r.payer):r?.paid_at?'A definir':'—'}
function presenceTag(t,id){return t.attendees.includes(id)?tag('Confirmada','ok'):tag('Não registrada','neutral')}
function trailRows(a){
 if(!a.length)return empty('Nenhuma trilha cadastrada','Cadastre um evento para organizar inscrições e participações.');
 if(role==='member')return table(['Data','Trilha','Cidade / local','Meu valor','Minha inscrição','Pago por','Minha presença','Situação','Pontos'],a.map(t=>{
  const r=t.registrations.find(r=>r.memberId===profile.memberId);
  return [date(t.date),esc(t.title),esc(t.location||'—'),r?registrationAmount(r):'—',registrationTag(t,r),payerLabel(r),presenceTag(t,profile.memberId),tag(t.status,t.status==='Realizada'?'ok':'neutral'),calculateTrailPoints(t,profile.memberId)];
 }));
 return table(['Data','Trilha','Cidade / local','Inscritos','Pagas','Pendentes','Pago pelo grupo','Presenças','Situação','Ações'],a.map(t=>[
  date(t.date),esc(t.title),esc(t.location||'—'),t.registrations.length,
  t.registrations.filter(r=>registrationState(t,r)==='Pago').length,t.registrations.filter(r=>registrationState(t,r)==='Pendente').length,
  money(sum(t.registrations.filter(r=>r.paid_at&&r.payer==='Grupo'),r=>r.amount)),
  t.attendees.length,tag(t.status,t.status==='Realizada'?'ok':t.status==='Cancelada'?'no':'neutral'),
  '<div class="actions">'+button('Inscrições',"openTrailRegistrations('"+t.id+"')",'secondary sm')+editBtns('trails',t.id)+'</div>'
 ]));
}
function trailForm(o){
 const registrations=o.registrations||[],attendees=o.attendees||[];
 const rows=data.members.slice().sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')).map(m=>{
  const present=attendees.includes(m.id),r=registrations.find(r=>r.memberId===m.id),registered=!!r||present,disabled=registered?'':'disabled';
  const payment=r?.paid_at?(r.payer||'legacy'):'pending';
  const options=[['pending','Pendente / não informado'],['Integrante','Pago pelo integrante'],['Grupo','Pago pelo grupo'],...(payment==='legacy'?[['legacy','Pago — pagador a definir']]:[])];
  return '<div class="trail-attendee"><div class="trail-attendee-name"><b>'+esc(m.name)+'</b>'+(m.rider_number?'<small>Nº '+esc(m.rider_number)+'</small>':'')+'</div><label><input type="checkbox" name="registrations" value="'+esc(m.id)+'" '+(registered?'checked':'')+' onchange="updateTrailSelection(this)">Inscrito</label><label><input type="checkbox" name="attendees" value="'+esc(m.id)+'" '+(present?'checked':'')+' '+disabled+'>Presença</label><div class="trail-payment-fields" '+(registered?'':'hidden')+'><div class="field"><label for="trail-amount-'+esc(m.id)+'">Valor individual (R$)</label><input id="trail-amount-'+esc(m.id)+'" type="number" name="amount_'+esc(m.id)+'" min="0" max="9999999999.99" step="0.01" placeholder="A definir" value="'+esc(r?.amount??'')+'" '+disabled+'></div><div class="field"><label for="trail-payment-'+esc(m.id)+'">Pagamento</label><select id="trail-payment-'+esc(m.id)+'" name="payment_'+esc(m.id)+'" '+disabled+'>'+options.map(([v,t])=>'<option value="'+v+'" '+(payment===v?'selected':'')+'>'+t+'</option>').join('')+'</select></div></div></div>';
 }).join('');
 return field('Nome do evento','title','text',o.title,true,true)+field('Data','date','date',o.date||today())+field('Cidade / local','location','text',o.location,false)+select('Situação','status',['Agendada','Realizada','Cancelada'],o.status||'Agendada',true,true)+field('Observações','notes','textarea',o.notes,false,true)
  +'<div class="field wide"><label>Integrantes e inscrições</label><p class="form-help">Você pode salvar o evento sem inscritos. Depois, marque Inscrito, informe o valor individual e quem pagou. Deixe o valor em branco se não souber; 0 indica inscrição gratuita. Confirme a presença após a participação. '+trailRuleText+'</p><div class="meeting-attendees trail-attendees">'+(rows||'<span class="faint">Cadastre os integrantes primeiro.</span>')+'</div></div><div class="field wide"><div class="notice">Pagamento pelo integrante: somente na ficha. Pagamento pelo grupo: despesa automática no caixa, vinculada à inscrição. Se corrigir ou desfizer um pagamento do grupo, a despesa será atualizada ou removida.</div></div>'
  +(registrations.some(r=>r.paid_at)?'<div class="field wide"><p class="form-help">Para remover uma inscrição paga, primeiro altere seu pagamento para Pendente e salve. Depois desmarque o inscrito.</p></div>':'');
}
function updateTrailSelection(cb){
 const row=cb.closest('.trail-attendee');if(!row)return;
 const present=row.querySelector('[name=attendees]'),fields=row.querySelector('.trail-payment-fields');
 present.disabled=!cb.checked;if(!cb.checked)present.checked=false;
 fields.hidden=!cb.checked;for(const input of fields.querySelectorAll('input,select'))input.disabled=!cb.checked;
}
function editTrailRegistrations(id){if(role!=='admin')return;closeDialog();openForm('trails',id)}
function openTrailRegistrations(id){
 if(role!=='admin')return;
 const t=data.trails.find(a=>a.id===id);if(!t)return;
 const rows=t.registrations.slice().sort((a,b)=>name(a.memberId).localeCompare(name(b.memberId),'pt-BR'));
 const paid=rows.filter(r=>registrationState(t,r)==='Pago'),pending=rows.filter(r=>registrationState(t,r)==='Pendente');
 const group=sum(paid.filter(r=>r.payer==='Grupo'),r=>r.amount),personal=sum(paid.filter(r=>r.payer==='Integrante'),r=>r.amount);
 $('#dialogTitle').textContent='Inscrições da trilha';
 $('#form').innerHTML='<h3>'+esc(t.title)+'</h3><p class="sub">'+date(t.date)+' · '+esc(t.location||'Local não definido')+'</p><div class="notice">'+rows.length+' inscrito(s) · '+paid.length+' paga(s) · '+pending.length+' pendente(s)<p>Pago pelos integrantes: <b>'+money(personal)+'</b><br>Pago pelo grupo: <b>'+money(group)+'</b> (despesa no caixa)</p></div>'
  +(rows.length?rows.map(r=>'<div class="list-row"><div><b>'+esc(name(r.memberId))+'</b><small>'+presenceTag(t,r.memberId)+' · '+registrationTag(t,r)+'</small><small>'+registrationAmount(r)+' · Pago por: '+payerLabel(r)+'</small><small>Pontos: '+calculateTrailPoints(t,r.memberId)+'</small>'+(r.paid_at?'<small>Registro do pagamento: '+new Date(r.paid_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})+'</small>':'')+'</div></div>').join(''):empty('Nenhuma inscrição','Edite a trilha para selecionar os integrantes.'))
  +'<div class="dialog-foot"><button type="button" class="btn secondary" onclick="closeDialog()">Fechar</button><button type="button" class="btn" onclick="editTrailRegistrations(&quot;'+esc(id)+'&quot;)">Editar inscrições</button></div>';
 $('#form').onsubmit=e=>e.preventDefault();
 if(!$('#dialog').open)$('#dialog').showModal();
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
const reportTypes={all:'Relatório geral',finance:'Financeiro',fees:'Mensalidades e inadimplência',ranking:'Pontuação e ranking',activities:'Trilhas e reuniões'};
function reportPeriod(){return reportYear+(reportYear&&reportMonth?'-'+reportMonth:'')}
function reportPeriodLabel(){return reportYear?(reportMonth?monthName(reportPeriod()):'Ano '+reportYear):'Todo o histórico'}
function setReportFilter(key,value){
 if(role!=='admin'||page!=='reports')return;
 if(key==='type'&&Object.hasOwn(reportTypes,value))reportType=value;
 else if(key==='year'&&(value===''||/^\d{4}$/.test(value))){reportYear=value;if(!value)reportMonth=''}
 else if(key==='month'&&(value===''||/^(0[1-9]|1[0-2])$/.test(value)))reportMonth=reportYear?value:'';
 render();
}
function reportCurrentMonth(){if(role!=='admin'||page!=='reports')return;reportYear=month().slice(0,4);reportMonth=month().slice(5);render()}
function printReport(){if(role==='admin'&&page==='reports')window.print()}
function reports(){
 if(role!=='admin')return '';
 const years=[...new Set([today().slice(0,4),reportYear,...buildCashLedger(data).map(x=>String(x.date||'').slice(0,4)),...data.fees.map(x=>x.month.slice(0,4)),...data.trails.map(x=>x.date.slice(0,4)),...data.meetings.map(x=>x.date.slice(0,4)),...data.points.map(x=>x.date.slice(0,4))].filter(y=>/^\d{4}$/.test(y)))].sort().reverse();
 const months=Array.from({length:12},(_,i)=>[String(i+1).padStart(2,'0'),new Intl.DateTimeFormat('pt-BR',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2020,i,1)))]);
 const filter=(label,key,value,opts,disabled=false)=>'<div class="field"><label for="report-'+key+'">'+label+'</label><select id="report-'+key+'" onchange="setReportFilter(\''+key+'\',this.value)" '+(disabled?'disabled':'')+'>'+opts.map(([v,t])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></div>';
 const report=buildManagementReport(data,reportPeriod(),today()),f=report.fees,c=report.cash;
 const amount=v=>money(v/100),count=v=>Number(v||0).toLocaleString('pt-BR');
 const block=(title,body,sub='')=>'<section class="panel report-section"><div class="panel-head"><h2>'+title+'</h2></div>'+(sub?'<p class="report-help">'+sub+'</p>':'')+body+'</section>';
 const grids=items=>'<div class="report-kpis">'+items.map(([label,value,desc='',cls=''])=>'<div class="report-kpi"><span>'+label+'</span><strong class="'+cls+'">'+value+'</strong>'+(desc?'<small>'+desc+'</small>':'')+'</div>').join('')+'</div>';
 const rows=(headers,records,message='Nenhum registro no período.')=>records.length?table(headers,records.map(r=>r.map(esc))):'<p class="report-empty">'+esc(message)+'</p>';
 const show=key=>reportType==='all'||reportType===key;
 const nActive=report.trails.filter(t=>t.status!=='Cancelada'),nRealized=report.trails.filter(t=>t.status==='Realizada');
 const nMeetings=report.meetings.filter(t=>t.status==='Realizada');
 const sumReport=(list,key)=>list.reduce((s,r)=>s+Number(r[key]||0),0);
 let detail='';
 if(reportType==='all')detail+=block('Resumo do grupo',grids([
  ['Integrantes ativos',count(report.members.active),count(report.members.total)+' cadastrados atualmente'],
  ['Mensalidades em atraso',amount(f.overdue),count(f.debts.length)+' integrante(s)','red'],
  ['Saldo do caixa',amount(c.closing),'Fechamento do período',c.closing<0?'red':'green'],
  ['Trilhas realizadas',count(nRealized.length),count(nActive.length)+' não canceladas'],
  ['Reuniões realizadas',count(nMeetings.length),count(report.meetings.length)+' registradas']
 ]));
 if(show('finance')){
  detail+=block('Financeiro',grids([
   ['Saldo anterior',amount(c.previous),'Antes do período'],
   ['Saldo inicial',amount(c.opening),'Registrado no período'],
   ['Receitas',amount(c.income),'Recebimentos','green'],
   ['Despesas',amount(c.expense),'Pagamentos','red'],
   ['Saldo final',amount(c.closing),'Fechamento',c.closing<0?'red':'green']
  ])+'<h3>Resumo por categoria</h3>'+rows(['Categoria','Receitas','Despesas'],c.categories.map(([label,v])=>[label,amount(v.income),amount(v.expense)]))+
   '<h3>Extrato do caixa</h3>'+rows(['Data','Descrição','Origem','Tipo','Valor'],c.rows.map(r=>[date(r.date),r.title,cashSourceLabels[r.source]||r.source,r.type,amount(r.cents)]))+
   (c.undated?'<p class="report-help">'+c.undated+' movimentação(ões) sem data no histórico; aparecem apenas em Todo o histórico.</p>':''),
   'Regime de caixa: mensalidades entram no dia do pagamento. Inscrições pessoais e rateios de reunião não movimentam o caixa do grupo.');
 }
 if(show('fees')){
  detail+=block('Mensalidades e inadimplência',grids([
   ['Pagas',amount(f.paid),count(f.paidCount)+' mensalidade(s)','green'],
   ['Pendentes',amount(f.pending),count(f.pendingCount)+' inclui atrasadas'],
   ['Em atraso',amount(f.overdue),count(f.overdueCount)+' vencida(s)','red'],
   ['Isentas',count(f.exemptCount),'Sem cobrança']
  ])+'<h3>Integrantes com mensalidades em atraso</h3>'+
  rows(['Integrante','Número','Referências','Desde','Em atraso'],f.debts.map(d=>[d.name,d.number||'—',d.months.map(monthName).join(', '),date(d.oldest),amount(d.cents)]),'Não há mensalidades vencidas neste período.')+
  '<h3>Relação de mensalidades</h3>'+rows(['Integrante','Referência','Vencimento','Situação','Valor','Pago em'],f.rows.map(r=>[r.memberName,monthName(r.month),r.status==='Isento'?'—':date(r.due_date),r.reportStatus,amount(r.cents),date(cashPaymentDate(r.paid_at))]))+
  (f.noDue?'<p class="report-help">'+f.noDue+' pendência(s) sem vencimento definido não são classificadas como atraso.</p>':''),
  'A seleção é pela referência da mensalidade; situação atual consultada em '+date(report.day)+'. Não representa a situação histórica na data de fechamento.');
 }
 if(show('ranking')){
  detail+=block('Pontuação e ranking',rows(['Posição','Integrante','Número','Presenças em trilhas','Só inscrições','Pontos'],report.ranking.map((r,i)=>['#'+(i+1),r.name,r.number||'—',count(r.trailPresent),count(r.trailRegistered),count(r.points)]))+
   '<h3>Histórico de pontos</h3>'+rows(['Data','Integrante','Atividade / lançamento','Origem','Pontos'],report.history.map(h=>[date(h.date),name(h.memberId),h.title,h.reason,count(h.value)])),
   '60 pontos por presença confirmada; 40 por inscrição sem presença, sem acumular. Trilhas canceladas não pontuam. Inclui pontos manuais e de reuniões realizadas quando configurados. Ordenação por pontuação e nome.');
 }
 if(show('activities')){
  detail+=block('Trilhas',grids([
   ['Realizadas',count(nRealized.length),'No período'],
   ['Inscrições',count(sumReport(nActive,'registered')),'Não canceladas'],
   ['Presenças',count(sumReport(nActive,'present')),'Confirmadas, não canceladas'],
   ['Pago pelo grupo',amount(sumReport(report.trails,'paidByGroup')),'Inscrições registradas'],
   ['Pago pelos integrantes',amount(sumReport(report.trails,'paidByMember')),'Fora do caixa geral']
  ])+rows(['Data / trilha','Local','Situação','Inscritos','Presentes','Pago pelo grupo','Pago pelos integrantes'],report.trails.map(t=>[date(t.date)+' · '+t.title,t.location||'—',t.status,count(t.registered),count(t.present),amount(t.paidByGroup),amount(t.paidByMember)]))+
  (sumReport(report.trails,'paidUndefined')?'<p class="report-help">Inscrições pagas sem responsável definido: '+amount(sumReport(report.trails,'paidUndefined'))+'.</p>':''),
  'Valores por data da trilha. Pagamentos registrados permanecem no histórico mesmo em caso de cancelamento.');
  detail+=block('Reuniões e rateios',grids([
   ['Realizadas',count(nMeetings.length),'No período'],
   ['Presenças',count(sumReport(nMeetings,'present')),'Reuniões realizadas'],
   ['Acompanhantes',count(sumReport(nMeetings,'guests')),'Reuniões realizadas'],
   ['Rateios recebidos',amount(sumReport(report.meetings,'paid')),'Separado do caixa','green'],
   ['Rateios a receber',amount(sumReport(report.meetings,'pending')),'Separado do caixa','red']
  ])+rows(['Data / reunião','Situação','Pessoas','Rateio','Recebido','A receber'],report.meetings.map(t=>[date(t.date)+' · '+t.title,t.status,count(t.people),t.split==='Definido'?amount(t.splitTotal):t.split,amount(t.paid),amount(t.pending)])),
  'Rateio calculado por pessoa (integrante e acompanhantes). Valores ainda a definir não entram nos totais; recebimentos e pendências são separados do caixa.');
 }
 return '<div class="report-screen no-print">'+head('Relatórios','Selecione o período e exporte o relatório para a diretoria.',button('Imprimir / PDF','printReport()')+button('CSV financeiro','downloadCSV()','secondary')+button('Backup JSON','downloadBackup()','secondary'))+
  '<div class="panel report-controls"><div class="report-filters">'+filter('Tipo de relatório','type',reportType,Object.entries(reportTypes))+filter('Ano','year',reportYear,[['','Todos os anos'],...years.map(y=>[y,y])])+filter('Mês','month',reportMonth,[['','Todos os meses'],...months],!reportYear)+'</div><div class="actions">'+button('Mês atual','reportCurrentMonth()','secondary sm')+'</div></div></div>'+
  '<article class="report-document"><header class="report-brand"><img src="/logo-oficial.webp" alt="Logo oficial Os Preparados" width="76" height="76"><div><span>TRILHEIROS OS PREPARADOS</span><h2>'+esc(reportTypes[reportType])+'</h2><p>Período: '+esc(reportPeriodLabel())+' · Emitido em '+date(report.day)+' · Uso interno</p></div></header>'+detail+'<footer class="report-footer">Os Preparados System · Documento interno da diretoria · JV Systems</footer></article>';
}

function settings(){return head('Configurações','Personalize as regras conforme as decisões da diretoria.')+'<div class="panel"><div class="panel-head"><h2>Regras do grupo</h2></div><form onsubmit="saveSettings(event)"><div class="form-grid">'+field('Nome do grupo','name','text',data.settings.name,true,true)+field('Valor padrão da mensalidade (R$)','fee','number',data.settings.fee,false)+field('Dia de vencimento (1 a 31)','due_day','number',data.settings.due_day,false)+field('Pontos por reunião','meetingPoints','number',data.settings.meetingPoints,false)+'</div><p class="form-help">O vencimento vale para novos lançamentos; em meses mais curtos, usa o último dia. Campos sem valor ficam desativados. '+trailRuleText+' O crédito aparece ao salvar a confirmação, mesmo que a trilha ainda esteja agendada. Não há benefício automático por quantidade de trilhas.</p><button class="btn" type="submit">Salvar configurações</button></form></div><div class="notice">Dados sincronizados com o Supabase. Crie e gerencie contas de integrantes na administração de usuários. Check-in por QR Code ainda não implementado.</div>'}
function render(){if(!active||!$('#content'))return;nav();updateNoticeBadge();$('#content').innerHTML=page==='dashboard'?dashboard():page==='notifications'?notificationsPage():page==='birthdays'?birthdays():page==='reports'?reports():page==='settings'?settings():page==='fees'?feesPage():page==='transactions'?cashPage():page==='users'?usersPage():page==='account'?accountPage():page==='members'&&selectedMemberId?memberSheet():section()}
function field(label,k,type,v='',required=true,wide=false){return '<div class="field '+(wide?'wide':'')+'"><label for="f-'+k+'">'+label+'</label>'+(type==='textarea'?'<textarea id="f-'+k+'" name="'+k+'" '+(required?'required':'')+'>'+esc(v)+'</textarea>':'<input id="f-'+k+'" name="'+k+'" type="'+type+'" value="'+esc(v)+'" '+(required?'required':'')+(k==='rider_number'?' inputmode="numeric" pattern="[0-9]+"':'')+(type==='number'?(k==='due_day'?' min="1" max="31" step="1"':k==='freeAfter'?' min="1" step="1"':k==='amount'&&page==='transactions'?' min="0.01" step="0.01"':' min="0" step="0.01"'):'')+'/>')+'</div>'}
function select(label,k,opts,v='',required=true,wide=false){return '<div class="field '+(wide?'wide':'')+'"><label for="f-'+k+'">'+label+'</label><select id="f-'+k+'" name="'+k+'" '+(required?'required':'')+'><option value="">Selecione</option>'+opts.map(o=>{let [id,txt]=Array.isArray(o)?o:[o,o];return '<option value="'+esc(id)+'" '+(String(id)===String(v)?'selected':'')+'>'+esc(txt)+'</option>'}).join('')+'</select></div>'}
function memSelect(o){return select('Integrante','memberId',data.members.map(m=>[m.id,m.name]),o.memberId)}
function showDialog(title,html,save){clearUserCredentials();$('#dialogTitle').textContent=title;$('#form').innerHTML=html+'<div class="dialog-foot"><button type="button" class="btn secondary" onclick="closeDialog()">Cancelar</button><button type="submit" class="btn">Salvar</button></div>';$('#form').onsubmit=async ev=>{ev.preventDefault();const form=ev.currentTarget,submit=form.querySelector('[type=submit]');submit.disabled=true;try{await save(new FormData(form))}catch(e){toast(errorMessage(e))}finally{submit.disabled=false}};$('#dialog').showModal()}
function closeDialog(){$('#dialog').close();clearUserCredentials()}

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
if(k==='transactions'&&o.is_opening_balance){openCashOpening();return}
if(k==='transactions'&&o.trail_registration_id){toast('Edite o pagamento na inscrição da trilha.');return}
if(k==='transactions')f=field('Descrição','title','text',o.title,true,true)+select('Tipo','type',['Receita','Despesa'],o.type||'Receita')+field('Valor (R$)','amount','number',o.amount)+field('Data','date','date',o.date||today())+field('Categoria','category','text',o.category,false);
if(k==='meetings')f=meetingForm(o);
if(k==='trails')f=trailForm(o);
if(k==='checkins'){if(data.meetings.some(m=>m.id===o.activity&&m.split_enabled)){toast('Edite as presenças pela reunião com rateio.');return}let acts=[...data.trails,...data.meetings.filter(m=>!m.split_enabled)];if(!acts.length){toast('Cadastre uma trilha ou reunião primeiro.');return}f=memSelect(o)+select('Atividade','activity',acts.map(a=>[a.id,a.title+' ('+date(a.date)+')']),o.activity)+field('Data','date','date',o.date||today(),true,true)}
if(k==='points')f=memSelect(o)+field('Pontos','value','number',o.value)+field('Motivo / atividade','title','text',o.title,true,true)+field('Data','date','date',o.date||today())+'<div class="field wide"><p class="form-help">Use apenas para contribuições extras. Os pontos de trilha já são lançados automaticamente pelas confirmações.</p></div>';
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
 const registrations=fd.getAll('registrations').map(member_id=>{
  const raw=fd.get('amount_'+member_id),amount=raw===''||raw==null?null:Number(raw),payment=fd.get('payment_'+member_id)||'pending';
  if(amount!==null&&(!Number.isFinite(amount)||amount<0||amount>9999999999.99))throw new Error('Valor de inscrição inválido.');
  if(!['pending','Integrante','Grupo','legacy'].includes(payment))throw new Error('Pagamento inválido.');
  const payer=['Integrante','Grupo'].includes(payment)?payment:null;
  if(payer&&!(amount>0))throw new Error('Informe o valor pago por '+name(member_id)+'.');
  return {member_id,amount,payer,paid:payment!=='pending'};
 }),attendees=fd.getAll('attendees');
 if(attendees.some(id=>!registrations.some(r=>r.member_id===id)))throw new Error('Selecione a inscrição dos presentes.');
 const {error}=await supabase.rpc('save_trail',{p_id:item.id,p_title:item.title.trim(),p_date:item.date,p_location:item.location||null,p_status:item.status,p_notes:item.notes||null,p_registrations:registrations,p_attendees:attendees});ensure(error)
}else{
 if(k==='fees'||k==='transactions')item.amount=Number(item.amount);
 if(k==='fees'&&!id&&(item.status==='Isento'||data.members.some(m=>m.id===item.memberId&&m.fee_exempt))){item.amount=0;item.status='Isento';}
 if(k==='points')item.value=Number(item.value);
 const {error}=id?await supabase.from(tableName(k)).update(item).eq('id',id).select('id').single():await supabase.from(tableName(k)).insert(item).select('id').single();
 ensure(error)
}
if(k==='fees'){feeMonth=item.month;feeStatus='';feeMember='';query='';}
await afterMutation(['trails','meetings','checkins'].includes(k)?'Registro salvo. Pontuação atualizada automaticamente.':'Registro salvo.');
});if(k==='meetings')updateMeetingPreview()}
function openGenerate(){if(!writable('fees'))return;if(!data.members.some(m=>m.status==='Ativo')){toast('Cadastre integrantes ativos primeiro.');return}
showDialog('Gerar mensalidades','<div class="form-grid">'+field('Mês de referência','month','month',feeMonth||month())+field('Valor (R$)','amount','number',data.settings.fee)+'</div><p class="form-help">Integrantes ativos sem mensalidade no mês serão incluídos. Isentos serão registrados com valor zero, sem cobrança.</p>',async fd=>{
 const {data:count,error}=await supabase.rpc('generate_fees',{p_month:fd.get('month'),p_amount:Number(fd.get('amount'))});ensure(error);feeMonth=fd.get('month');feeStatus='';feeMember='';query='';await afterMutation(count+' mensalidade(s) gerada(s).');
})}
async function pay(id){if(!writable('fees')||!confirm('Confirma o recebimento desta mensalidade?'))return;try{
 const {error}=await supabase.from('fees').update({status:'Pago'}).eq('id',id).eq('status','Pendente').select('id').single();ensure(error);await afterMutation('Mensalidade recebida.');
}catch(e){toast(errorMessage(e))}}
async function removeItem(k,id){if(!writable(k))return;
if(k==='transactions'&&data.transactions.some(t=>t.id===id&&t.is_opening_balance)){toast('Altere o saldo inicial pelo botão Saldo inicial.');return}
if(k==='transactions'&&data.transactions.some(t=>t.id===id&&t.trail_registration_id)){toast('Desfaça ou corrija o pagamento pela trilha.');return}
if(k==='checkins'&&data.meetings.some(m=>m.split_enabled&&m.id===data.checkins.find(r=>r.id===id)?.activity)){toast('Edite as presenças pela reunião com rateio.');return}
if(k==='members'&&(['fees','points','benefits','checkins','trailRegistrations'].some(a=>data[a].some(x=>x.memberId===id))||[...data.trails,...data.meetings].some(x=>x.attendees?.includes(id)))){toast('Integrante com histórico: altere para Inativo.');return}
if(k==='trails'&&data.trailRegistrations.some(r=>r.activity===id)){toast('Trilha com inscrições: cancele ou remova as inscrições antes de excluir.');return}
if((k==='trails'||k==='meetings')&&data.checkins.some(x=>x.activity===id)){toast('Remova os registros de presença antes de excluir a atividade.');return}
if(!confirm('Excluir este registro? Esta ação não pode ser desfeita.'))return;
try{const {error}=await supabase.from(tableName(k)).delete().eq('id',id).select('id').single();ensure(error);await afterMutation('Registro excluído.')}catch(e){toast(errorMessage(e))}}
async function saveSettings(e){e.preventDefault();if(!writable('settings'))return;const f=e.currentTarget,b=f.querySelector('button[type=submit],button:not([type])');if(b)b.disabled=true;
try{let values=Object.fromEntries(new FormData(f));for(let k of ['fee','due_day','meetingPoints'])values[k]=values[k]===''?null:Number(values[k]);const {error}=await supabase.from('settings').update(values).eq('id',1).select('id').single();ensure(error);await afterMutation('Configurações salvas.')}catch(e){toast(errorMessage(e))}finally{if(b)b.disabled=false}}

function dl(text,type,filename){const a=document.createElement('a'),u=URL.createObjectURL(new Blob([text],{type}));a.href=u;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),2000)}
function downloadBackup(){if(role==='member')return;dl(JSON.stringify(data,null,2),'application/json','os-preparados-backup.json')}
function downloadCSV(){
 if(role!=='admin')return;
 const period=page==='transactions'?cashPeriod():page==='reports'?reportPeriod():'',s=summarizeCash(buildCashLedger(data),period);
 const q=v=>'"'+String(v??'').replace(/"/g,'""').replace(/^[\s]*[=+@-]/,"'$&")+'"';
 const value=c=>(c/100).toFixed(2).replace('.',',');
 const rows=[['Os Preparados - Fechamento',period||'Histórico total'],
 ['Saldo anterior',value(s.previous)],['Saldo inicial no período',value(s.opening)],
 ['Receitas',value(s.income)],['Despesas',value(s.expense)],['Saldo final',value(s.closing)],
 ['Movimentações sem data no histórico',s.undated],[],
 ['Data','Descrição','Categoria','Origem','Tipo','Valor'],
 ...s.rows.map(r=>[r.date,r.title,r.category,cashSourceLabels[r.source],r.type,value(r.cents)])];
 dl('\uFEFF'+rows.map(r=>r.map(q).join(';')).join('\n'),'text/csv;charset=utf-8','os-preparados-financeiro-'+(period||'completo')+'.csv');
}

function tableName(k){return k==='trails'||k==='meetings'?'activities':k==='checkins'?'attendance':k}
function ensure(error){if(error)throw error}
function errorMessage(e){if(e?.code==='23505')return 'Registro já existente.';if(e?.code==='23503')return 'Este registro possui vínculos e não pode ser excluído.';if(e?.code==='42501')return 'Permissão insuficiente.';return 'Falha: '+(e?.message||'não foi possível concluir a operação.')}
async function allRows(table){const out=[];for(let from=0;;from+=500){const {data:rows,error}=await supabase.from(table).select('*').order('id',{ascending:true}).range(from,from+499);ensure(error);out.push(...rows);if(rows.length<500)break;}return out;}
async function loadData(){
 const epoch=++noticeEpoch;
 const tables=['members','fees','transactions','activities','attendance','points','benefits','announcements','settings','trail_registrations'];
 const [results,reads,events]=await Promise.all([Promise.all(tables.map(allRows)),readMarkers().then(keys=>({keys})).catch(()=>({error:true})),loadNoticeEvents().then(rows=>({rows})).catch(()=>({error:true}))]);if(!active)return;
 const map=Object.fromEntries(tables.map((t,i)=>[t,results[i]]));
 data={members:map.members,fees:map.fees,transactions:map.transactions,checkins:map.attendance,trailRegistrations:map.trail_registrations,points:map.points,benefits:map.benefits,announcements:map.announcements,settings:{...base.settings,...map.settings[0]}};
 for(const kind of ['trails','meetings'])data[kind]=map.activities.filter(a=>a.kind===kind).map(a=>({...a,attendanceRecords:map.attendance.filter(r=>r.activity===a.id),attendees:map.attendance.filter(r=>r.activity===a.id).map(r=>r.memberId),registrations:kind==='trails'?map.trail_registrations.filter(r=>r.activity===a.id):[]}));
 if(epoch===noticeEpoch){noticeSource={members:map.members,fees:map.fees,activities:map.activities,announcements:map.announcements,events:events.rows||[]};noticeReady=!reads.error;noticeEventsReady=!events.error;if(reads.keys)noticeReads=reads.keys;noticeSyncError=noticeErrors(reads,events);}
 render();
}
async function afterMutation(message){if($('#dialog')?.open)closeDialog();try{await loadData();toast(message)}catch(e){toast('Registro gravado, mas não foi possível recarregar. Atualize a página.');}}
async function start(){try{await loadData()}catch(e){if(!active)return;$('#content').innerHTML='<div class="panel"><h2>Não foi possível carregar o sistema</h2><p class="sub">'+esc(errorMessage(e))+'</p><p class="sub">Confira a configuração do Supabase e se as migrações foram aplicadas. Não execute o SQL inicial em um banco existente.</p><button class="btn" onclick="window.location.reload()">Tentar novamente</button></div>';}}
const opSearch=value=>{query=value;refreshTable()};
const globals={go,openForm,openGenerate,pay,removeItem,closeDialog,saveSettings,downloadBackup,downloadCSV,opSearch,setFeeFilter,openMeetingCosts,payMeetingShare,updateMeetingPreview,openMemberSheet,updateTrailSelection,openTrailRegistrations,editTrailRegistrations,openCashOpening,setCashFilter,cashCurrentMonth,cashAllPeriods,printCash,setReportFilter,reportCurrentMonth,printReport,refreshUsers,setUserFilter,openUserCreate,setUserAccess,resetUserPassword,copyUserPassword,openMyPassword,refreshNotifications,setNoticeFilter,markNotice,markAllNotices,openNotice,openNotificationTest,manageDevicePush};
Object.assign(window,globals);
const dialog=$('#dialog');
const onDialogClosed=()=>{if(!dialog?.open){clearUserCredentials();const form=$('#form');if(form?.innerHTML.includes('current-password')){form.innerHTML='';form.onsubmit=null}}};
dialog?.addEventListener?.('close',onDialogClosed);

start();
void refreshDevicePush();
const onNoticeFocus=()=>{if(active&&document.visibilityState!=='hidden'){void refreshNotifications();void refreshDevicePush()}};
window.addEventListener?.('focus',onNoticeFocus);
const noticeTimer=window.setInterval?.(onNoticeFocus,60000);
let noticeChannel=null,realtimeTimer=null;
function onRealtimeNotice(){
 if(!active)return;
 clearTimeout(realtimeTimer);
 realtimeTimer=setTimeout(()=>{if(!active)return;if(noticeLoading||noticeBusy){onRealtimeNotice();return}void refreshNotifications()},300);
}
try{
 if(typeof supabase.channel==='function'){
  noticeChannel=supabase.channel('notice-'+uid())
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'notification_events'},onRealtimeNotice)
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'announcements'},onRealtimeNotice)
   .on('postgres_changes',{event:'UPDATE',schema:'public',table:'announcements'},onRealtimeNotice)
   .subscribe();
 }
}catch{/* A consulta periódica evita depender do Realtime. */}

return ()=>{active=false;clearTimeout(realtimeTimer);if(noticeChannel&&typeof supabase.removeChannel==='function')void supabase.removeChannel(noticeChannel);window.removeEventListener?.('focus',onNoticeFocus);if(noticeTimer)window.clearInterval?.(noticeTimer);clearUserCredentials();dialog?.removeEventListener?.('close',onDialogClosed);for(const k of Object.keys(globals))if(window[k]===globals[k])delete window[k];}
}
