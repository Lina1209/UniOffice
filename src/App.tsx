import { useEffect, useRef, useState } from "react";
import { BookOpen, FileText, FileImage, PenTool, ScanText, FolderOpen, Download, Plus, Printer, Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight, Save, Menu } from "lucide-react";

type ModuleId = "writer" | "layout" | "pdf" | "vector" | "photo";
const modules: { id: ModuleId; name: string; subtitle: string; icon: typeof FileText }[] = [
  { id: "writer", name: "UniWriter", subtitle: "Документы", icon: FileText },
  { id: "layout", name: "UniLayout", subtitle: "Книги и макеты", icon: BookOpen },
  { id: "pdf", name: "UniPDF", subtitle: "PDF-документы", icon: ScanText },
  { id: "vector", name: "UniVector", subtitle: "Векторная графика", icon: PenTool },
  { id: "photo", name: "UniPhoto", subtitle: "Изображения", icon: FileImage }
];
const starter = "<h1>Новый документ</h1><p>Начните создавать. Ваши изменения автоматически сохраняются в этом браузере.</p>";
export default function App() {
  const [active, setActive] = useState<ModuleId>("writer");
  const [content, setContent] = useState(() => localStorage.getItem("unioffice-document") || starter);
  const [title, setTitle] = useState("Без названия");
  const [saved, setSaved] = useState(true);
  const [sidebar, setSidebar] = useState(true);
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => { localStorage.setItem("unioffice-document", content); setSaved(true); }, [content]);
  function command(cmd: string, value?: string) { editor.current?.focus(); document.execCommand(cmd, false, value); setContent(editor.current?.innerHTML || ""); setSaved(false); }
  function exportFile(kind: "html" | "txt") {
    const body = kind === "html" ? `<!doctype html><html lang="ru"><meta charset="utf-8"><title>${title}</title><body>${content}</body></html>` : (editor.current?.innerText || "");
    const blob = new Blob([body], { type: kind === "html" ? "text/html;charset=utf-8" : "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `${title || "document"}.${kind}`; a.click(); URL.revokeObjectURL(url);
  }
  function newDocument() { if (confirm("Создать новый документ? Текущий текст останется в локальном автосохранении только до следующего изменения.")) { setContent(starter); setTitle("Без названия"); } }
  return <div className="app-shell">
    <header className="topbar"><button className="icon-button" onClick={() => setSidebar(!sidebar)} aria-label="Меню"><Menu size={19}/></button><div className="brand"><span className="brand-mark">U</span><span>UniOffice</span></div><span className="top-divider"/><input className="doc-title" value={title} onChange={e => setTitle(e.target.value)} aria-label="Название документа"/><span className={saved ? "save-state" : "save-state unsaved"}><Save size={14}/>{saved ? "Сохранено локально" : "Есть изменения"}</span><button className="top-action" onClick={() => exportFile("html")}><Download size={16}/> Экспорт</button></header>
    <div className="workspace">
      {sidebar && <aside className="sidebar"><div className="side-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>{modules.map(m => <button key={m.id} className={active === m.id ? "module active" : "module"} onClick={() => setActive(m.id)}><m.icon size={18}/><span><b>{m.name}</b><small>{m.subtitle}</small></span></button>)}<div className="side-bottom"><FolderOpen size={17}/><span>Файлы хранятся на устройстве</span></div></aside>}
      <main className="main-area"><div className="page-heading"><div><div className="eyebrow">ЕДИНАЯ ТВОРЧЕСКАЯ СРЕДА</div><h1>{modules.find(m => m.id === active)?.name}</h1><p>{modules.find(m => m.id === active)?.subtitle}</p></div><button className="primary-button" onClick={newDocument}><Plus size={17}/> Новый документ</button></div>
      {active === "writer" ? <section className="editor-card"><div className="toolbar"><button title="Жирный" onClick={() => command("bold")}><Bold size={17}/></button><button title="Курсив" onClick={() => command("italic")}><Italic size={17}/></button><button title="Подчёркивание" onClick={() => command("underline")}><Underline size={17}/></button><span className="tool-separator"/><button title="Слева" onClick={() => command("justifyLeft")}><AlignLeft size={17}/></button><button title="По центру" onClick={() => command("justifyCenter")}><AlignCenter size={17}/></button><button title="Справа" onClick={() => command("justifyRight")}><AlignRight size={17}/></button><span className="tool-separator"/><select aria-label="Стиль текста" onChange={e => command("formatBlock", e.target.value)}><option value="p">Обычный текст</option><option value="h1">Заголовок 1</option><option value="h2">Заголовок 2</option><option value="h3">Заголовок 3</option><option value="blockquote">Цитата</option></select><div className="toolbar-spacer"/><button title="Печать" onClick={() => window.print()}><Printer size={17}/></button><button onClick={() => exportFile("txt")}>TXT</button></div><div ref={editor} className="document-page" contentEditable suppressContentEditableWarning onInput={e => {setContent(e.currentTarget.innerHTML);setSaved(false);}} dangerouslySetInnerHTML={{__html:content}} /></section> : <section className="module-placeholder"><div className="placeholder-icon">{(() => { const Icon = modules.find(m => m.id === active)!.icon; return <Icon size={30}/>; })()}</div><h2>{modules.find(m => m.id === active)?.name} — следующий этап разработки</h2><p>Раздел уже предусмотрен в архитектуре UniOffice. Здесь появятся рабочие инструменты, импорт и экспорт файлов. Мы будем добавлять функции поэтапно и проверять их, не выдавая незавершённые элементы за готовые.</p><div className="roadmap-tags"><span>Рабочие инструменты</span><span>Импорт / экспорт</span><span>Локальное сохранение</span></div></section>}
      <footer className="footer-note">UniOffice · Бесплатная среда для работы и творчества <span>Ваши документы пока сохраняются в этом браузере.</span></footer></main>
    </div>
  </div>;
}