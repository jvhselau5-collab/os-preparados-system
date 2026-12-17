import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeDashboard,calculateMeetingShares,calculateTrailPoints,buildPointHistory,buildCashLedger,summarizeCash,cashPaymentDate,buildNotifications,buildManagementReport} from '../src/dashboard.mjs';
const tick=()=>new Promise(r=>setTimeout(r,10));
const member={id:'00000000-0000-4000-8000-000000000001',name:'Piloto teste',status:'Ativo',rider_number:'082',fee_exempt:true,birth:'1996-01-05',phone:'Telefone antigo oculto',notes:'Observação antiga oculta'};
const otherMember={id:'00000000-0000-4000-8000-000000000002',name:'Outro integrante',status:'Ativo',rider_number:'07'};
const meeting={id:'00000000-0000-4000-8000-000000000010',kind:'meetings',title:'Reunião de teste',date:'2020-01-10',status:'Realizada',split_enabled:true,split_total:100};
const draftMeeting={id:'00000000-0000-4000-8000-000000000011',kind:'meetings',title:'Reunião a definir',date:'2026-12-20',status:'Agendada',split_enabled:true,split_total:450};
const draftWithPeople={id:'00000000-0000-4000-8000-000000000012',kind:'meetings',title:'Reunião sem valor',date:'2026-12-20',status:'Agendada',split_enabled:true,split_total:0};
const meetingAttendance=[{id:'a1',activity:meeting.id,memberId:member.id,date:meeting.date,guest_count:1,share_amount:66.67,share_paid_at:'2020-01-10T15:00:00Z'},{id:'a2',activity:meeting.id,memberId:otherMember.id,date:meeting.date,guest_count:0,share_amount:33.33,share_paid_at:null},{id:'a3',activity:draftWithPeople.id,memberId:member.id,date:draftWithPeople.date,guest_count:1,share_amount:0,share_paid_at:null}];
const now=new Date(), currentMonth=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
const tables={trail_registrations:[],members:[member,otherMember],fees:[{id:'fee',memberId:member.id,amount:40,status:'Pago',month:currentMonth,paid_at:new Date().toISOString()},{id:'late',memberId:member.id,amount:40,status:'Pendente',month:'2020-01',due_date:'2020-01-10'},{id:'ex',memberId:member.id,amount:0,status:'Isento',month:'2020-02'},{id:'pending',memberId:member.id,amount:40,status:'Pendente',month:'2020-03',due_date:null}],transactions:[{id:'tx',type:'Despesa',amount:15}],activities:[meeting,draftMeeting,draftWithPeople],attendance:meetingAttendance,points:[],benefits:[],announcements:[],settings:[{id:1,name:'Trilheiros Os Preparados',fee:40,due_day:10}]};
function bootstrap(role,fixture=tables,onRpc=null){
 const nodes={};
 globalThis.document={querySelector(sel){return nodes[sel]??=({innerHTML:'',textContent:'',classList:{remove(){}},hidden:true,showModal(){},close(){}})}};
 globalThis.window={scrollTo(){}};
 const calls=[],rpcCalls=[],authCalls=[];
 const mock={auth:{async getSession(){return {data:{session:{access_token:'test-session'}},error:null}},async getUser(){return {data:{user:{id:'current-user',email:'current@example.com'}},error:null}},async signInWithPassword(args){authCalls.push(['verify',args]);return {data:{user:{id:'current-user'}},error:null}},async updateUser(args){authCalls.push(['update',args]);return {data:{},error:null}}},rpc(name,args){rpcCalls.push({name,args});onRpc?.(name,args,fixture);return Promise.resolve({data:args.p_id,error:null})},from(t){calls.push(t);return{select(){return this},gte(){return this},order(){return this},range(){return Promise.resolve({data: role==='member'&&t==='transactions'?[]:role==='member'&&t==='members'?fixture.members.filter(m=>m.id===member.id):role==='member'&&['attendance','fees','points','benefits','trail_registrations'].includes(t)?(fixture[t]||[]).filter(a=>a.memberId===member.id):fixture[t]||[],error:null})}}}};
 const cleanup=initializeDashboard(mock,{role,userId:role==='admin'?'current-admin':'current-member',memberId:member.id,display_name:member.name});
 return {nodes,calls,cleanup,rpcCalls,authCalls};
}
test('Painel de administrador calcula o caixa e mostra menus',async()=>{
 const {nodes,calls,cleanup}=bootstrap('admin');await tick();
 assert.match(nodes['#content'].innerHTML,/25,00/);
 assert.match(nodes['#content'].innerHTML,/40,00/);
 assert.match(nodes['#nav'].innerHTML,/Financeiro/);
 assert.equal(calls.length,12);
 window.go('members');
 assert.match(nodes['#content'].innerHTML,/Piloto teste/);
 assert.match(nodes['#content'].innerHTML,/<th>Número<\/th>/);
 assert.match(nodes['#content'].innerHTML,/<td>082<\/td>/);
 assert.match(nodes['#content'].innerHTML,/<th>Mensalidade<\/th>/);
 assert.match(nodes['#content'].innerHTML,/>Isento<\/span>/);
 assert.doesNotMatch(nodes['#content'].innerHTML,/<th>Moto<\/th>|Telefone antigo oculto|Observação antiga oculta/);
 assert.deepEqual([...nodes['#content'].innerHTML.matchAll(/<th>(.*?)<\/th>/g)].map(x=>x[1]),['Nome','Número','Situação','Mensalidade','Data de nascimento','Ações']);
 assert.match(nodes['#content'].innerHTML,/05\/01\/1996/);
 window.openForm('members', member.id);
 assert.match(nodes['#form'].innerHTML,/<label for="f-rider_number">Número<\/label>/);
 assert.match(nodes['#form'].innerHTML,/name="rider_number" type="text" value="082"/);
 assert.match(nodes['#form'].innerHTML,/inputmode="numeric" pattern="\[0-9\]\+"/);
 assert.doesNotMatch(nodes['#form'].innerHTML,/motorcycle/);
 assert.match(nodes['#form'].innerHTML,/name="fee_exempt"/);
 assert.match(nodes['#form'].innerHTML,/value="true" selected>Isento/);
 assert.deepEqual([...nodes['#form'].innerHTML.matchAll(/<label for="f-(.*?)">(.*?)<\/label>/g)].map(x=>x[2]),['Nome','Número','Situação','Mensalidade','Data de nascimento']);
 assert.doesNotMatch(nodes['#form'].innerHTML,/name="phone"|name="notes"/);
 window.openForm('members');
 assert.match(nodes['#form'].innerHTML,/name="rider_number" type="text" value=""/);
 assert.match(nodes['#form'].innerHTML,/value="false" selected>Pagante/);
 window.openForm('fees');
 assert.match(nodes['#form'].innerHTML,/Piloto teste \(Isento\)/);
 window.openGenerate();
 assert.match(nodes['#form'].innerHTML,/Isentos serão registrados com valor zero/);
 cleanup();
});
test('Integrante vê área pessoal, sem caixa ou ações de edição',async()=>{
 const {nodes,cleanup}=bootstrap('member');await tick();
 assert.match(nodes['#content'].innerHTML,/Minha área/);
 assert.doesNotMatch(nodes['#content'].innerHTML,/Saldo do caixa/);
 assert.doesNotMatch(nodes['#nav'].innerHTML,/Financeiro|Configurações/);
 window.go('fees');
 assert.match(nodes['#content'].innerHTML,/Minhas mensalidades/);
 assert.doesNotMatch(nodes['#content'].innerHTML,/Lançar mensalidade|Dar baixa|Excluir|Editar/);
 window.go('transactions');
 assert.match(nodes['#content'].innerHTML,/Minhas mensalidades/);
 cleanup();
});

test('Mensalidades filtra referência, situação e histórico sem alterar totais',async()=>{
 const {nodes,cleanup}=bootstrap('admin');await tick();
 window.go('fees');
 assert.match(nodes['#content'].innerHTML,/Mês de referência/);
 assert.match(nodes['#content'].innerHTML,/<td>40,00|R\$\s*40,00/);
 assert.doesNotMatch(nodes['#content'].innerHTML,/10\/01\/2020/);
 window.setFeeFilter('month','');
 assert.match(nodes['#content'].innerHTML,/10\/01\/2020/);
 assert.match(nodes['#content'].innerHTML,/>Em atraso<\/span>/);
 assert.match(nodes['#content'].innerHTML,/80,00/);
 assert.match(nodes['#content'].innerHTML,/>Isento<\/span>/);
 window.setFeeFilter('status','Em atraso');
 assert.match(nodes['#content'].innerHTML,/10\/01\/2020/);
 assert.doesNotMatch(nodes['#content'].innerHTML,/>Isento<\/span>/);
 assert.match(nodes['#content'].innerHTML,/80,00/);
 window.setFeeFilter('status','Pendente');
 assert.doesNotMatch(nodes['#content'].innerHTML,/10\/01\/2020/);
 assert.match(nodes['#content'].innerHTML,/>Pendente<\/span>/);
 window.setFeeFilter('month','2020-02');
 assert.match(nodes['#content'].innerHTML,/Nenhuma mensalidade encontrada/);
 window.setFeeFilter('status','');
 assert.match(nodes['#content'].innerHTML,/>Isento<\/span>/);
 window.openGenerate();
 assert.match(nodes['#form'].innerHTML,/name="month" type="month" value="2020-02"/);
 assert.match(nodes['#form'].innerHTML,/name="amount" type="number" value="40"/);
 window.go('settings');
 assert.match(nodes['#content'].innerHTML,/name="due_day" type="number" value="10"/);
 assert.match(nodes['#content'].innerHTML,/max="31" step="1"/);
 cleanup();
});

test('Rateio por pessoa preserva os centavos e dá duas cotas com um acompanhante',()=>{
 const result=calculateMeetingShares(100,[{member_id:otherMember.id,guests:0},{member_id:member.id,guests:1}]);
 assert.equal(result.people,3);
 assert.deepEqual(result.shares.map(r=>r.cents),[6667,3333]);
 assert.equal(result.shares.reduce((n,r)=>n+r.cents,0),10000);
 const small=calculateMeetingShares(0.01,[{member_id:member.id,guests:1},{member_id:otherMember.id,guests:0}]);
 assert.equal(small.shares.reduce((n,r)=>n+r.cents,0),1);
 assert.throws(()=>calculateMeetingShares(100,[{member_id:member.id,guests:-1}]));
 assert.throws(()=>calculateMeetingShares(100,[{member_id:member.id,guests:0},{member_id:member.id,guests:0}]));
});
test('Admin vê rateio, acompanhantes, saldo e ação de baixa',async()=>{
 const {nodes,cleanup}=bootstrap('admin');await tick();
 window.go('meetings');
 assert.match(nodes['#content'].innerHTML,/<th>Pessoas<\/th>/);
 assert.match(nodes['#content'].innerHTML,/33,33/);
 window.openForm('meetings',meeting.id);
 assert.match(nodes['#form'].innerHTML,/Dividir gastos/);
 assert.match(nodes['#form'].innerHTML,/name="split_total" type="number".*value="100"/);
 assert.match(nodes['#form'].innerHTML,/name="guests_00000000-0000-4000-8000-000000000001".*value="1"/);
 assert.match(nodes['#form'].innerHTML,/Há cotas pagas/);
 window.openMeetingCosts(meeting.id);
 assert.match(nodes['#form'].innerHTML,/66,67/);
 assert.match(nodes['#form'].innerHTML,/33,33/);
 assert.match(nodes['#form'].innerHTML,/Desfazer baixa/);
 assert.match(nodes['#form'].innerHTML,/Dar baixa/);
 assert.match(nodes['#form'].innerHTML,/separados do caixa geral/);
 window.go('transactions');
 assert.match(nodes['#content'].innerHTML,/25,00/);
 assert.doesNotMatch(nodes['#content'].innerHTML,/66,67|33,33/);
 cleanup();
});
test('Integrante vê só a própria cota, sem poder baixar o pagamento',async()=>{
 const {nodes,cleanup}=bootstrap('member');await tick();
 window.go('meetings');
 assert.match(nodes['#content'].innerHTML,/Minha cota/);
 assert.match(nodes['#content'].innerHTML,/66,67/);
 assert.match(nodes['#content'].innerHTML,/>Pago<\/span>/);
 assert.doesNotMatch(nodes['#content'].innerHTML,/33,33|Dar baixa|Outro integrante/);
 cleanup();
});

test('Reunião com rateio pode ser salva incompleta e editada depois',async()=>{
 const {nodes,cleanup,rpcCalls}=bootstrap('admin');await tick();
 window.go('meetings');
 assert.match(nodes['#content'].innerHTML,/>A definir<\/span>/);
 assert.match(nodes['#content'].innerHTML,/Completar rateio/);
 window.openForm('meetings',draftMeeting.id);
 assert.match(nodes['#form'].innerHTML,/name="split_total" type="number".*value="450"/);
 window.openMeetingCosts(draftMeeting.id);
 assert.match(nodes['#form'].innerHTML,/Rateio a definir/);
 assert.doesNotMatch(nodes['#form'].innerHTML,/Dar baixa/);
 window.openForm('meetings');
 assert.match(nodes['#form'].innerHTML,/Valor total dos gastos \(R\$\) — opcional/);
 const NativeFormData=globalThis.FormData;
 try {
  for(const testCase of [{amount:'',people:false},{amount:'450',people:false},{amount:'',people:true}]){
   window.openForm('meetings');
   const fd=new NativeFormData();
   for(const [k,v] of Object.entries({title:'Agendamento',date:'2026-12-20',status:'Agendada',split_enabled:'true',split_total:testCase.amount}))fd.append(k,v);
   if(testCase.people){fd.append('attendees',member.id);fd.append('guests_'+member.id,'1')}
   globalThis.FormData=function(){return fd};
   await nodes['#form'].onsubmit({preventDefault(){},currentTarget:{querySelector(){return {disabled:false}}}});
   const call=rpcCalls.at(-1);
   assert.equal(call.name,'save_meeting');
   assert.equal(call.args.p_split_enabled,true);
   assert.equal(call.args.p_split_total,Number(testCase.amount||0));
   assert.equal(call.args.p_attendees.length,testCase.people?1:0);
  }
 }finally{globalThis.FormData=NativeFormData;cleanup()}
});

const extraMeeting={id:'meeting-extra',kind:'meetings',title:'Reunião com cota pendente',date:'2020-03-10',status:'Realizada',split_enabled:true,split_total:20};
const freeMeeting={id:'meeting-free',kind:'meetings',title:'Reunião sem cobrança',date:'2020-04-10',status:'Realizada',split_enabled:false,split_total:0};
const trail={id:'trail-test',kind:'trails',title:'Trilha de teste',date:'2020-02-02',status:'Realizada',location:'São João do Sul'};
const otherTrail={id:'trail-other',kind:'trails',title:'Trilha exclusiva de outro membro',date:'2020-03-01',status:'Realizada'};
const sheetFixture={
 ...tables,
 fees:[...tables.fees,{id:'other-fee',memberId:otherMember.id,amount:999,status:'Pendente',month:'2020-01'}],
 activities:[...tables.activities,extraMeeting,freeMeeting,trail,otherTrail],
 trail_registrations:[{id:'reg1',activity:trail.id,memberId:member.id,paid_at:null},{id:'reg2',activity:otherTrail.id,memberId:otherMember.id,paid_at:null}],
 attendance:[...meetingAttendance,
  {id:'a4',activity:extraMeeting.id,memberId:member.id,date:extraMeeting.date,share_amount:20,guest_count:0,share_paid_at:null},
  {id:'a5',activity:freeMeeting.id,memberId:member.id,date:freeMeeting.date,share_amount:0,guest_count:0,share_paid_at:null},
  {id:'a6',activity:trail.id,memberId:member.id,date:trail.date},
  {id:'a7',activity:otherTrail.id,memberId:otherMember.id,date:otherTrail.date}],
 points:[{id:'pt1',memberId:member.id,title:'Limpeza de trilha',date:'2020-02-01',value:25},{id:'pt2',memberId:otherMember.id,title:'Pontos privados',date:'2020-02-01',value:999}],
 settings:[{...tables.settings[0],trailPoints:100,meetingPoints:50}]
};

test('Ficha individual soma somente os débitos do integrante e separa rateios de mensalidades',async()=>{
 const {nodes,cleanup}=bootstrap('admin',sheetFixture);await tick();
 window.go('members');
 assert.match(nodes['#content'].innerHTML,/Ver ficha/);
 window.openMemberSheet(member.id);
 const html=nodes['#content'].innerHTML;
 assert.match(html,/Ficha do integrante/);
 assert.match(html,/Piloto teste/);
 assert.match(html,/>082<\/strong>/);
 assert.match(html,/05\/01\/1996/);
 assert.match(html,/Total pendente<\/div><strong class="red">R\$\s*100,00/);
 assert.match(html,/Mensalidades pendentes<\/div><strong class="">R\$\s*80,00/);
 assert.match(html,/Rateios pendentes<\/div><strong class="">R\$\s*20,00/);
 assert.match(html,/Rateios pagos<\/div><strong class="green">R\$\s*66,67/);
 assert.match(html,/Mensalidades pagas<\/div><strong class="green">R\$\s*40,00/);
 assert.match(html,/Reunião sem valor/);
 assert.match(html,/A definir/);
 assert.match(html,/Sem rateio/);
 assert.match(html,/Trilha de teste/);
 assert.match(html,/Limpeza de trilha/);
 assert.match(html,/Pontuação<\/div><strong class="">235<\/strong>/);
 assert.match(html,/#2 no ranking geral/);
 assert.doesNotMatch(html,/999,00|Outro integrante|Pontos privados|Trilha exclusiva|Observação antiga oculta|Telefone antigo oculto/);
 window.openForm('members',member.id);
 assert.match(nodes['#form'].innerHTML,/value="082"/);
 window.go('members');
 assert.match(nodes['#content'].innerHTML,/Ver ficha/);
 assert.doesNotMatch(nodes['#content'].innerHTML,/Total pendente/);
 window.openMemberSheet(otherMember.id);
 assert.match(nodes['#content'].innerHTML,/Outro integrante/);
 assert.match(nodes['#content'].innerHTML,/999,00/);
 cleanup();
});

test('Ficha pessoal não permite escolher outro integrante nem exibe posição não verificável no ranking',async()=>{
 const {nodes,cleanup}=bootstrap('member',sheetFixture);await tick();
 window.go('members');
 window.openMemberSheet(member.id);
 const html=nodes['#content'].innerHTML;
 assert.match(html,/Minha ficha/);
 assert.match(html,/100,00/);
 assert.doesNotMatch(html,/Editar cadastro|no ranking geral|Outro integrante|999,00|Pontos privados/);
 window.openMemberSheet(otherMember.id);
 assert.equal(nodes['#content'].innerHTML,html);
 cleanup();
});

test('Ficha com cadastro novo exibe histórico vazio e total zerado',async()=>{
 const {nodes,cleanup}=bootstrap('admin',{...tables,members:[{...member,fee_exempt:false}],fees:[],attendance:[],activities:[],points:[]});await tick();
 window.openMemberSheet(member.id);
 const html=nodes['#content'].innerHTML;
 assert.match(html,/Total pendente<\/div><strong class="green">R\$\s*0,00/);
 assert.match(html,/Sem mensalidades registradas/);
 assert.match(html,/Sem presenças em reuniões/);
 assert.match(html,/Sem presenças em trilhas/);
 assert.match(html,/Pontuação<\/div><strong class="">0<\/strong>/);
 cleanup();
});

const registrationOnlyTrail={id:'registered-only',kind:'trails',title:'Trilha inscrita sem presença',date:'2020-04-15',status:'Realizada',location:'SC'};
const paidTrail={id:'paid-trail',kind:'trails',title:'Trilha com presença paga',date:'2020-04-20',status:'Realizada'};
const canceledTrail={id:'canceled-trail',kind:'trails',title:'Trilha cancelada',date:'2020-04-21',status:'Cancelada'};
const freeTrail={id:'free-trail',kind:'trails',title:'Trilha gratuita',date:'2020-04-22',status:'Agendada'};
const registrationFixture={...sheetFixture,
 activities:[...sheetFixture.activities,registrationOnlyTrail,paidTrail,canceledTrail,freeTrail],
 attendance:[...sheetFixture.attendance,{id:'pt-att',activity:paidTrail.id,memberId:member.id,date:paidTrail.date}],
 trail_registrations:[...sheetFixture.trail_registrations,
 {id:'reg3',activity:registrationOnlyTrail.id,memberId:member.id,amount:180,payer:null,paid_at:null},
 {id:'reg4',activity:registrationOnlyTrail.id,memberId:otherMember.id,amount:140,payer:'Grupo',paid_at:'2020-04-15T12:00:00Z'},
 {id:'reg5',activity:paidTrail.id,memberId:member.id,amount:160,payer:'Integrante',paid_at:'2020-04-20T12:00:00Z'},
 {id:'reg6',activity:canceledTrail.id,memberId:member.id,amount:70,payer:null,paid_at:null},
 {id:'reg7',activity:freeTrail.id,memberId:member.id,amount:0,payer:null,paid_at:null}],
 transactions:[...sheetFixture.transactions,{id:'linked',title:'Inscrição - Trilha inscrita sem presença - Outro integrante',category:'Inscrições de trilhas',type:'Despesa',amount:140,date:'2020-04-15',trail_registration_id:'reg4'}]
};

test('Trilhas permitem valores diferentes e escolher quem pagou cada inscrição',async()=>{
 const {nodes,cleanup}=bootstrap('admin',registrationFixture);await tick();
 window.go('trails');
 const html=nodes['#content'].innerHTML;
 assert.match(html,/<th>Inscritos<\/th>/);
 assert.match(html,/<th>Presenças<\/th>/);
 assert.match(html,/<th>Pago pelo grupo<\/th>/);
 assert.match(html,/140,00/);
 window.openForm('trails',registrationOnlyTrail.id);
 assert.match(nodes['#form'].innerHTML,/name="amount_00000000-0000-4000-8000-000000000001"[^>]*value="180"/);
 assert.match(nodes['#form'].innerHTML,/name="amount_00000000-0000-4000-8000-000000000002"[^>]*value="140"/);
 assert.match(nodes['#form'].innerHTML,/value="Grupo" selected>Pago pelo grupo/);
 assert.match(nodes['#form'].innerHTML,/name="registrations" value="00000000-0000-4000-8000-000000000001" checked/);
 assert.match(nodes['#form'].innerHTML,/name="attendees" value="00000000-0000-4000-8000-000000000001"\s+>/);
 assert.match(nodes['#form'].innerHTML,/despesa automática no caixa/);
 window.openTrailRegistrations(registrationOnlyTrail.id);
 assert.match(nodes['#form'].innerHTML,/180,00/);
 assert.match(nodes['#form'].innerHTML,/140,00/);
 assert.match(nodes['#form'].innerHTML,/Pago por: Grupo/);
 assert.match(nodes['#form'].innerHTML,/Editar inscrições/);
 window.openTrailRegistrations(canceledTrail.id);
 assert.match(nodes['#form'].innerHTML,/Cancelada/);
 window.openTrailRegistrations(freeTrail.id);
 assert.match(nodes['#form'].innerHTML,/Gratuita/);
 window.go('settings');
 assert.doesNotMatch(nodes['#content'].innerHTML,/name="freeAfter"/);
 assert.match(nodes['#content'].innerHTML,/Não há benefício automático/);
 cleanup();
});
test('Inscrições sem presença pontuam 40; ficha mostra o valor individual e responsável',async()=>{
 const {nodes,cleanup}=bootstrap('admin',registrationFixture);await tick();
 window.openMemberSheet(member.id);
 const html=nodes['#content'].innerHTML;
 assert.match(html,/Trilha inscrita sem presença/);
 assert.match(html,/180,00/);
 assert.match(html,/Trilha com presença paga/);
 assert.match(html,/160,00/);
 assert.match(html,/<td>Integrante<\/td>/);
 assert.match(html,/Pontuação<\/div><strong class="">375<\/strong>/);
 assert.match(html,/Inscrições sem presença<\/td><td>2<\/td><td>80<\/td>/);
 assert.match(html,/Trilhas com presença<\/td><td>2<\/td><td>120<\/td>/);
 assert.match(html,/Total pendente<\/div><strong class="red">R\$\s*100,00/);
 assert.doesNotMatch(html,/140,00|Outro integrante/);
 window.openMemberSheet(otherMember.id);
 assert.match(nodes['#content'].innerHTML,/<td>Grupo<\/td>/);
 assert.match(nodes['#content'].innerHTML,/140,00/);
 cleanup();
});
test('Trilha pode ser salva vazia ou com valores individualizados e pagadores distintos',async()=>{
 const {nodes,cleanup,rpcCalls}=bootstrap('admin',registrationFixture);await tick();
 const NativeFormData=globalThis.FormData;
 try{
  for(const spec of [{regs:[],present:[]},{regs:[{id:member.id,amount:'',payment:'pending'}],present:[]},{regs:[{id:member.id,amount:'180',payment:'Integrante'},{id:otherMember.id,amount:'140',payment:'Grupo'}],present:[member.id]}]){
   window.openForm('trails');
   const fd=new NativeFormData();
   for(const [k,v] of Object.entries({title:'Teste',date:'2026-12-30',status:'Agendada'}))fd.append(k,v);
   for(const r of spec.regs){fd.append('registrations',r.id);fd.append('amount_'+r.id,r.amount);fd.append('payment_'+r.id,r.payment)}
   for(const id of spec.present)fd.append('attendees',id);
   globalThis.FormData=function(){return fd};
   await nodes['#form'].onsubmit({preventDefault(){},currentTarget:{querySelector(){return {disabled:false}}}});
   const call=rpcCalls.at(-1);
   assert.equal(call.name,'save_trail');
   assert.deepEqual(call.args.p_registrations,spec.regs.map(r=>({member_id:r.id,amount:r.amount===''?null:Number(r.amount),payer:r.payment==='pending'?null:r.payment,paid:r.payment!=='pending'})));
   assert.deepEqual(call.args.p_attendees,spec.present);
  }
 }finally{globalThis.FormData=NativeFormData;cleanup()}
});
test('Financeiro contabiliza somente despesa do grupo e protege o lançamento vinculado',async()=>{
 const {nodes,cleanup}=bootstrap('admin',registrationFixture);await tick();
 window.go('transactions');
 const html=nodes['#content'].innerHTML;
 assert.match(html,/Inscrição vinculada/);
 assert.match(html,/140,00/);
 assert.match(html,/-\s*R\$\s*115,00/);
 assert.doesNotMatch(html,/160,00|180,00/);
 window.openForm('transactions','linked');
 assert.match(nodes['#toast'].textContent,/Edite o pagamento na inscrição/);
 await window.removeItem('transactions','linked');
 assert.match(nodes['#toast'].textContent,/Desfaça ou corrija o pagamento pela trilha/);
 cleanup();
});
test('Integrante vê só a própria inscrição, não pode editar nem consultar registros de terceiros',async()=>{
 const {nodes,cleanup,rpcCalls}=bootstrap('member',registrationFixture);await tick();
 window.go('trails');
 const html=nodes['#content'].innerHTML;
 assert.match(html,/Minha inscrição/);
 assert.match(html,/Pendente/);
 assert.match(html,/Pago/);
 assert.match(html,/160,00/);
 assert.doesNotMatch(html,/140,00|Outro integrante|Editar inscrições/);
 window.openTrailRegistrations(registrationOnlyTrail.id);
 window.openForm('trails',registrationOnlyTrail.id);
 assert.equal(rpcCalls.length,0);
 cleanup();
});

test('Pontuação de trilha: 60 presença, 40 inscrição sem presença, zero em evento cancelado',()=>{
 const registered={status:'Realizada',attendees:[],registrations:[{memberId:member.id,paid_at:null,payer:null}]};
 assert.equal(calculateTrailPoints(registered,member.id),40);
 assert.equal(calculateTrailPoints({...registered,attendees:[member.id]},member.id),60);
 assert.equal(calculateTrailPoints({...registered,registrations:[],attendees:[member.id]},member.id),60);
 assert.equal(calculateTrailPoints(registered,otherMember.id),0);
 assert.equal(calculateTrailPoints({...registered,status:'Agendada'},member.id),40);
 assert.equal(calculateTrailPoints({...registered,status:'Agendada',attendees:[member.id]},member.id),60);
 assert.equal(calculateTrailPoints({...registered,status:'Cancelada'},member.id),0);
 assert.equal(calculateTrailPoints({...registered,status:'Cancelada',attendees:[member.id]},member.id),0);
 assert.equal(calculateTrailPoints({...registered,registrations:[{memberId:member.id,paid_at:'2020-01-01T00:00:00Z',payer:'Grupo'}]},member.id),40);
});
test('Ranking e ficha usam a regra de 60/40, independente da antiga configuração',async()=>{
 const {nodes,cleanup}=bootstrap('admin',registrationFixture);await tick();
 window.go('points');
 assert.match(nodes['#content'].innerHTML,/Piloto teste<\/td><td>375<\/td>/);
 assert.match(nodes['#content'].innerHTML,/60 pontos com presença confirmada ou 40 pontos/);
 window.go('settings');
 assert.doesNotMatch(nodes['#content'].innerHTML,/name="trailPoints"/);
 assert.match(nodes['#content'].innerHTML,/60 pontos com presença confirmada ou 40 pontos/);
 window.openTrailRegistrations(registrationOnlyTrail.id);
 assert.match(nodes['#form'].innerHTML,/Pontos: 40/);
 window.openTrailRegistrations(paidTrail.id);
 assert.match(nodes['#form'].innerHTML,/Pontos: 60/);
 cleanup();
});

test('Extrato automático substitui crédito de inscrição por presença e remove crédito cancelado',()=>{
 const t={id:'trilha-1',title:'Trilha Teste',date:'2026-12-20',status:'Agendada',registrations:[{memberId:member.id}],attendees:[]};
 const fixture={trails:[t],meetings:[],points:[],settings:{}};
 const before=buildPointHistory(fixture);
 assert.equal(before.length,1);
 assert.equal(before[0].value,40);
 assert.equal(before[0].reason,'Inscrição confirmada');
 t.attendees=[member.id];
 const after=buildPointHistory(fixture);
 assert.equal(after.length,1);
 assert.equal(after[0].id,before[0].id);
 assert.equal(after[0].value,60);
 assert.equal(after[0].reason,'Presença confirmada');
 t.status='Cancelada';
 assert.deepEqual(buildPointHistory(fixture),[]);
});
test('Após salvar confirmação em trilha agendada, ranking e histórico são atualizados sem lançamento manual',async()=>{
 const fixture={...tables,activities:[],attendance:[],trail_registrations:[],points:[]};
 const {nodes,cleanup,rpcCalls}=bootstrap('admin',fixture,(name,args,db)=>{
  assert.equal(name,'save_trail');
  db.activities=[{id:args.p_id,kind:'trails',title:args.p_title,status:args.p_status,date:args.p_date}];
  db.trail_registrations=args.p_registrations.map(r=>({id:'reg-confirmed',activity:args.p_id,memberId:r.member_id,amount:r.amount,payer:r.payer,paid_at:null}));
  db.attendance=args.p_attendees.map(id=>({id:'att-confirmed',activity:args.p_id,memberId:id,date:args.p_date}));
 });
 await tick();
 const NativeFormData=globalThis.FormData;
 try{
  for(const spec of [{status:'Agendada',present:false,value:40},{status:'Agendada',present:true,value:60},{status:'Agendada',present:true,value:60},{status:'Cancelada',present:true,value:0}]){
   window.go('trails');
   const existing=fixture.activities[0]?.id;
   window.openForm('trails',existing);
   const fd=new NativeFormData();
   for(const [key,v] of Object.entries({title:'Trilha em teste',date:'2026-12-20',status:spec.status}))fd.append(key,v);
   fd.append('registrations',member.id);
   fd.append('amount_'+member.id,'');
   fd.append('payment_'+member.id,'pending');
   if(spec.present)fd.append('attendees',member.id);
   globalThis.FormData=function(){return fd};
   await nodes['#form'].onsubmit({preventDefault(){},currentTarget:{querySelector(){return {disabled:false}}}});
   assert.equal(rpcCalls.at(-1).name,'save_trail');
   window.go('points');
   const html=nodes['#content'].innerHTML;
   assert.match(html,new RegExp('Piloto teste</td><td>'+spec.value+'</td>'));
   assert.match(html,/Histórico de pontos/);
   if(spec.value){
    assert.match(html,/1 registro\(s\)/);
    assert.match(html,/>Automático<\/span>/);
    assert.match(html,new RegExp('<b>\\+'+spec.value+'</b>'));
    assert.doesNotMatch(html,/Nenhum lançamento de pontos/);
   }else{
    assert.match(html,/0 registro\(s\)/);
    assert.match(html,/Nenhum lançamento de pontos/);
   }
   assert.equal(fixture.points.length,0);
  }
 }finally{globalThis.FormData=NativeFormData;cleanup()}
});

const financeFixture={
 ...tables,
 fees:[
   {id:'paid',memberId:member.id,month:'2026-10',amount:40,status:'Pago',paid_at:'2026-12-01T03:00:00Z'},
   {id:'paid-before',memberId:otherMember.id,month:'2026-11',amount:40,status:'Pago',paid_at:'2026-12-01T02:59:59Z'},
   {id:'pending-fee',memberId:otherMember.id,month:'2026-12',amount:40,status:'Pendente'},
   {id:'exempt-fee',memberId:member.id,month:'2026-12',amount:0,status:'Isento'},
 ],
 transactions:[
   {id:'opening',title:'Saldo inicial',type:'Receita',is_opening_balance:true,date:'2026-11-01',amount:500},
   {id:'income',title:'Doação',type:'Receita',date:'2026-12-06',amount:100.01,category:'Doações'},
   {id:'expense',title:'Material',type:'Despesa',date:'2026-12-06',amount:10.01,category:'Materiais'},
   {id:'trail-expense',title:'Inscrição de trilha',type:'Despesa',date:'2026-12-06',amount:60,trail_registration_id:'reg-group',category:'Inscrições de trilhas'}
 ],
 trail_registrations:[
   {id:'reg-personal',memberId:member.id,amount:100,payer:'Integrante',paid_at:'2026-12-06T12:00:00Z'},
   {id:'reg-group',memberId:otherMember.id,amount:60,payer:'Grupo',paid_at:'2026-12-06T12:00:00Z'}
 ]
};
test('Extrato separa saldo inicial, receitas, despesas, mensalidades e inscrições vinculadas',()=>{
 const ledger=buildCashLedger(financeFixture);
 assert.equal(ledger.length,6);
 assert.equal(cashPaymentDate('2026-12-01T02:59:59Z'),'2026-11-30');
 assert.equal(cashPaymentDate('2026-12-01T03:00:00Z'),'2026-12-01');
 const all=summarizeCash(ledger),dec=summarizeCash(ledger,'2026-12'),nov=summarizeCash(ledger,'2026-11');
 assert.deepEqual([all.opening,all.income,all.expense,all.closing],[50000,18001,7001,61000]);
 assert.deepEqual([dec.previous,dec.opening,dec.income,dec.expense,dec.closing],[54000,0,14001,7001,61000]);
 assert.deepEqual([nov.previous,nov.opening,nov.income,nov.expense,nov.closing],[0,50000,4000,0,54000]);
 assert.equal(summarizeCash(ledger,'2026').closing,61000);
 assert.equal(summarizeCash(ledger,'2027-01').previous,61000);
 assert.deepEqual(Object.fromEntries(dec.categories)['Inscrições de trilhas'],{income:0,expense:6000});
 assert.equal(all.categories.some(([k])=>k==='Saldo inicial'),false);
});
test('Movimento sem data permanece no histórico, sem inventar data de recebimento',()=>{
 const ledger=buildCashLedger({fees:[{id:'legacy',month:'2025-01',status:'Pago',amount:40}]});
 assert.equal(ledger[0].date,'');
 assert.equal(summarizeCash(ledger).closing,4000);
 assert.equal(summarizeCash(ledger,'2025-01').closing,0);
 assert.equal(summarizeCash(ledger,'2025-01').undated,1);
});
test('Financeiro filtra extrato por período e origem sem alterar o fechamento',async()=>{
 const {nodes,cleanup}=bootstrap('admin',financeFixture);await tick();
 window.go('transactions');
 const content=()=>nodes['#content'].innerHTML;
 assert.match(content(),/610,00/);
 assert.match(content(),/Fechamento do período/);
 window.setCashFilter('year','2026');
 window.setCashFilter('month','12');
 assert.match(content(),/540,00/);
 assert.match(content(),/140,01/);
 assert.match(content(),/70,01/);
 assert.match(content(),/610,00/);
 assert.match(content(),/Inscrição vinculada/);
 window.setCashFilter('source','fee');
 assert.doesNotMatch(content(),/Inscrição vinculada/);
 assert.match(content(),/610,00/);
 window.openForm('transactions','opening');
 assert.match(nodes['#form'].innerHTML,/Valor existente/);
 assert.match(nodes['#form'].innerHTML,/não está registrado/);
 await window.removeItem('transactions','opening');
 assert.match(nodes['#toast'].textContent,/Saldo inicial/);
 cleanup();
});
test('Saldo inicial usa RPC dedicada e não expõe ação ao integrante',async()=>{
 const {nodes,cleanup,rpcCalls}=bootstrap('admin',financeFixture);await tick();
 window.openCashOpening();
 const orig=globalThis.FormData;
 globalThis.FormData=class{get(k){return {opening_amount:'650.50',opening_date:'2026-11-01'}[k]}};
 try{
   const submit={disabled:false};
   await nodes['#form'].onsubmit({preventDefault(){},currentTarget:{querySelector(){return submit}}});
   assert.deepEqual(rpcCalls.at(-1),{name:'save_cash_opening',args:{p_amount:650.5,p_date:'2026-11-01'}});
 }finally{globalThis.FormData=orig;cleanup()}
 const memberSession=bootstrap('member',financeFixture);await tick();
 window.openCashOpening();window.cashCurrentMonth();window.go('transactions');
 assert.doesNotMatch(memberSession.nodes['#content'].innerHTML,/Saldo inicial|Fechamento do período/);
 assert.equal(memberSession.rpcCalls.length,0);
 memberSession.cleanup();
});

test('Administração lista contas, cria vínculo e exibe senha uma vez',async()=>{
 const oldFetch=globalThis.fetch,oldFD=globalThis.FormData,requests=[];
 let accounts=[{memberId:member.id,role:'member',active:true,email:'pilot@example.com'}];
 globalThis.fetch=async (url,options)=>{
   requests.push({url,options});
   if(options.method==='GET')return Response.json({accounts});
   const data=JSON.parse(options.body);
   accounts=[...accounts,{memberId:data.memberId,role:'member',active:true,email:data.email}];
   return Response.json({email:data.email,password:'Generated_OnlyOnce_!9'},{status:201});
 };
 const {nodes,cleanup}=bootstrap('admin');
 try{
  await tick();window.go('users');await tick();
  assert.match(nodes['#nav'].innerHTML,/Administração de usuários/);
  assert.match(nodes['#content'].innerHTML,/pilot@example.com/);
  assert.match(nodes['#content'].innerHTML,/Sem acesso/);
  window.setUserFilter('Sem acesso');
  assert.doesNotMatch(nodes['#content'].innerHTML,/pilot@example.com/);
  window.openUserCreate(otherMember.id);
  assert.match(nodes['#form'].innerHTML,/E-mail de acesso/);
  globalThis.FormData=class{get(k){return {memberId:otherMember.id,email:'new@example.com'}[k]}};
  await nodes['#form'].onsubmit({preventDefault(){},currentTarget:{querySelector(){return {disabled:false}}}});
  assert.match(nodes['#form'].innerHTML,/Generated_OnlyOnce_!9/);
  assert.doesNotMatch(nodes['#content'].innerHTML,/Generated_OnlyOnce_!9/);
  const post=requests.find(r=>r.options.method==='POST');
  assert.deepEqual(JSON.parse(post.options.body),{action:'create',memberId:otherMember.id,email:'new@example.com'});
  assert.equal(post.options.headers.Authorization,'Bearer test-session');
  window.closeDialog();
  assert.doesNotMatch(nodes['#form'].innerHTML,/Generated_OnlyOnce_!9/);
 }finally{globalThis.fetch=oldFetch;globalThis.FormData=oldFD;cleanup()}
});
test('Integrante não enxerga administração e pode alterar apenas sua própria senha',async()=>{
 const {nodes,cleanup,authCalls}=bootstrap('member');
 const oldFD=globalThis.FormData;
 try{
   await tick();
   assert.doesNotMatch(nodes['#nav'].innerHTML,/Administração de usuários/);
   window.go('users');
   assert.doesNotMatch(nodes['#content'].innerHTML,/Criar acesso/);
   window.go('account');assert.match(nodes['#content'].innerHTML,/Alterar minha senha/);
   window.openMyPassword();
   globalThis.FormData=class{get(k){return {current_password:'oldPassword',new_password:'newUniquePass!9',confirm_password:'newUniquePass!9'}[k]}};
   await nodes['#form'].onsubmit({preventDefault(){},currentTarget:{querySelector(){return {disabled:false}}}});
   assert.deepEqual(authCalls,[['verify',{email:'current@example.com',password:'oldPassword'}],['update',{password:'newUniquePass!9'}]]);
   assert.equal(nodes['#form'].innerHTML,'');
 }finally{globalThis.FormData=oldFD;cleanup()}
});

test('Notificações automáticas respeitam prazo, situação de cobrança e privacidade',()=>{
 const a={id:member.id,name:'Piloto teste',status:'Ativo',birth:'1996-12-19'};
 const b={id:otherMember.id,name:'Outro integrante',status:'Ativo',birth:'1994-12-16'};
 const fixture={members:[a,b],fees:[
  {id:'late-own',memberId:a.id,month:'2026-11',amount:40,status:'Pendente',due_date:'2026-11-10'},
  {id:'due-own',memberId:a.id,month:'2026-12',amount:40,status:'Pendente',due_date:'2026-12-16'},
  {id:'paid',memberId:a.id,month:'2026-12',amount:40,status:'Pago',due_date:'2026-12-16'},
  {id:'exempt',memberId:b.id,month:'2026-12',amount:0,status:'Isento',due_date:'2026-12-16'},
  {id:'late-other',memberId:b.id,month:'2026-12',amount:40,status:'Pendente',due_date:'2026-12-10'},
  {id:'future',memberId:a.id,month:'2027-01',amount:40,status:'Pendente',due_date:'2027-01-10'},
  {id:'no-due',memberId:a.id,month:'2026-10',amount:40,status:'Pendente'}
 ],activities:[
  {id:'meeting',kind:'meetings',title:'Reunião hoje',date:'2026-12-16',status:'Agendada'},
  {id:'trail',kind:'trails',title:'Trilha próxima',date:'2026-12-22',status:'Agendada'},
  {id:'cancelled',kind:'trails',title:'Cancelada',date:'2026-12-17',status:'Cancelada'},
  {id:'far',kind:'trails',title:'Futura',date:'2026-12-30',status:'Agendada'}
 ],announcements:[
  {id:'news',title:'Aviso',message:'Recado',date:'2026-12-15'},
  {id:'old',title:'Antigo',message:'Recado anterior',date:'2026-10-01'},
  {id:'future-news',title:'Futuro',message:'Recado agendado',date:'2026-12-17'}
 ]};
 const admin=buildNotifications(fixture,{role:'admin'},'2026-12-16');
 const own=buildNotifications(fixture,{role:'member',memberId:a.id},'2026-12-16');
 assert.equal(admin.length,9);
 assert.equal(own.length,7);
 assert.ok(admin.some(n=>n.key.startsWith('fee:late-other')));
 assert.ok(admin.some(n=>n.type==='birthdays'&&n.message.includes(b.name)));
 assert.ok(!own.some(n=>n.message.includes(b.name)||n.key.startsWith('fee:late-other')));
 assert.ok(own.some(n=>n.title==='Mensalidade vence hoje'));
 assert.ok(own.some(n=>n.title==='Mensalidade pendente'));
 assert.ok(own.some(n=>n.title==='Reunião hoje'));
 assert.ok(own.some(n=>n.title==='Trilha nos próximos dias'));
 assert.ok(own.some(n=>n.title==='Aniversário próximo'));
 assert.ok(own.some(n=>n.type==='announcements'));
 assert.ok(!admin.some(n=>/fee:paid|fee:exempt|fee:future|activity:cancelled|activity:far|announcement:old|announcement:future-news/.test(n.key)));
 const tomorrow=buildNotifications(fixture,{role:'member',memberId:a.id},'2026-12-17');
 assert.ok(tomorrow.some(n=>n.key.startsWith('fee:due-own:late:')));
 assert.ok(!tomorrow.some(n=>n.key.startsWith('activity:meeting')));
});
test('Aniversários incluem virada do ano e 29 de fevereiro em ano não bissexto',()=>{
 const f={members:[{id:member.id,status:'Ativo',name:'Janeiro',birth:'1996-01-02'},{id:otherMember.id,status:'Ativo',name:'Fevereiro',birth:'1996-02-29'}]};
 assert.equal(buildNotifications(f,{role:'admin'},'2026-12-29')[0].date,'2027-01-02');
 assert.equal(buildNotifications(f,{role:'admin'},'2027-02-28')[0].date,'2027-02-28');
});
test('Central mostra contador, marca avisos lidos por RPC e mantém estado no recarregamento',async()=>{
 const day=cashPaymentDate(new Date());
 const fixture={...tables,fees:[],activities:[],announcements:[{id:'current-notice',title:'Comunicado atual',message:'Mensagem <segura>',date:day}],members:[],notification_reads:[]};
 const {nodes,cleanup,rpcCalls}=bootstrap('admin',fixture,(name,args,f)=>{
  if(name==='mark_notifications_read')f.notification_reads.push(...args.p_keys.map(notice_key=>({notice_key})));
 });
 await tick();
 assert.match(nodes['#nav'].innerHTML,/Notificações/);
 assert.equal(nodes['#notice-badge'].textContent,'1');
 window.go('notifications');await tick();
 assert.match(nodes['#content'].innerHTML,/Comunicado atual/);
 assert.match(nodes['#content'].innerHTML,/Mensagem &lt;segura&gt;/);
 assert.doesNotMatch(nodes['#content'].innerHTML,/Mensagem <segura>/);
 await window.markAllNotices();
 assert.deepEqual(rpcCalls.at(-1),{name:'mark_notifications_read',args:{p_keys:['announcement:current-notice:'+day]}});
 assert.equal(nodes['#notice-badge'].hidden,true);
 await window.refreshNotifications();
 assert.equal(nodes['#notice-badge'].textContent,'0');
 window.setNoticeFilter('read','unread');
 assert.match(nodes['#content'].innerHTML,/Nenhum aviso encontrado/);
 cleanup();
});

test('Lançamentos aparecem imediatamente sem depender da data do evento; avisos privados são filtrados',()=>{
 const today='2026-12-16',created='2026-12-16T15:00:00Z';
 const events=[
  {id:'future-trail',type:'trails',audience:'group',title:'Trilha cadastrada',message:'Evento em março',created_at:created},
  {id:'fee-own',type:'fees',audience:'member',member_id:member.id,title:'Mensalidade lançada',message:'R$ 40,00',ref_month:'2027-01',created_at:created},
  {id:'fee-other',type:'fees',audience:'member',member_id:otherMember.id,title:'Pagamento confirmado',message:'R$ 40,00',created_at:created},
  {id:'cash',type:'transactions',audience:'admin',title:'Movimentação registrada',message:'R$ 100,00',created_at:created},
  {id:'test-admin',type:'test',audience:'user',user_id:'current-admin',title:'Notificação de teste',message:'Teste privado',created_at:created},
  {id:'test-other',type:'test',audience:'user',user_id:'someone-else',title:'Notificação de teste',message:'Teste de outro usuário',created_at:created},
  {id:'old',type:'trails',audience:'group',title:'Registro antigo',message:'Antigo',created_at:'2026-10-01T12:00:00Z'}
 ];
 const fixture={events,members:[member,otherMember],activities:[{id:'far',kind:'trails',title:'Trilha em março',date:'2027-03-05',status:'Agendada'}]};
 const admin=buildNotifications(fixture,{role:'admin',userId:'current-admin'},today);
 const own=buildNotifications(fixture,{role:'member',memberId:member.id,userId:'current-member'},today);
 assert.deepEqual(new Set(admin.map(n=>n.key)),new Set(['event:future-trail','event:fee-own','event:fee-other','event:cash','event:test-admin']));
 assert.deepEqual(new Set(own.map(n=>n.key)),new Set(['event:future-trail','event:fee-own']));
 assert.equal(own.find(n=>n.key==='event:fee-own').month,'2027-01');
});
test('Administrador dispara aviso de teste isolado e visualiza o resultado; integrante não pode disparar',async()=>{
 const fixture={...tables,activities:[],fees:[],announcements:[],notification_events:[],notification_reads:[]};
 const {nodes,cleanup,rpcCalls}=bootstrap('admin',fixture,(name,args,f)=>{
  if(name==='send_test_notification')f.notification_events.push({id:'test-new',type:'test',audience:'user',user_id:'current-admin',title:'Notificação de teste',message:'Teste realizado',created_at:new Date().toISOString()});
 });
 const oldFD=globalThis.FormData;
 try{
  await tick();window.go('notifications');await tick();
  assert.match(nodes['#content'].innerHTML,/Enviar teste/);
  window.openNotificationTest();
  assert.match(nodes['#form'].innerHTML,/Somente minha conta/);
  globalThis.FormData=class{get(k){return k==='recipient'?'self':null}};
  await nodes['#form'].onsubmit({preventDefault(){},currentTarget:{querySelector(){return {disabled:false}}}});
  assert.deepEqual(rpcCalls.at(-1),{name:'send_test_notification',args:{p_member_id:null}});
  assert.match(nodes['#content'].innerHTML,/Teste realizado/);
  assert.equal(nodes['#notice-badge'].textContent,'1');
 }finally{globalThis.FormData=oldFD;cleanup()}
 const session=bootstrap('member',fixture);try{
  await tick();window.go('notifications');await tick();
  assert.doesNotMatch(session.nodes['#content'].innerHTML,/Enviar teste|Teste realizado/);
  window.openNotificationTest();
  assert.equal(session.rpcCalls.length,0);
 }finally{session.cleanup()}
});
test('Aparelho ativado esconde o painel da central e mantém controle em Minha conta',async()=>{
 const f=bootstrap('member');
 const oldNav=Object.getOwnPropertyDescriptor(globalThis,'navigator'),oldNotification=Object.getOwnPropertyDescriptor(globalThis,'Notification'),oldFetch=globalThis.fetch;
 const reg={pushManager:{async getSubscription(){return {endpoint:'https://web.push.apple.com/example'}}}};
 try{
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{userAgent:'iPhone',platform:'iPhone',serviceWorker:{async getRegistration(){return reg},async register(){return reg},ready:Promise.resolve(reg)}}});
  Object.defineProperty(globalThis,'Notification',{configurable:true,value:{permission:'granted'}});
  Object.assign(window,{isSecureContext:true,matchMedia:()=>({matches:true}),PushManager:()=>{},Notification:globalThis.Notification});
  globalThis.fetch=async()=>Response.json({enabled:true});
  await tick();
  window.go('notifications');await tick();
  assert.doesNotMatch(f.nodes['#content'].innerHTML,/push-panel|Testar neste aparelho/);
  window.go('account');await tick();
  assert.match(f.nodes['#content'].innerHTML,/Notificações no celular/);
  assert.match(f.nodes['#content'].innerHTML,/Testar neste aparelho/);
  assert.match(f.nodes['#content'].innerHTML,/Desativar/);
 }finally{
  f.cleanup();globalThis.fetch=oldFetch;
  if(oldNav)Object.defineProperty(globalThis,'navigator',oldNav);else delete globalThis.navigator;
  if(oldNotification)Object.defineProperty(globalThis,'Notification',oldNotification);else delete globalThis.Notification;
 }
});

test('Lembretes das 8h aparecem sem duplicar avisos locais e são renovados no dia seguinte',()=>{
 const day='2026-12-16',created_at=day+'T11:00:00Z';
 const a={...member,fee_exempt:false},b={...otherMember,birth:'2000-12-17'};
 const fee={id:'f1',memberId:a.id,status:'Pendente',amount:40,month:'2026-12',due_date:'2026-12-19'};
 const meeting={id:'m1',kind:'meetings',title:'Reunião',date:'2026-12-17',status:'Agendada'};
 const reminder=(id,type,audience,ref,extra={})=>({id,type,audience,reminder_ref:ref,reminder_day:day,title:type,message:'Aviso programado',created_at,...extra});
 const events=[reminder('r1','fees','member',a.id,{member_id:a.id}),reminder('r2','meetings','group',meeting.id),
  reminder('r3','birthdays','group',b.id),reminder('r4','fees','member',b.id,{member_id:b.id}),
  {...reminder('old','birthdays','group',b.id),reminder_day:'2026-12-15',created_at:'2026-12-15T11:00:00Z'}];
 const profile={role:'member',memberId:a.id};
 const fixture={members:[a],fees:[fee],activities:[meeting],events};
 let rows=buildNotifications(fixture,profile,day);
 assert.deepEqual(new Set(rows.map(n=>n.key)),new Set(['event:r1','event:r2','event:r3']));
 assert(rows.every(n=>n.reminder));
 rows=buildNotifications({...fixture,fees:[{...fee,status:'Pago'}],activities:[{...meeting,status:'Cancelada'}]},profile,day);
 assert.deepEqual(rows.map(n=>n.key),['event:r3']);
 assert(!buildNotifications(fixture,profile,'2026-12-17').some(n=>n.reminder));
});

test('Relatório gerencial separa referência de mensalidade, caixa, rateios e valores de inscrições',()=>{
 const day='2026-12-16',a=member.id,b=otherMember.id;
 const fixture={
  members:[{...member,fee_exempt:false},{...otherMember,fee_exempt:true}],
  fees:[
   {id:'nov',memberId:a,month:'2026-11',status:'Pago',amount:40,paid_at:'2026-12-03T15:00:00Z'},
   {id:'dec',memberId:a,month:'2026-12',status:'Pendente',amount:40,due_date:'2026-12-10'},
   {id:'dec-b',memberId:b,month:'2026-12',status:'Isento',amount:0},
   {id:'jan',memberId:a,month:'2027-01',status:'Pendente',amount:40,due_date:'2027-01-10'}
  ],
  transactions:[
   {id:'opening',date:'2026-11-01',type:'Receita',amount:100,is_opening_balance:true},
   {id:'trail-expense',date:'2026-12-16',type:'Despesa',amount:30,trail_registration_id:'r1'},
   {id:'misc',date:'2026-12-16',type:'Receita',amount:20}
  ],
  trails:[{id:'t1',title:'Trilha de dezembro',date:'2026-12-16',status:'Realizada',attendees:[a],registrations:[
    {id:'r1',memberId:a,amount:30,payer:'Grupo',paid_at:'2026-12-16T16:00:00Z'},
    {id:'r2',memberId:b,amount:80,payer:'Integrante',paid_at:'2026-12-16T16:00:00Z'}
   ]},
   {id:'t2',title:'Cancelada',date:'2026-12-15',status:'Cancelada',attendees:[a],registrations:[{memberId:a,amount:20}]},
   {id:'old-t',title:'Novembro',date:'2026-11-15',status:'Realizada',attendees:[b],registrations:[]}
  ],
  meetings:[{id:'m1',title:'Reunião',date:'2026-12-16',status:'Realizada',split_enabled:true,split_total:90,attendees:[a,b],
   attendanceRecords:[{memberId:a,guest_count:1,share_amount:60,share_paid_at:'2026-12-16T15:00:00Z'},{memberId:b,guest_count:0,share_amount:30}]},
   {id:'draft',title:'Rascunho',date:'2026-12-20',status:'Agendada',split_enabled:true,split_total:0,attendees:[a],attendanceRecords:[{memberId:a,guest_count:0,share_amount:0}]}
  ],
  points:[{id:'manual',memberId:a,value:10,title:'Apoio',date:'2026-12-16'}],
  settings:{meetingPoints:0}
 };
 const r=buildManagementReport(fixture,'2026-12',day);
 assert.equal(r.cash.previous,10000);
 assert.equal(r.cash.income,6000);
 assert.equal(r.cash.expense,3000);
 assert.equal(r.cash.closing,13000);
 assert.equal(r.fees.paid,0);
 assert.equal(r.fees.pending,4000);
 assert.equal(r.fees.overdue,4000);
 assert.equal(r.fees.exemptCount,1);
 assert.equal(r.fees.debts[0].id,a);
 assert.deepEqual(r.ranking.map(x=>[x.id,x.points]),[[a,70],[b,40]]);
 assert.equal(r.trails.length,2);
 assert.equal(r.trails[0].paidByGroup,3000);
 assert.equal(r.trails[0].paidByMember,8000);
 assert.equal(r.meetings.find(x=>x.id==='m1').people,3);
 assert.equal(r.meetings.find(x=>x.id==='m1').paid,6000);
 assert.equal(r.meetings.find(x=>x.id==='m1').pending,3000);
 assert.equal(r.meetings.find(x=>x.id==='draft').split,'A definir');
 assert.equal(buildManagementReport(fixture,'2026',day).ranking.find(x=>x.id===b).points,100);
 assert.equal(buildManagementReport(fixture,'2027-01',day).fees.overdue,0);
 assert.throws(()=>buildManagementReport(fixture,'2026-13',day),/Período inválido/);
});

test('Relatórios administrativos têm logo, seleção de período/tipo e impressão protegida',async()=>{
 const {nodes,cleanup}=bootstrap('admin');await tick();
 try{
  window.go('reports');
  assert.match(nodes['#content'].innerHTML,/Relatório geral/);
  assert.match(nodes['#content'].innerHTML,/logo-oficial\.webp/);
  assert.match(nodes['#content'].innerHTML,/Imprimir \/ PDF/);
  window.setReportFilter('year','2020');
  window.setReportFilter('month','01');
  window.setReportFilter('type','activities');
  assert.match(nodes['#content'].innerHTML,/01\/2020/);
  assert.match(nodes['#content'].innerHTML,/Reunião de teste/);
  assert.doesNotMatch(nodes['#content'].innerHTML,/<h2>Financeiro<\/h2>/);
  window.setReportFilter('type','fees');
  assert.match(nodes['#content'].innerHTML,/Mensalidades e inadimplência/);
  assert.match(nodes['#content'].innerHTML,/Piloto teste/);
  assert.doesNotMatch(nodes['#content'].innerHTML,/Reunião de teste/);
  let printed=0;window.print=()=>printed++;window.printReport();assert.equal(printed,1);
 }finally{cleanup()}
 const memberUI=bootstrap('member');await tick();
 try{
  assert.doesNotMatch(memberUI.nodes['#nav'].innerHTML,/Relatórios/);
  window.go('reports');
  assert.doesNotMatch(memberUI.nodes['#content'].innerHTML,/report-document/);
  window.print=()=>assert.fail('Integrante não pode imprimir relatório administrativo');
  window.printReport();
 }finally{memberUI.cleanup()}
});
