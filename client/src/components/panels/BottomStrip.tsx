import React, { useState, useEffect, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BarChart2, Terminal, PlayCircle, Eye, Activity, AlertTriangle, RefreshCw, Zap } from 'lucide-react';
import { AreaChart, Area, LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { useStore } from '../../store';
import { simApi } from '../../services/api';
import clsx from 'clsx';

const ChartTooltip = ({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number; name: string; color?: string }>; label?: string }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-2 px-2.5 py-2 rounded-lg border-cyan-DEFAULT/15 text-[11px] shadow-panel">
      <p className="text-text-muted mb-1 text-[10px]">{label}</p>
      {payload.map(p => (
        <p key={p.name} style={{ color: p.color ?? '#00E5FF' }}>
          {p.name}: <span className="telemetry font-bold">{p.value}</span>
        </p>
      ))}
    </div>
  );
};


const ChartSkeleton: React.FC = () => (
  <div className="flex gap-4 h-full px-4 py-3 items-start">
    {[240, 240, 160].map((w, i) => (
      <div key={i} style={{ minWidth: w }} className="flex-1 space-y-2">
        <div className="h-3 w-24 rounded" style={{ background: 'rgba(255,255,255,0.06)', animation: 'pulse 2s ease-in-out infinite' }} />
        <div className="h-20 rounded-lg" style={{ background: 'rgba(255,255,255,0.04)', animation: 'pulse 2s ease-in-out infinite' }} />
      </div>
    ))}
  </div>
);

const AnalyticsTab: React.FC = () => {
  const { vehicles, corridors, alerts } = useStore();
  const data = Array.from({ length: 12 }, (_, i) => ({
    t: `${11-i}m`,
    eta:   Math.round(60 + Math.sin(i*0.8)*30 + Math.random()*20),
    speed: Math.round(40 + Math.cos(i*0.6)*25 + Math.random()*15),
  })).reverse();
  const alertData = [
    { name:'Critical', value: alerts.filter(a=>a.severity==='critical').length, fill:'#FF1744' },
    { name:'Warning',  value: alerts.filter(a=>a.severity==='warning').length,  fill:'#FFAB00' },
    { name:'Info',     value: alerts.filter(a=>a.severity==='info').length,     fill:'#448AFF' },
  ];
  const axisProps = { tick:{ fontSize:9, fill:'#2A3450' }, axisLine:false, tickLine:false };

  return (
    <div className="flex gap-4 h-full px-4 py-3 overflow-x-auto items-start">
      {[
        { title:'ETA Trend (min)', type:'area', dataKey:'eta', color:'#00E5FF', gradId:'etaGrad' },
        { title:'Avg Speed (km/h)', type:'line', dataKey:'speed', color:'#00E676', gradId:'' },
      ].map(({ title, type, dataKey, color, gradId }) => (
        <div key={title} className="min-w-[240px] flex-1">
          <div className="section-label mb-2">{title}</div>
          <ResponsiveContainer width="100%" height={88}>
            {type === 'area' ? (
              <AreaChart data={data}>
                <defs>
                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={color} stopOpacity={0.25}/>
                    <stop offset="95%" stopColor={color} stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="1 6" stroke="rgba(255,255,255,0.04)"/>
                <XAxis dataKey="t" {...axisProps}/>
                <YAxis {...axisProps} width={22}/>
                <Tooltip content={<ChartTooltip />}/>
                <Area type="monotone" dataKey={dataKey} stroke={color} strokeWidth={1.5} fill={`url(#${gradId})`} name={title}/>
              </AreaChart>
            ) : (
              <LineChart data={data}>
                <CartesianGrid strokeDasharray="1 6" stroke="rgba(255,255,255,0.04)"/>
                <XAxis dataKey="t" {...axisProps}/>
                <YAxis {...axisProps} width={22}/>
                <Tooltip content={<ChartTooltip />}/>
                <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={1.5} dot={false} name={title}/>
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      ))}

      <div className="min-w-[160px]">
        <div className="section-label mb-2">Alert Breakdown</div>
        <ResponsiveContainer width="100%" height={88}>
          <BarChart data={alertData} barSize={18}>
            <XAxis dataKey="name" {...axisProps}/>
            <YAxis {...axisProps} width={18}/>
            <Tooltip content={<ChartTooltip />}/>
            {alertData.map(d => <Bar key={d.name} dataKey="value" fill={d.fill} name={d.name} radius={[2,2,0,0]}/>)}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-col gap-2 min-w-[110px]">
        {[
          { label:'Active Units', value: Array.from(vehicles.values()).filter(v=>['dispatched','en_route'].includes(v.status)).length, color:'text-cyan-DEFAULT' },
          { label:'Corridors',    value: Array.from(corridors.values()).filter(c=>c.status==='active').length, color:'text-green-DEFAULT' },
          { label:'Alerts',       value: alerts.filter(a=>!a.isAcknowledged).length, color:'text-red-DEFAULT' },
        ].map(m => (
          <div key={m.label} className="metric-card">
            <div className="section-label mb-1">{m.label}</div>
            <div className={clsx('telemetry text-[22px] font-bold', m.color)}>{m.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

const LogsTab: React.FC = () => {
  const { logs } = useStore();
  const sevColor: Record<string,string> = { low:'text-text-muted', medium:'text-amber-dim', high:'text-amber-DEFAULT', critical:'text-red-DEFAULT' };
  return (
    <div className="h-full overflow-y-auto px-3 py-2 space-y-px">
      <AnimatePresence mode="popLayout">
        {logs.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <span className="telemetry text-[11px] text-text-muted">Awaiting system events...</span>
          </div>
        ) : logs.map(log => (
          <motion.div key={log.id} initial={{ opacity:0, x:-6 }} animate={{ opacity:1, x:0 }}
            className="flex items-baseline gap-2.5 py-1 px-2 rounded hover:bg-white/[0.025] transition-colors group">
            <span className="telemetry text-[9px] text-text-dim w-16 shrink-0 group-hover:text-text-muted transition-colors">
              {new Date(log.createdAt).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}
            </span>
            <span className={clsx('text-[9px] font-semibold w-20 shrink-0 telemetry uppercase tracking-wider', sevColor[log.severity])}>
              {log.entityType}
            </span>
            <span className="text-[10px] text-text-secondary truncate flex-1">{log.action.replace(/\./g,' › ')}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

const SimTab: React.FC = () => {
  const { simSessions } = useStore();
  const sessions = Array.from(simSessions.values());
  const [junctionId, setJId] = useState('J-001');
  const [level, setLevel] = useState<'heavy'|'blocked'>('heavy');
  const [busy, setBusy] = useState(false);

  const inject = async () => {
    setBusy(true);
    try { await simApi.injectCongestion({ junctionId, lat:28.615, lng:77.205, level }); }
    finally { setBusy(false); }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-3">
      <div className="grid grid-cols-3 gap-3">
        <div className="glass-3 rounded-xl p-3 space-y-2.5">
          <div className="section-label">Inject Traffic</div>
          <input className="input-dark" value={junctionId} onChange={e=>setJId(e.target.value)} placeholder="Junction ID"/>
          <div className="flex gap-1.5">
            {(['heavy','blocked'] as const).map(l => (
              <button key={l} onClick={()=>setLevel(l)}
                className={clsx('flex-1 py-1.5 rounded-lg border text-[10px] capitalize font-medium transition-all duration-120',
                  level===l ? l==='blocked' ? 'chip chip-red' : 'chip chip-amber' : 'btn btn-ghost')}>
                {l}
              </button>
            ))}
          </div>
          <button onClick={inject} disabled={busy} className="btn btn-amber w-full gap-1.5">
            {busy ? <RefreshCw size={10} className="animate-spin"/> : <AlertTriangle size={10}/>}Inject
          </button>
        </div>

        <div className="glass-3 rounded-xl p-3">
          <div className="section-label mb-2.5">Active Sessions</div>
          {sessions.length === 0 ? (
            <div className="telemetry text-[11px] text-text-muted">No active sessions</div>
          ) : sessions.map(s => (
            <div key={s.id} className="flex items-center gap-2 py-1.5">
              <span className={clsx('status-dot', s.status==='running' ? 'live bg-green-DEFAULT' : 'bg-amber-DEFAULT')} style={{color:s.status==='running'?'#00E676':'#FFAB00'}}/>
              <span className="telemetry text-[10px] text-text-secondary flex-1 truncate">{s.vehicleId.slice(-10)}</span>
              <span className="telemetry text-[10px] text-text-muted">{s.speedKmh}km/h</span>
            </div>
          ))}
        </div>

        <div className="glass-3 rounded-xl p-3">
          <div className="section-label mb-2.5">System Status</div>
          {[
            { label:'Simulation', value: import.meta.env.VITE_SIM_ENABLED ? 'ENABLED' : 'OFF', color:'text-green-DEFAULT' },
            { label:'Sessions', value: sessions.length.toString(), color:'text-cyan-DEFAULT' },
          ].map(s => (
            <div key={s.label} className="flex justify-between py-1.5 border-b border-white/[0.04] last:border-0">
              <span className="text-[10px] text-text-muted">{s.label}</span>
              <span className={clsx('telemetry text-[10px] font-bold', s.color)}>{s.value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

type BTab = 'analytics'|'logs'|'simulation';
const BTABS: Array<{ id: BTab; icon: React.ReactNode; label: string }> = [
  { id:'analytics',  icon:<BarChart2 size={11}/>,   label:'Analytics' },
  { id:'logs',       icon:<Terminal size={11}/>,     label:'System Log' },
  { id:'simulation', icon:<PlayCircle size={11}/>,   label:'Simulation' },
];

export const BottomStrip: React.FC = () => {
  const [tab, setTab] = useState<BTab>('analytics');
  const { logs, activePanel } = useStore();

  useEffect(() => {
    if (activePanel === 'analytics') setTab('analytics');
    if (activePanel === 'simulation') setTab('simulation');
  }, [activePanel]);

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center border-b border-white/[0.04] shrink-0 bg-gradient-to-r from-white/[0.015] to-transparent">
        {BTABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={clsx(
              'relative flex items-center gap-1.5 px-4 py-2.5 text-[11px] font-medium transition-all duration-120',
              tab===t.id ? 'text-text-primary' : 'text-text-muted hover:text-text-secondary'
            )}
          >
            {tab===t.id && <motion.div layoutId="bottomTabBar" className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-cyan-DEFAULT" />}
            {t.icon}{t.label}
            {t.id==='logs' && logs.length > 0 && (
              <span className="telemetry text-[9px] text-text-dim">({logs.length})</span>
            )}
          </button>
        ))}
        <div className="ml-auto px-3 flex items-center gap-1.5">
          <Activity size={11} className="text-cyan-DEFAULT/50 animate-pulse" />
          <span className="telemetry text-[9px] text-text-dim uppercase tracking-wider">Live</span>
        </div>
      </div>

      <div className="flex-1 overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity:0 }} animate={{ opacity:1 }} exit={{ opacity:0 }} transition={{ duration:0.1 }} className="h-full">
            {tab==='analytics' && (
            <Suspense fallback={<ChartSkeleton />}>
              <AnalyticsTab />
            </Suspense>
          )}
            {tab==='logs'       && <LogsTab />}
            {tab==='simulation' && <SimTab />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
