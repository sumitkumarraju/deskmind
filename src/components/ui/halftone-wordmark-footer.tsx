// Footer with the wordmark set in halftone dots along the bottom edge. Our own code, in the style of
// Kedhareswer's Halftone Wordmark Footer on 21st.dev. A plain 2D canvas that draws only while
// something moves: once as the dots grow in, then as they part around the pointer and spring back,
// or as a click sends a ring through them. At rest it costs nothing.
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react"

export type FooterColumn = { title: string; links: { key: string; node: ReactNode }[] }

export type HalftoneWordmarkFooterProps = {
  /** Set in dots along the bottom edge. */
  word: string
  heading: string
  note?: ReactNode
  actions?: ReactNode
  columns: FooterColumn[]
  legal: ReactNode
  height?: number | string
  className?: string
}

// Ink to orange, by how far a dot is from its place.
const TONES = ["#e9e4da", "#edcfba", "#f2ba9b", "#f6a47c", "#fb8f5c", "#ff7a3d"]
const FONT = '700 100px "Geist Variable", "Helvetica Neue", Arial, sans-serif'
const REVEAL_MS = 1100
// Slightly loose, so the dots overshoot a little on their way back.
const SPRING = 190
const DAMPING = 13
const STEP = 1 / 120

/** x, y: its place in the word. dx, dy: how far it is pushed from there. */
type Dot = { x: number; y: number; r: number; dx: number; dy: number; vx: number; vy: number }
type Ring = { x: number; y: number; r: number }

export default function HalftoneWordmarkFooter({ word, heading, note, actions, columns, legal, height = 760, className }: HalftoneWordmarkFooterProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const stage = stageRef.current
    const canvas = canvasRef.current
    const ctx = canvas?.getContext("2d")
    const mask = document.createElement("canvas")
    const mctx = mask.getContext("2d", { willReadFrequently: true })
    if (!stage || !canvas || !ctx || !mctx) return
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches

    let W = 0
    let H = 0
    /** Room above the word for dots pushed up out of it. */
    let head = 0
    /** How far the pointer pushes. */
    let reach = 0
    let rings: Ring[] = []
    let dots: Dot[] = []
    let raf = 0
    let last = 0
    let visible = false
    let reveal = still ? 1 : 0
    let pointer: { x: number; y: number } | null = null

    /** Lays the word out across the full width and turns it into a grid of dots. */
    function layout() {
      W = Math.max(1, Math.round(stage!.clientWidth))
      const cell = Math.max(3, W / 170)
      mctx!.font = FONT
      const probe = mctx!.measureText(word)
      const size = (100 * W * 0.96) / probe.width
      const rise = (probe.actualBoundingBoxAscent * size) / 100
      reach = Math.min(130, Math.max(40, W * 0.075))
      head = Math.ceil(reach * 0.7)
      const wordH = Math.ceil(rise + cell * 3)
      H = wordH + head
      stage!.style.minHeight = `${wordH}px`
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas!.width = Math.round(W * dpr)
      canvas!.height = Math.round(H * dpr)
      canvas!.style.width = `${W}px`
      canvas!.style.height = `${H}px`
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)

      // One mask pixel per dot: its antialiased coverage sets the dot size at the letter edges.
      const cols = Math.ceil(W / cell)
      const rows = Math.ceil(H / cell)
      mask.width = cols
      mask.height = rows
      mctx!.setTransform(1 / cell, 0, 0, 1 / cell, 0, 0)
      mctx!.font = FONT.replace("100px", `${size.toFixed(1)}px`)
      mctx!.textAlign = "center"
      mctx!.fillStyle = "#fff"
      // The baseline sits just under the bottom edge, so the word stands on it.
      mctx!.fillText(word, W / 2, H + cell * 0.5)
      const data = mctx!.getImageData(0, 0, cols, rows).data
      dots = []
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const cover = data[(j * cols + i) * 4 + 3] / 255
          if (cover < 0.12) continue
          const weight = 0.3 + 0.15 * (j / rows)
          dots.push({ x: (i + 0.5) * cell, y: (j + 0.5) * cell, r: cell * weight * Math.sqrt(cover), dx: 0, dy: 0, vx: 0, vy: 0 })
        }
      }
      draw()
    }

    function draw() {
      ctx!.clearRect(0, 0, W, H)
      const paths = TONES.map(() => new Path2D())
      for (const d of dots) {
        // The word grows in from left to right.
        const t = Math.min(1, Math.max(0, reveal * 1.6 - (d.x / W) * 0.6))
        const r = d.r * (1 - (1 - t) ** 3)
        if (r < 0.1) continue
        const heat = Math.min(1, Math.hypot(d.dx, d.dy) / (reach * 0.3))
        const path = paths[Math.round(heat * (TONES.length - 1))]
        const x = d.x + d.dx
        const y = d.y + d.dy
        path.moveTo(x + r, y)
        path.arc(x, y, r, 0, Math.PI * 2)
      }
      paths.forEach((p, i) => {
        ctx!.fillStyle = TONES[i]
        ctx!.fill(p)
      })
    }

    /** One physics step. True while any dot is still on the move. */
    function step(): boolean {
      const band = reach * 0.55
      for (const ring of rings) ring.r += Math.max(520, W * 0.75) * STEP
      rings = rings.filter((ring) => ring.r < W * 0.6)
      let moving = rings.length > 0
      for (const d of dots) {
        const x = d.x + d.dx
        const y = d.y + d.dy
        let ax = -SPRING * d.dx - DAMPING * d.vx
        let ay = -SPRING * d.dy - DAMPING * d.vy
        if (pointer) {
          const px = x - pointer.x
          const py = y - pointer.y
          const far = Math.hypot(px, py)
          if (far < reach) {
            // Strongest under the pointer, nothing at the rim: the dots collect in a ring around it.
            const push = (SPRING * 2 * (reach - far)) / Math.max(far, 0.01)
            ax += px * push
            ay += far < 0.01 ? -SPRING * 2 * reach : py * push
          }
        }
        for (const ring of rings) {
          const px = x - ring.x
          const py = y - ring.y
          const far = Math.hypot(px, py)
          const off = Math.abs(far - ring.r)
          if (off < band && far > 0.01) {
            const push = (SPRING * reach * 0.95 * (1 - off / band) * (1 - ring.r / (W * 0.6))) / far
            ax += px * push
            ay += py * push
          }
        }
        d.vx += ax * STEP
        d.vy += ay * STEP
        if (Math.abs(d.vx) + Math.abs(d.vy) < 2 && Math.abs(ax) + Math.abs(ay) < 40) {
          d.vx = d.vy = 0
          if (Math.abs(d.dx) + Math.abs(d.dy) < 0.25) d.dx = d.dy = 0
          continue
        }
        d.dx += d.vx * STEP
        d.dy += d.vy * STEP
        moving = true
      }
      return moving
    }

    let owed = 0
    function frame(now: number) {
      raf = 0
      const dt = last ? Math.min(now - last, 50) : 16
      last = now
      reveal = Math.min(1, reveal + dt / REVEAL_MS)
      // A frame too short for a step decides nothing, so it keeps going.
      let moving = reveal < 1 || owed + dt / 1000 < STEP
      // Fixed steps, so the springs feel the same at 60 and 120 frames a second.
      owed += dt / 1000
      while (owed >= STEP) {
        owed -= STEP
        if (step()) moving = true
      }
      draw()
      if (moving && visible) raf = requestAnimationFrame(frame)
    }

    function wake() {
      if (raf || still || !visible) return
      last = 0
      raf = requestAnimationFrame(frame)
    }

    const at = (e: MouseEvent) => {
      const box = canvas.getBoundingClientRect()
      return { x: e.clientX - box.left, y: e.clientY - box.top }
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return // a finger there is scrolling; a tap still sends a ring
      const next = at(e)
      const near = next.y > -reach
      if (!near && !pointer) return
      pointer = near ? next : null
      wake()
    }
    const click = (e: MouseEvent) => {
      if (still || (e.target as Element).closest("a, button")) return
      const p = at(e)
      if (p.y < 0) return
      rings = [...rings.slice(-2), { ...p, r: 0 }]
      wake()
    }
    const leave = () => {
      pointer = null
      wake()
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting
        if (visible) wake()
      },
      { threshold: 0.15 },
    )
    io.observe(canvas)
    let width = 0
    const ro = new ResizeObserver(() => {
      if (stage.clientWidth === width) return
      width = stage.clientWidth
      layout()
    })
    ro.observe(stage)
    // The word is drawn to a canvas, so lay it out again once the brand font has loaded.
    let live = true
    void document.fonts?.load(FONT, word).then(() => live && layout()).catch(() => {})
    // On the footer, not the canvas: the canvas reaches up behind the links and must not cover them.
    const area = stage.parentElement ?? stage
    area.addEventListener("pointermove", move)
    area.addEventListener("pointerleave", leave)
    area.addEventListener("pointercancel", leave)
    area.addEventListener("click", click)
    return () => {
      live = false
      cancelAnimationFrame(raf)
      io.disconnect()
      ro.disconnect()
      area.removeEventListener("pointermove", move)
      area.removeEventListener("pointerleave", leave)
      area.removeEventListener("pointercancel", leave)
      area.removeEventListener("click", click)
    }
  }, [word])

  const root: CSSProperties = {
    minHeight: height,
    ["--hw-bg" as string]: "#0a0a0b",
    ["--hw-ink" as string]: "#eceef1",
    ["--hw-mute" as string]: "#9a9fa8",
    ["--hw-line" as string]: "#2a2c31",
  }

  return (
    <footer className={"hw-root" + (className ? " " + className : "")} style={root} aria-label="Site footer">
      <style>{CSS}</style>

      <div className="hw-band">
        <div className="hw-lead">
          <h2 className="hw-h">{heading}</h2>
          {note && <p className="hw-note">{note}</p>}
          {actions && <div className="hw-actions">{actions}</div>}
        </div>

        <nav className="hw-cols" aria-label="Footer">
          {columns.map((c) => (
            <div key={c.title}>
              <h3 className="hw-ct">{c.title}</h3>
              <ul className="hw-ul">
                {c.links.map((l) => (
                  <li key={l.key}>{l.node}</li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="hw-legal">{legal}</div>

      <div className="hw-stage" ref={stageRef} role="img" aria-label={word}>
        <canvas ref={canvasRef} className="hw-cv" style={{ maxWidth: "none" }} />
      </div>
    </footer>
  )
}

// The slack of a tall footer goes above the word, so it always stands on the bottom edge.
const CSS =
  ".hw-root{box-sizing:border-box;position:relative;width:100%;display:flex;flex-direction:column;padding:clamp(32px,4.4vw,64px) clamp(20px,4.5vw,64px) 0;background:var(--hw-bg);color:var(--hw-ink);overflow:hidden;container-type:inline-size}" +
  ".hw-root *,.hw-root *::before,.hw-root *::after{box-sizing:border-box}" +
  ".hw-band{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:40px clamp(32px,5cqw,80px);align-items:start}" +
  ".hw-lead{display:flex;flex-direction:column;gap:clamp(24px,2.6cqw,36px);min-width:0}" +
  ".hw-h{margin:0;max-width:16ch;text-wrap:balance;font-size:clamp(30px,3.9cqw,56px);line-height:1.08;font-weight:600;letter-spacing:-.03em}" +
  ".hw-note{margin:0;font-size:17px;line-height:26px;color:var(--hw-mute)}" +
  ".hw-actions{display:flex;flex-wrap:wrap;gap:12px}" +
  ".hw-root a:focus-visible{outline:2px solid var(--hw-ink);outline-offset:3px;border-radius:999px}" +
  ".hw-cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px clamp(16px,3cqw,40px);padding-top:8px}" +
  ".hw-ct{margin:0 0 14px;font-size:13px;line-height:20px;font-weight:500;color:var(--hw-mute)}" +
  ".hw-ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}" +
  ".hw-a{display:inline-flex;align-items:center;min-height:32px;color:var(--hw-ink);text-decoration:none;font-size:15px;line-height:20px;transition:opacity .3s ease}" +
  ".hw-a:hover{opacity:.6}" +
  ".hw-legal{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-top:clamp(28px,3.4cqw,48px);padding:18px 0;border-top:1px solid var(--hw-line);font-size:13px;line-height:20px;color:var(--hw-mute)}" +
  ".hw-legal .hw-a{font-size:13px;color:var(--hw-mute)}" +
  ".hw-legal .hw-a:hover{color:var(--hw-ink);opacity:1}" +
  ".hw-stage{position:relative;flex:1 0 auto;margin:0 calc(-1 * clamp(20px,4.5vw,64px))}" +
  ".hw-cv{position:absolute;left:0;bottom:0;display:block;max-width:none;pointer-events:none}" +
  "@container (max-width:860px){.hw-band{grid-template-columns:minmax(0,1fr);row-gap:20px}.hw-cols{padding-top:0}}" +
  "@media (prefers-reduced-motion:reduce){.hw-a{transition:none}}"
