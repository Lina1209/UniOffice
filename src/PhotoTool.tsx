import { useEffect, useRef, useState } from "react";
import "./tools.css";

type Layer = {
  id: string;
  name: string;
  type: "image" | "text";
  src?: string;
  text?: string;
  x: number;
  y: number;
  width: number;
  height?: number;
  fontSize?: number;
  color?: string;
  opacity: number;
  visible: boolean;
};

const makeId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export default function PhotoTool() {
  const [layers, setLayers] = useState<Layer[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [gray, setGray] = useState(0);
  const [rotate, setRotate] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);

  const selected = layers.find(layer => layer.id === selectedId);
  const base = layers.find(layer => layer.type === "image");

  function readImage(file: File, isBase: boolean) {
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result || "");
      const image = new Image();
      image.onload = () => {
        const layer: Layer = {
          id: makeId(),
          name: file.name,
          type: "image",
          src,
          x: isBase ? 0 : Math.round((base?.width || image.width) * 0.1),
          y: isBase ? 0 : Math.round((base?.width || image.width) * 0.1),
          width: isBase ? image.width : Math.round((base?.width || image.width) * 0.45),
          height: image.height,
          opacity: 1,
          visible: true
        };
        if (isBase || !base) {
          layer.x = 0;
          layer.y = 0;
          layer.width = image.width;
          setLayers([layer]);
        } else {
          setLayers(current => [...current, layer]);
        }
        setSelectedId(layer.id);
      };
      image.src = src;
    };
    reader.readAsDataURL(file);
  }

  function addText() {
    const text = window.prompt("Введите текст слоя:", "Новый текст");
    if (!text) return;
    const layer: Layer = {
      id: makeId(), name: text.slice(0, 24), type: "text", text,
      x: 30, y: 50, width: 500, fontSize: 42, color: "#ffffff",
      opacity: 1, visible: true
    };
    setLayers(current => [...current, layer]);
    setSelectedId(layer.id);
  }

  useEffect(() => {
    let cancelled = false;
    async function render() {
      const canvasEl = canvas.current;
      if (!canvasEl || !base?.src) return;
      const baseImage = new Image();
      baseImage.src = base.src;
      try { await baseImage.decode(); } catch { return; }
      if (cancelled) return;
      const swap = Math.abs(rotate) % 180 === 90;
      canvasEl.width = swap ? baseImage.height : baseImage.width;
      canvasEl.height = swap ? baseImage.width : baseImage.height;
      const ctx = canvasEl.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.translate(canvasEl.width / 2, canvasEl.height / 2);
      ctx.rotate(rotate * Math.PI / 180);
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) grayscale(${gray}%)`;
      ctx.drawImage(baseImage, -baseImage.width / 2, -baseImage.height / 2);
      ctx.restore();
      ctx.filter = "none";
      for (const layer of layers) {
        if (!layer.visible || layer.id === base.id) continue;
        ctx.save();
        ctx.globalAlpha = layer.opacity;
        if (layer.type === "image" && layer.src) {
          const image = new Image();
          image.src = layer.src;
          try { await image.decode(); } catch { ctx.restore(); continue; }
          if (cancelled) return;
          const ratio = image.height / image.width;
          ctx.drawImage(image, layer.x, layer.y, layer.width, layer.width * ratio);
        } else if (layer.type === "text") {
          ctx.font = `600 ${layer.fontSize || 42}px Arial, sans-serif`;
          ctx.fillStyle = layer.color || "#ffffff";
          ctx.textBaseline = "top";
          ctx.shadowColor = "rgba(0,0,0,.45)";
          ctx.shadowBlur = 3;
          ctx.fillText(layer.text || "", layer.x, layer.y, layer.width);
        }
        ctx.restore();
      }
    }
    void render();
    return () => { cancelled = true; };
  }, [layers, base?.id, brightness, contrast, saturate, gray, rotate]);

  function updateSelected(patch: Partial<Layer>) {
    setLayers(current => current.map(layer => layer.id === selectedId ? { ...layer, ...patch } : layer));
  }

  function moveLayer(direction: -1 | 1) {
    setLayers(current => {
      const index = current.findIndex(layer => layer.id === selectedId);
      const target = index + direction;
      if (index < 1 || target < 1 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function download(type: "image/png" | "image/jpeg") {
    canvas.current?.toBlob(blob => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = type === "image/png" ? "unioffice-composite.png" : "unioffice-composite.jpg";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, type, 0.92);
  }

  return <div className="tool-wrap">
    <div className="toolbar-line">
      <label className="tool-btn primary">Открыть фото<input hidden type="file" accept="image/*" onChange={event => {
        const file = event.target.files?.[0]; if (file) readImage(file, true); event.currentTarget.value = "";
      }} /></label>
      <label className="tool-btn">Добавить изображение<input hidden type="file" accept="image/*" disabled={!base} onChange={event => {
        const file = event.target.files?.[0]; if (file) readImage(file, false); event.currentTarget.value = "";
      }} /></label>
      <button className="tool-btn" disabled={!base} onClick={addText}>＋ Текстовый слой</button>
      <button className="tool-btn" onClick={() => setRotate(value => value + 90)} disabled={!base}>Повернуть 90°</button>
      <button className="tool-btn" onClick={() => { setBrightness(100); setContrast(100); setSaturate(100); setGray(0); setRotate(0); }} disabled={!base}>Сбросить эффекты</button>
      <button className="tool-btn" disabled={!base} onClick={() => download("image/png")}>Скачать PNG</button>
      <button className="tool-btn" disabled={!base} onClick={() => download("image/jpeg")}>Скачать JPEG</button>
    </div>
    {base ? <div className="photo-work photo-layer-work">
      <div className="photo-preview"><canvas ref={canvas} /></div>
      <aside className="photo-side-panel">
        <section className="photo-adjust">
          <h4>Слои</h4>
          <div className="photo-layer-list">
            {[...layers].reverse().map(layer => <div className={`photo-layer-row ${selectedId === layer.id ? "active" : ""}`} key={layer.id}>
              <button className="photo-layer-name" onClick={() => setSelectedId(layer.id)} title={layer.name}>{layer.type === "text" ? "T" : "▧"} {layer.name}</button>
              <button className="photo-layer-icon" title={layer.visible ? "Скрыть" : "Показать"} onClick={() => setLayers(current => current.map(item => item.id === layer.id ? { ...item, visible: !item.visible } : item))}>{layer.visible ? "◉" : "○"}</button>
              <button className="photo-layer-icon" title="Удалить слой" disabled={layer.id === base.id} onClick={() => { setLayers(current => current.filter(item => item.id !== layer.id)); if (selectedId === layer.id) setSelectedId(base.id); }}>×</button>
            </div>)}
          </div>
          <div className="toolbar-line">
            <button className="tool-btn" onClick={() => moveLayer(-1)} disabled={!selected || selected.id === base.id}>Ниже</button>
            <button className="tool-btn" onClick={() => moveLayer(1)} disabled={!selected || selected.id === base.id}>Выше</button>
          </div>
        </section>
        {selected && <section className="photo-adjust">
          <h4>Параметры слоя</h4>
          <label>Прозрачность <b>{Math.round(selected.opacity * 100)}%</b><input type="range" min="0" max="100" value={Math.round(selected.opacity * 100)} onChange={event => updateSelected({ opacity: Number(event.target.value) / 100 })} /></label>
          <label>Положение X <b>{selected.x}px</b><input type="range" min="0" max={Math.max(0, (base.width || 1) - 1)} value={Math.min(selected.x, (base.width || 1) - 1)} onChange={event => updateSelected({ x: Number(event.target.value) })} /></label>
          <label>Положение Y <b>{selected.y}px</b><input type="range" min="0" max={Math.max(0, (base.height || 1) - 1)} value={Math.min(selected.y, (base.height || 1) - 1)} onChange={event => updateSelected({ y: Number(event.target.value) })} /></label>
          {selected.type === "image" && selected.id !== base.id && <label>Ширина <b>{selected.width}px</b><input type="range" min="20" max={base.width * 2} value={selected.width} onChange={event => updateSelected({ width: Number(event.target.value) })} /></label>}
          {selected.type === "text" && <>
            <label>Размер текста <b>{selected.fontSize}px</b><input type="range" min="12" max="160" value={selected.fontSize || 42} onChange={event => updateSelected({ fontSize: Number(event.target.value) })} /></label>
            <label>Цвет текста <input type="color" value={selected.color || "#ffffff"} onChange={event => updateSelected({ color: event.target.value })} /></label>
            <label>Текст<input type="text" value={selected.text || ""} onChange={event => updateSelected({ text: event.target.value, name: event.target.value.slice(0, 24) })} /></label>
          </>}
        </section>}
        <section className="photo-adjust">
          <h4>Коррекция основного фото</h4>
          {[[ "Яркость", brightness, setBrightness ], [ "Контраст", contrast, setContrast ], [ "Насыщенность", saturate, setSaturate ], [ "Чёрно-белое", gray, setGray ]].map(([label, value, setter]: any) =>
            <label key={label}>{label}<b>{value}%</b><input type="range" min="0" max="200" value={value} onChange={event => setter(Number(event.target.value))} /></label>
          )}
        </section>
      </aside>
    </div> : <div className="empty-tool"><h3>Редактор изображений</h3><p>Откройте фото. Можно добавлять изображения и текст отдельными слоями, менять их порядок, видимость, прозрачность и положение, а затем экспортировать общий результат.</p></div>}
    <p className="tool-hint">Слои и композиция пока работают в рамках текущего сеанса браузера. Маски, кисти и ретушь будут добавлены отдельным этапом.</p>
  </div>;
}
