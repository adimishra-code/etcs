import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { PlayCircle, StopCircle, Pause, Play, Zap, AlertTriangle, RefreshCw, Navigation, Gauge, Activity, ChevronDown, ChevronUp } from 'lucide-react';
import { useStore } from '../../store';
import { simApi, emergencyApi } from '../../services/api';
import { SimulationSession, VehicleType } from '../../types';
import clsx from 'clsx';

const DEMO_ROUTES = [
  { label:'North Corridor', polyline:'a`myCq|vSgAZiA\\qAXuAPoAFmA?kAIiAQgAY', destLat:28.640, destLng:77.215, dest:'AIIMS Hospital, New Delhi' },
  { label:'Central Loop',   polyline:'y{lyCmdvSd@zBt@nBf@vAR|@DpA?nAMfAYbA', destLat:28.620, destLng:77.200, dest:'Safdarjung Hospital' },
  { label:'East Route',     polyline:'{jlyCgyvStAdAzAv@nAf@nAXlARpA?nAMhA',   destLat:28.610, destLng:77.240, dest:'Apollo Hospital' },
];

const V_TYPES: Array<{id:VehicleType; label:string; emoji:string; accent:string}> = [
  { id:'ambulance',  label:'Ambulance', emoji:'🚑', accent:'text-red-DEFAULT' },
  { id:'fire_truck', label:'Fire',      emoji:'🚒', accent:'text-amber-DEFAULT' },
  { id:'police',     label:'Police',    emoji:'🚓', accent:'text-blue-neon' },
  { id:'command',    label:'Command',   emoji:'🚐', accent:'text-purple-neon' },
];

const SessionCard = React.forwardRef<HTMLDivElement, { session: SimulationSession }>(({ session }, ref) => {
  const { removeSimSession } = useStore();
  const [speed, setSpeed] = useState(session.speedKmh);
  const progress = session.totalSteps > 0 ? Math.round((session.currentStep/session.totalSteps)*100) : 0;

  const changeSpeed = async (v: number) => { setSpeed(v); try { await simApi.setSpeed(session.id, v); } catch {} };
  const toggle = async () => { try { session.status==='running' ? await simApi.pause(session.id) : await simApi.resume(session.id); } catch {} };
  const stop = async () => { try { await simApi.stop(session.id); removeSimSession(session.id); } catch {} };

  return (
    <motion.div ref={ref} layout initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,scale:0.95}}
      className={clsx('p-3 rounded-xl border glass-3 border-white/[0.05]',
        session.status==='running' && 'border-green-DEFAULT/20 shadow-glow-green')}>
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-2">
          <span className={clsx('status-dot', session.status==='running' ? 'live bg-green-DEFAULT' : 'bg-amber-DEFAULT')}
            style={{color:session.status==='running'?'#00E676':'#FFAB00'}}/>
          <span className="telemetry text-[11px] font-bold text-text-primary">{session.vehicleId.slice(-12)}</span>
          <span className={clsx('chip text-[9px]', session.status==='running' ? 'chip-green' : 'chip-amber')}>
            {session.status}
          </span>
        </div>
        <div className="flex gap-1">
          <button onClick={toggle} className={clsx('w-6 h-6 rounded flex items-center justify-center transition-all',
            session.status==='running' ? 'text-amber-DEFAULT hover:bg-amber-muted' : 'text-green-DEFAULT hover:bg-green-muted')}>
            {session.status==='running' ? <Pause size={10}/> : <Play size={10}/>}
          </button>
          <button onClick={stop} className="w-6 h-6 rounded flex items-center justify-center text-red-DEFAULT hover:bg-red-muted transition-all">
            <StopCircle size={10}/>
          </button>
        </div>
      </div>

      {/* Progress */}
      <div className="mb-2.5">
        <div className="flex justify-between text-[9px] text-text-muted mb-1">
          <span>Step {session.currentStep}/{session.totalSteps}</span>
          <span className="telemetry font-bold text-text-secondary">{progress}%</span>
        </div>
        <div className="h-1 rounded-full bg-white/[0.06]">
          <motion.div animate={{width:`${progress}%`}} transition={{duration:0.3}}
            className={clsx('h-full rounded-full', session.status==='running' ? 'bg-green-DEFAULT' : 'bg-amber-DEFAULT')}
            style={{boxShadow:session.status==='running'?'0 0 6px rgba(0,230,118,0.5)':'none'}}/>
        </div>
      </div>

      {/* Speed */}
      <div className="flex items-center gap-2">
        <Gauge size={10} className="text-text-muted shrink-0"/>
        <input type="range" min="10" max="120" step="10" value={speed}
          onChange={e=>changeSpeed(Number(e.target.value))} className="flex-1"/>
        <span className="telemetry text-[11px] text-cyan-DEFAULT font-bold w-16 text-right">{speed} km/h</span>
      </div>
    </motion.div>
  );
});
SessionCard.displayName = 'SessionCard';

export const SimulationPanel: React.FC = () => {
  const { simSessions, upsertSimSession } = useStore();
  const sessions = Array.from(simSessions.values());
  const [vtype, setVtype]       = useState<VehicleType>('ambulance');
  const [route, setRoute]       = useState(0);
  const [speed, setSpeed]       = useState(60);
  const [starting, setStarting] = useState(false);
  const [error, setError]       = useState('');
  const [junction, setJunction] = useState('J-001');
  const [level, setLevel]       = useState<'heavy'|'blocked'>('heavy');
  const [injecting, setInj]     = useState(false);
  const [showAdv, setShowAdv]   = useState(false);

  useEffect(() => {
    const id = setInterval(async () => {
      try { const r = await simApi.getAll() as {data:{sessions:SimulationSession[]}}; r.data.sessions.forEach(s=>upsertSimSession(s)); } catch {}
    }, 3000);
    return () => clearInterval(id);
  }, [upsertSimSession]);

  const launch = async () => {
    setError(''); setStarting(true);
    try {
      const r = DEMO_ROUTES[route];
      await emergencyApi.create({ vehicleType:vtype, startLocation:{lat:28.6139,lng:77.2090}, destination:{lat:r.destLat,lng:r.destLng,address:r.dest}, isSimulated:true });
    } catch (e:unknown) { setError((e as {message?:string}).message ?? 'Failed'); }
    finally { setStarting(false); }
  };

  const inject = async () => {
    setInj(true);
    try { await simApi.injectCongestion({ junctionId:junction, lat:28.615+Math.random()*0.01, lng:77.205+Math.random()*0.01, level }); }
    catch (e:unknown) { setError((e as {message?:string}).message ?? 'Inject failed'); }
    finally { setInj(false); }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="panel-header">
        <div className="flex items-center gap-2.5">
          <div className="w-5 h-5 rounded flex items-center justify-center bg-green-muted">
            <PlayCircle size={11} className="text-green-DEFAULT"/>
          </div>
          <span className="text-[12px] font-semibold text-text-primary">Simulation</span>
          {sessions.length > 0 && <span className="chip chip-green">{sessions.length}</span>}
        </div>
        <span className="text-[9px] text-text-dim uppercase tracking-wider telemetry">Dev Mode</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Launch form */}
        <div className="space-y-3">
          <div className="section-label flex items-center gap-1.5">
            <Zap size={9} className="text-green-DEFAULT"/>Launch Emergency
          </div>

          {/* Vehicle type */}
          <div className="grid grid-cols-4 gap-1.5">
            {V_TYPES.map(t => (
              <button key={t.id} onClick={()=>setVtype(t.id)}
                className={clsx('flex flex-col items-center gap-1 py-2.5 rounded-lg border text-center transition-all duration-120 relative overflow-hidden',
                  vtype===t.id ? `${t.accent} border-current/30 bg-white/[0.06]` : 'text-text-muted border-white/[0.05] hover:border-white/[0.1] hover:bg-white/[0.03]')}>
                {vtype===t.id && <div className="absolute inset-0 bg-current opacity-[0.06] pointer-events-none"/>}
                <span className="text-lg leading-none">{t.emoji}</span>
                <span className="text-[10px] font-semibold relative z-10">{t.label}</span>
              </button>
            ))}
          </div>

          {/* Route */}
          <div>
            <div className="section-label mb-1.5">Route</div>
            <div className="space-y-1.5">
              {DEMO_ROUTES.map((r,i) => (
                <button key={i} onClick={()=>setRoute(i)}
                  className={clsx('w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-left transition-all duration-120',
                    route===i ? 'glass-4 border-cyan-DEFAULT/30 text-text-primary' : 'glass-3 border-white/[0.05] text-text-muted hover:border-white/[0.09]')}>
                  <Navigation size={10} className={route===i ? 'text-cyan-DEFAULT' : ''}/>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium">{r.label}</div>
                    <div className="text-[9px] text-text-muted truncate">{r.dest}</div>
                  </div>
                  {route===i && <div className="w-1.5 h-1.5 rounded-full bg-cyan-DEFAULT shrink-0"/>}
                </button>
              ))}
            </div>
          </div>

          {/* Speed */}
          <div className="flex items-center gap-3">
            <Gauge size={12} className="text-text-muted shrink-0"/>
            <input type="range" min="20" max="120" step="10" value={speed} onChange={e=>setSpeed(Number(e.target.value))} className="flex-1"/>
            <span className="telemetry text-[14px] font-bold text-cyan-DEFAULT w-16 text-right">
              {speed}<span className="text-[9px] font-normal ml-0.5">km/h</span>
            </span>
          </div>

          {error && (
            <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-red-muted border border-red-DEFAULT/25 text-[11px] text-red-DEFAULT">
              <AlertTriangle size={10} className="shrink-0"/>{error}
            </div>
          )}

          <button onClick={launch} disabled={starting} className="btn btn-primary-solid w-full font-semibold gap-1.5">
            {starting ? <RefreshCw size={11} className="animate-spin"/> : <Zap size={11}/>}
            {starting ? 'Dispatching...' : 'Launch Emergency'}
          </button>
        </div>

        {/* Active sessions */}
        {sessions.length > 0 && (
          <div className="space-y-2">
            <div className="section-label flex items-center gap-1.5"><Activity size={9} className="text-green-DEFAULT"/>Active Sessions</div>
            <AnimatePresence mode="popLayout">
              {sessions.map(s => <SessionCard key={s.id} session={s}/>)}
            </AnimatePresence>
          </div>
        )}

        {/* Advanced */}
        <div>
          <button onClick={()=>setShowAdv(v=>!v)}
            className="flex items-center gap-2 w-full text-[11px] text-text-muted hover:text-text-secondary transition-colors py-1">
            <span className="flex-1 text-left section-label">Advanced Controls</span>
            {showAdv ? <ChevronUp size={10}/> : <ChevronDown size={10}/>}
          </button>
          <AnimatePresence>
            {showAdv && (
              <motion.div initial={{height:0,opacity:0}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}} transition={{duration:0.2}} className="overflow-hidden">
                <div className="pt-2 space-y-2">
                  <div className="glass-3 rounded-xl p-3 space-y-2.5 border border-white/[0.05]">
                    <div className="section-label flex items-center gap-1"><AlertTriangle size={9} className="text-amber-DEFAULT"/>Inject Traffic</div>
                    <input className="input-dark" value={junction} onChange={e=>setJunction(e.target.value)} placeholder="Junction ID"/>
                    <div className="flex gap-1.5">
                      {(['heavy','blocked'] as const).map(l => (
                        <button key={l} onClick={()=>setLevel(l)}
                          className={clsx('flex-1 py-1.5 rounded-lg text-[10px] capitalize font-medium border transition-all duration-120',
                            level===l ? l==='blocked' ? 'chip chip-red' : 'chip chip-amber' : 'btn btn-ghost')}>
                          {l}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button onClick={inject} disabled={injecting} className="btn btn-amber flex-1 gap-1 text-[10px]">
                        {injecting ? <RefreshCw size={9} className="animate-spin"/> : <AlertTriangle size={9}/>}Inject
                      </button>
                      <button onClick={async()=>{ setInj(true); try{await simApi.clearCongestion({junctionId:junction,lat:28.615,lng:77.205})}catch{} finally{setInj(false)}}}
                        disabled={injecting} className="btn btn-ghost flex-1 text-[10px]">Clear</button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
