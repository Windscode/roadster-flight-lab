import {captureArchive} from './capture-archive.js';

const RATE=30;
const identifier=()=>'roadster-'+Date.now().toString(36);
export function preferredOrbitMime(MediaRecorderClass){
  return ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(type=>MediaRecorderClass?.isTypeSupported?.(type))||null;
}

// Request at most one render per nominal frame. A 165 Hz monitor should not
// make a 30 Hz video render five times as many images, nor should a slow GPU
// invent timestamps for the frames it missed.
export async function captureVehicleOrbit({
  renderer,renderAt,snapshot,signal,durationS=12,
  MediaRecorderClass=globalThis.MediaRecorder,requestFrame=callback=>requestAnimationFrame(callback),
  archiveWriter=captureArchive,captureId=identifier()
}){
  if(!Number.isFinite(durationS)||durationS<10||durationS>15)throw RangeError('Orbit duration must be 10–15 seconds.');
  const mime=preferredOrbitMime(MediaRecorderClass);
  if(!mime||typeof renderer.domElement.captureStream!=='function'){
    throw Error('This browser cannot record a WebM canvas. Save a PNG instead.');
  }
  const manual=typeof globalThis.CanvasCaptureMediaStreamTrack?.prototype.requestFrame==='function';
  const stream=renderer.domElement.captureStream(manual?0:RATE);
  const track=stream.getVideoTracks?.()[0],chunks=[],frames=[];
  let status='completed',error=null,recordingError=null;
  function fail(cause){
    status='failed';error={name:cause?.name||'Error',message:String(cause?.message||cause),atFrame:frames.length};
  }
  try{
    const recorder=new MediaRecorderClass(stream,{mimeType:mime,videoBitsPerSecond:8000000});
    const completion=new Promise(resolve=>{
      recorder.ondataavailable=event=>{if(event.data?.size)chunks.push(event.data);};
      recorder.onstop=()=>resolve();
      recorder.onerror=event=>{recordingError=event.error||Error('MediaRecorder failed.');resolve();};
    });
    recorder.start(1000);
    try{
      await new Promise((resolve,reject)=>{
        let start=null,lastSlot=-1,finished=false;
        const stop=cause=>{
          if(finished)return;
          finished=true;clearTimeout(timeout);signal?.removeEventListener('abort',cancel);
          if(cause)reject(cause);else resolve();
        };
        const cancel=()=>{status='cancelled';stop();};
        const timeout=setTimeout(()=>stop(Error('Orbit recording exceeded 30 seconds.')),30000);
        signal?.addEventListener('abort',cancel,{once:true});
        const tick=now=>{
          if(finished)return;
          try{
            if(signal?.aborted){cancel();return;}
            if(recordingError)throw recordingError;
            start??=now;
            const timeS=Math.min(durationS,(now-start)/1000),slot=Math.floor(timeS*RATE+1e-5);
            if(slot>lastSlot||timeS===durationS){
              const angleRad=timeS/durationS*Math.PI*2;
              renderAt({timeS,angleRad});if(manual)track?.requestFrame();
              const metadata=snapshot({timeS,angleRad,index:frames.length},{
                captureId,source:'actual-inspection-canvas-video',videoFile:'orbit.webm',conditionsFile:'orbit.json'
              });
              frames.push(structuredClone(metadata));lastSlot=slot;
            }
            if(timeS>=durationS)stop();else if(!finished)requestFrame(tick);
          }catch(cause){stop(cause);}
        };
        if(signal?.aborted)cancel();else requestFrame(tick);
      });
    }catch(cause){fail(cause);}
    if(recorder.state!=='inactive')recorder.stop();
    let timer;
    try{
      await Promise.race([completion,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('Recorder did not finish within 5 seconds.')),5000);
      })]);
      if(recordingError)fail(recordingError);
    }catch(cause){fail(cause);}
    finally{clearTimeout(timer);}
  }finally{stream.getTracks().forEach(track=>track.stop());}

  const video=new Blob(chunks,{type:mime});
  if(!video.size&&status==='completed')fail(Error('The browser returned no video bytes.'));
  const report={
    schema:'roadster-vehicle-orbit-1',captureId,status,requestedDurationS:durationS,
    requestedFps:RATE,manualCapture:manual,videoMime:mime,videoBytes:video.size,frameConditions:frames,error,
    scope:'Fixed mechanical pose. Timestamps describe rendered samples. The browser encoder may drop or merge frames.'
  };
  const files=[{name:'orbit.json',data:JSON.stringify(report)}];
  if(video.size)files.unshift({name:'orbit.webm',data:video});
  try{return {report,blob:await archiveWriter(files),name:captureId+'-orbit-'+status+'.zip'};}
  catch(cause){
    report.captureStatusBeforeArchiveFailure=report.status;report.status='failed';
    report.archiveError={step:'archive-encoding',message:String(cause?.message||cause),videoExported:false};
    return {report,blob:new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),name:captureId+'-orbit-archive-failed.json'};
  }
}
