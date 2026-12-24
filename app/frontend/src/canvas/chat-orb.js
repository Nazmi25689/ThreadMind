// 3D Rotating Holographic Particle Orb + Floating Project Idea Bubbles (Pure Visual Decoration)
// Zero external dependencies; renders via Canvas 2D perspective projection at 60fps.

const FIB_COUNT = 260
const DUST_COUNT = 64

function buildSpherePoints(n) {
  const pts = []
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const theta = golden * i
    pts.push({
      x: Math.cos(theta) * r,
      y,
      z: Math.sin(theta) * r,
      size: 1.15 + ((i * 37) % 10) * 0.14,
      twinkle: (i * 0.73) % (Math.PI * 2),
      tone: i % 11 === 0 ? 'accent' : i % 7 === 0 ? 'ok' : 'main',
    })
  }
  return pts
}

function buildDustPoints(n) {
  const pts = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 * 3.1
    const rad = 1.2 + ((i * 29) % 10) * 0.048
    const elev = Math.sin(i * 1.91) * 0.78
    pts.push({
      x: Math.cos(a) * rad,
      y: elev,
      z: Math.sin(a) * rad,
      size: 0.75 + ((i * 17) % 5) * 0.22,
      phase: i * 0.61,
    })
  }
  return pts
}

function shortBubbleText(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  return s.length > 16 ? s.slice(0, 15) + '…' : s
}

function stateDotTone(card) {
  if (card?.locked || card?.state === '已锁定') return 'locked'
  if (card?.state === '已确认' || card?.state === '执行中' || card?.state === '已完成') return 'done'
  if (card?.state === '已否决' || card?.state === '已替代' || card?.state === '暂缓') return 'muted'
  return 'pending'
}

export function extractIdeaBubbles(project) {
  const cards = Object.values(project?.cards || {})
  const scored = cards
    .filter((c) => c && c.title && !/^\[?(?:AGENTS|系统|环境)/.test(String(c.title).trim()))
    .map((c) => {
      const score = (c.locked ? 4 : 0) + (c.state === '已确认' ? 3 : c.state === '待确认' ? 2 : 1)
      return {
        text: shortBubbleText(c.title),
        tone: stateDotTone(c),
        score,
      }
    })
    .filter((b) => b.text.length >= 2)
  scored.sort((a, b) => b.score - a.score)
  const seen = new Set()
  const unique = []
  for (const item of scored) {
    if (seen.has(item.text)) continue
    seen.add(item.text)
    unique.push(item)
    if (unique.length >= 24) break
  }
  if (!unique.length) {
    return [
      { text: '项目核心记忆', tone: 'done' },
      { text: '关键约束与红线', tone: 'locked' },
      { text: '跨对话原话溯源', tone: 'pending' },
      { text: '随时提问与追问', tone: 'done' },
    ]
  }
  return unique
}

const SLOTS = [
  { x: -168, y: -64, tx: -232, ty: -98 },
  { x: 162, y: -72, tx: 226, ty: -108 },
  { x: -178, y: 42, tx: -244, ty: 10 },
  { x: 170, y: 38, tx: 238, ty: 6 },
  { x: -106, y: -116, tx: -146, ty: -150 },
  { x: 112, y: -110, tx: 150, ty: -144 },
]

export function createChatOrb({
  root,
  canvas,
  bubblesEl,
  titleEl,
  subEl,
  compactTitleEl,
  compactStateEl,
}) {
  const spherePts = buildSpherePoints(FIB_COUNT)
  const dustPts = buildDustPoints(DUST_COUNT)
  const ctx = canvas?.getContext?.('2d') || null
  const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

  let visible = false
  let chatting = false
  let thinking = false
  let rafId = 0
  let lastTs = 0
  let rotY = 0.45
  let rotX = 0.22
  let pointerX = 0
  let pointerY = 0
  let speedMul = 1
  let bubbleTimer = 0
  let bubbleCursor = 0
  let slotCursor = 0
  let bubblePool = []
  let activeProjectKey = ''
  let cardCount = 0
  let projectName = '当前项目'

  function isDark() {
    const t = root?.dataset?.theme
    if (t === 'dark') return true
    if (t === 'light') return false
    return Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  }

  function palette() {
    if (isDark()) {
      return {
        coreInner: 'rgba(34, 211, 238, 0.34)',
        coreOuter: 'rgba(56, 189, 248, 0.0)',
        ring: 'rgba(34, 211, 238, 0.26)',
        ring2: 'rgba(56, 189, 248, 0.16)',
        main: [34, 211, 238],
        accent: [125, 211, 252],
        ok: [52, 211, 153],
        dust: [148, 197, 255],
      }
    }
    return {
      coreInner: 'rgba(14, 165, 233, 0.22)',
      coreOuter: 'rgba(2, 132, 199, 0.0)',
      ring: 'rgba(2, 132, 199, 0.26)',
      ring2: 'rgba(14, 165, 233, 0.18)',
      main: [2, 132, 199],
      accent: [14, 165, 233],
      ok: [5, 150, 105],
      dust: [56, 132, 192],
    }
  }

  function resizeCanvas() {
    if (!canvas || !ctx) return { w: 0, h: 0 }
    const rect = canvas.getBoundingClientRect()
    const w = Math.max(1, Math.round(rect.width || (chatting ? 56 : 320)))
    const h = Math.max(1, Math.round(rect.height || (chatting ? 56 : 260)))
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const needW = Math.round(w * dpr)
    const needH = Math.round(h * dpr)
    if (canvas.width !== needW || canvas.height !== needH) {
      canvas.width = needW
      canvas.height = needH
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    return { w, h }
  }

  function drawRing(cx, cy, r, tiltX, tiltZ, spin, stroke, lw) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(tiltZ)
    ctx.beginPath()
    const steps = 64
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2 + spin
      const px = Math.cos(a) * r
      const py = Math.sin(a) * r * Math.sin(tiltX)
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.strokeStyle = stroke
    ctx.lineWidth = lw
    ctx.stroke()
    ctx.restore()
  }

  function renderFrame(ts) {
    if (!canvas || !ctx) return
    const { w, h } = resizeCanvas()
    if (!w || !h) return
    ctx.clearRect(0, 0, w, h)

    const pal = palette()
    const cx = w / 2
    const cy = h / 2
    const radius = Math.max(18, Math.min(w, h) * (chatting ? 0.39 : 0.34))
    const fov = radius * 3.8
    const time = ts * 0.001

    // Holographic core glow
    const pulse = 1 + Math.sin(time * (thinking ? 4.8 : 1.7)) * (thinking ? 0.14 : 0.05)
    const grad = ctx.createRadialGradient(cx, cy, radius * 0.08, cx, cy, radius * 1.32 * pulse)
    grad.addColorStop(0, pal.coreInner)
    grad.addColorStop(1, pal.coreOuter)
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(cx, cy, radius * 1.32 * pulse, 0, Math.PI * 2)
    ctx.fill()

    // Orbital telemetry rings
    drawRing(cx, cy, radius * 1.18, 0.34, -0.26, rotY * 0.55, pal.ring, chatting ? 1 : 1.25)
    drawRing(cx, cy, radius * 1.07, 0.62, 0.42, -rotY * 0.38, pal.ring2, chatting ? 0.9 : 1)
    if (!chatting) {
      drawRing(cx, cy, radius * 1.31, 0.22, 0.08, rotY * 0.2, pal.ring2, 0.85)
    }

    const cosY = Math.cos(rotY + pointerX * 0.22)
    const sinY = Math.sin(rotY + pointerX * 0.22)
    const cosX = Math.cos(rotX + pointerY * 0.16)
    const sinX = Math.sin(rotX + pointerY * 0.16)

    // Dust shell
    for (const p of dustPts) {
      const rx = p.x * cosY - p.z * sinY
      const rz0 = p.x * sinY + p.z * cosY
      const ry = p.y * cosX - rz0 * sinX
      const rz = p.y * sinX + rz0 * cosX
      const scale = fov / (fov + rz * radius)
      const sx = cx + rx * radius * scale
      const sy = cy + ry * radius * scale
      const depthAlpha = Math.max(0.08, Math.min(0.65, 0.36 - rz * 0.22))
      const twinkle = 0.72 + Math.sin(time * 2.1 + p.phase) * 0.28
      ctx.fillStyle = `rgba(${pal.dust[0]}, ${pal.dust[1]}, ${pal.dust[2]}, ${(depthAlpha * twinkle).toFixed(3)})`
      ctx.beginPath()
      ctx.arc(sx, sy, Math.max(0.6, p.size * scale), 0, Math.PI * 2)
      ctx.fill()
    }

    // Main Fibonacci sphere particles sorted back-to-front
    const projected = []
    for (const p of spherePts) {
      const rx = p.x * cosY - p.z * sinY
      const rz0 = p.x * sinY + p.z * cosY
      const ry = p.y * cosX - rz0 * sinX
      const rz = p.y * sinX + rz0 * cosX
      const scale = fov / (fov + rz * radius)
      const sx = cx + rx * radius * scale
      const sy = cy + ry * radius * scale
      projected.push({ sx, sy, rz, scale, p })
    }
    projected.sort((a, b) => b.rz - a.rz)

    // Subtle constellation links on front hemisphere when large
    if (!chatting) {
      ctx.lineWidth = 0.65
      const step = 4
      for (let i = 0; i < projected.length - step; i += step) {
        const a = projected[i]
        const b = projected[i + step]
        if (a.rz > 0.15 || b.rz > 0.15) continue
        const dx = a.sx - b.sx
        const dy = a.sy - b.sy
        if (dx * dx + dy * dy < radius * radius * 0.22) {
          ctx.strokeStyle = `rgba(${pal.main[0]}, ${pal.main[1]}, ${pal.main[2]}, 0.11)`
          ctx.beginPath()
          ctx.moveTo(a.sx, a.sy)
          ctx.lineTo(b.sx, b.sy)
          ctx.stroke()
        }
      }
    }

    for (const item of projected) {
      const { sx, sy, rz, scale, p } = item
      const rgb = p.tone === 'ok' ? pal.ok : p.tone === 'accent' ? pal.accent : pal.main
      const depth = (1 - rz) * 0.5 // 0 back -> 1 front
      const twinkle = 0.78 + Math.sin(time * (thinking ? 4.2 : 1.9) + p.twinkle) * 0.22
      const alpha = Math.max(0.12, Math.min(0.96, (0.18 + depth * 0.78) * twinkle))
      const dotR = Math.max(0.85, p.size * scale * (chatting ? 0.72 : 1) * (0.75 + depth * 0.45))
      ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`
      ctx.beginPath()
      ctx.arc(sx, sy, dotR, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  function clearBubbles() {
    if (bubblesEl) bubblesEl.replaceChildren()
  }

  function renderStaticBubbles() {
    if (!bubblesEl || !visible || chatting) return
    clearBubbles()
    bubblePool.slice(0, 3).forEach((item, idx) => {
      const slot = SLOTS[idx % SLOTS.length]
      const el = document.createElement('span')
      el.className = `orb-bubble is-static tone-${item.tone}`
      el.style.setProperty('--bx', `${slot.x}px`)
      el.style.setProperty('--by', `${slot.y}px`)
      el.style.setProperty('--tx', `${slot.tx}px`)
      el.style.setProperty('--ty', `${slot.ty}px`)
      el.textContent = item.text
      bubblesEl.appendChild(el)
    })
  }

  function spawnBubble(initialDelaySec = 0) {
    if (!bubblesEl || !visible || chatting || reducedMotion || !bubblePool.length) return
    while (bubblesEl.children.length >= 4) {
      bubblesEl.firstElementChild?.remove()
    }
    const item = bubblePool[bubbleCursor % bubblePool.length]
    bubbleCursor++
    const slot = SLOTS[slotCursor % SLOTS.length]
    slotCursor++
    const el = document.createElement('span')
    el.className = `orb-bubble tone-${item.tone}`
    const jitterX = Math.round((Math.random() - 0.5) * 18)
    const jitterY = Math.round((Math.random() - 0.5) * 14)
    el.style.setProperty('--bx', `${slot.x + jitterX}px`)
    el.style.setProperty('--by', `${slot.y + jitterY}px`)
    el.style.setProperty('--tx', `${slot.tx + jitterX}px`)
    el.style.setProperty('--ty', `${slot.ty + jitterY}px`)
    if (initialDelaySec < 0) el.style.animationDelay = `${initialDelaySec}s`
    el.textContent = item.text
    el.addEventListener('animationend', () => el.remove(), { once: true })
    bubblesEl.appendChild(el)
  }

  function loop(ts) {
    rafId = 0
    if (!visible || document.hidden) return
    const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016)
    lastTs = ts

    const targetSpeed = thinking ? 3.2 : chatting ? 1.15 : 0.85
    speedMul += (targetSpeed - speedMul) * Math.min(1, dt * 3.5)
    rotY += dt * 0.34 * speedMul
    rotX = 0.22 + Math.sin(ts * 0.0005) * 0.08

    renderFrame(ts)

    if (!chatting) {
      bubbleTimer += dt
      if (bubbleTimer >= 2.15) {
        bubbleTimer = 0
        spawnBubble()
      }
    }
    rafId = requestAnimationFrame(loop)
  }

  function startLoop() {
    if (!canvas || !ctx || !visible || document.hidden) return
    if (reducedMotion) {
      renderFrame(0)
      renderStaticBubbles()
      return
    }
    if (!rafId) {
      lastTs = 0
      rafId = requestAnimationFrame(loop)
    }
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
  }

  function updateLabels() {
    if (titleEl) titleEl.textContent = projectName
    if (subEl) subEl.textContent = `已沉淀 ${cardCount} 条项目记忆 · 直接提问并回溯原话`
    if (compactTitleEl) compactTitleEl.textContent = projectName
    if (compactStateEl) {
      compactStateEl.textContent = thinking
        ? '正在检索项目记忆并思考…'
        : `已连接 ${cardCount} 条记忆`
    }
  }

  function setState(next = {}) {
    const nextChatting = Boolean(next.chatting)
    const nextThinking = Boolean(next.thinking)
    const changed = nextChatting !== chatting || nextThinking !== thinking
    chatting = nextChatting
    thinking = nextThinking
    updateLabels()
    if (chatting) {
      clearBubbles()
      bubbleTimer = 0
    } else if (changed && visible) {
      if (reducedMotion) renderStaticBubbles()
      else spawnBubble()
    }
    if (visible && reducedMotion) renderFrame(0)
  }

  function sync(project, nextVisible) {
    const wasVisible = visible
    visible = Boolean(nextVisible)
    const key = project?.id || project?.name || ''
    const cardsLen = Object.keys(project?.cards || {}).length
    if (key !== activeProjectKey || cardsLen !== cardCount) {
      activeProjectKey = key
      cardCount = cardsLen
      projectName = project?.name || '当前项目'
      bubblePool = extractIdeaBubbles(project)
      bubbleCursor = 0
      updateLabels()
      if (visible && !chatting) {
        if (reducedMotion) renderStaticBubbles()
        else if (!wasVisible) spawnBubble()
      }
    }
    if (visible && !wasVisible) {
      bubbleTimer = 0.2
      resizeCanvas()
      startLoop()
      if (!chatting && !reducedMotion && bubblesEl && !bubblesEl.children.length) {
        spawnBubble(-2.4)
        spawnBubble(-1.1)
        spawnBubble(0)
      }
    } else if (!visible && wasVisible) {
      stopLoop()
      clearBubbles()
    }
  }

  if (canvas) {
    const onMove = (e) => {
      if (!visible || chatting) return
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2
    }
    const onLeave = () => { pointerX = 0; pointerY = 0 }
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerleave', onLeave)
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop()
    else if (visible) startLoop()
  })

  if (typeof ResizeObserver !== 'undefined' && canvas) {
    new ResizeObserver(() => {
      if (visible) {
        resizeCanvas()
        if (reducedMotion) renderFrame(0)
      }
    }).observe(canvas)
  }

  return { sync, setState, resize: resizeCanvas }
}
