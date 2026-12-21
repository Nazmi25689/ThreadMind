// A binding points to immutable chat chunks, never mutable file offsets.
export function changes(chats, binding, text) {
  if ((text.match(/\r\n?|\n/g)||[]).length>50000)
    throw Error('文件超过 5 万行，请先拆分。原记录已保留。')
  const rows = text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n')
  if (rows.length===1 && !rows[0]) rows.pop()
  const old = binding.chunks.flatMap(k=>chats[k].slice(1))
  const append = old.every((s,i)=>s===rows[i])
  if (append && old.length===rows.length) return {kind:'same'}
  const removed = [], added = []
  if (!append) {
    // Match equal lines one-to-one so moved lines don't produce duplicate ideas.
    // Reserve exact positions first. For duplicate text, consume remaining
    // occurrences in file order so removal previews show the right old line.
    const positions = new Map(), matched = new Set()
    old.forEach((s,i)=>{
      if (s===rows[i]) return
      if (!positions.has(s)) positions.set(s,{indices:[],next:0})
      positions.get(s).indices.push(i)
    })
    rows.forEach((s,i)=>{
      if (s===old[i]) return
      const group=positions.get(s)
      if (group && group.next<group.indices.length) matched.add(group.indices[group.next++])
      else added.push(i)
    })
    old.forEach((s,i)=>{
      if (s!==rows[i] && !matched.has(i)) removed.push({line:i+1,text:s})
    })
  }
  const start = append ? old.length : 0
  const indices = [], batch = []
  let size = 0
  const length = append ? rows.length-start : added.length
  for (let j=0;j<length;j++) {
    const i = append ? start+j : added[j]
    size += rows[i].length + Number(j>0)
    if (size>24000 || j>=1000) break
    indices.push(i-start)
    batch.push(rows[i])
  }
  if (!append && batch.length<length) throw Error('改写量超过 1000 行或 24000 字，请分文件导入。旧版已保留。')
  if (length && !batch.length) throw Error('单行超过 24000 字，请先分行。')
  return {kind:!append?'rewrite':start?'append':'initial',removed,batch,indices,
    stored:append?batch:rows,start,remaining:length-batch.length}
}
