import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Eye, Upload, Video, Square, Play, RefreshCw, Crosshair, CheckCircle, AlertTriangle, X } from 'lucide-react';
import { useStore } from '../../store';
import { yoloApi } from '../../services/api';
import { YOLODetection } from '../../types';
import clsx from 'clsx';

const DetectionCanvas: React.FC<{ imageSrc: string; detections: YOLODetection[] }> = ({ imageSrc, detections }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
      const colors: Record<string, string> = { ambulance:'#FF1744', fire_truck:'#FF6D00', police:'#2979FF', command:'#AA00FF' };
      detections.forEach(d => {
        const { x, y, width: bw, height: bh } = d.boundingBox;
        const col = colors[d.detectedVehicleType.toLowerCase()] ?? '#00E5FF';
        ctx.shadowColor = col; ctx.shadowBlur = 12;
        ctx.strokeStyle = col; ctx.lineWidth = 2;
        ctx.strokeRect(x, y, bw, bh);
        ctx.shadowBlur = 0;
        const label = `${d.detectedVehicleType}  ${(d.confidence*100).toFixed(0)}%`;
        ctx.font = 'bold 12px JetBrains Mono, monospace';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = col + 'CC';
        ctx.fillRect(x, y - 22, tw + 10, 22);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(label, x + 5, y - 5);
      });
    };
    img.src = imageSrc;
  }, [imageSrc, detections]);
  return <canvas ref={canvasRef} style={{ width:'100%', height:'auto', maxHeight:220, objectFit:'contain' }} className="rounded-lg" />;
};

const DetectionRow: React.FC<{ d: YOLODetection; i: number }> = ({ d, i }) => {
  const cls: Record<string, string> = {
    ambulance: 'chip chip-red', fire_truck: 'chip chip-amber',
    police: 'chip chip-blue', command: 'chip chip-purple',
  };
  const chipClass = cls[d.detectedVehicleType.toLowerCase()] ?? 'chip chip-cyan';
  const confPct = Math.round(d.confidence * 100);
  const barColor: Record<string, string> = {
    ambulance: 'bg-red-DEFAULT', fire_truck: 'bg-amber-DEFAULT',
    police: 'bg-blue-neon', command: 'bg-purple-neon',
  };
  const bar = barColor[d.detectedVehicleType.toLowerCase()] ?? 'bg-cyan-DEFAULT';

  return (
    <motion.div initial={{ opacity:0, y:5 }} animate={{ opacity:1, y:0 }} transition={{ delay: i*0.05 }}
      className="flex items-center gap-3 p-2.5 rounded-lg glass-3 border border-white/[0.05]">
      <Crosshair size={12} className="text-text-muted shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className={chipClass + ' text-[10px]'}>{d.detectedVehicleType.replace('_',' ')}</span>
          {d.frameIndex !== undefined && <span className="text-[9px] text-text-muted">frame #{d.frameIndex}</span>}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex-1 h-1 rounded-full bg-white/[0.06]">
            <motion.div initial={{ width:0 }} animate={{ width:`${confPct}%` }} transition={{ duration:0.6, delay:i*0.05+0.1 }}
              className={clsx('h-full rounded-full', bar)} style={{ boxShadow:`0 0 6px currentColor` }} />
          </div>
          <span className="telemetry text-[11px] font-bold text-text-primary">{confPct}%</span>
        </div>
      </div>
      <div className="text-right text-[9px] text-text-muted shrink-0">
        <div>{d.boundingBox.width.toFixed(0)}×{d.boundingBox.height.toFixed(0)}px</div>
        <div className="text-text-dim">{d.modelVersion}</div>
      </div>
    </motion.div>
  );
};

export const YOLOPanel: React.FC = () => {
  const { yoloDetections, addYoloDetection, clearYoloDetections } = useStore();
  const fileRef     = useRef<HTMLInputElement>(null);
  const pollRef     = useRef<ReturnType<typeof setInterval> | null>(null);
  const [uploading, setUploading]     = useState(false);
  const [processing, setProcessing]   = useState(false);
  const [previewSrc, setPreviewSrc]   = useState<string|null>(null);
  const [previewType, setPreviewType] = useState<'image'|'video'|null>(null);
  const [liveSession, setLiveSession] = useState<string|null>(null);
  const [error, setError]             = useState('');
  const [tab, setTab]                 = useState<'upload'|'live'>('upload');

  const handleFile = useCallback(async (file: File) => {
    setError(''); clearYoloDetections();
    setPreviewSrc(URL.createObjectURL(file));
    setPreviewType(file.type.startsWith('video/') ? 'video' : 'image');
    setUploading(true);
    try {
      const res = await yoloApi.upload(file) as { data:{ mediaId:string } };
      const id = res.data.mediaId;
      setUploading(false); setProcessing(true);
      let attempts = 0;
      pollRef.current = setInterval(async () => {
        attempts++;
        try {
          const det = await yoloApi.getDetections(id) as { data:{ detections: Array<{ detectedVehicleType:string; confidence:number; boundingBox:{x:number;y:number;width:number;height:number}; modelVersion:string; frameIndex?:number; annotatedImageUrl?:string }> } };
          if (det.data.detections.length > 0 || attempts > 20) {
            clearInterval(pollRef.current!); setProcessing(false);
            det.data.detections.forEach(d => addYoloDetection({ mediaId:id, ...d }));
            if (det.data.detections[0]?.annotatedImageUrl) setPreviewSrc(det.data.detections[0].annotatedImageUrl);
          }
        } catch { if (attempts > 20) { clearInterval(pollRef.current!); setProcessing(false); setError('Detection timed out.'); } }
      }, 1500);
    } catch (e: unknown) { setError((e as {message?:string}).message ?? 'Upload failed'); setUploading(false); }
  }, [addYoloDetection, clearYoloDetections]);

  const handleDrop = useCallback((e: React.DragEvent) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }, [handleFile]);

  const startLive = async () => {
    try { const r = await yoloApi.startLiveFeed() as {data:{sessionId:string}}; setLiveSession(r.data.sessionId); }
    catch (e: unknown) { setError((e as {message?:string}).message ?? 'Failed'); }
  };
  const stopLive = async () => {
    if (!liveSession) return;
    try { await yoloApi.stopLiveFeed(liveSession); setLiveSession(null); } catch { }
  };

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="panel-header">
        <div className="flex items-center gap-2.5">
          <div className="w-5 h-5 rounded flex items-center justify-center bg-purple-muted">
            <Eye size={11} className="text-purple-neon" />
          </div>
          <span className="text-[12px] font-semibold text-text-primary">YOLO Detection</span>
          <span className="chip bg-purple-muted border-purple-DEFAULT/20 text-purple-neon text-[9px]">Backup</span>
        </div>
        {yoloDetections.length > 0 && (
          <button onClick={clearYoloDetections} className="btn btn-ghost text-[10px]"><X size={10}/>Clear</button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-white/[0.04] shrink-0">
        {([['upload','Upload',<Upload size={10}/>],['live','Live Feed',<Video size={10}/>]] as const).map(([id,label,icon]) => (
          <button key={id} onClick={()=>setTab(id)}
            className={clsx('relative flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium transition-all duration-120',
              tab===id ? 'text-purple-neon' : 'text-text-muted hover:text-text-secondary')}>
            {icon}{label}
            {tab===id && <motion.div layoutId="yoloTab" className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-purple-neon"/>}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto">
        {tab === 'upload' ? (
          <div className="p-3 space-y-3">
            {/* Drop zone */}
            <div onDrop={handleDrop} onDragOver={e=>e.preventDefault()}
              onClick={()=>!uploading && !processing && fileRef.current?.click()}
              className={clsx(
                'rounded-xl border-2 border-dashed transition-all duration-150 cursor-pointer group overflow-hidden',
                uploading||processing ? 'border-purple-DEFAULT/30 cursor-wait' : 'border-white/[0.08] hover:border-purple-DEFAULT/35 hover:bg-purple-muted/40'
              )}>
              {previewSrc && previewType === 'image' ? (
                <div className="p-2 relative">
                  {processing ? (
                    <div className="relative">
                      <img src={previewSrc} alt="preview" className="w-full rounded-lg opacity-40" style={{maxHeight:180,objectFit:'contain'}}/>
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                        <div className="relative">
                          <Eye size={20} className="text-purple-neon animate-pulse"/>
                          <div className="absolute -inset-2 rounded-full border border-purple-neon/30 animate-ping"/>
                        </div>
                        <span className="text-[10px] text-purple-neon font-medium">YOLOv8 inference running...</span>
                      </div>
                    </div>
                  ) : yoloDetections.length > 0 ? (
                    <DetectionCanvas imageSrc={previewSrc} detections={yoloDetections}/>
                  ) : (
                    <img src={previewSrc} alt="preview" className="w-full rounded-lg" style={{maxHeight:180,objectFit:'contain'}}/>
                  )}
                </div>
              ) : previewSrc && previewType === 'video' ? (
                <div className="p-2"><video src={previewSrc} controls className="w-full rounded-lg" style={{maxHeight:160}}/></div>
              ) : (
                <div className="flex flex-col items-center gap-2.5 py-10">
                  <div className="w-10 h-10 rounded-xl glass-3 flex items-center justify-center group-hover:border-purple-DEFAULT/30 transition-colors">
                    <Upload size={18} className="text-text-muted group-hover:text-purple-neon transition-colors"/>
                  </div>
                  <div className="text-center">
                    <p className="text-[11px] text-text-secondary">Drop image or video here</p>
                    <p className="text-[9px] text-text-muted mt-0.5">JPG · PNG · MP4 · WebM</p>
                  </div>
                </div>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={e=>e.target.files?.[0] && handleFile(e.target.files[0])}/>

            {/* Status */}
            <AnimatePresence>
              {uploading && (
                <motion.div initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}
                  className="flex items-center gap-2 text-[11px] text-purple-neon">
                  <RefreshCw size={10} className="animate-spin"/>Uploading to cloud storage...
                </motion.div>
              )}
              {!uploading && !processing && yoloDetections.length > 0 && (
                <motion.div initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}
                  className="flex items-center gap-2 text-[11px] text-green-DEFAULT">
                  <CheckCircle size={10}/>{yoloDetections.length} detection{yoloDetections.length>1?'s':''} found
                </motion.div>
              )}
            </AnimatePresence>

            {error && (
              <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-red-muted border border-red-DEFAULT/25 text-[11px] text-red-DEFAULT">
                <AlertTriangle size={10} className="shrink-0"/>{error}
              </div>
            )}

            {yoloDetections.length > 0 && (
              <div className="space-y-1.5">
                <div className="section-label">Detection Results</div>
                {yoloDetections.map((d,i) => <DetectionRow key={i} d={d} i={i}/>)}
              </div>
            )}
          </div>
        ) : (
          <div className="p-3 space-y-3">
            <div className={clsx('rounded-xl border-2 flex flex-col items-center justify-center py-10 gap-3 transition-all duration-200',
              liveSession ? 'border-green-DEFAULT/35 bg-green-muted/20' : 'border-white/[0.07]')}>
              <div className="relative">
                <Video size={26} className={liveSession ? 'text-green-DEFAULT' : 'text-text-muted'}/>
                {liveSession && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-green-DEFAULT animate-pulse"/>}
              </div>
              <div className="text-center">
                <p className={clsx('text-[11px] font-medium', liveSession ? 'text-green-DEFAULT' : 'text-text-muted')}>
                  {liveSession ? 'Live detection active' : 'Live detection offline'}
                </p>
                {liveSession && <p className="telemetry text-[9px] text-text-muted mt-1">{liveSession.slice(0,16)}...</p>}
              </div>
            </div>
            {liveSession ? (
              <button onClick={stopLive} className="btn btn-red w-full gap-1.5"><Square size={10}/>Stop Feed</button>
            ) : (
              <button onClick={startLive} className="btn btn-green w-full gap-1.5"><Play size={10}/>Start Live Detection</button>
            )}
            {yoloDetections.length > 0 && (
              <div className="space-y-1.5">
                <div className="section-label">Live Detections</div>
                {yoloDetections.slice(0,8).map((d,i) => <DetectionRow key={i} d={d} i={i}/>)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
