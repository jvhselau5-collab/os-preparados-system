import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeDashboard} from '../src/dashboard.mjs';
const tick=()=>new Promise(r=>setTimeout(r,10));
const member={id:'00000000-0000-4000-8000-000000000001',name:'Piloto teste',status:'Ativo'};
const tables={members:[member],fees:[{id:'fee',memberId:member.id,amount:40,status:'Pago',month:'2026-12',paid_at:new Date().toISOString()}],transactions:[{id:'tx',type:'Despesa',amount:15}],activities:[],attendance:[],points:[],benefits:[],announcements:[],settings:[{id:1,name:'Trilheiros Os Preparados'}]};
function bootstrap(role){
 const nodes={};
 globalThis.document={querySelector(sel){return nodes[sel]??=({innerHTML:'',textContent:'',classList:{remove(){}},hidden:true})}};
 globalThis.window={scrollTo(){}};
 const calls=[];
 const mock={from(t){calls.push(t);return{select(){return this},order(){return this},range(){return Promise.resolve({data: role==='member'&&t==='transactions'?[]:tables[t]||[],error:null})}}}};
 const cleanup=initializeDashboard(mock,{role,memberId:member.id,display_name:member.name});
 return {nodes,calls,cleanup};
}
test('Painel de administrador calcula o caixa e mostra menus',async()=>{
 const {nodes,calls,cleanup}=bootstrap('admin');await tick();
 assert.match(nodes['#content'].innerHTML,/25,00/);
 assert.match(nodes['#content'].innerHTML,/40,00/);
 assert.match(nodes['#nav'].innerHTML,/Financeiro/);
 assert.equal(calls.length,9);
 window.go('members');
 assert.match(nodes['#content'].innerHTML,/Piloto teste/);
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
