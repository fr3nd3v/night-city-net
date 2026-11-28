export const sounds={
  login:'Вход в сеть',message:'Новое сообщение',incoming:'Входящий перевод',
  success:'Успешная операция',error:'Ошибка операции',urgent:'Срочная новость',system:'Системное предупреждение'
} as const;
export type Tone=keyof typeof sounds;
export type SoundSettings={enabled:boolean;volume:number;tones:Record<Tone,boolean>};
const defaults:SoundSettings={enabled:true,volume:45,tones:{login:true,message:true,incoming:true,success:true,error:true,urgent:true,system:true}};
export function audioSettings():SoundSettings{
  try{
    const values=JSON.parse(localStorage.getItem('ncn_sound')||'null');
    return {...defaults,...values,tones:{...defaults.tones,...values?.tones}};
  }catch{return defaults;}
}
export function saveAudio(value:SoundSettings){try{localStorage.setItem('ncn_sound',JSON.stringify(value));}catch{/* optional device preference */}}
let audio:AudioContext|undefined;
export function wakeAudio(){
  try{audio??=new AudioContext();if(audio.state==='suspended')void audio.resume().catch(()=>{});}catch{/* audio unavailable */}
}
const sequences:Record<Tone,number[]>={login:[280,420,715],message:[640,920],incoming:[440,660,880],
  success:[520,690,1040],error:[530,290,165],urgent:[490,830,490,830],system:[430,305]};
export function sound(kind:Tone){
  const config=audioSettings();
  if(!audio||audio.state!=='running'||!config.enabled||!config.tones[kind])return;
  const context=audio;
  sequences[kind].forEach((frequency,index)=>{
    const start=context.currentTime+index*.086;
    const osc=context.createOscillator(),gain=context.createGain();
    osc.type=kind==='urgent'?'triangle':'sine';
    osc.frequency.setValueAtTime(frequency,start);
    osc.frequency.exponentialRampToValueAtTime(frequency*.92,start+.12);
    gain.gain.setValueAtTime(.0001,start);
    gain.gain.linearRampToValueAtTime(.27*config.volume/100+.0001,start+.014);
    gain.gain.exponentialRampToValueAtTime(.0001,start+.145);
    osc.connect(gain).connect(context.destination);
    osc.start(start);osc.stop(start+.15);
  });
}
