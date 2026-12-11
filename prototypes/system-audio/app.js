const $=id=>document.getElementById(id);
const video=$('video'),canvas=$('canvas'),ctx=canvas.getContext('2d');
let landmarker=null,cameraStream=null,audioStream=null,audioCtx=null,analyser=null,fileSource=null;
let target=null,score=0,beatCount=0,lastBeat=0,intervals=[],history=[],smoothEnergy=0,hands=[],mouse=null,raf=0,audioRaf=0;
const moves=[
 {name:'JAB',hand:'Left',x:.62,y:.40},{name:'CROSS',hand:'Right',x:.38,y:.40},
 {name:'LEFT HOOK',hand:'Left',x:.76,y:.50},{name:'RIGHT HOOK',hand:'Right',x:.24,y:.50},
 {name:'LEFT REACH',hand:'Left',x:.58,y:.28},{name:'RIGHT REACH',hand:'Right',x:.42,y:.28},
 {name:'BLOCK',hand:'Any',x:.50,y:.42}];
const say=s=>$('status').textContent=s;
function fail(e,what){console.error(e);say(`${what} was not started (${e?.name||'error'}). Nothing is recording. Check the browser permission, or use another input above.`)}
async function startCamera(){
 try{
  cameraStream=await navigator.mediaDevices.getUserMedia({video:{width:1280,height:720},audio:false});
  video.srcObject=cameraStream; await video.play(); say('Camera on. Loading hand tracking…');
  const vision=await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm');
  const files=await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
  landmarker=await vision.HandLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',delegate:'GPU'},runningMode:'VIDEO',numHands:2});
  say('Camera and hand tracking ready. Now share the music tab and tick “Also share tab audio”.');
 }catch(e){fail(e,'Camera / hand tracking')}
}
function connectAnalyser(node){
 audioCtx=audioCtx||new AudioContext(); analyser=audioCtx.createAnalyser();
 analyser.fftSize=2048; analyser.smoothingTimeConstant=.35; node.connect(analyser);
 cancelAnimationFrame(audioRaf); analyse();
}
async function streamAudio(stream,label){
 if(!stream.getAudioTracks().length){stream.getTracks().forEach(t=>t.stop());say('That share had no audio track. Try again, choose the music tab, and tick “Also share tab audio”.');return}
 audioStream=stream; audioCtx=audioCtx||new AudioContext(); await audioCtx.resume();
 connectAnalyser(audioCtx.createMediaStreamSource(stream)); say(`${label} connected locally. Play the music; targets appear once beats are detected.`);
}
async function systemAudio(){
 try{const s=await navigator.mediaDevices.getDisplayMedia({video:true,audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  s.getVideoTracks().forEach(t=>t.stop()); await streamAudio(s,'Tab/system audio');}catch(e){fail(e,'Tab/system audio')}
}
async function mic(){try{await streamAudio(await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false},video:false}),'Microphone')}catch(e){fail(e,'Microphone')}}
async function audioFile(file){
 try{audioCtx=audioCtx||new AudioContext(); const buf=await audioCtx.decodeAudioData(await file.arrayBuffer());
  fileSource?.stop?.(); fileSource=audioCtx.createBufferSource(); fileSource.buffer=buf; fileSource.connect(audioCtx.destination);
  connectAnalyser(fileSource); fileSource.start(); say(`Playing ${file.name} locally.`);}catch(e){fail(e,'Audio file')}
}
function median(a){const b=[...a].sort((x,y)=>x-y);return b[Math.floor(b.length/2)]}
function onBeat(now){
 beatCount++;
 if(lastBeat){const d=now-lastBeat; if(d>=300&&d<=1000){intervals=[...intervals.slice(-11),d];$('bpm').textContent=Math.round(60000/median(intervals))}}
 lastBeat=now;
 const low=$('low').checked;
 if(smoothEnergy<.10){target=null;$('cue').textContent='REST';return}
 const every=low?4:(smoothEnergy>.42?1:2);
 if(beatCount%every) return;
 const pool=low?moves.filter(m=>/JAB|CROSS|REACH|BLOCK/.test(m.name)):moves;
 const m={...pool[Math.floor(Math.random()*pool.length)]};
 if(low){m.x=.5+(m.x-.5)*.55;m.y=.45+(m.y-.45)*.55}
 target={...m,at:now,expires:now+(low?1500:950),r:low?82:68}; $('cue').textContent=m.name;
}
function analyse(){
 if(!analyser)return;
 const data=new Uint8Array(analyser.frequencyBinCount); analyser.getByteFrequencyData(data);
 const hz=audioCtx.sampleRate/analyser.fftSize;
 const bass=data.slice(Math.floor(40/hz),Math.ceil(180/hz));
 const e=bass.reduce((a,b)=>a+b,0)/(bass.length*255);
 smoothEnergy=smoothEnergy*.92+e*.08; $('energy').textContent=`${Math.round(smoothEnergy*100)}%`;
 const mean=history.length?history.reduce((a,b)=>a+b,0)/history.length:0;
 const now=performance.now();
 if(history.length>20&&e>Math.max(.16,mean*1.38)&&now-lastBeat>300) onBeat(now);
 history=[...history.slice(-42),e]; audioRaf=requestAnimationFrame(analyse);
}
function hitTest(points){
 if(!target)return;
 for(const p of points){
  if(target.hand!=='Any'&&p.hand&&p.hand!==target.hand) continue;
  const d=Math.hypot(p.x-target.x*canvas.width,p.y-target.y*canvas.height);
  if(d<target.r){const dt=performance.now()-target.at; score+=dt<300?100:dt<600?60:30;
   $('score').textContent=score;$('cue').textContent=dt<300?'ON BEAT':'HIT';target=null;return}
 }
}
function draw(){
 ctx.clearRect(0,0,canvas.width,canvas.height); hands=[];
 if(landmarker&&video.videoWidth){
  const r=landmarker.detectForVideo(video,performance.now());
  (r.landmarks||[]).forEach((lm,i)=>{const hand=r.handednesses?.[i]?.[0]?.categoryName;
   // middle-finger knuckle is steadier for a fist than a fingertip
   hands.push({hand,x:(1-lm[9].x)*canvas.width,y:lm[9].y*canvas.height});
   ctx.fillStyle='#fff'; lm.forEach(p=>{ctx.beginPath();ctx.arc((1-p.x)*canvas.width,p.y*canvas.height,4,0,7);ctx.fill()});});
 }
 if(target&&performance.now()>target.expires){target=null;$('cue').textContent='—'}
 if(target){const x=target.x*canvas.width,y=target.y*canvas.height;
  ctx.beginPath();ctx.arc(x,y,target.r,0,7);ctx.fillStyle='rgba(225,29,72,.72)';ctx.fill();
  ctx.lineWidth=5;ctx.strokeStyle='#fff';ctx.stroke();ctx.fillStyle='#fff';ctx.textAlign='center';
  ctx.textBaseline='middle';ctx.font='800 25px system-ui';ctx.fillText(target.name,x,y);}
 hitTest(mouse?[...hands,mouse]:hands); raf=requestAnimationFrame(draw);
}
canvas.addEventListener('pointermove',e=>{const r=canvas.getBoundingClientRect();mouse={x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height}});
$('camera').onclick=startCamera; $('system').onclick=systemAudio; $('mic').onclick=mic;
$('file').onchange=e=>e.target.files[0]&&audioFile(e.target.files[0]);
$('stop').onclick=()=>{[cameraStream,audioStream].forEach(s=>s?.getTracks().forEach(t=>t.stop()));try{fileSource?.stop()}catch{}
 cancelAnimationFrame(audioRaf);analyser=null;target=null;say('Stopped. Camera and audio tracks released.')};
draw();
