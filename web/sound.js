'use strict';
// Card sounds are generated locally. Do not queue sounds before a user gesture.
function setupTableSound(button,icon) {
  let ctx, output, enabled=true;
  try { enabled=localStorage.getItem('tamcuc.sound')!=='off'; } catch {}

  function sync() {
    button.innerHTML=icon(enabled?'sound':'mute');
    button.title=enabled?'Tắt âm thanh':'Bật âm thanh';
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-pressed',String(enabled));
    if(output) output.gain.setTargetAtTime(enabled?0.8:0,ctx.currentTime,.005);
  }
  function unlock() {
    if(!enabled || ctx?.state==='running')return;
    try {
      if(!ctx) {
        const Context=window.AudioContext||window.webkitAudioContext;
        ctx=new Context();
        output=ctx.createGain();
        output.gain.value=.8;
        output.connect(ctx.destination);
      }
      if(ctx.state!=='running') ctx.resume().catch(()=>{});
    } catch {
      enabled=false;
      sync();
      button.title='Trình duyệt không hỗ trợ âm thanh';
    }
  }
  for(const event of ['pointerdown','keydown','click'])document.addEventListener(event,unlock,true);
  button.onclick=()=>{
    enabled=!enabled;
    unlock();
    sync();
    try {localStorage.setItem('tamcuc.sound',enabled?'on':'off')} catch {}
    if(enabled) play('flip');
  };
  sync();

  // A filtered paper scrape and a short, damped impact on the table.
  function paper(t,duration,from,to,level) {
    const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
    const buf=ctx.createBuffer(1,Math.ceil(duration*ctx.sampleRate),ctx.sampleRate);
    const samples=buf.getChannelData(0);
    for(let j=0;j<samples.length;j++)samples[j]=2*Math.random()-1;
    src.buffer=buf;
    filter.type='bandpass';
    filter.Q.value=.78;
    filter.frequency.setValueAtTime(from,t);
    filter.frequency.exponentialRampToValueAtTime(to,t+duration);
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(level,t+duration*.16);
    gain.gain.exponentialRampToValueAtTime(.001,t+duration);
    src.connect(filter).connect(gain).connect(output);
    src.start(t);
  }
  function tap(t,hz,level) {
    const src=ctx.createOscillator(),gain=ctx.createGain();
    src.type='triangle';
    src.frequency.setValueAtTime(hz,t);
    src.frequency.exponentialRampToValueAtTime(hz*.36,t+.085);
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(level,t+.002);
    gain.gain.exponentialRampToValueAtTime(.001,t+.10);
    src.connect(gain).connect(output);
    src.start(t);src.stop(t+.11);
  }
  function play(kind) {
    if(!enabled || !ctx || ctx.state==='closed')return;
    const t=ctx.currentTime+.003;
    switch(kind) {
      case 'place':
        paper(t,.16,1000,4400,.62);
        paper(t+.09,.07,3200,580,.86);
        tap(t+.095,230,.55);
        break;
      case 'flip':
        paper(t,.105,5800,1300,.75);
        paper(t+.075,.15,1800,6300,.63);
        tap(t+.14,465,.42);
        paper(t+.14,.085,5100,950,.95);
        break;
      case 'hide':
        paper(t,.24,1500,290,.75);
        tap(t,235,.45);
        tap(t+.105,158,.48);
        break;
      case 'deal':
        paper(t,.055,2200,4800,.24);
        break;
      default:
        paper(t,.062,3600,1500,.44);
        tap(t,510,.16);
    }
  }
  return play;
}
