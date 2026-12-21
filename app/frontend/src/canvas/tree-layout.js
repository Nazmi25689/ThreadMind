// A display tree only. Never write inferred parents back to the memory graph.
export function buildTree(topics, groups, cards, edges, paths = new Map()) {
  const all = new Map()
  const branchByCard = new Map()
  function node(id, kind, topic, title, parent) {
    const item = { id, kind, topic, title, parent, children: [], count: 0 }
    all.set(id, item)
    parent?.children.push(item)
    return item
  }
  const root = node('hub', 'root', -1, '')
  groups.forEach((ids, i) => {
    const topic = node('t' + i, 'topic', i, topics[i], root)
    for (const id of ids) {
      let parent = topic
      const parts = String(paths.get(id) || cards[id].branch || '').split(/[\/／]/).map(s => s.trim()).filter(Boolean)
      for (const part of parts) {
        const key = parent.id + '/' + encodeURIComponent(part)
        parent = all.get(key) || node(key, 'branch', i, part, parent)
      }
      if (parent.kind === 'branch') branchByCard.set(id,parent)
      node(id, 'card', i, cards[id].title, parent)
      if(paths.has(id)){
        topic.grouped=true
        for(let n=parent;n.kind==='branch';n=n.parent)n.inferred=true
      }
    }
  })
  // Only an unambiguous continuation can move a card beneath another card.
  const parents = new Map()
  for (const [a,b,label] of edges) {
    if (label !== '续写' || all.get(a)?.kind !== 'card' || all.get(b)?.kind !== 'card') continue
    if (a !== b && parents.get(b) !== a) parents.set(b, parents.has(b) ? null : a)
  }
  for (const [b,a] of parents) {
    const child = all.get(b), parent = all.get(a)
    if (!parent || child.topic !== parent.topic) continue
    if (branchByCard.has(b) && branchByCard.get(b) !== branchByCard.get(a)) continue
    let ancestor = parent
    while (ancestor && ancestor !== child) ancestor = ancestor.parent
    if (ancestor) continue
    child.parent.children = child.parent.children.filter(n => n !== child)
    child.parent = parent
    parent.children.push(child)
  }
  function count(n) {
    n.count = Number(n.kind === 'card')
    for (const child of n.children) n.count += count(child)
    return n.count
  }
  count(root)
  return { root, all }
}

// Measure sibling spans on the cross axis, then align nodes on depth bands.
export function arrangeTree(root, horizontal, gap, levelGap, crossSpace = 0) {
  const bands = []
  function measure(n, depth) {
    const width = n.w + (n.control ? 34 : 0)
    bands[depth] = Math.max(bands[depth] || 0, horizontal ? width : n.h)
    // A collapsed sibling reserves space on its own row only.
    const rows = []
    const separation = n.children.length <= 3
      ? Math.max(gap,crossSpace * ([0.21,0.13,0.08][depth] ?? 0))
      : gap
    for (const c of n.children) {
      const childRows = measure(c,depth+1)
      c.shift = 0
      childRows.forEach(([left],i) => {
        if (rows[i]) c.shift = Math.max(c.shift,rows[i][1]+separation-left)
      })
      childRows.forEach(([left,right],i) => {
        rows[i] = [rows[i]?.[0] ?? left+c.shift, right+c.shift]
      })
    }
    const mid = (n.children.at(-1)?.shift || 0)/2
    for (const child of n.children) child.shift -= mid
    const half = (horizontal ? n.h : width)/2
    return [[-half,half], ...rows.map(([a,b]) => [a-mid,b-mid])]
  }
  measure(root, 0)
  let start = 0
  const centers = bands.map(size => {
    const center = start + size/2
    start += size + levelGap
    return center
  })
  function place(n, depth, center) {
    n.x = horizontal ? centers[depth] : center
    n.y = horizontal ? center : centers[depth]
    for (const child of n.children) {
      place(child,depth+1,center+child.shift)
    }
  }
  place(root,0,0)
}
