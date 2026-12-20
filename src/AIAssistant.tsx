import { useState } from "react";
import { Bot, Send, Sparkles, Check, X, LoaderCircle } from "lucide-react";
import "./ai-assistant.css";

type ModuleId = "writer" | "layout" | "vector" | "photo" | "pdf";
type Action = {
 type:string; text?:string; brightness?:number; contrast?:number; saturation?:number; grayscale?:number;
 kind?:"rect"|"ellipse"|"line"|"text"; x?:number; y?:number; w?:number; h?:number; color?:string;
 fillColor?:string; strokeColor?:string; strokeWidth?:number; opacity?:number; fillEnabled?:boolean; strokeEnabled?:boolean;
};
type Message = { role:"user"|"assistant"; content:string };
const providerNames = { deepseek:"DeepSeek", claude:"Claude", google:"Google Gemini", ollama:"Ollama (свой сервер)" };
export default function AIAssistant({module,context,onApply}:{module:ModuleId;context:string;onApply:(action:Action)=>void}) {
 const [provider,setProvider]=useState<keyof typeof providerNames>(()=>{const saved=localStorage.getItem("unioffice-ai-provider") as keyof typeof providerNames;return saved&&saved in providerNames?saved:"deepseek"});
 const [prompt,setPrompt]=useState("");
 const [messages,setMessages]=useState<Message[]>([]);
 const [pending,setPending]=useState<Action|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [open,setOpen]=useState(false);
 async function send(){
  const value=prompt.trim();if(!value||busy)return;
  const next=[...messages,{role:"user" as const,content:value}];
  setMessages(next);setPrompt("");setBusy(true);setError("");setPending(null);
  try{
   const response=await fetch("/api/ai/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({provider,module,context:context.slice(0,24000),history:messages.slice(-8),message:value})});
   const data=await response.json();if(!response.ok)throw new Error(data.error||"AI-помощник временно недоступен.");
   setMessages(current=>[...current,{role:"assistant",content:data.reply||"Ответ получен."}]);
   if(data.action&&typeof data.action.type==="string")setPending(data.action);
  }catch(e){setError(e instanceof Error?e.message:"Не удалось связаться с AI-помощником.");}
  finally{setBusy(false);}
 }
 return <section className="uni-ai">
  <button className="uni-ai-toggle" onClick={()=>setOpen(v=>!v)}><span><Bot size={18}/> AI-помощник <small>работает в этом редакторе</small></span><span>{open?"Свернуть":"Открыть"} <Sparkles size={15}/></span></button>
  {open&&<div className="uni-ai-panel">
   <div className="uni-ai-head"><div><b>Помощник UniOffice</b><small>Видит контекст текущего проекта и предлагает действия.</small></div><select value={provider} onChange={e=>{const p=e.target.value as keyof typeof providerNames;setProvider(p);localStorage.setItem("unioffice-ai-provider",p)}} aria-label="AI-провайдер"><option value="deepseek">DeepSeek</option><option value="claude">Claude</option><option value="google">Google Gemini</option><option value="ollama">Ollama (свой сервер)</option></select></div>
   <div className="uni-ai-messages">{messages.length===0&&<p className="uni-ai-empty">Напишите, что нужно сделать: подготовить текст, улучшить макет, создать надпись, подобрать коррекцию или помочь с PDF.</p>}{messages.map((m,i)=><article key={i} className={"uni-ai-message "+m.role}><b>{m.role==="user"?"Вы":"AI-помощник"}</b><p>{m.content}</p></article>)}{busy&&<div className="uni-ai-loading"><LoaderCircle size={16}/> Анализирую проект…</div>}</div>
   {pending&&<div className="uni-ai-action"><b>Подготовлено действие</b><p>{pending.type==="replace_document_text"?"Заменить текст документа":pending.type==="add_text_block"?"Добавить текстовый блок":pending.type==="add_text_object"?"Добавить текстовый объект":pending.type==="add_text_layer"?"Добавить текстовый слой":pending.type==="set_photo_adjustments"?"Применить настройки коррекции":pending.type==="add_vector_shape"?"Создать векторную фигуру":pending.type==="set_vector_style"?"Изменить стиль выделения":"Добавить заметку к PDF"}</p>{pending.text&&<pre className="uni-ai-preview">{pending.text.slice(0,900)}</pre>}{pending.type==="set_photo_adjustments"&&<p>Яркость: {pending.brightness??"без изменений"} · Контраст: {pending.contrast??"без изменений"} · Насыщенность: {pending.saturation??"без изменений"} · Ч/б: {pending.grayscale??"без изменений"}</p>}
   {pending.type==="add_vector_shape"&&<p>Фигура: {pending.kind} · X: {pending.x} · Y: {pending.y} · Размер: {pending.w} × {pending.h} · Цвет: {pending.color}</p>}
   {pending.type==="set_vector_style"&&<p>Заливка: {pending.fillColor||"без изменений"} · Обводка: {pending.strokeColor||"без изменений"} · Толщина: {pending.strokeWidth??"без изменений"} · Непрозрачность: {pending.opacity??"без изменений"}</p>}<button onClick={()=>{onApply(pending);setPending(null)}}><Check size={15}/> Применить</button><button className="uni-ai-cancel" onClick={()=>setPending(null)}><X size={15}/> Отмена</button></div>}
   {error&&<div className="uni-ai-error">{error}</div>}
   <form className="uni-ai-compose" onSubmit={e=>{e.preventDefault();void send()}}><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} rows={2} placeholder="Опишите задачу для помощника…" disabled={busy}/><button type="submit" disabled={busy||!prompt.trim()} aria-label="Отправить"><Send size={17}/></button></form>
   <small className="uni-ai-foot">Ключи API хранятся только на сервере. Ollama требует доступный сервер и настроенные OLLAMA_BASE_URL и OLLAMA_MODEL. Изменения применяются только после вашего подтверждения.</small>
  </div>}
 </section>;
}
