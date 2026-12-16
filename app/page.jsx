'use client';
import {useEffect,useState} from 'react';
import {createClient} from '@supabase/supabase-js';
import {initializeDashboard} from '../src/dashboard.mjs';
import {deactivateDevicePush} from '../src/push-client.mjs';

const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
function validConfig(){
  if(!url||!key||url.includes('SEU-PROJETO')||key.includes('SUA_CHAVE'))return false;
  try{
    if(new URL(url).protocol!=='https:')return false;
    if(key.startsWith('sb_publishable_'))return true;
    const payload=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    return payload.role==='anon';
  }catch{return false}
}
const configured=validConfig();
const supabase=configured?createClient(url,key):null;
function Brand(){return <div className="wordmark"><div className="mark"><img src="/logo-oficial.webp" alt="Logo oficial Trilheiros Os Preparados" width={66} height={66}/></div><div className="brand"><b>OS PREPARADOS</b><small>A TROPA DO SERTÃO</small></div></div>}
export default function Home(){
  const [session,setSession]=useState(null),[profile,setProfile]=useState(null),[ready,setReady]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[email,setEmail]=useState(''),[password,setPassword]=useState('');
  useEffect(()=>{
    if(!supabase){setReady(true);return;}
    let mounted=true;
    supabase.auth.getSession().then(({data})=>{if(mounted){setSession(data.session);setReady(true);}}).catch(()=>{if(mounted){setError('Falha ao verificar a sessão.');setReady(true);}});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,s)=>{if(mounted){setSession(s);if(!s)setProfile(null);setReady(true);}});
    return()=>{mounted=false;subscription.unsubscribe()};
  },[]);
  const userId=session?.user.id;
  useEffect(()=>{
    let active=true,checking=false;
    if(!userId||!supabase){setProfile(null);return;}
    setProfile(null);
    async function checkProfile(initial=false){
      if(checking||!active)return;
      checking=true;
      try{
        const {data,error:e}=await supabase.from('profiles').select('role, memberId, active, display_name').eq('user_id',userId).maybeSingle();
        if(!active)return;
        if(e){
          if(initial){setError('Falha ao verificar seu perfil.');await supabase.auth.signOut();}
          return;
        }
        if(!data?.active||!['admin','member'].includes(data.role)||(data.role==='member'&&!data.memberId)){
          setError('Acesso não autorizado. Solicite a liberação do seu perfil à diretoria.');
          setProfile(null);
          await supabase.auth.signOut();
          return;
        }
        setError('');
        setProfile(old=>old&&old.role===data.role&&old.memberId===data.memberId&&old.active===data.active&&old.display_name===data.display_name?old:data);
      }catch{if(active&&initial){setError('Falha ao verificar seu perfil.');await supabase.auth.signOut()}}
      finally{checking=false}
    }
    void checkProfile(true);
    const onFocus=()=>{if(document.visibilityState==='visible')void checkProfile()};
    window.addEventListener('focus',onFocus);
    document.addEventListener('visibilitychange',onFocus);
    const timer=window.setInterval(onFocus,60000);
    return()=>{active=false;window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onFocus);window.clearInterval(timer)};
  },[userId]);
  useEffect(()=>{
    if(!session||!profile||!supabase)return;
    return initializeDashboard(supabase,{...profile,userId});
  },[userId,profile]);
  async function logout(){
    if(busy)return;setBusy(true);
    try{await deactivateDevicePush(supabase,{userId,logout:true})}catch(e){window.alert(e.message||'Desative as notificações nos ajustes do aparelho.')}
    finally{await supabase.auth.signOut();setBusy(false)}
  }
  async function login(e){
    e.preventDefault();if(!supabase||busy)return;setBusy(true);setError('');
    try{const {error:e2}=await supabase.auth.signInWithPassword({email:email.trim(),password});if(e2)setError('Não foi possível entrar. Confira o e-mail e a senha.');else setPassword('');}catch{setError('Falha de conexão. Tente novamente.');}finally{setBusy(false)}
  }
  if(!ready||(session&&!profile))return <div className="login-screen"><div className="login-card"><Brand/><div className="loading">Carregando sistema…</div></div></div>;
  if(!session)return <main className="login-screen"><div className="login-card"><Brand/><h1>Acesse sua conta</h1><p className="sub">Sistema de gestão interna do grupo</p><form onSubmit={login}><div className="field"><label htmlFor="email">E-mail</label><input id="email" name="email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></div><div className="field"><label htmlFor="password">Senha</label><input id="password" name="password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></div><div className="login-error" role="alert">{!configured?'Configure as variáveis do Supabase para acessar o sistema.':error}</div><button className="btn" disabled={!configured||busy}>{busy?'Entrando…':'Entrar'}</button></form><div className="login-footer">Acesso restrito aos integrantes autorizados · JV Systems</div></div></main>;
  return <div className="layout"><aside className="sidebar" id="side"><Brand/><nav id="nav"/><div className="sidebar-foot"><b>JV SYSTEMS</b>Gestão interna</div></aside><main className="main"><header className="topbar"><div className="logo-mobile"><button className="mobile-menu" aria-label="Abrir menu" onClick={()=>document.getElementById('side').classList.toggle('open')}>☰</button><span className="crumb">Sistema / <b id="crumb">Visão geral</b></span></div><div className="top-actions"><button type="button" className="btn secondary sm notice-bell" aria-label="Abrir notificações" onClick={()=>window.go?.('notifications')}><span aria-hidden="true">🔔</span><span id="notice-badge" className="notice-badge" hidden/></button><span className="role profile-name">{profile.display_name||session.user.email}<small>{{admin:'Administrador',member:'Integrante'}[profile.role]}</small></span><div className="avatar"><img src="/logo-oficial.webp" alt="Os Preparados" width={42} height={42}/></div><button className="btn secondary sm" disabled={busy} onClick={logout}>Sair</button></div></header><div className="content" id="content"><div className="loading">Carregando dados…</div></div></main><dialog id="dialog" className="dialog"><div className="dialog-head"><h2 id="dialogTitle"/><button type="button" className="x" aria-label="Fechar" onClick={()=>document.getElementById('dialog').close()}>×</button></div><div className="dialog-body"><form id="form"/></div></dialog><div className="toast" id="toast" hidden/></div>;
}
